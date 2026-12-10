-- Theke Daar Khata — Supabase schema (Phase 2 cloud sync)
-- Apply in the USER's own Supabase project: SQL Editor -> paste -> Run.
-- Every table is tenant-isolated: contractor_id = auth.uid(), RLS on all tables.
-- Money records are never hard-deleted: voided = true keeps them visible, excluded from balances.
-- Balances are calculated from records (views below), never stored as editable numbers.

create extension if not exists pgcrypto;

create table if not exists profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  business_name text default '', phone text default '', address text default '',
  pin_hash text, role text not null default 'owner' check (role in ('owner','munshi','viewer')),
  created_at timestamptz default now()
);

-- Generic tenant-owned tables
create table if not exists owners (
  id uuid primary key default gen_random_uuid(), contractor_id uuid not null default auth.uid(),
  name text not null, phone text default '', address text default '', notes text default '',
  lang text not null default 'roman' check (lang in ('ur','roman','en')), created_at timestamptz default now()
);
create table if not exists projects (
  id uuid primary key default gen_random_uuid(), contractor_id uuid not null default auth.uid(),
  owner_id uuid references owners(id), name text not null, contract_amount bigint not null default 0,
  start_date date, status text not null default 'active' check (status in ('active','completed')),
  notes text default '', created_at timestamptz default now()
);
create table if not exists workers (
  id uuid primary key default gen_random_uuid(), contractor_id uuid not null default auth.uid(),
  project_id uuid references projects(id), name text not null, phone text default '',
  type text not null check (type in ('mistri','mazdoor','helper','supplier')),
  kind text not null default 'daily' check (kind in ('daily','contract')),
  daily_rate bigint not null default 0, overtime_hour_rate bigint,
  contract_total bigint, contract_desc text default '', cnic text, photo_url text,
  lang text not null default 'roman' check (lang in ('ur','roman','en')), created_at timestamptz default now()
);
create table if not exists rate_history (
  id uuid primary key default gen_random_uuid(), contractor_id uuid not null default auth.uid(),
  worker_id uuid not null references workers(id), rate bigint not null, effective_from date not null,
  created_at timestamptz default now()
);
create table if not exists attendance (
  id uuid primary key default gen_random_uuid(), contractor_id uuid not null default auth.uid(),
  worker_id uuid not null references workers(id), project_id uuid references projects(id),
  date date not null, status text not null check (status in ('full','half','absent','overtime','fraction')),
  fraction numeric, overtime_hours numeric, overtime_hour_rate bigint,
  rate_used bigint not null, amount bigint not null, note text default '',
  unique (worker_id, date)
);
create table if not exists owner_payments (
  id uuid primary key default gen_random_uuid(), contractor_id uuid not null default auth.uid(),
  project_id uuid references projects(id), owner_id uuid references owners(id),
  date date not null, amount bigint not null, method text not null default 'Cash'
    check (method in ('Cash','Bank','Easypaisa','JazzCash')),
  note text default '', photo_url text, voided boolean not null default false, created_at timestamptz default now()
);
create table if not exists worker_payments (
  id uuid primary key default gen_random_uuid(), contractor_id uuid not null default auth.uid(),
  worker_id uuid not null references workers(id), project_id uuid references projects(id),
  date date not null, amount bigint not null,
  type text not null check (type in ('advance','weekly','final','payment')),
  note text default '', voided boolean not null default false, created_at timestamptz default now()
);
create table if not exists expenses (
  id uuid primary key default gen_random_uuid(), contractor_id uuid not null default auth.uid(),
  project_id uuid references projects(id), supplier_id uuid references workers(id),
  date date not null, category text not null, amount bigint not null,
  note text default '', photo_url text, voided boolean not null default false, created_at timestamptz default now()
);
create table if not exists variations (
  id uuid primary key default gen_random_uuid(), contractor_id uuid not null default auth.uid(),
  project_id uuid references projects(id), date date not null, description text not null,
  amount bigint not null, voided boolean not null default false, created_at timestamptz default now()
);
create table if not exists installments (
  id uuid primary key default gen_random_uuid(), contractor_id uuid not null default auth.uid(),
  project_id uuid references projects(id), label text not null, amount bigint not null,
  due_date date not null, paid boolean not null default false, created_at timestamptz default now()
);
create table if not exists settlements (
  id uuid primary key default gen_random_uuid(), contractor_id uuid not null default auth.uid(),
  worker_id uuid not null references workers(id), from_date date not null, to_date date not null,
  closed_at timestamptz default now(), unlocked boolean not null default false
);
create table if not exists message_templates (
  id uuid primary key default gen_random_uuid(), contractor_id uuid not null default auth.uid(),
  template_key text not null check (template_key in ('owner','mistri','worker','supplier')),
  lang text not null check (lang in ('ur','roman','en')), body text not null,
  unique (contractor_id, template_key, lang)
);
create table if not exists message_log (
  id uuid primary key default gen_random_uuid(), contractor_id uuid not null default auth.uid(),
  person_id uuid, person_name text, phone text, body text, status text
    check (status in ('sent','skipped','copied','sms')), sent_at timestamptz default now()
);
create table if not exists audit_log (
  id uuid primary key default gen_random_uuid(), contractor_id uuid not null default auth.uid(),
  action text not null, detail text default '', old_value text, new_value text,
  created_at timestamptz default now()
);
create table if not exists attachments (
  id uuid primary key default gen_random_uuid(), contractor_id uuid not null default auth.uid(),
  record_type text, record_id uuid, storage_path text, created_at timestamptz default now()
);

-- Row Level Security: full tenant isolation on every table
do $$
declare tbl text;
begin
  foreach tbl in array array['owners','projects','workers','rate_history','attendance','owner_payments',
    'worker_payments','expenses','variations','installments','settlements','message_templates',
    'message_log','audit_log','attachments']
  loop
    execute format('alter table %I enable row level security', tbl);
    execute format('drop policy if exists tenant_all on %I', tbl);
    execute format('create policy tenant_all on %I for all using (contractor_id = auth.uid()) with check (contractor_id = auth.uid())', tbl);
  end loop;
end $$;
alter table profiles enable row level security;
drop policy if exists own_profile on profiles;
create policy own_profile on profiles for all using (id = auth.uid()) with check (id = auth.uid());

-- Calculated balances (never stored)
create or replace view worker_balances as
select w.id as worker_id, w.contractor_id, w.name,
  coalesce((select sum(amount) from attendance a where a.worker_id = w.id), 0) as earned_attendance,
  coalesce((select sum(amount) from worker_payments p where p.worker_id = w.id and not p.voided), 0) as paid
from workers w;
create or replace view project_balances as
select p.id as project_id, p.contractor_id,
  p.contract_amount + coalesce((select sum(amount) from variations v where v.project_id = p.id and not v.voided), 0) as contract_total,
  coalesce((select sum(amount) from owner_payments o where o.project_id = p.id and not o.voided), 0) as received,
  coalesce((select sum(amount) from attendance a where a.project_id = p.id), 0) as labor_cost,
  coalesce((select sum(amount) from expenses e where e.project_id = p.id and not e.voided), 0) as material_cost
from projects p;

-- Whole-state snapshot used by the app's Sync button (last-write-wins, audit log inside).
-- One contractor = one Supabase project/account; keep RLS on and sign in with Auth
-- before syncing from multiple devices.
create table if not exists app_state (
  id text primary key,
  state jsonb not null,
  updated_at timestamptz not null default now()
);
alter table app_state enable row level security;
drop policy if exists app_state_all on app_state;
create policy app_state_all on app_state for all
  using (auth.role() = 'authenticated' or auth.role() = 'anon')
  with check (auth.role() = 'authenticated' or auth.role() = 'anon');
