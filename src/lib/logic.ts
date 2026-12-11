import type { AppState, Attendance, AttStatus, MsgLang, Project, RateHistory, TemplateKey, Worker } from './types';

/** Whole-rupee rounding (spec §12): fractions round to nearest rupee. */
export const roundRs = (n: number) => Math.round(n);

/** Pakistani digit grouping: 150000 -> "1,50,000" */
export function pkGroup(n: number): string {
  const neg = n < 0; const s = String(Math.abs(Math.round(n)));
  if (s.length <= 3) return (neg ? '-' : '') + s;
  const last3 = s.slice(-3); let rest = s.slice(0, -3); const parts: string[] = [];
  while (rest.length > 2) { parts.unshift(rest.slice(-2)); rest = rest.slice(0, -2); }
  if (rest) parts.unshift(rest);
  return (neg ? '-' : '') + parts.join(',') + ',' + last3;
}
export const fmtRs = (n: number) => 'Rs ' + pkGroup(n);

/** Attendance amount. Full=rate, Half=rate/2, Absent=0, Fraction=rate*f, Overtime=rate + hours*hourRate (default rate/8). */
export function attendanceAmount(status: AttStatus, rate: number, opts: { fraction?: number; overtimeHours?: number; overtimeHourRate?: number } = {}): number {
  switch (status) {
    case 'full': return roundRs(rate);
    case 'half': return roundRs(rate / 2);
    case 'absent': return 0;
    case 'fraction': return roundRs(rate * (opts.fraction ?? 0));
    case 'overtime': {
      const hr = opts.overtimeHourRate ?? rate / 8;
      return roundRs(rate + (opts.overtimeHours ?? 0) * hr);
    }
  }
}

/** Rate in force on a date from rate history (latest effectiveFrom <= date; else earliest). */
export function rateForDate(history: RateHistory[], workerId: string, date: string, fallback: number): number {
  const rows = history.filter(r => r.workerId === workerId).sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  if (!rows.length) return fallback;
  let rate = rows[0].rate;
  for (const r of rows) if (r.effectiveFrom <= date) rate = r.rate;
  return rate;
}

/**
 * Rate to use when saving attendance: an EXISTING record keeps its stored rateUsed forever
 * (changing a rate from a chosen date never changes old attendance totals).
 * A NEW record uses the rate in force on that date.
 */
export function resolveAttendanceRate(existing: Attendance | undefined, history: RateHistory[], worker: Worker, date: string): number {
  if (existing) return existing.rateUsed;
  return rateForDate(history, worker.id, date, worker.dailyRate);
}

export const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

/** Worker ledger, calculated from records only. Void payments excluded. */
export function workerLedger(state: AppState, workerId: string) {
  const w = state.workers.find(x => x.id === workerId);
  const atts = state.attendance.filter(a => a.workerId === workerId && !a.voided);
  const pays = state.workerPayments.filter(p => p.workerId === workerId && !p.voided);
  const fullDays = atts.filter(a => a.status === 'full' || a.status === 'overtime').length;
  const halfDays = atts.filter(a => a.status === 'half').length;
  const absentDays = atts.filter(a => a.status === 'absent').length;
  let earned: number;
  if (w?.kind === 'contract') earned = w.contractTotal ?? 0;
  else if (w?.type === 'supplier') earned = sum(state.expenses.filter(e => e.supplierId === workerId && !e.voided).map(e => e.amount));
  else earned = sum(atts.map(a => a.amount));
  const paid = sum(pays.map(p => p.amount));
  const advance = sum(pays.filter(p => p.type === 'advance').map(p => p.amount));
  const balance = earned - paid; // negative = advance given
  return { earned, paid, advance, balance, fullDays, halfDays, absentDays, attendanceCount: atts.length };
}

export type LedgerRowKind = 'attendance' | 'payment' | 'expense' | 'ownerPayment';
export interface LedgerRow {
  id: string; kind: LedgerRowKind; date: string;
  /** Status key (attendance) or payment type / method / expense category. */
  label: string; detail: string; rate: number | null;
  /** Raw amount of this row (shown struck-through when voided). */
  amount: number; earned: number; paid: number; balance: number; voided: boolean;
}
export interface LedgerTable {
  rows: LedgerRow[]; earned: number; paid: number; balance: number;
  fullDays: number; halfDays: number; absentDays: number; overtimeHours: number;
}

/**
 * Excel-style ledger table for ONE person, oldest first, with a running balance.
 * Voided rows stay in the table (greyed, VOID) but add Rs 0 to the running balance.
 * Attendance: Full/Half/Absent/Overtime/fraction with rateUsed; payments subtract;
 * supplier expenses add (material bought); owner payments add (received).
 * Contract workers: running balance starts at the agreed total, payments subtract.
 */
export function buildLedgerRows(state: AppState, personId: string): LedgerTable {
  const owner = state.owners.find(o => o.id === personId);
  if (owner) {
    const pays = state.ownerPayments.filter(p => p.ownerId === owner.id).sort((a, b) => a.date.localeCompare(b.date));
    let balance = 0; const rows: LedgerRow[] = pays.map(p => {
      const amt = p.voided ? 0 : p.amount; balance += amt;
      return { id: p.id, kind: 'ownerPayment' as const, date: p.date, label: p.method, detail: p.note ?? '', rate: null, amount: p.amount, earned: amt, paid: 0, balance, voided: p.voided };
    });
    return { rows, earned: balance, paid: 0, balance, fullDays: 0, halfDays: 0, absentDays: 0, overtimeHours: 0 };
  }
  const w = state.workers.find(x => x.id === personId);
  if (!w) return { rows: [], earned: 0, paid: 0, balance: 0, fullDays: 0, halfDays: 0, absentDays: 0, overtimeHours: 0 };
  const led = workerLedger(state, w.id);
  const overtimeHours = sum(state.attendance.filter(a => a.workerId === w.id && !a.voided && a.status === 'overtime').map(a => a.overtimeHours ?? 0));
  type Ev = { date: string; order: number; row: Omit<LedgerRow, 'balance'> };
  const events: Ev[] = [];
  for (const a of state.attendance.filter(a => a.workerId === w.id).sort((x, y) => x.date.localeCompare(y.date))) {
    const detail = a.status === 'overtime' ? `+${a.overtimeHours ?? 0}h`
      : a.status === 'fraction' && a.fraction ? `×${a.fraction}` : (a.note ?? '');
    events.push({ date: a.date, order: 0, row: { id: a.id, kind: 'attendance', date: a.date, label: a.status, detail, rate: a.rateUsed, amount: a.amount, earned: a.voided ? 0 : a.amount, paid: 0, voided: !!a.voided } });
  }
  for (const e of state.expenses.filter(e => e.supplierId === w.id).sort((x, y) => x.date.localeCompare(y.date))) {
    events.push({ date: e.date, order: 1, row: { id: e.id, kind: 'expense', date: e.date, label: e.category, detail: e.note ?? '', rate: null, amount: e.amount, earned: e.voided ? 0 : e.amount, paid: 0, voided: e.voided } });
  }
  for (const p of state.workerPayments.filter(p => p.workerId === w.id).sort((x, y) => x.date.localeCompare(y.date))) {
    events.push({ date: p.date, order: 2, row: { id: p.id, kind: 'payment', date: p.date, label: p.type, detail: p.note ?? '', rate: null, amount: p.amount, earned: 0, paid: p.voided ? 0 : p.amount, voided: p.voided } });
  }
  events.sort((x, y) => x.date.localeCompare(y.date) || x.order - y.order);
  let balance = w.kind === 'contract' ? (w.contractTotal ?? 0) : 0;
  const rows: LedgerRow[] = events.map(ev => {
    balance += ev.row.earned - ev.row.paid;
    return { ...ev.row, balance };
  });
  return { rows, earned: led.earned, paid: led.paid, balance: led.balance, fullDays: led.fullDays, halfDays: led.halfDays, absentDays: led.absentDays, overtimeHours };
}

/**
 * Pure attendance edit: change a wrongly-marked day (e.g. Full by mistake when
 * the worker only did half a day). The stored rateUsed is PRESERVED, so an old
 * date's amount is recalculated with that date's rate, never today's rate.
 * Editing also revives a voided record (voided=false).
 */
export function applyAttendanceEdit(rec: Attendance, edit: { status: AttStatus; fraction?: number; overtimeHours?: number; overtimeHourRate?: number; note?: string }): Attendance {
  const amount = attendanceAmount(edit.status, rec.rateUsed, {
    fraction: edit.fraction ?? rec.fraction,
    overtimeHours: edit.overtimeHours ?? rec.overtimeHours ?? 1,
    overtimeHourRate: edit.overtimeHourRate ?? rec.overtimeHourRate,
  });
  return {
    ...rec,
    status: edit.status,
    fraction: edit.status === 'fraction' ? (edit.fraction ?? rec.fraction) : undefined,
    overtimeHours: edit.status === 'overtime' ? (edit.overtimeHours ?? rec.overtimeHours ?? 1) : undefined,
    overtimeHourRate: edit.status === 'overtime' ? (edit.overtimeHourRate ?? rec.overtimeHourRate) : rec.overtimeHourRate,
    note: edit.note ?? rec.note,
    amount,
    voided: false,
  };
}

export interface RemovedItem {
  collection: 'attendance' | 'workerPayments' | 'ownerPayments' | 'expenses' | 'variations' | 'quotations';
  id: string; date: string; person: string; label: string; detail: string; amount: number; voidedAt?: string;
}
/** Everything ever voided (removed) — attendance, payments, expenses, variations, quotations. Never hard-deleted. */
export function removedItems(state: AppState): RemovedItem[] {
  const nameOf = (workerId?: string, ownerId?: string) =>
    state.workers.find(w => w.id === workerId)?.name ?? state.owners.find(o => o.id === ownerId)?.name ?? '';
  const voidedAt = (person: string, date: string) =>
    state.audit.find(a => a.action.includes('void') && a.detail.includes(person) && a.detail.includes(date))?.at;
  const items: RemovedItem[] = [];
  for (const a of state.attendance.filter(x => x.voided)) {
    const person = nameOf(a.workerId);
    items.push({ collection: 'attendance', id: a.id, date: a.date, person, label: a.status, detail: a.note ?? '', amount: a.amount, voidedAt: voidedAt(person, a.date) });
  }
  for (const p of state.workerPayments.filter(x => x.voided)) {
    const person = nameOf(p.workerId);
    items.push({ collection: 'workerPayments', id: p.id, date: p.date, person, label: p.type, detail: p.note ?? '', amount: p.amount, voidedAt: voidedAt(person, p.date) });
  }
  for (const p of state.ownerPayments.filter(x => x.voided)) {
    const person = nameOf(undefined, p.ownerId);
    items.push({ collection: 'ownerPayments', id: p.id, date: p.date, person, label: p.method, detail: p.note ?? '', amount: p.amount, voidedAt: voidedAt(person, p.date) });
  }
  for (const e of state.expenses.filter(x => x.voided)) {
    const person = nameOf(e.supplierId);
    items.push({ collection: 'expenses', id: e.id, date: e.date, person, label: e.category, detail: e.note ?? '', amount: e.amount, voidedAt: voidedAt(person, e.date) });
  }
  for (const v of state.variations.filter(x => x.voided)) {
    items.push({ collection: 'variations', id: v.id, date: v.date, person: '', label: v.description, detail: '', amount: v.amount, voidedAt: voidedAt('', v.date) });
  }
  for (const q of state.quotations.filter(x => x.voided)) {
    items.push({ collection: 'quotations', id: q.id, date: q.date, person: q.clientName, label: q.siteName, detail: q.notes ?? '', amount: 0, voidedAt: voidedAt(q.clientName, q.date) });
  }
  return items.sort((a, b) => b.date.localeCompare(a.date));
}

/** Weekday for a YYYY-MM-DD date (parsed as UTC so the timezone never shifts the day). */
export const WEEKDAYS_UR = ['اتوار', 'پیر', 'منگل', 'بدھ', 'جمعرات', 'جمعہ', 'ہفتہ'];
export const WEEKDAYS_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function weekdayOf(date: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1)).getUTCDay();
}
export function weekdayName(date: string, lang: 'ur' | 'en'): string {
  return lang === 'ur' ? WEEKDAYS_UR[weekdayOf(date)] : WEEKDAYS_EN[weekdayOf(date)];
}
/** Compact "date — weekday", e.g. "10 Dec · جمعرات" / "10 Dec · Thursday". */
export function fmtDateWeek(date: string, lang: 'ur' | 'en'): string {
  const [y, m, d] = date.split('-').map(Number);
  return `${d} ${MONTHS_SHORT[(m || 1) - 1]} · ${weekdayName(date, lang)}`;
}

export function projectTotals(state: AppState, project: Project) {
  const variations = sum(state.variations.filter(v => v.projectId === project.id && !v.voided).map(v => v.amount));
  const contractTotal = project.contractAmount + variations;
  const received = sum(state.ownerPayments.filter(p => p.projectId === project.id && !p.voided).map(p => p.amount));
  const remaining = contractTotal - received;
  const labor = sum(state.attendance.filter(a => a.projectId === project.id && !a.voided).map(a => a.amount))
    + sum(state.workers.filter(w => w.projectId === project.id && w.kind === 'contract').map(w => w.contractTotal ?? 0));
  const material = sum(state.expenses.filter(e => e.projectId === project.id && !e.voided).map(e => e.amount));
  const profit = received - labor - material;
  const profitOnContract = contractTotal - labor - material;
  return { variations, contractTotal, received, remaining, labor, material, profit, profitOnContract };
}

/** Normalize a Pakistani number for wa.me: 0300-1234567 -> 923001234567 */
export function waNumber(phone: string): string {
  let d = (phone || '').replace(/\D/g, '');
  if (d.startsWith('0092')) d = d.slice(2);
  else if (d.startsWith('0')) d = '92' + d.slice(1);
  else if (d.length === 10 && d.startsWith('3')) d = '92' + d;
  return d;
}
export const waLink = (phone: string, text: string) => `https://wa.me/${waNumber(phone)}?text=${encodeURIComponent(text)}`;

export function renderTemplate(tpl: string, vars: Record<string, string | number>): string {
  return tpl.replace(/\{(\w+)\}/g, (_, k) => (k in vars ? String(vars[k]) : `{${k}}`));
}

/**
 * Build ONE person's message from ONLY that person's data.
 * Privacy rule: never include another person's name/rate/amount.
 */
export function buildMessage(state: AppState, personId: string, date: string, todayAmount?: number): { text: string; name: string; phone: string; lang: MsgLang } | null {
  const sig = state.profile.businessName || 'Theke Daar';
  const owner = state.owners.find(o => o.id === personId);
  if (owner) {
    const projects = state.projects.filter(p => p.ownerId === owner.id);
    const t = projects.map(p => projectTotals(state, p));
    const vars = {
      malik_name: owner.name, name: owner.name, date,
      amount: fmtRs(todayAmount ?? sum(state.ownerPayments.filter(p => p.ownerId === owner.id && p.date === date && !p.voided).map(p => p.amount))),
      contract_total: fmtRs(sum(t.map(x => x.contractTotal))),
      received: fmtRs(sum(t.map(x => x.received))),
      remaining: fmtRs(sum(t.map(x => x.remaining))),
      contractor_name: sig,
    };
    return { text: renderTemplate(state.settings.templates.owner[owner.lang], vars), name: owner.name, phone: owner.phone, lang: owner.lang };
  }
  const w = state.workers.find(x => x.id === personId);
  if (!w) return null;
  const led = workerLedger(state, w.id);
  const key: TemplateKey = w.type === 'supplier' ? 'supplier' : w.type === 'mistri' ? 'mistri' : 'worker';
  const vars = {
    name: w.name, date,
    amount: fmtRs(todayAmount ?? sum(state.workerPayments.filter(p => p.workerId === w.id && p.date === date && !p.voided).map(p => p.amount))),
    full_days: led.fullDays, half_days: led.halfDays, absent_days: led.absentDays,
    rate: fmtRs(w.dailyRate), earned: fmtRs(led.earned), paid: fmtRs(led.paid),
    advance: fmtRs(led.advance), balance: fmtRs(led.balance),
    bought: fmtRs(led.earned), remaining: fmtRs(led.balance),
    contract_total: fmtRs(w.contractTotal ?? 0), contractor_name: sig,
  };
  return { text: renderTemplate(state.settings.templates[key][w.lang], vars), name: w.name, phone: w.phone, lang: w.lang };
}

export const DEFAULT_TEMPLATES: AppState['settings']['templates'] = {
  owner: {
    roman: 'Assalam o Alaikum {malik_name},\n{date} ko aap ne {amount} diye.\nTotal theka: {contract_total}\nAb tak mila: {received}\nBaqi: {remaining}\nShukriya – {contractor_name}',
    ur: 'السلام علیکم {malik_name}،\n{date} کو آپ نے {amount} دیے۔\nکل ٹھیکہ: {contract_total}\nاب تک ملا: {received}\nباقی: {remaining}\nشکریہ – {contractor_name}',
    en: 'Assalam o Alaikum {malik_name},\nYou paid {amount} on {date}.\nTotal contract: {contract_total}\nReceived so far: {received}\nRemaining: {remaining}\nThank you – {contractor_name}',
  },
  mistri: {
    roman: '{name}, aaj {amount} diye gaye.\nPoore din: {full_days}, Aadhe din: {half_days}\nKul banta: {earned}\nMila: {paid}\nBaqi: {balance}\n– {contractor_name}',
    ur: '{name}، آج {amount} دیے گئے۔\nپورے دن: {full_days}، آدھے دن: {half_days}\nکل بنتا: {earned}\nملا: {paid}\nباقی: {balance}\n– {contractor_name}',
    en: '{name}, {amount} paid today.\nFull days: {full_days}, Half days: {half_days}\nTotal earned: {earned}\nPaid: {paid}\nBalance: {balance}\n– {contractor_name}',
  },
  worker: {
    roman: '{name}, aaj {amount} diye gaye.\nRozana rate: {rate}\nPoore din: {full_days}, Aadhe din: {half_days}\nKul banta: {earned}\nMila: {paid} (Peshgi: {advance})\nBaqi: {balance}\n– {contractor_name}',
    ur: '{name}، آج {amount} دیے گئے۔\nروزانہ ریٹ: {rate}\nپورے دن: {full_days}، آدھے دن: {half_days}\nکل بنتا: {earned}\nملا: {paid} (پیشگی: {advance})\nباقی: {balance}\n– {contractor_name}',
    en: '{name}, {amount} paid today.\nDaily rate: {rate}\nFull days: {full_days}, Half days: {half_days}\nTotal earned: {earned}\nPaid: {paid} (Advance: {advance})\nBalance: {balance}\n– {contractor_name}',
  },
  supplier: {
    roman: '{name}, aaj {amount} diye gaye.\nKul saaman liya: {bought}\nMila: {paid}\nBaqi: {remaining}\n– {contractor_name}',
    ur: '{name}، آج {amount} دیے گئے۔\nکل سامان لیا: {bought}\nملا: {paid}\nباقی: {remaining}\n– {contractor_name}',
    en: '{name}, {amount} paid today.\nTotal material taken: {bought}\nPaid: {paid}\nRemaining: {remaining}\n– {contractor_name}',
  },
};

export async function hashPin(pin: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('tdk:' + pin));
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}

/** Send-queue progress: "sent" counts ONLY sent; done counts every finished item. */
export function queueProgress(items: { status: string }[]) {
  return {
    total: items.length,
    sent: items.filter(i => i.status === 'sent').length,
    done: items.filter(i => i.status !== 'pending').length,
    pending: items.filter(i => i.status === 'pending').length,
  };
}

/**
 * Attendance day total. Default status is Full Day, so a worker with NO saved
 * record for the date still counts at full rate (user only changes exceptions).
 * A VOIDED record (wrong mark removed) means "no attendance that day" = Rs 0,
 * NOT a fallback to default Full.
 */
export function attendanceDayTotal(state: AppState, date: string, projectId?: string): number {
  const workers = state.workers.filter(w => w.kind === 'daily' && w.type !== 'supplier' && (!projectId || w.projectId === projectId));
  return sum(workers.map(w => {
    const rec = state.attendance.find(a => a.workerId === w.id && a.date === date);
    if (rec) return rec.voided ? 0 : rec.amount;
    // No record at all counts as default Full Day.
    return attendanceAmount('full', rateForDate(state.rateHistory, w.id, date, w.dailyRate));
  }));
}

/** Escape user-entered text before putting it into printed HTML (slip/statement/quotation). */
export const escHtml = (s: string) => String(s ?? '').replace(/[&<>"']/g, ch =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] as string));

export function toCsv(rows: (string | number)[][]): string {
  return rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
}
