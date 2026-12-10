# Theke Daar Khata — ٹھیکے دار کھاتہ

Urdu-first, offline-first PWA for a Pakistani construction contractor: sites (theka),
malik payments, workers with manual rates + rate history, daily attendance
(default Full Day), worker payments/advance, expenses/supplier accounts, and a
**separate personalized WhatsApp message per person** (only their own account).

**Version 1.0.0 — complete (Phase 1 + Phase 2 + Phase 3).**
Live Supabase sync and WhatsApp Business API code are implemented but activate
only with the user's own credentials (see below) — they have not been verified
against a live account. The app works fully offline without them.

## Test karne ke liye (sab se asaan — koi setup nahi)
1. **`Theke-Daar-Khata-Test.html`** file kholen — PC par double-click karein,
   ya phone par file download karke browser (Chrome) mein kholen.
   Koi server, install ya npm nahi chahiye.
2. Demo data khud load ho jayega: 1 malik, 1 site, 1 mistri (Rs 1,500/day),
   2 mazdoor (Rs 1,000/day). Haazri, Paisa, Log, Report — sab screens chalengi.
3. Demo khatam karne ke liye upar walay banner mein **"ڈیمو صاف کریں"
   (Demo saaf karein)** dabayein. Phir apna asal data daalna shuru karein.
4. Data isi browser mein save hota hai. Urdu font ke liye internet ho to
   behtar hai; internet na ho tab bhi app chalti hai.

## Run locally
```bash
npm install
npm run dev        # http://localhost:5173
npm test           # vitest unit tests
npm run build      # production build -> dist/
npm run preview    # serve the production build
```

## Deploy (Vercel / Netlify)
- Build command: `npm run build` · Output folder: `dist`
- Vercel: `npx vercel deploy --prod` from this folder, or import the Git repo.
- Netlify: drag the `dist/` folder onto Netlify, or connect the repo with the
  build settings above. The PWA manifest + service worker make it installable
  ("Add to Home Screen") on mobile and PC.

## Data & offline
- All data lives in **IndexedDB** (Dexie) on the device — entries saved offline
  stay saved after reload; an Offline/Online badge is always visible.
- Money records are never hard-deleted: Cancel = **Void** (visible, excluded
  from balances). Balances are always calculated from records.
- Worker rate is manual only; rate history keeps old attendance at its old
  `rate_used` forever. Advance > earned shows a negative red balance with a
  warning, never blocks.
- Export: CSV (Excel-compatible) + JSON backup/restore (Report / Settings).

## WhatsApp (Mode A, free, default)
"Send to all" builds a queue of personalized messages (owner / mistri /
mazdoor-helper / supplier templates, editable in Settings, per-person language
Urdu / Roman Urdu / English). Tap a person → WhatsApp opens via `wa.me` with
the message pre-filled → press Send → next person. Progress shows e.g. 3/12.
Missing number → SMS / Copy / Skip warning chip. Message log is searchable.
No unofficial WhatsApp automation is used (ban risk).
Mode B (WhatsApp Business Cloud API) is implemented: Settings → WhatsApp mode B
+ your Meta token + phone-number-id, then "Send via API" in the queue posts to
`graph.facebook.com/v21.0/<phone-number-id>/messages`. Without a token nothing
is sent and no fake "sent" status is recorded. Queue also supports scheduling
a send time, reminders mode (due installments / owner balance every 7/15 days),
preview/edit, and a searchable message log.

## Supabase (optional cloud sync)
1. Create a project at supabase.com (user's own account).
2. SQL Editor → paste `supabase/schema.sql` → Run (all tables + RLS tenant
   isolation + the `app_state` snapshot table used by the Sync button).
3. Put the project URL + anon key in the app's Settings, then tap **Sync now**.
Sync is last-write-wins by `updatedAt` (audit log travels inside the snapshot);
pending-change count and last-sync time are shown honestly. Until keys are
entered the app reports "not connected" and data stays local.
PINs are stored hashed (SHA-256), never plain.

## Phase 2 + 3 features
- Material/supplier: cement/steel/sand/bricks/transport/tea-food/other,
  per-site expenses, supplier bought/paid/remaining, bill + site-progress photos.
- Multi-site dashboard, site profit/loss with labor/material/profit bar,
  monthly report (month picker, category breakdown, net), who-owes-whom.
- Bulk send: today / monthly / only-due / reminders / manual, preview+edit,
  schedule time, progress, missing-number SMS/Copy/Skip.
- Automatic daily local backup snapshot (last 7, restorable in Settings) +
  manual JSON export/restore + CSV/Excel export.
- Voice entry (Web Speech API, ur-PK) with typed fallback: "Rashid ko 2000
  diye" becomes a confirmation DRAFT — never auto-saved.
- Roles enforced: Owner full; Munshi adds entries but cannot edit rates,
  void/delete or change settings; Viewer read-only. Per-role PINs (hashed),
  role switches audit-logged.
- Installment due/overdue reminders in-app + browser Notification (if
  permitted); owner balance reminder every 7/15 days feeds the send queue.
- Quotation/estimate PDF with contractor name/logo/phone, items, discount.
- Skeleton/empty states, toasts, undo after void, success tick, haptic on
  save, large-text and high-contrast options.

## Structure
```
src/App.tsx          screens: Aaj, Haazri, Paisa, Log, Report, Send, Quotation, Settings
src/lib/logic.ts     pure money/attendance/message logic (unit-tested)
src/lib/phase23.ts   roles, voice parser, quotation, reminders, reports (unit-tested)
src/lib/store.ts     IndexedDB (Dexie) persistence, demo seed, auto-backups, migration
src/lib/sync.ts      Supabase sync + WhatsApp Business API (user's own credentials)
src/lib/i18n.ts      Urdu (default, RTL) + English strings
src/lib/types.ts     data model
tests/               logic.test.ts (16) + phase23.test.ts (13) = 29 unit tests
supabase/schema.sql  Postgres schema + RLS policies
public/              PWA manifest, service worker, icons
```

## Design system
Deep Green `#0F766E`, Amber `#F59E0B`, success `#16A34A`, danger `#DC2626`,
info `#2563EB`; bg `#F8FAFC` / dark `#0B1220`, cards white / `#131C2E`,
text `#0F172A` / `#E2E8F0`; radius 16–20px, soft shadows; body ≥18px,
buttons 20px / ≥52px; mobile bottom nav (Aaj/Haazri/Paisa/Log/Report) +
floating +, PC left sidebar; full RTL in Urdu; Rs Pakistani grouping
(1,50,000); whole-rupee rounding. Fonts: Noto Nastaliq Urdu (headings),
Noto Naskh Arabic (body), Inter (English/numbers) via Google Fonts with
offline fallback. Tailwind CSS v4 is wired in; component styling uses the
exact design tokens in `src/index.css`.

## Demo data
First run loads clearly-labelled demo data (1 malik, 1 site, 1 mistri
Rs 1,500/day, 2 mazdoor Rs 1,000/day, sample attendance with half days,
1 supplier). "Demo saaf karen" clears it; Settings can reload it.

## Needs the user's own accounts/keys (everything else is done)
- Supabase project URL + anon key to activate live sync (schema ready).
- Meta WhatsApp Business token + phone-number-id to activate Mode B sending.
- A GitHub repo created by the user to push/deploy from (Vercel/Netlify steps above).
Mode A sending always needs one tap per person in WhatsApp (by design, no
unofficial automation).
