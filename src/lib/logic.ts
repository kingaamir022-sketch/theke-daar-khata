import type { AppOwner, AppState, ApprovalItem, ApprovalRequest, Attendance, AttStatus, MsgLang, Project, RateHistory, Role, TemplateKey, Worker } from './types';
import { DEFAULT_APP_OWNER, pkDateOf, today, uid } from './types';


/* ---------- App Owner account (naam + Gmail, role Owner) ---------- */
/** Owner hamesha maujood: purana data/backup ho to default lag jata hai, hisaab mehfooz. */
export function appOwnerOf(state: Pick<AppState, 'appOwner'>): AppOwner {
  const o = state.appOwner;
  return {
    name: (o?.name ?? '').trim() || DEFAULT_APP_OWNER.name,
    email: (o?.email ?? '').trim().toLowerCase() || DEFAULT_APP_OWNER.email,
  };
}
export const isValidEmail = (e: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e.trim());
/** Audit mein pehchan: Owner apni Gmail ke saath, baqi role ke naam se. */
export function actorLabel(state: Pick<AppState, 'appOwner'>, role: Role): string {
  return role === 'owner' ? `Owner (${appOwnerOf(state).email})` : role === 'munshi' ? 'Munshi' : 'Viewer';
}
/** Owner email/naam sirf Owner khud, woh bhi Owner PIN confirm karke badal sakta hai.
 *  PIN set hi na ho to pehle PIN set karna hoga (baghair PIN change nahi). */
export function canChangeAppOwner(role: Role, pinConfirmed: boolean): boolean {
  return role === 'owner' && pinConfirmed;
}
export function applyAppOwnerChange(
  state: AppState, role: Role, pinConfirmed: boolean, name: string, email: string,
): { ok: boolean; error?: 'role' | 'pin' | 'email' | 'name' } {
  if (role !== 'owner') return { ok: false, error: 'role' };
  if (!pinConfirmed) return { ok: false, error: 'pin' };
  if (!name.trim()) return { ok: false, error: 'name' };
  if (!isValidEmail(email)) return { ok: false, error: 'email' };
  state.appOwner = { name: name.trim(), email: email.trim().toLowerCase() };
  return { ok: true };
}
/** Signature ka naam: business naam ho to woh, warna Owner ka naam. */
export const signatureName = (state: AppState) => state.profile.businessName.trim() || appOwnerOf(state).name;
/** Print/slip ke neeche wali line: Owner naam + Gmail. */
export const ownerSignatureLine = (state: AppState) => {
  const o = appOwnerOf(state); return `${o.name} · ${o.email}`;
};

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

/** OT hourly rate: daily rate ÷ 8 × multiplier (world norm 1.5×; explicit hour rate always wins). */
export const otHourRate = (rate: number, multiplier = 1) => roundRs((rate / 8) * multiplier);

/** Attendance amount. Full=rate, Half=rate/2, Absent=0, Fraction=rate*f, Overtime=rate + hours*hourRate,
 *  Leave/Holiday/WeeklyOff = rate only if that day is paid (setting, default unpaid), Double = 2×rate. */
export function attendanceAmount(status: AttStatus, rate: number, opts: { fraction?: number; overtimeHours?: number; overtimeHourRate?: number; otMultiplier?: number; leavePaid?: boolean; holidayPaid?: boolean; weeklyOffPaid?: boolean } = {}): number {
  switch (status) {
    case 'full': return roundRs(rate);
    case 'half': return roundRs(rate / 2);
    case 'absent': return 0;
    case 'fraction': return roundRs(rate * (opts.fraction ?? 0));
    case 'overtime': {
      const hr = opts.overtimeHourRate ?? otHourRate(rate, opts.otMultiplier ?? 1);
      return roundRs(rate + (opts.overtimeHours ?? 0) * hr);
    }
    case 'leave': return opts.leavePaid ? roundRs(rate) : 0;
    case 'holiday': return opts.holidayPaid ? roundRs(rate) : 0;
    case 'weeklyoff': return opts.weeklyOffPaid ? roundRs(rate) : 0;
    case 'double': return roundRs(rate * 2);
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

/**
 * Duplicate member pehchan (v1.7.8, user report: wohi log dobara add ho
 * gaye, 4 ke bajaye 8 show ho rahe thay): pehchan = NAME + MOBILE NUMBER.
 * Naam ki chhoti ghaltiyan (extra spaces, capital/small) aur mobile ke
 * format (0300-1234567 / +92 300 1234567 / 923001234567) ek hi pehchan
 * bante hain. Mobile khali ho to pehchan pakki nahi — duplicate nahi
 * mana jata (ek naam ke do bande ho sakte hain).
 */
export const normalizePersonName = (name: string) =>
  name.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
export function normalizePhone(phone: string): string {
  let d = (phone ?? '').replace(/\D/g, '');
  if (d.startsWith('0092')) d = d.slice(4);
  else if (d.startsWith('92') && d.length === 12) d = d.slice(2);
  if (d.length === 10 && d.startsWith('3')) d = '0' + d;
  return d;
}
export const duplicateKey = (name: string, phone: string) => {
  const ph = normalizePhone(phone);
  return ph ? normalizePersonName(name) + '|' + ph : '';
};
/** Poori app mein wohi name + mobile wala active member pehle se hai? */
export function findDuplicateWorker(state: AppState, name: string, phone: string, excludeId?: string) {
  const key = duplicateKey(name, phone);
  if (!key) return undefined;
  return state.workers.find(w => !w.archived && w.id !== excludeId && duplicateKey(w.name, w.phone) === key);
}
/** Active members ke duplicate group (ek hi name+mobile, 2 ya zyada record). */
export function duplicateWorkerGroups(state: AppState) {
  const byKey = new Map<string, Worker[]>();
  for (const w of state.workers) {
    if (w.archived || w.duplicateOk) continue;
    const key = duplicateKey(w.name, w.phone);
    if (!key) continue;
    // Ek hi banda do sites mein ho sakta hai (v1.8.3) — duplicate sirf
    // EK HI site ke andar hai, doosri site wala record us ka apna khata hai.
    const siteKey = w.projectId + '|' + key;
    byKey.set(siteKey, [...(byKey.get(siteKey) ?? []), w]);
  }
  const groups = [...byKey.values()].filter(g => g.length > 1);
  // Mobile khali ho to bhi (v1.8.1, user video: Muhammad Azam do dafa,
  // bilkul wohi numbers): ek hi site mein ek hi naam + wohi kaam
  // (mistri/mazdoor) + wohi rate, aur mobile ya to khali ya wohi —
  // yeh duplicate hai. Ek naam ke do asal bande user confirm karke
  // alag rakh sakta hai (duplicateOk), phir merge nahi hoga.
  const inGroup = new Set(groups.flatMap(g => g.map(w => w.id)));
  const bySiteName = new Map<string, Worker[]>();
  for (const w of state.workers) {
    if (w.archived || w.duplicateOk || inGroup.has(w.id)) continue;
    const key = [w.projectId, normalizePersonName(w.name), w.type, w.kind, w.dailyRate].join('|');
    bySiteName.set(key, [...(bySiteName.get(key) ?? []), w]);
  }
  for (const g of bySiteName.values()) {
    if (g.length < 2) continue;
    const phones = new Set(g.map(w => normalizePhone(w.phone)).filter(Boolean));
    if (phones.size > 1) continue; // alag mobile = alag bande
    groups.push(g);
  }
  return groups;
}
/** Add karte waqt duplicate warning: name+mobile, ya mobile khali ho
 *  to ek hi site mein ek hi naam+kaam+rate wala maujooda banda. */
export function findLikelyDuplicate(state: AppState, args: { name: string; phone: string; projectId: string; type: string; rate: number }) {
  // Sirf ISI site ka duplicate roka jata hai — doosri site mein wohi
  // banda hona duplicate nahi, woh is site mein bhi add ho sakta hai.
  const key = duplicateKey(args.name, args.phone);
  const byPhone = key ? state.workers.find(w => !w.archived && w.projectId === args.projectId && duplicateKey(w.name, w.phone) === key) : undefined;
  if (byPhone) return byPhone;
  return state.workers.find(w => !w.archived && !w.duplicateOk
    && w.projectId === args.projectId
    && normalizePersonName(w.name) === normalizePersonName(args.name)
    && w.type === args.type && w.dailyRate === args.rate
    && (!normalizePhone(w.phone) || !normalizePhone(args.phone)
      || normalizePhone(w.phone) === normalizePhone(args.phone)));
}
/** Sync/merge se ek hi record do dafa aa jaye (wohii id) to ek rakho. */
export function dedupeById(state: AppState): number {
  let removed = 0;
  for (const key of ['owners','projects','workers','rateHistory','attendance','ownerPayments','workerPayments','expenses','variations','installments','naapEntries','stockEntries','sharedExpenses','approvalRequests'] as const) {
    const list = (state as unknown as Record<string, { id: string }[]>)[key];
    if (!Array.isArray(list)) continue;
    const seen = new Set<string>();
    const kept = list.filter(r => {
      if (!r.id || seen.has(r.id)) { removed++; return false; }
      seen.add(r.id); return true;
    });
    (state as unknown as Record<string, unknown>)[key] = kept;
  }
  return removed;
}
/** Bilkul wohi record do dafa (wohii site/banda, tareekh, raqam, note) —
 *  double-tap Save ya sync par dono device se add ho jane se banta hai
 *  (malik received 30,000 se 60,000 wala shak). Doosra void ho jata
 *  hai, Hatayi gayi se restore mumkin, delete kabhi nahi. Har qism:
 *  malik payment, worker payment, mushtarka, kharcha, variation,
 *  naap, stock, installment. Dobara chalane par 0 (idempotent). */
export function voidExactDuplicateRecords(state: AppState): number {
  let n = 0;
  const sweep = <T extends { voided?: boolean }>(list: T[] | undefined, keyOf: (r: T) => string) => {
    const seen = new Set<string>();
    for (const r of list ?? []) {
      if (r.voided) continue;
      const key = keyOf(r);
      if (seen.has(key)) { r.voided = true; n++; } else seen.add(key);
    }
  };
  sweep(state.ownerPayments, p => [p.projectId, p.ownerId, p.date, p.amount, p.method, (p.note ?? '').trim()].join('|'));
  sweep(state.workerPayments, p => [p.projectId, p.workerId, p.date, p.amount, p.type, (p.note ?? '').trim()].join('|'));
  sweep(state.sharedExpenses, p => [p.projectId, p.date, normalizePersonName(p.item), p.amount, (p.note ?? '').trim()].join('|'));
  sweep(state.expenses, p => [p.projectId, p.date, p.category, p.amount, p.supplierId ?? '', (p.note ?? '').trim()].join('|'));
  sweep(state.variations, p => [p.projectId, p.date, normalizePersonName(p.description), p.amount].join('|'));
  sweep(state.naapEntries, p => [p.projectId, p.workerId, p.date, normalizePersonName(p.description), p.qty, p.unit, p.unitRate].join('|'));
  sweep(state.stockEntries, p => [p.projectId, p.date, normalizePersonName(p.item), p.qty, p.unit, p.unitRate, p.direction].join('|'));
  sweep(state.installments, p => [p.projectId, normalizePersonName(p.label), p.amount, p.dueDate].join('|'));
  return n;
}
/** Purana naam (tests/imports) — ab sab record qismon par lagta hai. */
export const voidExactDuplicatePayments = voidExactDuplicateRecords;

/** Duplicate malik (wohii naam + mobile, ya mobile khali ho to wohii naam)
 *  merge: site/payment asal malik par, duplicate archive (delete nahi).
 *  Alag mobile wale ek-naam malik alag rehte hain. */
export function mergeDuplicateOwners(state: AppState): number {
  let n = 0; const byKey = new Map<string, string>();
  for (const o of state.owners) {
    if (o.archived) continue;
    const key = normalizePersonName(o.name) + '|' + normalizePhone(o.phone);
    const keepId = byKey.get(key);
    if (!keepId) { byKey.set(key, o.id); continue; }
    for (const pr of state.projects) if (pr.ownerId === o.id) pr.ownerId = keepId;
    for (const pay of state.ownerPayments) if (pay.ownerId === o.id) pay.ownerId = keepId;
    o.archived = true; o.archivedAt = new Date().toISOString(); n++;
  }
  return n;
}
/** Duplicate site (wohii naam + wohii malik) merge: saare record asal
 *  site par, duplicate site archive — list mein ek hi site dikhegi,
 *  hisaab ek rupiya nahi badalta, kuch delete nahi hota. */
export function mergeDuplicateSites(state: AppState): number {
  let n = 0; const byKey = new Map<string, string>();
  for (const pr of state.projects) {
    if (pr.archived) continue;
    const key = normalizePersonName(pr.name) + '|' + pr.ownerId;
    const keepId = byKey.get(key);
    if (!keepId) { byKey.set(key, pr.id); continue; }
    const lists = [state.workers, state.attendance, state.ownerPayments, state.workerPayments,
      state.expenses, state.variations, state.installments, state.naapEntries ?? [],
      state.stockEntries ?? [], state.sharedExpenses ?? [], state.sitePhotos, state.payRuns,
      state.approvalRequests ?? []] as { projectId: string }[][];
    for (const list of lists) for (const r of list) if (r.projectId === pr.id) r.projectId = keepId;
    pr.archived = true; n++;
  }
  return n;
}
export const activeProjects = (state: AppState) => state.projects.filter(p => !p.archived);
/**
 * Duplicate record ko asal member mein merge karo — kuch hard-delete nahi:
 * haazri/paisay/naap/rate-history asal bande ke khate mein aa jate hain,
 * duplicate banda archive ho jata hai (Hatayi gayi se restore mumkin).
 * Ek hi din ki do haazri (dono par lagi hui) mein asal wali rehti hai,
 * duplicate wali void ho jati hai — warna ek din ki dihaadi do dafa
 * ginni jati. Baqi hisaab (alag din ki haazri, saari payments) ek
 * rupiya nahi badalta, sirf ek khate mein jama ho jata hai.
 */
export function mergeDuplicateWorker(state: AppState, keepId: string, dupId: string) {
  const keep = state.workers.find(w => w.id === keepId);
  const dup = state.workers.find(w => w.id === dupId);
  const res = { attendanceMoved: 0, attendanceVoided: 0, paymentsMoved: 0, naapMoved: 0 };
  if (!keep || !dup || keepId === dupId || dup.archived) return res;
  for (const a of state.attendance.filter(x => x.workerId === dupId)) {
    const sameDay = state.attendance.find(x => x.workerId === keepId && x.date === a.date && !x.voided);
    if (sameDay && !a.voided) { a.voided = true; a.workerId = keepId; a.projectId = keep.projectId; res.attendanceVoided++; }
    else { a.workerId = keepId; a.projectId = keep.projectId; res.attendanceMoved++; }
  }
  for (const pay of state.workerPayments.filter(x => x.workerId === dupId)) {
    pay.workerId = keepId; pay.projectId = keep.projectId; res.paymentsMoved++;
  }
  for (const n of (state.naapEntries ?? []).filter(x => x.workerId === dupId)) {
    n.workerId = keepId; n.projectId = keep.projectId; res.naapMoved++;
  }
  for (const r of state.rateHistory.filter(x => x.workerId === dupId)) r.workerId = keepId;
  for (const st of state.settlements.filter(x => x.workerId === dupId)) st.workerId = keepId;
  for (const e of state.expenses) if (e.supplierId === dupId) e.supplierId = keepId;
  dup.archived = true; dup.archivedAt = new Date().toISOString();
  return res;
}
/**
 * Pehle se bane hue saare duplicates ek saath merge (load/restore par):
 * har group ka pehla record asal, baqi usi mein merge + archive.
 * Kitne duplicate merge hue, woh gin kar deta hai. Dobara chalane par 0.
 */
export function mergeAllDuplicateWorkers(state: AppState): number {
  let merged = 0;
  for (const group of duplicateWorkerGroups(state)) {
    const [keep, ...dups] = group;
    for (const dup of dups) { mergeDuplicateWorker(state, keep.id, dup.id); merged++; }
  }
  return merged;
}

/** Ek hi banda, kai sites (v1.8.3, user order): pehli site wala worker
 *  doosri site mein bhi add ho sakay, lekin har site ka data (haazri,
 *  dihaadiyan, kamai, diya, baqaya, rate, payments) usi site mein rahe,
 *  aapas mein bilkul mix na ho. Tareeqa: har site mein us ka alag
 *  record/khata, sab par ek hi personId — pehchan ek, khate alag. */
export const personIdOf = (w: Worker) => w.personId || w.id;
/** Purane data ko personId do; naam+mobile ek ho aur sites alag hon to
 *  woh ek hi banda hai — personId ek kar do. Hisaab ek rupiya nahi badalta. */
export function ensurePersonLinks(state: AppState): void {
  for (const w of state.workers) if (!w.personId) w.personId = w.id;
  const byKey = new Map<string, Worker>();
  for (const w of state.workers) {
    if (w.archived || w.duplicateOk) continue;
    const key = duplicateKey(w.name, w.phone);
    if (!key) continue;
    const first = byKey.get(key);
    if (!first) { byKey.set(key, w); continue; }
    if (first.projectId !== w.projectId && personIdOf(first) !== personIdOf(w)) {
      const pid = personIdOf(first);
      for (const x of state.workers) if (personIdOf(x) === personIdOf(w)) x.personId = pid;
    }
  }
}
/** Is site mein add karne ke liye doosri sites ke maujooda worker
 *  (jo banda pehle se is site mein hai woh nahi, malik-record nahi). */
export function existingWorkersForSite(state: AppState, projectId: string): Worker[] {
  const here = new Set(activeWorkers(state).filter(w => w.projectId === projectId).map(personIdOf));
  const seen = new Set<string>(); const out: Worker[] = [];
  for (const w of activeWorkers(state)) {
    if (w.projectId === projectId || here.has(personIdOf(w)) || seen.has(personIdOf(w))) continue;
    if (isMalikWorker(state, w)) continue;
    seen.add(personIdOf(w)); out.push(w);
  }
  return out;
}
/** Maujooda bande ko ek aur site mein add karo — naya khata, apna rate,
 *  pehchan wohi. Pehle se is site mein ho to kuch nahi hota (undefined). */
export function addWorkerToSite(state: AppState, sourceId: string, projectId: string,
  opts?: { rate?: number; type?: Worker['type']; kind?: Worker['kind']; contractTotal?: number; contractDesc?: string; newId?: string }): Worker | undefined {
  const src = state.workers.find(w => w.id === sourceId && !w.archived);
  if (!src || src.projectId === projectId) return undefined;
  const pid = personIdOf(src);
  if (activeWorkers(state).some(w => w.projectId === projectId && personIdOf(w) === pid)) return undefined;
  const type = opts?.type ?? src.type;
  const kind = type === 'supplier' ? 'daily' : (opts?.kind ?? src.kind);
  const rate = opts?.rate ?? src.dailyRate;
  const w: Worker = {
    id: opts?.newId ?? uid(), personId: pid, name: src.name, phone: src.phone,
    type, projectId, kind, dailyRate: rate,
    contractTotal: kind === 'contract' ? (opts?.contractTotal ?? src.contractTotal) : undefined,
    contractDesc: kind === 'contract' ? (opts?.contractDesc ?? src.contractDesc) : undefined,
    cnic: src.cnic, lang: src.lang,
  };
  state.workers.push(w);
  if (kind === 'daily' && type !== 'supplier')
    state.rateHistory.push({ id: uid(), workerId: w.id, rate, effectiveFrom: today() });
  return w;
}
/** Yeh banda kin aur sites mein bhi hai (naam ki list, khuli site ke ilawa). */
export function otherSiteNames(state: AppState, w: Worker): string[] {
  const pid = personIdOf(w);
  return activeWorkers(state)
    .filter(x => personIdOf(x) === pid && x.projectId !== w.projectId)
    .map(x => state.projects.find(p => p.id === x.projectId)?.name ?? '')
    .filter(Boolean);
}

/** Soft-removed people (Banda Hatayein) are hidden from active lists; history/balances stay. */
export const activeWorkers = (state: AppState) => state.workers.filter(w => !w.archived);
export const activeOwners = (state: AppState) => state.owners.filter(o => !o.archived);

/**
 * Malik kabhi worker nahi (v1.7.9, user screenshot): site ke malik ka
 * naam agar galti se worker record mein bhi aa gaya ho (masalan site
 * banate waqt malik auto-create hua aur phir wohi naam member mein bhi
 * add ho gaya) to woh record worker count, haazri list aur
 * Mazdoor+Mistri totals/dihaadiyon mein KABHI count nahi hoga — malik
 * sirf malik hai. Pehchan: usi site ke malik se naam mile aur mobile
 * ya to mile ya kisi ek taraf khali ho. Agar worker ka mobile malik se
 * ALAG hai to woh alag banda hai (ek naam ke do log), count hoga.
 * Record delete/archive nahi hota — khata mehfooz rehta hai, sirf
 * worker wali ginati se bahar rehta hai.
 */
export function isMalikWorker(state: AppState, w: Worker): boolean {
  const project = state.projects.find(p => p.id === w.projectId);
  if (!project) return false;
  const owner = state.owners.find(o => o.id === project.ownerId);
  if (!owner) return false;
  if (normalizePersonName(owner.name) !== normalizePersonName(w.name)) return false;
  const op = normalizePhone(owner.phone), wp = normalizePhone(w.phone);
  return !op || !wp || op === wp;
}
/** Is site ke asal worker (supplier shamil, malik-record shamil NAHI). */
export const siteWorkers = (state: AppState, projectId: string) =>
  activeWorkers(state).filter(w => w.projectId === projectId && !isMalikWorker(state, w));

/* ===== Haazir / Gair Haazir alag (v1.8.8, user order) =====
 * "jis din ki hazri lagi hy bas us mein woh hi ay, ek alg gair hazer
 * ki attadace ho ur us mein yah zaro ho ky kis wja sy aj chuti ki hy"
 * Haazir = full/half/overtime/fraction/double. Gair haazir = absent/
 * leave/holiday/weeklyoff. Nayi absent/leave par chuti ki wajah LAZMI;
 * purani absent baghair wajah ke waisi hi rehti hai (hisaab nahi badalta). */
export const isPresentStatus = (st: AttStatus) => ['full','half','overtime','fraction','double'].includes(st);
export const isGairHaazirStatus = (st: AttStatus) => ['absent','leave','holiday','weeklyoff'].includes(st);
export const needsAbsentReason = (st: AttStatus) => st === 'absent' || st === 'leave';
/** Us din ki teen alag lists — sirf is site ke daily bande, malik kabhi nahi. */
export function dayAttendanceGroups(state: AppState, date: string, projectId: string) {
  const workers = siteWorkers(state, projectId).filter(w => w.kind === 'daily' && w.type !== 'supplier');
  const present: { worker: Worker; rec: Attendance }[] = [];
  const absent: { worker: Worker; rec: Attendance }[] = [];
  const unmarked: Worker[] = [];
  for (const w of workers) {
    const rec = state.attendance.find(a => a.workerId === w.id && a.date === date && !a.voided);
    if (!rec) unmarked.push(w);
    else if (isPresentStatus(rec.status)) present.push({ worker: w, rec });
    else absent.push({ worker: w, rec });
  }
  return { present, absent, unmarked };
}
/** Naya member add karte waqt: yeh naam is site ke malik ka hai? */
export function malikNameMatch(state: AppState, projectId: string, name: string, phone: string) {
  const project = state.projects.find(p => p.id === projectId);
  const owner = project ? state.owners.find(o => o.id === project.ownerId) : undefined;
  if (!owner || normalizePersonName(owner.name) !== normalizePersonName(name)) return undefined;
  const op = normalizePhone(owner.phone), wp = normalizePhone(phone);
  return (!op || !wp || op === wp) ? owner : undefined;
}

/**
 * Dihaadi (day-wage) count of ONE attendance record: Full/Overtime = 1,
 * Half = ½, Fraction = that fraction, Double shift = 2.
 * Absent = 0; Leave/Holiday/Weekly-off count only when that day is PAID
 * (setting), otherwise 0. Voided records never reach here (excluded by caller).
 */
export function dihaadiOf(a: Attendance, rules?: { leavePaid?: boolean; holidayPaid?: boolean; weeklyOffPaid?: boolean }): number {
  switch (a.status) {
    case 'full': case 'overtime': return 1;
    case 'half': return 0.5;
    case 'fraction': return a.fraction ?? 0;
    case 'double': return 2;
    case 'leave': return rules?.leavePaid ? 1 : 0;
    case 'holiday': return rules?.holidayPaid ? 1 : 0;
    case 'weeklyoff': return rules?.weeklyOffPaid ? 1 : 0;
    case 'absent': return 0;
  }
}

/** Dihaadi count for display: 12 → "12", 2.5 → "2½", 0.25 → "¼", 1/3 → "⅓". */
export function fmtDihaadi(n: number): string {
  const whole = Math.floor(n + 1e-9);
  const frac = n - whole;
  const glyph = Math.abs(frac - 0.5) < 0.01 ? '½'
    : Math.abs(frac - 0.25) < 0.01 ? '¼'
    : Math.abs(frac - 1 / 3) < 0.01 ? '⅓'
    : Math.abs(frac - 0.75) < 0.01 ? '¾' : '';
  if (glyph) return (whole ? String(whole) : '') + glyph;
  if (frac < 0.01) return String(whole);
  return (Math.round(n * 100) / 100).toString();
}

/**
 * Site par kaam ke kul din (v1.7.9, user confirm: "site par jitne din
 * kaam hua woh total ho") — sab members ki dihaadiyon ka JOD nahi.
 * Har tareekh ek dafa: us din jis member ki sab se zyada haazri lagi
 * (full=1, half=½), wohi us din ka hisaab, zyada se zyada 1. Yani
 * 5 bande ek din aayein to 1 din; sirf aadha din kaam ho to ½ din.
 * Malik/duplicate/doosri site/void/absent shamil nahi.
 */
export function siteWorkingDays(state: AppState, projectId: string): number {
  const ids = new Set(siteWorkers(state, projectId)
    .filter(w => w.kind === 'daily' && w.type !== 'supplier').map(w => w.id));
  const byDate = new Map<string, number>();
  for (const a of state.attendance) {
    if (a.projectId !== projectId || a.voided || !ids.has(a.workerId)) continue;
    const d = Math.min(1, dihaadiOf(a, state.settings.payRules));
    if (d > 0) byDate.set(a.date, Math.max(byDate.get(a.date) ?? 0, d));
  }
  return sum([...byDate.values()]);
}

export interface LaborTotal { dihaadi: number; earned: number; paid: number; baqaya: number; otHours: number; count: number }
/**
 * Dashboard/Report totals: ALL active daily-wage mistri + mazdoor/helper.
 * Kul dihaadiyan, dihaadiyon ki kul raqam (earned), jitna ja chuka (paid),
 * baqaya — with mistri and mazdoor broken out separately.
 * Removed (archived) people, suppliers, contract workers and voided
 * attendance/payments are NEVER included.
 */
export function laborTotals(state: AppState, projectId?: string): { all: LaborTotal; mistri: LaborTotal; mazdoor: LaborTotal; workingDays: number } {
  const mk = (): LaborTotal => ({ dihaadi: 0, earned: 0, paid: 0, baqaya: 0, otHours: 0, count: 0 });
  const mistri = mk(); const mazdoor = mk();
  for (const w of activeWorkers(state)) {
    if (projectId && w.projectId !== projectId) continue; // sirf is makan ke member
    if (w.kind !== 'daily' || w.type === 'supplier') continue;
    if (isMalikWorker(state, w)) continue; // malik kabhi worker/dihaadi mein count nahi
    const led = workerLedger(state, w.id, projectId);
    const t = w.type === 'mistri' ? mistri : mazdoor;
    t.dihaadi += led.dihaadi; t.earned += led.earned; t.paid += led.paid;
    t.baqaya += led.balance; t.otHours += led.overtimeHours; t.count += 1;
  }
  const all: LaborTotal = {
    dihaadi: mistri.dihaadi + mazdoor.dihaadi, earned: mistri.earned + mazdoor.earned,
    paid: mistri.paid + mazdoor.paid, baqaya: mistri.baqaya + mazdoor.baqaya,
    otHours: mistri.otHours + mazdoor.otHours, count: mistri.count + mazdoor.count,
  };
  return { all, mistri, mazdoor, workingDays: projectId ? siteWorkingDays(state, projectId) : 0 };
}

/** Advance already recovered through approved pay runs (oldest-first recovery). */
export function advanceRecoveredTotal(state: AppState, workerId: string): number {
  return sum((state.payRuns ?? []).filter(r => r.status === 'approved').flatMap(r => r.lines)
    .filter(l => l.workerId === workerId).map(l => l.advanceRecovered));
}

/** Worker ledger, calculated from records only. Void payments excluded. */
export function workerLedger(state: AppState, workerId: string, projectId?: string) {
  const w = state.workers.find(x => x.id === workerId);
  // Site scope diya ho to sirf usi site ke record — doosri site ka
  // hisaab is site ke totals mein kabhi mix nahi hota.
  const inSite = (pid: string) => !projectId || pid === projectId;
  const atts = state.attendance.filter(a => a.workerId === workerId && !a.voided && inSite(a.projectId));
  const pays = state.workerPayments.filter(p => p.workerId === workerId && !p.voided && inSite(p.projectId));
  const fullDays = atts.filter(a => a.status === 'full' || a.status === 'overtime').length;
  const halfDays = atts.filter(a => a.status === 'half').length;
  const absentDays = atts.filter(a => a.status === 'absent').length;
  const leaveDays = atts.filter(a => a.status === 'leave').length;
  const holidayDays = atts.filter(a => a.status === 'holiday').length;
  const weeklyOffDays = atts.filter(a => a.status === 'weeklyoff').length;
  const doubleDays = atts.filter(a => a.status === 'double').length;
  const naapEarned = sum((state.naapEntries ?? []).filter(n => n.workerId === workerId && !n.voided && inSite(n.projectId)).map(n => n.amount));
  const dihaadi = sum(atts.map(a => dihaadiOf(a, state.settings.payRules)));
  const overtimeHours = sum(atts.filter(a => a.status === 'overtime').map(a => a.overtimeHours ?? 0));
  let earned: number;
  if (w?.kind === 'contract') earned = w.contractTotal ?? 0;
  else if (w?.type === 'supplier') earned = sum(state.expenses.filter(e => e.supplierId === workerId && !e.voided && inSite(e.projectId)).map(e => e.amount));
  else earned = sum(atts.map(a => a.amount)) + naapEarned;
  const paid = sum(pays.map(p => p.amount));
  const advance = sum(pays.filter(p => p.type === 'advance').map(p => p.amount));
  const advanceRecovered = advanceRecoveredTotal(state, workerId);
  const advanceOpen = Math.max(0, advance - advanceRecovered); // still to recover
  const balance = earned - paid; // negative = advance given
  return { earned, paid, advance, advanceRecovered, advanceOpen, balance, fullDays, halfDays, absentDays, leaveDays, holidayDays, weeklyOffDays, doubleDays, naapEarned, dihaadi, overtimeHours, attendanceCount: atts.length };
}

export type LedgerRowKind = 'attendance' | 'payment' | 'expense' | 'ownerPayment' | 'naap';
export interface LedgerRow {
  id: string; kind: LedgerRowKind; date: string;
  /** Status key (attendance) or payment type / method / expense category. */
  label: string; detail: string; rate: number | null;
  /** Raw amount of this row (shown struck-through when voided). */
  amount: number; earned: number; paid: number; balance: number; voided: boolean;
  /** Badli banda who actually went that day (mazdoor/helper only); money stays in this khata. */
  substituteName?: string;
  /** Gair haazir/chuti ki wajah (sirf is bande ke apne khate mein). */
  absentReason?: string;
}
export interface LedgerTable {
  rows: LedgerRow[]; earned: number; paid: number; balance: number; dihaadi: number;
  fullDays: number; halfDays: number; absentDays: number; overtimeHours: number;
  leaveDays: number; holidayDays: number; weeklyOffDays: number; doubleDays: number; naapEarned: number;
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
    return { rows, earned: balance, paid: 0, balance, dihaadi: 0, fullDays: 0, halfDays: 0, absentDays: 0, overtimeHours: 0, leaveDays: 0, holidayDays: 0, weeklyOffDays: 0, doubleDays: 0, naapEarned: 0 };
  }
  const w = state.workers.find(x => x.id === personId);
  if (!w) return { rows: [], earned: 0, paid: 0, balance: 0, dihaadi: 0, fullDays: 0, halfDays: 0, absentDays: 0, overtimeHours: 0, leaveDays: 0, holidayDays: 0, weeklyOffDays: 0, doubleDays: 0, naapEarned: 0 };
  const led = workerLedger(state, w.id);
  const overtimeHours = sum(state.attendance.filter(a => a.workerId === w.id && !a.voided && a.status === 'overtime').map(a => a.overtimeHours ?? 0));
  type Ev = { date: string; order: number; row: Omit<LedgerRow, 'balance'> };
  const events: Ev[] = [];
  for (const a of state.attendance.filter(a => a.workerId === w.id).sort((x, y) => x.date.localeCompare(y.date))) {
    const detail = a.status === 'overtime' ? `+${a.overtimeHours ?? 0}h`
      : a.status === 'fraction' && a.fraction ? `×${a.fraction}` : (a.note ?? '');
    events.push({ date: a.date, order: 0, row: { id: a.id, kind: 'attendance', date: a.date, label: a.status, detail, rate: a.rateUsed, amount: a.amount, earned: a.voided ? 0 : a.amount, paid: 0, voided: !!a.voided, substituteName: a.substituteName, absentReason: a.absentReason } });
  }
  for (const e of state.expenses.filter(e => e.supplierId === w.id).sort((x, y) => x.date.localeCompare(y.date))) {
    events.push({ date: e.date, order: 1, row: { id: e.id, kind: 'expense', date: e.date, label: e.category, detail: e.note ?? '', rate: null, amount: e.amount, earned: e.voided ? 0 : e.amount, paid: 0, voided: e.voided } });
  }
  for (const n of (state.naapEntries ?? []).filter(n => n.workerId === w.id).sort((x, y) => x.date.localeCompare(y.date))) {
    events.push({ date: n.date, order: 1, row: { id: n.id, kind: 'naap', date: n.date, label: 'Naap', detail: `${n.description} — ${n.qty} ${n.unit} × ${fmtRs(n.unitRate)}`, rate: n.unitRate, amount: n.amount, earned: n.voided ? 0 : n.amount, paid: 0, voided: n.voided } });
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
  return { rows, earned: led.earned, paid: led.paid, balance: led.balance, dihaadi: led.dihaadi, fullDays: led.fullDays, halfDays: led.halfDays, absentDays: led.absentDays, overtimeHours, leaveDays: led.leaveDays, holidayDays: led.holidayDays, weeklyOffDays: led.weeklyOffDays, doubleDays: led.doubleDays, naapEarned: led.naapEarned };
}

/**
 * Pure attendance edit: change a wrongly-marked day (e.g. Full by mistake when
 * the worker only did half a day). The stored rateUsed is PRESERVED, so an old
 * date's amount is recalculated with that date's rate, never today's rate.
 * Editing also revives a voided record (voided=false).
 */
export function applyAttendanceEdit(rec: Attendance, edit: { status: AttStatus; fraction?: number; overtimeHours?: number; overtimeHourRate?: number; note?: string; substituteName?: string; absentReason?: string; otMultiplier?: number; leavePaid?: boolean; holidayPaid?: boolean; weeklyOffPaid?: boolean }): Attendance {
  const amount = attendanceAmount(edit.status, rec.rateUsed, {
    fraction: edit.fraction ?? rec.fraction,
    overtimeHours: edit.overtimeHours ?? rec.overtimeHours ?? 1,
    overtimeHourRate: edit.overtimeHourRate ?? rec.overtimeHourRate,
    otMultiplier: edit.otMultiplier,
    leavePaid: edit.leavePaid, holidayPaid: edit.holidayPaid, weeklyOffPaid: edit.weeklyOffPaid,
  });
  return {
    ...rec,
    status: edit.status,
    fraction: edit.status === 'fraction' ? (edit.fraction ?? rec.fraction) : undefined,
    overtimeHours: edit.status === 'overtime' ? (edit.overtimeHours ?? rec.overtimeHours ?? 1) : undefined,
    overtimeHourRate: edit.status === 'overtime' ? (edit.overtimeHourRate ?? rec.overtimeHourRate) : rec.overtimeHourRate,
    note: edit.note ?? rec.note,
    // Badli banda: only touched when the edit carries the field; '' clears it
    // (back to the person himself). Amount/balance never depend on it.
    substituteName: 'substituteName' in edit ? (edit.substituteName?.trim() || undefined) : rec.substituteName,
    absentReason: needsAbsentReason(edit.status)
      ? ('absentReason' in edit ? (edit.absentReason?.trim() || undefined) : rec.absentReason)
      : undefined,
    amount,
    voided: false,
  };
}

export interface RemovedItem {
  collection: 'attendance' | 'workerPayments' | 'ownerPayments' | 'expenses' | 'variations' | 'quotations' | 'naapEntries' | 'stockEntries' | 'sharedExpenses' | 'installments' | 'workers' | 'owners';
  id: string; date: string; person: string; label: string; detail: string; amount: number; voidedAt?: string;
}
/** Everything ever voided (removed) — attendance, payments, expenses, variations, quotations. Never hard-deleted. */
export function removedItems(state: AppState, projectId?: string): RemovedItem[] {
  const inSite = (pid?: string) => !projectId || pid === projectId;
  const nameOf = (workerId?: string, ownerId?: string) =>
    state.workers.find(w => w.id === workerId)?.name ?? state.owners.find(o => o.id === ownerId)?.name ?? '';
  const voidedAt = (person: string, date: string) =>
    state.audit.find(a => a.action.includes('void') && a.detail.includes(person) && a.detail.includes(date))?.at;
  const items: RemovedItem[] = [];
  for (const a of state.attendance.filter(x => x.voided && inSite(x.projectId))) {
    const person = nameOf(a.workerId);
    items.push({ collection: 'attendance', id: a.id, date: a.date, person, label: a.status, detail: [a.substituteName ? `Badli: ${a.substituteName}` : '', a.absentReason ? `Wajah: ${a.absentReason}` : '', a.note ?? ''].filter(Boolean).join(' · '), amount: a.amount, voidedAt: voidedAt(person, a.date) });
  }
  for (const p of state.workerPayments.filter(x => x.voided && inSite(x.projectId))) {
    const person = nameOf(p.workerId);
    items.push({ collection: 'workerPayments', id: p.id, date: p.date, person, label: p.type, detail: p.note ?? '', amount: p.amount, voidedAt: voidedAt(person, p.date) });
  }
  for (const p of state.ownerPayments.filter(x => x.voided && inSite(x.projectId))) {
    const person = nameOf(undefined, p.ownerId);
    items.push({ collection: 'ownerPayments', id: p.id, date: p.date, person, label: p.method, detail: p.note ?? '', amount: p.amount, voidedAt: voidedAt(person, p.date) });
  }
  for (const e of state.expenses.filter(x => x.voided && inSite(x.projectId))) {
    const person = nameOf(e.supplierId);
    items.push({ collection: 'expenses', id: e.id, date: e.date, person, label: e.category, detail: e.note ?? '', amount: e.amount, voidedAt: voidedAt(person, e.date) });
  }
  for (const v of state.variations.filter(x => x.voided && inSite(x.projectId))) {
    items.push({ collection: 'variations', id: v.id, date: v.date, person: '', label: v.description, detail: '', amount: v.amount, voidedAt: voidedAt('', v.date) });
  }
  for (const q of state.quotations.filter(x => x.voided && !projectId)) {
    items.push({ collection: 'quotations', id: q.id, date: q.date, person: q.clientName, label: q.siteName, detail: q.notes ?? '', amount: 0, voidedAt: voidedAt(q.clientName, q.date) });
  }
  for (const n of (state.naapEntries ?? []).filter(x => x.voided && inSite(x.projectId))) {
    const person = nameOf(n.workerId);
    items.push({ collection: 'naapEntries', id: n.id, date: n.date, person, label: 'Naap', detail: `${n.description} — ${n.qty} ${n.unit} × Rs ${n.unitRate}`, amount: n.amount, voidedAt: voidedAt(person, n.date) });
  }
  for (const e of (state.stockEntries ?? []).filter(x => x.voided && inSite(x.projectId))) {
    items.push({ collection: 'stockEntries', id: e.id, date: e.date, person: '', label: e.item, detail: `${e.direction === 'in' ? 'In' : 'Out'} ${e.qty} ${e.unit}`, amount: e.qty * e.unitRate, voidedAt: voidedAt(e.item, e.date) });
  }
  for (const e of (state.sharedExpenses ?? []).filter(x => x.voided && inSite(x.projectId))) {
    items.push({ collection: 'sharedExpenses', id: e.id, date: e.date, person: '', label: e.item, detail: e.note ?? '', amount: e.amount, voidedAt: voidedAt(e.item, e.date) });
  }
  for (const i of state.installments.filter(x => x.voided && inSite(x.projectId))) {
    items.push({ collection: 'installments', id: i.id, date: i.dueDate, person: '', label: i.label, detail: '', amount: i.amount, voidedAt: voidedAt(i.label, i.dueDate) });
  }
  for (const w of state.workers.filter(x => x.archived && inSite(x.projectId))) {
    items.push({ collection: 'workers', id: w.id, date: w.archivedAt ? pkDateOf(w.archivedAt) : '', person: w.name, label: w.type, detail: '', amount: workerLedger(state, w.id).balance, voidedAt: w.archivedAt });
  }
  for (const o of state.owners.filter(x => x.archived && (!projectId || state.projects.some(pr => pr.id === projectId && pr.ownerId === x.id)))) {
    const remaining = sum(state.projects.filter(pr => pr.ownerId === o.id).map(pr => projectTotals(state, pr).remaining));
    items.push({ collection: 'owners', id: o.id, date: o.archivedAt ? pkDateOf(o.archivedAt) : '', person: o.name, label: 'owner', detail: '', amount: remaining, voidedAt: o.archivedAt });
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

/* ================= Backfill attendance (Pichli Haazri — ek click mein) =================
 * A person added late gets past attendance in ONE click, either copied from
 * another worker's pattern (same days/statuses) or a date range with one
 * status. Amounts always use THIS person's rate for each date (rate history
 * respected). Existing records are NEVER overwritten — they are skipped.
 * Settlement-locked / pay-run-locked dates are skipped with a count. */

export type BackfillMode = 'copy' | 'range';
export type BackfillDayAction = 'create' | 'existing' | 'locked' | 'skipped-sunday' | 'no-source' | 'no-reason';
export interface BackfillDay {
  date: string; status: AttStatus; fraction?: number; overtimeHours?: number; absentReason?: string;
  rate: number; amount: number; action: BackfillDayAction;
}
export interface BackfillPlan {
  workerId: string; mode: BackfillMode; from: string; to: string; sourceWorkerId?: string;
  days: BackfillDay[]; createCount: number; existingCount: number; lockedCount: number;
  skippedSundayCount: number; noSourceCount: number; noReasonCount: number; totalAmount: number; truncated: boolean;
}

/** Inclusive YYYY-MM-DD list (UTC, so timezone never shifts a day). Capped at 366 days. */
export function dateRange(from: string, to: string): { dates: string[]; truncated: boolean } {
  const parse = (s: string) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, (m || 1) - 1, d || 1); };
  if (!from || !to || from > to) return { dates: [], truncated: false };
  const dates: string[] = [];
  let cur = parse(from); const end = parse(to);
  while (cur <= end && dates.length < 366) {
    dates.push(new Date(cur).toISOString().slice(0, 10));
    cur += 86400000;
  }
  return { dates, truncated: cur <= end };
}

/** True when attendance for this worker+date is locked (closed settlement or approved pay run). */
export function isAttendanceLocked(state: AppState, workerId: string, date: string): boolean {
  return state.settlements.some(s => s.workerId === workerId && !s.unlocked && date >= s.from && date <= s.to)
    || isPayRunLocked(state, workerId, date);
}

export function planBackfill(state: AppState, opts: {
  workerId: string; from: string; to: string; mode: BackfillMode;
  status?: AttStatus; skipSundays?: boolean; sourceWorkerId?: string; absentReason?: string;
}): BackfillPlan {
  const w = state.workers.find(x => x.id === opts.workerId);
  const { dates, truncated } = dateRange(opts.from, opts.to);
  const pr = state.settings.payRules;
  const days: BackfillDay[] = dates.map(date => {
    const rate = w ? rateForDate(state.rateHistory, w.id, date, w.dailyRate) : 0;
    let status: AttStatus = opts.status ?? 'full';
    let fraction: number | undefined; let overtimeHours: number | undefined;
    let absentReason: string | undefined = opts.absentReason?.trim() || undefined;
    let action: BackfillDayAction = 'create';
    if (opts.mode === 'copy') {
      const src = state.attendance.find(a => a.workerId === opts.sourceWorkerId && a.date === date && !a.voided);
      if (!src) action = 'no-source';
      else { status = src.status; fraction = src.fraction; overtimeHours = src.overtimeHours; absentReason = src.absentReason ?? absentReason; }
    } else if (opts.skipSundays && weekdayOf(date) === 0) {
      action = 'skipped-sunday';
    }
    if (action === 'create') {
      // Any existing record (even voided/removed) is left untouched — never overwrite silently.
      if (state.attendance.some(a => a.workerId === opts.workerId && a.date === date)) action = 'existing';
      else if (isAttendanceLocked(state, opts.workerId, date)) action = 'locked';
      // Nayi gair haazir/chuti baghair wajah ke nahi lagegi (user order).
      else if (needsAbsentReason(status) && !absentReason) action = 'no-reason';
    }
    const amount = action === 'create' && w ? attendanceAmount(status, rate, {
      fraction, overtimeHours,
      overtimeHourRate: status === 'overtime' ? (w.overtimeHourRate ?? otHourRate(rate, pr.otMultiplier)) : undefined,
      otMultiplier: pr.otMultiplier, leavePaid: pr.leavePaid, holidayPaid: pr.holidayPaid, weeklyOffPaid: pr.weeklyOffPaid,
    }) : 0;
    return { date, status, fraction, overtimeHours, absentReason: needsAbsentReason(status) ? absentReason : undefined, rate, amount, action };
  });
  const count = (a: BackfillDayAction) => days.filter(d => d.action === a).length;
  return {
    workerId: opts.workerId, mode: opts.mode, from: opts.from, to: opts.to, sourceWorkerId: opts.sourceWorkerId,
    days, createCount: count('create'), existingCount: count('existing'), lockedCount: count('locked'),
    skippedSundayCount: count('skipped-sunday'), noSourceCount: count('no-source'), noReasonCount: count('no-reason'),
    totalAmount: sum(days.map(d => d.amount)), truncated,
  };
}

/** Apply a backfill plan: create every 'create' day as its own record. Returns created ids (for batch Undo). */
export function applyBackfillPlan(state: AppState, plan: BackfillPlan): string[] {
  const w = state.workers.find(x => x.id === plan.workerId);
  if (!w) return [];
  const ids: string[] = [];
  for (const d of plan.days) {
    if (d.action !== 'create') continue;
    // Re-check at apply time: a record may have appeared since the preview.
    if (state.attendance.some(a => a.workerId === w.id && a.date === d.date)) continue;
    if (isAttendanceLocked(state, w.id, d.date)) continue;
    const id = uid(); ids.push(id);
    state.attendance.push({
      id, workerId: w.id, projectId: w.projectId, date: d.date, status: d.status,
      fraction: d.fraction, overtimeHours: d.overtimeHours,
      overtimeHourRate: d.status === 'overtime' ? (w.overtimeHourRate ?? otHourRate(d.rate, state.settings.payRules.otMultiplier)) : undefined,
      rateUsed: d.rate, amount: d.amount, note: 'Backfill', absentReason: d.absentReason, voided: false,
    });
  }
  return ids;
}

/** Batch Undo for a backfill: void (never hard-delete) every record the batch created. */
export function voidAttendanceBatch(state: AppState, ids: string[]): number {
  let n = 0;
  for (const a of state.attendance) if (ids.includes(a.id) && !a.voided) { a.voided = true; n++; }
  return n;
}

/* ================= Sab ki Haazri — dashboard one-click batch =================
 * Dashboard button opens the list of ALL added daily workers (mistri +
 * mazdoor/helper; removed, contract, supplier, malik never listed). Every
 * member starts MARKED with Full; the user unmarks whoever should not be
 * marked and can set each member's own Full/Half/Absent in the same row.
 * One click saves every marked member. Unmarked members are NEVER touched.
 * Existing record that day: shown + prefilled, updated in place (rateUsed
 * of that date preserved, badli banda name preserved). Voided revives.
 * Any marked member on a settlement/pay-run locked date blocks the WHOLE
 * batch (nothing saved) with a clear message. Undo restores the exact
 * previous records (new ones voided, never hard-deleted). */

export type BatchAttStatus = 'full' | 'half' | 'absent';
export interface BatchAttRow { workerId: string; marked: boolean; status: AttStatus; absentReason?: string }
export interface BatchAttPlanRow {
  workerId: string; name: string; type: Worker['type']; marked: boolean; status: AttStatus;
  rate: number; amount: number; existingStatus?: AttStatus; existingVoided: boolean;
  substituteName?: string; locked: boolean;
  absentReason?: string; missingReason: boolean;
}
export interface BatchAttPlan {
  date: string; rows: BatchAttPlanRow[];
  markedCount: number; totalAmount: number; lockedNames: string[]; missingReasonNames: string[];
}

/** Everyone who can appear in the one-click list: active daily mistri + mazdoor/helper. */
export const batchAttendanceWorkers = (state: AppState, projectId?: string) =>
  activeWorkers(state).filter(w => w.kind === 'daily' && w.type !== 'supplier' && !isMalikWorker(state, w) && (!projectId || w.projectId === projectId));

/** Default rows for a date: everyone marked; status prefilled from that day's
 *  saved record (Full/Half/Absent as-is; overtime/leave/etc kept as-is so an
 *  untouched apply changes nothing), otherwise Full. */
export function defaultBatchRows(state: AppState, date: string, projectId?: string): BatchAttRow[] {
  return batchAttendanceWorkers(state, projectId).map(w => {
    const rec = state.attendance.find(a => a.workerId === w.id && a.date === date && !a.voided);
    return { workerId: w.id, marked: true, status: rec?.status ?? 'full', absentReason: rec?.absentReason };
  });
}

export function planBatchAttendance(state: AppState, date: string, rows: BatchAttRow[]): BatchAttPlan {
  const pr = state.settings.payRules;
  const planRows: BatchAttPlanRow[] = rows.flatMap(r => {
    const w = state.workers.find(x => x.id === r.workerId);
    if (!w || w.archived || w.kind !== 'daily' || w.type === 'supplier' || isMalikWorker(state, w)) return [];
    const existing = state.attendance.find(a => a.workerId === w.id && a.date === date);
    const rate = resolveAttendanceRate(existing, state.rateHistory, w, date);
    const amount = !r.marked ? 0
      : existing && !existing.voided && existing.status === r.status ? existing.amount
      : attendanceAmount(r.status, rate, {
          fraction: existing?.fraction, overtimeHours: existing?.overtimeHours ?? 1,
          overtimeHourRate: existing?.overtimeHourRate ?? w.overtimeHourRate ?? otHourRate(rate, pr.otMultiplier),
          otMultiplier: pr.otMultiplier, leavePaid: pr.leavePaid, holidayPaid: pr.holidayPaid, weeklyOffPaid: pr.weeklyOffPaid,
        });
    const absentReason = needsAbsentReason(r.status)
      ? (r.absentReason?.trim() || (existing && !existing.voided && existing.status === r.status ? existing.absentReason : undefined))
      : undefined;
    // Purani absent (usi status, baghair wajah) waisi hi — nayi absent par wajah lazmi.
    const missingReason = r.marked && needsAbsentReason(r.status) && !absentReason
      && !(existing && !existing.voided && existing.status === r.status);
    return [{
      workerId: w.id, name: w.name, type: w.type, marked: r.marked, status: r.status,
      absentReason, missingReason,
      rate, amount, existingStatus: existing && !existing.voided ? existing.status : undefined,
      existingVoided: !!existing?.voided, substituteName: existing?.substituteName,
      locked: r.marked && isAttendanceLocked(state, w.id, date),
    }];
  });
  return {
    date, rows: planRows,
    markedCount: planRows.filter(r => r.marked).length,
    totalAmount: sum(planRows.map(r => r.amount)),
    lockedNames: planRows.filter(r => r.locked).map(r => r.name),
    missingReasonNames: planRows.filter(r => r.missingReason).map(r => r.name),
  };
}

export interface BatchAttSnapshot { id: string; previous: Attendance | null }
export interface BatchAttResult {
  ok: boolean; lockedNames: string[]; missingReasonNames?: string[]; appliedCount: number; totalAmount: number;
  snapshot: BatchAttSnapshot[];
}

/** Apply the batch. Locked marked member → NOTHING is saved (ok=false). */
export function applyBatchAttendance(state: AppState, date: string, rows: BatchAttRow[]): BatchAttResult {
  const plan = planBatchAttendance(state, date, rows);
  if (plan.lockedNames.length) {
    return { ok: false, lockedNames: plan.lockedNames, appliedCount: 0, totalAmount: 0, snapshot: [] };
  }
  if (plan.missingReasonNames.length) {
    return { ok: false, lockedNames: [], missingReasonNames: plan.missingReasonNames, appliedCount: 0, totalAmount: 0, snapshot: [] };
  }
  const pr = state.settings.payRules;
  const snapshot: BatchAttSnapshot[] = [];
  for (const r of plan.rows) {
    if (!r.marked) continue; // unmarked: bilkul na chhuein
    const w = state.workers.find(x => x.id === r.workerId)!;
    const existing = state.attendance.find(a => a.workerId === w.id && a.date === date);
    snapshot.push({ id: existing?.id ?? '', previous: existing ? structuredClone(existing) : null });
    const rec: Attendance = {
      id: existing?.id ?? uid(), workerId: w.id, projectId: w.projectId, date, status: r.status,
      fraction: r.status === 'fraction' ? existing?.fraction : undefined,
      overtimeHours: r.status === 'overtime' ? (existing?.overtimeHours ?? 1) : undefined,
      overtimeHourRate: r.status === 'overtime'
        ? (existing?.overtimeHourRate ?? w.overtimeHourRate ?? otHourRate(r.rate, pr.otMultiplier))
        : existing?.overtimeHourRate,
      rateUsed: r.rate, amount: r.amount,
      note: existing?.note, substituteName: existing?.substituteName, absentReason: r.absentReason, // badli naam + chuti wajah mehfooz
      voided: false, // voided record revive ho jata hai
    };
    if (existing) Object.assign(existing, rec);
    else { state.attendance.push(rec); snapshot[snapshot.length - 1].id = rec.id; }
  }
  return { ok: true, lockedNames: [], appliedCount: snapshot.length, totalAmount: plan.totalAmount, snapshot };
}

/** Undo the whole batch: created records void (never hard-delete), updated
 *  records restored to their exact previous state. */
export function undoBatchAttendance(state: AppState, snapshot: BatchAttSnapshot[]): number {
  let n = 0;
  for (const s of snapshot) {
    const rec = state.attendance.find(a => a.id === s.id);
    if (!rec) continue;
    if (s.previous) Object.assign(rec, structuredClone(s.previous));
    else rec.voided = true;
    n++;
  }
  return n;
}


/** Is makan (site) ke member — sirf yahi log is site ki har list mein aayenge. */
export const siteMembers = (state: AppState, projectId: string) => siteWorkers(state, projectId);

/** Chuni hui site hamesha asal site ho — khali/ghalat id par pehli site.
 *  (v1.7.4 bug fix: siteId khali rehne se naya member baghair site ke
 *  save ho jata tha aur list mein nazar hi nahi aata tha.) */
export function resolveSiteId(state: AppState, siteId: string): string {
  const act = activeProjects(state);
  return act.some(p => p.id === siteId) ? siteId : (act[0]?.id ?? '');
}

/** Member ko doosri site (makan) mein bhejo: us ki haazri/paisay bhi
 *  saath jate hain taake har site ka hisaab alag rahe. Balance ek
 *  rupiya nahi badalta. Kitne record move hue, woh gin kar deta hai. */
export function moveWorkerToSite(state: AppState, workerId: string, projectId: string): number {
  const w = state.workers.find(x => x.id === workerId);
  if (!w || !state.projects.some(p => p.id === projectId) || w.projectId === projectId) return 0;
  w.projectId = projectId; let n = 1;
  for (const list of [state.attendance, state.workerPayments, state.naapEntries ?? []])
    for (const r of list) if (r.workerId === workerId && r.projectId !== projectId) { r.projectId = projectId; n++; }
  return n;
}

/** Ek makan ka poora khulasa: malik se mila/baqaya lena, members ka diya/baqaya, kharcha. */
export function siteSummary(state: AppState, project: Project) {
  const tot = projectTotals(state, project);
  const labor = laborTotals(state, project.id);
  const members = siteMembers(state, project.id);
  return {
    project, owner: state.owners.find(o => o.id === project.ownerId),
    contractTotal: tot.contractTotal, received: tot.received, remaining: tot.remaining,
    laborCost: tot.labor, material: tot.material, profit: tot.profit,
    memberCount: members.filter(w => w.type !== 'supplier').length,
    mistriCount: members.filter(w => w.type === 'mistri').length,
    mazdoorCount: members.filter(w => w.type === 'mazdoor' || w.type === 'helper').length,
    dihaadi: labor.all.dihaadi, wages: labor.all.earned, paidToMembers: labor.all.paid, baqayaMembers: labor.all.baqaya,
  };
}

/** Mushtarka kharcha: sirf is site ka, voided shamil nahi. Kisi khate mein nahi jata. */
export const sharedExpensesOf = (state: AppState, projectId: string) =>
  (state.sharedExpenses ?? []).filter(x => x.projectId === projectId)
    .slice().sort((a, b) => b.date.localeCompare(a.date));
export const sharedExpenseTotal = (state: AppState, projectId: string) =>
  sum(sharedExpensesOf(state, projectId).filter(x => !x.voided).map(x => x.amount));

/**
 * Site-wise migration (v1.7.0): purane data mein jis record ka projectId
 * khali/ghalat ho, usay us ke bande ki site se jod do (member ki apni site,
 * malik ki pehli site, warna pehli site). Raqam/hisaab ek rupiya nahi
 * badalta — sirf link theek hota hai. Kitne record jode, woh gin kar deta hai.
 */
export function ensureSiteLinks(state: AppState): number {
  if (!state.projects.length) return 0;
  const valid = new Set(state.projects.map(p => p.id));
  const first = state.projects[0].id;
  let fixed = 0;
  for (const w of state.workers) if (!valid.has(w.projectId)) { w.projectId = first; fixed++; }
  const workerSite = (id: string) => state.workers.find(w => w.id === id)?.projectId ?? first;
  // v1.7.9: banda jis site ka hai, us ki haazri/paisay/naap bhi usi
  // site ke — record par ghalat site likhi ho to totals mix ho jate
  // thay (ek site ki dihaadi doosri site mein ginni jati thi).
  for (const a of state.attendance) { const ws = workerSite(a.workerId); if (a.projectId !== ws) { a.projectId = ws; fixed++; } }
  for (const p of state.workerPayments) { const ws = workerSite(p.workerId); if (p.projectId !== ws) { p.projectId = ws; fixed++; } }
  for (const n of state.naapEntries ?? []) { const ws = workerSite(n.workerId); if (n.projectId !== ws) { n.projectId = ws; fixed++; } }
  for (const p of state.ownerPayments) if (!valid.has(p.projectId)) {
    p.projectId = state.projects.find(pr => pr.ownerId === p.ownerId)?.id ?? first; fixed++;
  }
  for (const list of [state.expenses, state.variations, state.installments, state.sitePhotos, state.payRuns, state.stockEntries, state.sharedExpenses ?? []]) {
    for (const r of list ?? []) if (!valid.has(r.projectId)) { r.projectId = first; fixed++; }
  }
  return fixed;
}

/** Ek bande ki ek din mein do haazri (duplicate) — pehli rehti hai,
 *  baqi void (Hatayi gayi mein dikhti hain, restore mumkin, delete
 *  kabhi nahi). Warna ek din ki dihaadi/raqam do dafa ginni jati hai
 *  aur totals ledger se nahi milte. Kitni void huin, woh deta hai. */
export function voidDuplicateAttendance(state: AppState): number {
  const seen = new Set<string>(); let n = 0;
  for (const a of state.attendance) {
    if (a.voided) continue;
    const key = a.workerId + '|' + a.date;
    if (seen.has(key)) { a.voided = true; n++; } else seen.add(key);
  }
  return n;
}

/** Retention on owner billing: held = payments × pct% − released (pct 0 = OFF, default). */
export function retentionFor(state: AppState, project: Project) {
  const pct = project.retentionPct ?? 0;
  const gross = sum(state.ownerPayments.filter(p => p.projectId === project.id && !p.voided && p.method !== 'Retention release').map(p => p.amount));
  const held = roundRs(gross * pct / 100) - (project.retentionReleased ?? 0);
  return { pct, gross, held: Math.max(0, held), released: project.retentionReleased ?? 0, payableNow: gross - Math.max(0, held) };
}

export function projectTotals(state: AppState, project: Project) {
  const variations = sum(state.variations.filter(v => v.projectId === project.id && !v.voided).map(v => v.amount));
  const isDaily = project.contractType === 'daily';
  const members = siteWorkers(state, project.id);
  const dailyIds = new Set(members.filter(w => w.kind === 'daily' && w.type !== 'supplier').map(w => w.id));
  const ownerDihaadi = isDaily ? siteWorkingDays(state, project.id) : 0; // malik se roz ka hisaab site ke kaam ke dinon par, members ke jod par nahi
  const ownerEarned = isDaily ? roundRs(ownerDihaadi * (project.ownerDailyRate ?? 0)) : project.contractAmount;
  const contractTotal = ownerEarned + variations;
  const received = sum(state.ownerPayments.filter(p => p.projectId === project.id && !p.voided).map(p => p.amount));
  const remaining = contractTotal - received;
  const labor = sum(state.attendance.filter(a => a.projectId === project.id && !a.voided && dailyIds.has(a.workerId)).map(a => a.amount))
    + sum((state.naapEntries ?? []).filter(n => n.projectId === project.id && !n.voided && dailyIds.has(n.workerId)).map(n => n.amount))
    + sum(members.filter(w => w.kind === 'contract' && w.type !== 'supplier').map(w => w.contractTotal ?? 0));
  const material = sum(state.expenses.filter(e => e.projectId === project.id && !e.voided).map(e => e.amount));
  const profit = received - labor - material;
  const profitOnContract = contractTotal - labor - material;
  const retention = retentionFor(state, project);
  return { variations, contractTotal, received, remaining, contractSet: contractTotal > 0, labor, material, profit, profitOnContract, retention, isDaily, ownerDihaadi, ownerEarned, ownerDailyRate: project.ownerDailyRate ?? 0 };
}

/** Budget vs actual (BOQ): quotation/budget vs live actuals; alert at 90% of budget. */
export function budgetVsActual(state: AppState, project: Project) {
  const tot = projectTotals(state, project);
  const budgetLabor = project.budgetLabor ?? 0, budgetMaterial = project.budgetMaterial ?? 0, budgetOther = project.budgetOther ?? 0;
  const mk = (budget: number, actual: number) => ({ budget, actual, variance: actual - budget, pct: budget > 0 ? Math.round(actual / budget * 100) : 0, overrun: budget > 0 && actual >= budget * 0.9 });
  const labor = mk(budgetLabor, tot.labor), material = mk(budgetMaterial, tot.material);
  const other = mk(budgetOther, 0);
  const totalBudget = budgetLabor + budgetMaterial + budgetOther;
  const totalActual = tot.labor + tot.material;
  return { labor, material, other, total: mk(totalBudget, totalActual), hasBudget: totalBudget > 0 };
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
  const sig = signatureName(state);
  const appOwner = appOwnerOf(state);
  const withOwnerSig = (text: string) =>
    text.includes(appOwner.email) ? text : `${text}\n${appOwner.name} · ${appOwner.email}`;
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
      contractor_name: sig, owner_name: appOwner.name, owner_email: appOwner.email,
    };
    return { text: withOwnerSig(renderTemplate(state.settings.templates.owner[owner.lang], vars)), name: owner.name, phone: owner.phone, lang: owner.lang };
  }
  const w = state.workers.find(x => x.id === personId);
  if (!w) return null;
  const led = workerLedger(state, w.id);
  const dayRec = state.attendance.find(a => a.workerId === w.id && a.date === date && !a.voided);
  const ownAbsentReason = dayRec && needsAbsentReason(dayRec.status) ? (dayRec.absentReason ?? '') : '';
  const key: TemplateKey = w.type === 'supplier' ? 'supplier' : w.type === 'mistri' ? 'mistri' : 'worker';
  const vars = {
    name: w.name, date,
    amount: fmtRs(todayAmount ?? sum(state.workerPayments.filter(p => p.workerId === w.id && p.date === date && !p.voided).map(p => p.amount))),
    full_days: led.fullDays, half_days: led.halfDays, absent_days: led.absentDays,
    rate: fmtRs(w.dailyRate), earned: fmtRs(led.earned), paid: fmtRs(led.paid),
    advance: fmtRs(led.advance), balance: fmtRs(led.balance),
    bought: fmtRs(led.earned), remaining: fmtRs(led.balance),
    contract_total: fmtRs(w.contractTotal ?? 0), absent_reason: ownAbsentReason, contractor_name: sig, owner_name: appOwner.name, owner_email: appOwner.email,
  };
  let text = renderTemplate(state.settings.templates[key][w.lang], vars);
  // Sirf is bande ki apni chuti wajah, sirf usi ke message mein.
  if (ownAbsentReason && !state.settings.templates[key][w.lang].includes('{absent_reason}'))
    text += w.lang === 'ur' ? `\nچھٹی کی وجہ: ${ownAbsentReason}` : w.lang === 'roman' ? `\nChuti ki wajah: ${ownAbsentReason}` : `\nReason for leave: ${ownAbsentReason}`;
  return { text: withOwnerSig(text), name: w.name, phone: w.phone, lang: w.lang };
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

/** @deprecated Purana unsalted hash — naya PIN security.ts hashPinSecure (PBKDF2) se banta hai.
 *  Yeh sirf purane PIN ki pehchan/migration ke liye rakha hai. */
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
  const workers = state.workers.filter(w => !w.archived && w.kind === 'daily' && w.type !== 'supplier' && !isMalikWorker(state, w) && (!projectId || w.projectId === projectId));
  // Sirf ASAL lagi haazri (v1.7.9 user: jitni lagi hain utni hi show
  // hon) — jis ki haazri lagi hi nahi, us ki default/andaaze wali
  // dihaadi total mein kabhi nahi ginni jayegi.
  return sum(workers.map(w => {
    const rec = state.attendance.find(a => a.workerId === w.id && a.date === date);
    return rec && !rec.voided ? rec.amount : 0;
  }));
}

/** Escape user-entered text before putting it into printed HTML (slip/statement/quotation). */
export const escHtml = (s: string) => String(s ?? '').replace(/[&<>"']/g, ch =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] as string));

export function toCsv(rows: (string | number)[][]): string {
  // CSV injection rok: naam/note "=" ya "+" se shuru ho to Excel usay
  // formula samajh kar chala sakta hai — aage apostrophe laga do.
  const cell = (c: string | number) => {
    const v = String(c);
    const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  return rows.map(r => r.map(cell).join(',')).join('\n');
}

/* ================= World-best formulas (Top 10) ================= */

/** Week (Hafta) range containing a date. weekStart 'sat' = Sat–Fri (Pakistani norm), 'mon' = Mon–Sun. */
export function weekRange(date: string, weekStart: 'sat' | 'mon'): { from: string; to: string } {
  const [y, m, d] = date.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const dow = dt.getUTCDay(); // 0 Sun .. 6 Sat
  const startDow = weekStart === 'sat' ? 6 : 1;
  const back = (dow - startDow + 7) % 7;
  const from = new Date(dt); from.setUTCDate(dt.getUTCDate() - back);
  const to = new Date(from); to.setUTCDate(from.getUTCDate() + 6);
  const fmt = (x: Date) => x.toISOString().slice(0, 10);
  return { from: fmt(from), to: fmt(to) };
}

/** True when a worker's date is already paid by an APPROVED pay run (lock — never paid twice). */
export function isPayRunLocked(state: AppState, workerId: string, date: string): boolean {
  return (state.payRuns ?? []).some(r => r.status === 'approved' && date >= r.from && date <= r.to
    && r.lines.some(l => l.workerId === workerId));
}

/**
 * Weekly Pay Run (Hafta) draft: one line per daily worker — earned from
 * attendance (rateUsed per day, voided excluded, already-paid days excluded),
 * + Naap earned, advance recovered oldest-first capped at that run's net.
 * Recovery never makes a run negative; remainder carries forward visibly.
 */
export function buildPayRun(state: AppState, projectId: string, from: string, to: string, weekStart: 'sat' | 'mon') {
  const workers = state.workers.filter(w => !w.archived && w.kind === 'daily' && w.type !== 'supplier' && !isMalikWorker(state, w) && w.projectId === projectId);
  const lines = workers.map(w => {
    const atts = state.attendance.filter(a => a.workerId === w.id && !a.voided && a.date >= from && a.date <= to && !isPayRunLocked(state, w.id, a.date));
    const attEarned = sum(atts.map(a => a.amount));
    const naap = sum((state.naapEntries ?? []).filter(n => n.workerId === w.id && !n.voided && n.date >= from && n.date <= to).map(n => n.amount));
    const earned = attEarned + naap;
    const led = workerLedger(state, w.id);
    const advanceRecovered = Math.min(led.advanceOpen, earned);
    const net = Math.max(0, earned - advanceRecovered);
    return { workerId: w.id, earned, advanceRecovered, net, days: atts.length };
  }).filter(l => l.earned > 0 || l.advanceRecovered > 0);
  return { from, to, weekStart, lines, totalEarned: sum(lines.map(l => l.earned)), totalRecovered: sum(lines.map(l => l.advanceRecovered)), totalNet: sum(lines.map(l => l.net)) };
}

/** Muster Roll codes: P / ½ / A / L / H / W / D (+ OT hours). */
export function musterCode(status: AttStatus): string {
  return { full: 'P', half: '½', absent: 'A', overtime: 'P', fraction: '½', leave: 'L', holiday: 'H', weeklyoff: 'W', double: 'D' }[status];
}
export function musterRoll(state: AppState, projectId: string, month: string) {
  const [y, m] = month.split('-').map(Number);
  const daysInMonth = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const workers = state.workers.filter(w => !w.archived && w.kind === 'daily' && w.type !== 'supplier' && !isMalikWorker(state, w) && w.projectId === projectId);
  const rows = workers.map(w => {
    const days: { code: string; ot: number; sub?: string; reason?: string }[] = [];
    for (let d = 1; d <= daysInMonth; d++) {
      const date = `${month}-${String(d).padStart(2, '0')}`;
      const rec = state.attendance.find(a => a.workerId === w.id && a.date === date && !a.voided);
      days.push(rec ? { code: musterCode(rec.status), ot: rec.status === 'overtime' ? (rec.overtimeHours ?? 0) : 0, sub: rec.substituteName, reason: rec.absentReason } : { code: '', ot: 0 });
    }
    const led = workerLedger(state, w.id);
    const earned = sum(state.attendance.filter(a => a.workerId === w.id && !a.voided && a.date.startsWith(month)).map(a => a.amount));
    return { worker: w, days, earned, paid: sum(state.workerPayments.filter(p => p.workerId === w.id && !p.voided && p.date.startsWith(month)).map(p => p.amount)), balance: led.balance };
  });
  return { month, daysInMonth, rows };
}

/** Ageing: oldest unpaid date per person → age in days → bucket 0–7 / 8–30 / 31–60 / 60+. */
export function ageingBucket(ageDays: number): string {
  return ageDays <= 7 ? '0–7' : ageDays <= 30 ? '8–30' : ageDays <= 60 ? '31–60' : '60+';
}
export function ageingReport(state: AppState, todayStr: string, projectId?: string) {
  const out: { personId: string; name: string; kind: string; balance: number; oldestUnpaid: string; ageDays: number; bucket: string }[] = [];
  for (const w of activeWorkers(state)) {
    if (projectId && w.projectId !== projectId) continue;
    if (isMalikWorker(state, w)) continue;
    const t = buildLedgerRows(state, w.id);
    if (t.balance <= 0) continue;
    // Oldest date where the running balance first went positive and never came back to 0.
    let oldest = '';
    for (const r of t.rows) {
      if (r.balance > 0 && !r.voided) { oldest = r.date; break; }
    }
    if (!oldest) continue;
    const age = Math.max(0, Math.round((new Date(todayStr + 'T00:00:00Z').getTime() - new Date(oldest + 'T00:00:00Z').getTime()) / 86400000));
    out.push({ personId: w.id, name: w.name, kind: w.type, balance: t.balance, oldestUnpaid: oldest, ageDays: age, bucket: ageingBucket(age) });
  }
  for (const o of activeOwners(state)) {
    const ownProjects = state.projects.filter(p => p.ownerId === o.id && (!projectId || p.id === projectId));
    if (projectId && !ownProjects.length) continue;
    const remaining = sum(ownProjects.map(p => projectTotals(state, p).remaining));
    if (remaining <= 0) continue;
    const oldest = ownProjects.map(p => p.startDate).sort()[0] ?? todayStr;
    const age = Math.max(0, Math.round((new Date(todayStr + 'T00:00:00Z').getTime() - new Date(oldest + 'T00:00:00Z').getTime()) / 86400000));
    out.push({ personId: o.id, name: o.name, kind: 'owner', balance: remaining, oldestUnpaid: oldest, ageDays: age, bucket: ageingBucket(age) });
  }
  return out.sort((a, b) => b.ageDays - a.ageDays);
}

/** Material stock per site: in − out, value at entry rates; low-stock = qty ≤ threshold. */
export function stockSummary(state: AppState, projectId: string, lowQty: number) {
  const map = new Map<string, { item: string; category: string; unit: string; qty: number; value: number }>();
  for (const e of (state.stockEntries ?? []).filter(x => x.projectId === projectId && !x.voided)) {
    const key = `${e.category} — ${e.item}`;
    const cur = map.get(key) ?? { item: e.item, category: e.category, unit: e.unit, qty: 0, value: 0 };
    const signed = e.direction === 'in' ? e.qty : -e.qty;
    cur.qty += signed;
    cur.value += signed * e.unitRate;
    map.set(key, cur);
  }
  const rows = [...map.values()].sort((a, b) => a.item.localeCompare(b.item));
  return { rows, totalValue: sum(rows.map(r => r.value)), low: rows.filter(r => r.qty <= lowQty) };
}

/* ---------- Owner approval: guzri tareekh / lagi haazri badalna ---------- */
/** Approval kab chahiye: owner ke ilawa koi (munshi) guzri tareekh mein
 *  kuch add/change kare, ya pehle se lagi haazri badle/hataye.
 *  Aaj ki nayi haazri baghair approval lagti hai; owner khud kabhi
 *  apni approval nahi mangta. */
export function needsOwnerApproval(args: { role: Role; date: string; todayStr: string; existing?: Attendance | null; newStatus?: AttStatus; voidIt?: boolean }): boolean {
  if (args.role === 'owner') return false;
  if (args.date < args.todayStr) return true;
  const ex = args.existing && !args.existing.voided ? args.existing : null;
  if (!ex) return false;
  if (args.voidIt) return true;
  return !!args.newStatus && args.newStatus !== ex.status;
}
export function pendingApprovals(state: AppState): ApprovalRequest[] {
  return (state.approvalRequests ?? []).filter(r => r.status === 'pending');
}
/** Request banao (state mein jodta hai, sync se owner tak jayegi). */
export function addApprovalRequest(state: AppState, items: ApprovalItem[], requestedBy: string): ApprovalRequest {
  const req: ApprovalRequest = {
    id: uid(), kind: 'attendance', items, requestedBy,
    requestedAt: new Date().toISOString(), status: 'pending',
  };
  (state.approvalRequests ??= []).unshift(req);
  return req;
}
/** Owner ka faisla: approve par har item asal haazri mein lagta hai
 *  (rate us tareekh ka, badli mehfooz), reject par kuch nahi lagta.
 *  Dono surat audit ke liye request mehfooz rehti hai, delete nahi. */
export function decideApproval(state: AppState, id: string, approve: boolean, decidedBy: string): number {
  const req = (state.approvalRequests ?? []).find(r => r.id === id);
  if (!req || req.status !== 'pending') return 0;
  req.status = approve ? 'approved' : 'rejected';
  req.decidedAt = new Date().toISOString(); req.decidedBy = decidedBy;
  if (!approve) return 0;
  let applied = 0;
  for (const item of req.items) {
    const w = state.workers.find(x => x.id === item.workerId);
    if (!w) continue;
    const existing = state.attendance.find(a => a.workerId === w.id && a.date === item.date);
    if (item.voidIt) {
      if (existing && !existing.voided) { existing.voided = true; applied++; }
      continue;
    }
    if (!item.newStatus) continue;
    // Nayi gair haazir baghair wajah ke approval se bhi nahi lagegi.
    if (needsAbsentReason(item.newStatus) && !item.absentReason?.trim()
      && !(existing && !existing.voided && existing.status === item.newStatus)) continue;
    const rate = resolveAttendanceRate(existing, state.rateHistory, w, item.date);
    const pr = state.settings.payRules;
    const otRate = w.overtimeHourRate ?? otHourRate(rate, pr.otMultiplier);
    const rec: Attendance = {
      id: existing?.id ?? uid(), workerId: w.id, projectId: w.projectId, date: item.date,
      status: item.newStatus,
      fraction: item.newStatus === 'fraction' ? item.fraction : undefined,
      overtimeHours: item.newStatus === 'overtime' ? (item.overtimeHours ?? 1) : undefined,
      overtimeHourRate: otRate, rateUsed: rate,
      amount: attendanceAmount(item.newStatus, rate, {
        fraction: item.fraction, overtimeHours: item.overtimeHours ?? 1, overtimeHourRate: otRate,
        otMultiplier: pr.otMultiplier, leavePaid: pr.leavePaid, holidayPaid: pr.holidayPaid, weeklyOffPaid: pr.weeklyOffPaid,
      }),
      note: item.note ?? existing?.note,
      substituteName: w.type === 'mistri' ? undefined : (item.substituteName ?? existing?.substituteName),
      absentReason: needsAbsentReason(item.newStatus) ? (item.absentReason?.trim() || existing?.absentReason) : undefined,
      voided: false,
    };
    if (existing) Object.assign(existing, rec); else state.attendance.push(rec);
    applied++;
  }
  return applied;
}
