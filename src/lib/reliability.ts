import type { AppState } from './types';

/**
 * v1.8.5 behtariyan (user approve 2026-12-29):
 * 1) Offline outbox — har change foran mehfooz queue mein, internet
 *    wapas aane par tartib se sync; wohi operation do dafa nahi.
 * 2) Verified backup — backup banne/restore se pehle khol kar ginti
 *    aur raqam check; kharab backup asal data ko haath nahi lagata.
 * 3) Tez search — naam/number ke hisse se foran mil jaye.
 */

/* ---------------- Offline outbox ---------------- */
export interface OutboxOp { id: string; at: string; action: string }
const OUTBOX_KEY = 'tdk-outbox-v1';

function readOutbox(storage?: Pick<Storage, 'getItem'>): OutboxOp[] {
  try {
    const raw = (storage ?? localStorage).getItem(OUTBOX_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr) ? arr.filter(o => o && typeof o.id === 'string' && typeof o.at === 'string') : [];
  } catch { return []; }
}
function writeOutbox(ops: OutboxOp[], storage?: Pick<Storage, 'setItem'>): void {
  try { (storage ?? localStorage).setItem(OUTBOX_KEY, JSON.stringify(ops.slice(-500))); } catch { /* storage full — state phir bhi IndexedDB mein hai */ }
}

/** Change ko queue mein daalo. Wohi id dobara aaye to ek hi rehta hai (idempotent). */
export function enqueueOutbox(op: OutboxOp, storage?: Pick<Storage, 'getItem' | 'setItem'>): OutboxOp[] {
  const ops = readOutbox(storage);
  if (!ops.some(o => o.id === op.id)) ops.push(op);
  ops.sort((a, b) => a.at.localeCompare(b.at)); // tartib se sync
  writeOutbox(ops, storage);
  return ops;
}
export function pendingOutbox(storage?: Pick<Storage, 'getItem'>): OutboxOp[] {
  return readOutbox(storage);
}
/** Sync kamyab ho jaye to us waqt tak ke operation queue se hata do. */
export function clearOutboxThrough(iso: string, storage?: Pick<Storage, 'getItem' | 'setItem'>): OutboxOp[] {
  const left = readOutbox(storage).filter(o => o.at > iso);
  writeOutbox(left, storage);
  return left;
}

/* ---------------- Verified backup ---------------- */
export interface BackupSummary {
  sites: number; workers: number; attendance: number;
  workerPaid: number; ownerReceived: number; sharedTotal: number;
}
const COLLECTIONS = ['owners','projects','workers','rateHistory','attendance','ownerPayments','workerPayments','expenses','variations','installments','messageLog','audit','settlements','sitePhotos','quotations','scheduledMessages','payRuns','naapEntries','stockEntries','sharedExpenses','approvalRequests'] as const;

export function summarizeState(s: Partial<AppState>): BackupSummary {
  const sum = (rows: { amount?: number; voided?: boolean }[] | undefined) =>
    (rows ?? []).filter(r => !r.voided).reduce((n, r) => n + (Number.isFinite(r.amount) ? (r.amount as number) : 0), 0);
  return {
    sites: s.projects?.length ?? 0,
    workers: s.workers?.length ?? 0,
    attendance: (s.attendance ?? []).filter(a => !a.voided).length,
    workerPaid: sum(s.workerPayments),
    ownerReceived: sum(s.ownerPayments),
    sharedTotal: sum(s.sharedExpenses),
  };
}

/** Backup ki jaanch: structure, duplicate id, kharab raqam. */
export function verifyStateIntegrity(raw: unknown): { ok: boolean; errors: string[]; summary: BackupSummary } {
  const errors: string[] = [];
  if (!raw || typeof raw !== 'object') return { ok: false, errors: ['file khali ya ghalat hai'], summary: summarizeState({}) };
  const s = raw as Partial<AppState>;
  for (const k of COLLECTIONS) {
    const rows = (s as Record<string, unknown>)[k];
    if (rows !== undefined && !Array.isArray(rows)) { errors.push(`${k} list nahi hai`); continue; }
    if (!Array.isArray(rows)) continue;
    const seen = new Set<string>();
    for (const r of rows as { id?: unknown; amount?: unknown }[]) {
      if (!r || typeof r !== 'object') { errors.push(`${k} mein kharab record`); continue; }
      if (typeof r.id === 'string') {
        if (seen.has(r.id)) errors.push(`${k} mein wohi record do dafa (${r.id})`);
        seen.add(r.id);
      }
      if (r.amount !== undefined && !Number.isFinite(r.amount as number)) errors.push(`${k} mein raqam kharab hai`);
    }
  }
  if (!Array.isArray(s.workers) || !Array.isArray(s.projects)) errors.push('workers/sites list maujood nahi');
  return { ok: errors.length === 0, errors, summary: summarizeState(s) };
}

export interface BackupEnvelope { tdkBackup: 1; createdAt: string; summary: BackupSummary; state: AppState }
export function makeBackupEnvelope(state: AppState): BackupEnvelope {
  return { tdkBackup: 1, createdAt: new Date().toISOString(), summary: summarizeState(state), state };
}

/**
 * Backup file khol kar verify karo. Naya envelope ho to andar ki
 * ginti/raqam summary se milao; purana plain backup bhi chalega
 * agar integrity theek ho. Kharab ho to ok:false — asal data mehfooz.
 */
export function verifyBackupData(parsed: unknown): { ok: boolean; errors: string[]; state?: AppState; summary: BackupSummary } {
  const env = parsed as Partial<BackupEnvelope> | null;
  if (env && env.tdkBackup === 1 && env.state) {
    const v = verifyStateIntegrity(env.state);
    const errors = [...v.errors];
    if (env.summary) {
      const a = v.summary, b = env.summary;
      if (a.sites !== b.sites || a.workers !== b.workers || a.attendance !== b.attendance
        || a.workerPaid !== b.workerPaid || a.ownerReceived !== b.ownerReceived || a.sharedTotal !== b.sharedTotal) {
        errors.push('backup ki ginti/raqam andar ke data se nahi milti — file kharab ho sakti hai');
      }
    }
    return { ok: errors.length === 0, errors, state: errors.length === 0 ? env.state : undefined, summary: v.summary };
  }
  const v = verifyStateIntegrity(parsed);
  return { ok: v.ok, errors: v.errors, state: v.ok ? (parsed as AppState) : undefined, summary: v.summary };
}

/* ---------------- Tez search ---------------- */
export function normalizeSearch(text: string): string {
  return text.toLowerCase().replace(/[\u064B-\u0652]/g, '').replace(/\s+/g, ' ').trim();
}
/** Har lafz milna chahiye (naam + number ke hisse se bhi mil jata hai). */
export function matchesSearch(haystack: string, query: string): boolean {
  const q = normalizeSearch(query);
  if (!q) return true;
  const h = normalizeSearch(haystack);
  const hDigits = h.replace(/\D/g, '');
  return q.split(' ').every(part => h.includes(part) || (/\d/.test(part) && hDigits.includes(part.replace(/\D/g, ''))));
}
