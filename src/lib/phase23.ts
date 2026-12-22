import type { AppState, Installment, QuotationItem, Role } from './types';
import { pkDateOf } from './types';
import { isMalikWorker, projectTotals, siteWorkers, sum, workerLedger } from './logic';

/* ---------- Roles (Phase 3): Owner full; Munshi adds entries only; Viewer read-only ---------- */
export type ActionKind =
  | 'add-entry' | 'attendance' | 'message' | 'edit-rate' | 'void' | 'delete'
  | 'settings' | 'templates' | 'profile' | 'roles' | 'backup-restore' | 'clear-data'
  | 'settlement' | 'quotation' | 'ui-pref' | 'role-switch' | 'sync';
export function can(role: Role, kind: ActionKind): boolean {
  if (role === 'owner') return true;
  if (kind === 'ui-pref' || kind === 'role-switch') return true;
  if (role === 'viewer') return false;
  // munshi: add entries + messages + quotations, never rates/void/delete/settings
  return kind === 'add-entry' || kind === 'attendance' || kind === 'message' || kind === 'quotation';
}
/** Map the audit action strings used in App.tsx onto permission kinds. */
export function kindForAction(action?: string): ActionKind {
  if (!action) return 'settings';
  if (action === 'ui-pref') return 'ui-pref';
  if (action === 'role-switch') return 'role-switch';
  if (action === 'attendance' || action === 'attendance-edit' || action === 'attendance-void' || action === 'attendance-void-undo' || action.startsWith('attendance-backfill') || action.startsWith('attendance-batch')) return 'attendance';
  if (action === 'payrun-approve' || action === 'retention-release' || action.startsWith('settlement')) return 'settlement';
  if (action === 'payrun' || action === 'naap' || action === 'stock' || action === 'budget' || action === 'retention') return 'add-entry';
  if (action === 'message' || action === 'message-scheduled') return 'message';
  if (action === 'rate-change') return 'edit-rate';
  if (action === 'void' || action === 'quotation-void' || action.startsWith('person-')) return 'void'; // owner only
  if (action.startsWith('settlement')) return 'settlement';
  if (action.startsWith('pin-') || action === 'role-pin' || action === 'app-owner') return 'roles'; // owner only
  if (action === 'restore' || action === 'auto-backup-restore') return 'backup-restore';
  if (action === 'clear' || action === 'demo-seed') return 'clear-data';
  if (action.startsWith('quotation')) return 'quotation';
  if (action === 'sync') return 'sync';
  if (action === 'profile' || action === 'templates' || action === 'settings') return action as ActionKind;
  return 'add-entry'; // owner/worker payment, expense, variation, installment, add-*, site-photo, voice-payment
}

/* ---------- Voice / typed entry parser (Phase 3) ---------- */
export interface VoiceDraft {
  personId: string; personName: string; isOwner: boolean; amount: number;
  direction: 'gave' | 'received'; type: 'advance' | 'weekly' | 'final' | 'payment';
  raw: string; matchedName: boolean;
}
const URDU_DIGITS = '۰۱۲۳۴۵۶۷۸۹';
const NUM_WORDS: Record<string, number> = {
  ek: 1, do: 2, teen: 3, char: 4, paanch: 5, panch: 5, chhe: 6, chhay: 6, saat: 7, aath: 8, nau: 9, das: 10,
  bees: 20, tees: 30, chalees: 40, pachaas: 50, pachas: 50, sau: 100, 'ایک': 1, 'دو': 2, 'تین': 3, 'چار': 4, 'پانچ': 5,
};
export function parseAmount(text: string): number {
  let s = text.replace(/[۰-۹]/g, ch => String(URDU_DIGITS.indexOf(ch))).replace(/,/g, '');
  const lakh = s.match(/(\d+(?:\.\d+)?)\s*(lakh|laakh|لاکھ)/i);
  if (lakh) return Math.round(Number(lakh[1]) * 100000);
  const hazar = s.match(/(\d+(?:\.\d+)?)\s*(hazar|hazaar|ہزار)/i);
  if (hazar) return Math.round(Number(hazar[1]) * 1000);
  for (const [w, n] of Object.entries(NUM_WORDS)) {
    const m = s.match(new RegExp(`(^|\\s)${w}\\s+(hazar|hazaar|ہزار|lakh|لاکھ)`, 'i'));
    if (m) return n * (/lakh|لاکھ/i.test(m[2]) ? 100000 : 1000);
  }
  const nums = s.match(/\d+(?:\.\d+)?/g)?.map(Number).filter(n => n >= 10) ?? [];
  return nums.length ? Math.round(Math.max(...nums)) : 0;
}
/**
 * Parse "Rashid ko 2000 diye" / "Ali ko peshgi 5000" / "مالک سے 50000 لیے" into a DRAFT.
 * Never saves anything — the UI shows the draft for confirmation.
 */
export function parseVoiceEntry(text: string, people: { id: string; name: string; isOwner: boolean }[]): VoiceDraft | null {
  const raw = text.trim(); if (!raw) return null;
  const low = raw.toLowerCase();
  const amount = parseAmount(raw);
  if (!amount) return null;
  // Match the longest person name (or its first word) appearing in the text.
  let best: { id: string; name: string; isOwner: boolean } | undefined; let bestLen = 0;
  for (const p of people) {
    const clean = p.name.replace(/\(demo\)/gi, '').trim().toLowerCase();
    const candidates = [clean, clean.split(/\s+/).slice(0, 2).join(' '), clean.split(/\s+/)[0]];
    for (const cand of candidates) {
      if (cand.length >= 3 && low.includes(cand) && cand.length > bestLen) { best = p; bestLen = cand.length; }
    }
  }
  if (!best) return null;
  const received = /(liye|liya|mila|milay|received|se\s+\d|سے|لیے|ملا)/i.test(raw) && best.isOwner;
  const type = /(peshgi|advance|پیشگی)/i.test(raw) ? 'advance'
    : /(hafta|weekly|ہفتہ)/i.test(raw) ? 'weekly'
    : /(aakhri|final|آخری)/i.test(raw) ? 'final' : 'payment';
  return { personId: best.id, personName: best.name, isOwner: best.isOwner, amount, direction: received ? 'received' : 'gave', type, raw, matchedName: true };
}

/* ---------- Quotation (Phase 3) ---------- */
export function quotationTotals(items: QuotationItem[], discount = 0) {
  const lines = items.map(i => ({ ...i, total: Math.round((i.qty || 0) * (i.rate || 0)) }));
  const subtotal = sum(lines.map(l => l.total));
  const total = Math.max(0, subtotal - Math.round(discount || 0));
  return { lines, subtotal, discount: Math.round(discount || 0), total };
}

/* ---------- Reminders / installments (Phase 2+3) ---------- */
const dayMs = 86400000;
export const daysBetween = (a: string, b: string) =>
  Math.round((new Date(b + 'T00:00:00Z').getTime() - new Date(a + 'T00:00:00Z').getTime()) / dayMs);
export function installmentStatus(i: Installment, todayStr: string): 'paid' | 'overdue' | 'due-soon' | 'upcoming' {
  if (i.paid) return 'paid';
  const d = daysBetween(todayStr, i.dueDate);
  if (d < 0) return 'overdue';
  if (d <= 3) return 'due-soon';
  return 'upcoming';
}
/** Owner balance auto-reminder: due when balance > 0 and reminderDays passed since last reminder. */
export function ownerReminderDue(remaining: number, lastSent: string | undefined, reminderDays: number, todayStr: string): boolean {
  if (remaining <= 0) return false;
  if (!lastSent) return true;
  return daysBetween(pkDateOf(lastSent), todayStr) >= reminderDays;
}
export function dueReminders(state: AppState, todayStr: string) {
  const installments = state.installments
    .filter(i => installmentStatus(i, todayStr) === 'overdue' || installmentStatus(i, todayStr) === 'due-soon')
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const owners = state.owners.filter(o => {
    const remaining = sum(state.projects.filter(p => p.ownerId === o.id).map(p => projectTotals(state, p).remaining));
    const hasDueInst = installments.some(i => state.projects.find(p => p.id === i.projectId)?.ownerId === o.id);
    return hasDueInst || ownerReminderDue(remaining, state.ownerReminderLast?.[o.id], state.settings.reminderDays, todayStr);
  }).map(o => o.id);
  return { installments, ownerIds: owners };
}

/* ---------- Reports (Phase 2): monthly + multi-site ---------- */
export function monthlyReport(state: AppState, month: string, projectId?: string) {
  const inMonth = (d: string) => d.startsWith(month);
  const inSite = (pid: string) => !projectId || pid === projectId;
  const cashIn = sum(state.ownerPayments.filter(p => inMonth(p.date) && !p.voided && inSite(p.projectId)).map(p => p.amount));
  const memberIds = projectId ? new Set(siteWorkers(state, projectId).map(w => w.id)) : null;
  const workerOut = sum(state.workerPayments.filter(p => inMonth(p.date) && !p.voided && inSite(p.projectId) && (!memberIds || memberIds.has(p.workerId))).map(p => p.amount));
  const material = sum(state.expenses.filter(e => inMonth(e.date) && !e.voided && inSite(e.projectId)).map(e => e.amount));
  const labor = sum(state.attendance.filter(a => inMonth(a.date) && !a.voided && inSite(a.projectId) && (!memberIds || memberIds.has(a.workerId))).map(a => a.amount))
    + sum((state.naapEntries ?? []).filter(n => inMonth(n.date) && !n.voided && inSite(n.projectId) && (!memberIds || memberIds.has(n.workerId))).map(n => n.amount));
  const byCategory: Record<string, number> = {};
  state.expenses.filter(e => inMonth(e.date) && !e.voided && inSite(e.projectId)).forEach(e => { byCategory[e.category] = (byCategory[e.category] ?? 0) + e.amount; });
  return { month, cashIn, workerOut, material, labor, cashOut: workerOut + material, net: cashIn - workerOut - material, byCategory };
}
export function multiSiteTotals(state: AppState) {
  const rows = state.projects.map(p => ({ project: p, ...projectTotals(state, p) }));
  return {
    rows,
    contractTotal: sum(rows.map(r => r.contractTotal)), received: sum(rows.map(r => r.received)),
    remaining: sum(rows.map(r => r.remaining)), labor: sum(rows.map(r => r.labor)),
    material: sum(rows.map(r => r.material)), profit: sum(rows.map(r => r.profit)),
    toPay: sum(state.workers.filter(w => !w.archived && !isMalikWorker(state, w)).map(w => Math.max(0, workerLedger(state, w.id).balance))),
  };
}
export const supplierLedger = (state: AppState, supplierId: string) => workerLedger(state, supplierId);
