import Dexie, { type Table } from 'dexie';
import type { AppState } from './types';
import { DEFAULT_APP_OWNER, pkToday, uid, today } from './types';
import { cleanupFlagOverrides } from './rollout';
import { DEFAULT_TEMPLATES, attendanceAmount, ensureSiteLinks, ensurePersonLinks, mergeAllDuplicateWorkers, voidDuplicateAttendance, dedupeById, voidExactDuplicateRecords, mergeDuplicateOwners, mergeDuplicateSites } from './logic';

/** Offline-first local store: whole app state in IndexedDB (Dexie). No data loss on reload. */
class TdkDb extends Dexie {
  kv!: Table<{ key: string; value: unknown }, string>;
  constructor() { super('theke-daar-khata'); this.version(1).stores({ kv: 'key' }); }
}
const db = new TdkDb();
const KEY = 'app-state-v1';

/** In-memory last resort (e.g. file:// or private mode where both IndexedDB and localStorage fail). */
let memoryState: AppState | null = null;
function lsGet(k: string): string | null { try { return localStorage.getItem(k); } catch { return null; } }
function lsSet(k: string, v: string): boolean { try { localStorage.setItem(k, v); return true; } catch { return false; } }
function withTimeout<T>(p: Promise<T>, ms: number): Promise<T | undefined> {
  return Promise.race([p, new Promise<undefined>(res => setTimeout(() => res(undefined), ms))]);
}

export async function loadState(): Promise<AppState | null> {
  // Never rejects and never hangs: IndexedDB -> localStorage -> memory -> null (demo seed).
  try {
    const row = await withTimeout(db.kv.get(KEY), 2500);
    if (row) return normalizeState(row.value as AppState);
  } catch { /* fall through */ }
  try { const raw = lsGet(KEY); if (raw) return normalizeState(JSON.parse(raw)); } catch { /* fall through */ }
  return memoryState;
}
export async function saveState(state: AppState): Promise<void> {
  memoryState = state;
  let saved = false;
  try { saved = (await withTimeout(db.kv.put({ key: KEY, value: state }), 2500)) !== undefined; } catch { saved = false; }
  if (!saved) lsSet(KEY, JSON.stringify(state));
  void autoBackup(state);
}

export function emptyState(): AppState {
  return {
    version: 1, demo: false, pendingChanges: 0,
    profile: { businessName: '', phone: '', address: '' },
    appOwner: { ...DEFAULT_APP_OWNER },
    settings: {
      lang: 'ur', dark: false, pinHash: '', reminderDays: 7,
      whatsappApiToken: '', whatsappPhoneNumberId: '', whatsappMode: 'A',
      supabaseUrl: '', supabaseAnonKey: '', largeText: false, highContrast: false,
      payRules: { weekStart: 'sat', otMultiplier: 1.5, leavePaid: false, holidayPaid: false, weeklyOffPaid: false, lowStockQty: 10 },
      rolePins: { owner: '', munshi: '', viewer: '' },
      templates: structuredClone(DEFAULT_TEMPLATES),
    },
    owners: [], projects: [], workers: [], rateHistory: [], attendance: [],
    ownerPayments: [], workerPayments: [], expenses: [], variations: [], installments: [],
    messageLog: [], audit: [], settlements: [], sitePhotos: [], quotations: [], scheduledMessages: [],
    payRuns: [], naapEntries: [], stockEntries: [], sharedExpenses: [], approvalRequests: [],
    ownerReminderLast: {},
  };
}

const d = (offset: number) => { const x = new Date(pkToday() + 'T00:00:00Z'); x.setUTCDate(x.getUTCDate() + offset); return x.toISOString().slice(0, 10); };

/** Seed demo data (spec §11): 1 owner, 1 site, 1 mistri 1500, 2 mazdoor 1000, half days included. */
export function demoState(): AppState {
  const s = emptyState(); s.demo = true;
  s.profile = { businessName: 'Demo Theke Daar', phone: '0300-0000000', address: 'Demo address' };
  const ownerId = uid(), projectId = uid(), mistriId = uid(), maz1 = uid(), maz2 = uid(), supId = uid();
  s.owners = [{ id: ownerId, name: 'Haji Sahib (Demo Malik)', phone: '03001234567', address: 'Demo Town', notes: '', lang: 'roman' }];
  s.projects = [{ id: projectId, name: 'Demo Ghar — Site 1', ownerId, contractAmount: 1500000, startDate: d(-20), status: 'active', notes: '' }];
  s.workers = [
    { id: mistriId, name: 'Rashid Mistri (Demo)', phone: '03011111111', type: 'mistri', projectId, kind: 'daily', dailyRate: 1500, lang: 'roman' },
    { id: maz1, name: 'Ali Mazdoor (Demo)', phone: '03022222222', type: 'mazdoor', projectId, kind: 'daily', dailyRate: 1000, lang: 'roman' },
    { id: maz2, name: 'Bilal Mazdoor (Demo)', phone: '', type: 'mazdoor', projectId, kind: 'daily', dailyRate: 1000, lang: 'ur' },
    { id: supId, name: 'Demo Cement Store', phone: '03033333333', type: 'supplier', projectId, kind: 'daily', dailyRate: 0, lang: 'roman' },
  ];
  s.rateHistory = s.workers.filter(w => w.dailyRate > 0).map(w => ({ id: uid(), workerId: w.id, rate: w.dailyRate, effectiveFrom: d(-20) }));
  const plan: [string, number, 'full' | 'half' | 'absent'][] = [
    [mistriId, 1500, 'full'], [maz1, 1000, 'full'], [maz2, 1000, 'half'],
  ];
  for (let i = 5; i >= 1; i--) {
    for (const [wid, rate, st] of plan) {
      const status = i === 3 && wid === maz2 ? 'absent' : st;
      s.attendance.push({ id: uid(), workerId: wid, projectId, date: d(-i), status, rateUsed: rate, amount: attendanceAmount(status, rate), absentReason: status === 'absent' ? 'Bimar (demo)' : undefined });
    }
  }
  s.ownerPayments = [{ id: uid(), projectId, ownerId, date: d(-10), amount: 300000, method: 'Cash', note: 'Pehli qist (demo)', voided: false }];
  s.workerPayments = [
    { id: uid(), workerId: mistriId, projectId, date: d(-2), amount: 5000, type: 'weekly', note: '', voided: false },
    { id: uid(), workerId: maz1, projectId, date: d(-1), amount: 2000, type: 'advance', note: 'Peshgi (demo)', voided: false },
  ];
  s.expenses = [{ id: uid(), projectId, date: d(-4), category: 'Cement', amount: 85000, supplierId: supId, note: '100 bori (demo)', voided: false }];
  s.installments = [{ id: uid(), projectId, label: 'Chhat (roof slab) par', amount: 200000, dueDate: d(6), paid: false }];
  s.audit = [{ id: uid(), at: new Date().toISOString(), action: 'demo-seed', detail: 'Demo data loaded (1 malik, 1 site, 1 mistri, 2 mazdoor)' }];
  void today;
  return s;
}

/** Fill defaults for state saved by older versions / restored backups. */
export function normalizeState(raw: Partial<AppState>): AppState {
  const base = emptyState();
  const s = { ...base, ...raw } as AppState;
  s.profile = { ...base.profile, ...(raw.profile ?? {}) };
  // Migration: purane data mein appOwner nahi hota — default Owner lag jata hai, hisaab bilkul mehfooz.
  s.appOwner = { ...DEFAULT_APP_OWNER, ...(raw.appOwner ?? {}) };
  if (!s.appOwner.name?.trim()) s.appOwner.name = DEFAULT_APP_OWNER.name;
  s.appOwner.email = (s.appOwner.email ?? '').trim().toLowerCase() || DEFAULT_APP_OWNER.email;
  s.settings = { ...base.settings, ...(raw.settings ?? {}) } as AppState['settings'];
  s.settings.payRules = { ...base.settings.payRules, ...(raw.settings?.payRules ?? {}) };
  s.settings.rolePins = { ...base.settings.rolePins, ...(raw.settings?.rolePins ?? {}) };
  if (!s.settings.rolePins.owner && s.settings.pinHash) s.settings.rolePins.owner = s.settings.pinHash;
  s.settings.templates = { ...structuredClone(DEFAULT_TEMPLATES), ...(raw.settings?.templates ?? {}) };
  for (const k of ['owners','projects','workers','rateHistory','attendance','ownerPayments','workerPayments','expenses','variations','installments','messageLog','audit','settlements','sitePhotos','quotations','scheduledMessages','payRuns','naapEntries','stockEntries','sharedExpenses','approvalRequests'] as const) {
    if (!Array.isArray(s[k])) (s as unknown as Record<string, unknown>)[k] = [];
  }
  s.ownerReminderLast = raw.ownerReminderLast ?? {};
  // v1.8.7 purane feature flags khud saaf (expired/gayab setting hata do).
  s.settings.featureFlags = cleanupFlagOverrides(raw.settings?.featureFlags, pkToday());
  dedupeById(s); // sync se wohi record do dafa aaye to ek
  const dupOwners = mergeDuplicateOwners(s);
  if (dupOwners) s.audit.unshift({ id: uid(), at: new Date().toISOString(), action: 'duplicate-owner-merge', detail: `${dupOwners} duplicate malik asal malik mein merge` });
  const dupSites = mergeDuplicateSites(s);
  if (dupSites) s.audit.unshift({ id: uid(), at: new Date().toISOString(), action: 'duplicate-site-merge', detail: `${dupSites} duplicate site asal site mein merge, hisaab same` });
  ensureSiteLinks(s); // v1.7.0 site-wise: purane record apni site se jud jayein, hisaab same
  // v1.7.8 duplicate member: wohi name + mobile dobara add ho gaya ho to
  // ek hi khata reh jaye (merge + archive, kuch delete nahi) — jitne log
  // add hon, list/haazri mein utne hi show hon, ek bhi zyada nahi.
  const dupAtt = voidDuplicateAttendance(s);
  if (dupAtt) s.audit.unshift({ id: uid(), at: new Date().toISOString(), action: 'duplicate-attendance-void', detail: `${dupAtt} duplicate haazri (ek banda, ek din, do record) void — pehli wali mehfooz` });
  ensurePersonLinks(s); // v1.8.3 ek banda kai sites: pehchan ek, khate alag
  const mergedDups = mergeAllDuplicateWorkers(s);
  if (mergedDups) s.audit.unshift({ id: uid(), at: new Date().toISOString(), action: 'duplicate-merge', detail: `${mergedDups} duplicate member (name + mobile) asal khate mein merge` });
  // Sab se aakhir mein: bilkul wohi record do dafa (double-tap/sync) —
  // doosra void, Hatayi gayi se restore mumkin. Refresh/reopen par
  // dobara chalane se count nahi badalta (idempotent).
  const dupRec = voidExactDuplicateRecords(s);
  if (dupRec) s.audit.unshift({ id: uid(), at: new Date().toISOString(), action: 'duplicate-record-void', detail: `${dupRec} bilkul wohi record do dafa tha, doosra void (Hatayi gayi se restore mumkin)` });
  return s;
}

const BACKUP_PREFIX = 'auto-backup-';
/** Automatic local backup snapshot: once per day, keep the last 7. */
export async function autoBackup(state: AppState): Promise<void> {
  const day = pkToday();
  try {
    if (lsGet('tdk-last-auto-backup') === day) return;
    await withTimeout(db.kv.put({ key: BACKUP_PREFIX + day, value: { at: new Date().toISOString(), state } }), 2500);
    lsSet('tdk-last-auto-backup', day);
    const keys = (await db.kv.toCollection().primaryKeys()).map(String)
      .filter(k => k.startsWith(BACKUP_PREFIX)).sort();
    for (const k of keys.slice(0, Math.max(0, keys.length - 7))) await db.kv.delete(k);
  } catch { /* backup is best-effort; main save already happened */ }
}
export async function listAutoBackups(): Promise<{ key: string; at: string }[]> {
  try {
    const rows = await db.kv.toArray();
    return rows.filter(r => r.key.startsWith(BACKUP_PREFIX))
      .map(r => ({ key: r.key, at: (r.value as { at: string }).at })).sort((a, b) => b.key.localeCompare(a.key));
  } catch { return []; }
}
export async function loadAutoBackup(key: string): Promise<AppState | null> {
  try {
    const row = await db.kv.get(key);
    return row ? normalizeState((row.value as { state: AppState }).state) : null;
  } catch { return null; }
}

/* ---------- per-Gmail local backup (v1.6.0) ----------
 * Doosri Gmail login / cloud pull se pehle maujooda local hisaab ka
 * snapshot us Gmail ke naam par mehfooz — hisaab kabhi ghayab nahi. */
const UID_BACKUP_PREFIX = 'uid-backup-';
export async function saveUidBackup(uid: string, state: AppState): Promise<void> {
  const value = { at: new Date().toISOString(), state };
  try {
    const ok = (await withTimeout(db.kv.put({ key: UID_BACKUP_PREFIX + uid, value }), 2500)) !== undefined;
    if (ok) return;
  } catch { /* localStorage fallback */ }
  lsSet(UID_BACKUP_PREFIX + uid, JSON.stringify(value));
}
export async function loadUidBackup(uid: string): Promise<{ at: string; state: AppState } | null> {
  try {
    const row = await withTimeout(db.kv.get(UID_BACKUP_PREFIX + uid), 2500);
    if (row) {
      const v = row.value as { at: string; state: AppState };
      return { at: v.at, state: normalizeState(v.state) };
    }
  } catch { /* fall through */ }
  try {
    const raw = lsGet(UID_BACKUP_PREFIX + uid);
    if (raw) { const v = JSON.parse(raw) as { at: string; state: AppState }; return { at: v.at, state: normalizeState(v.state) }; }
  } catch { /* none */ }
  return null;
}
