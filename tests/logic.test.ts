import { describe, expect, it } from 'vitest';
import { activeOwners, activeWorkers, ageingReport, applyAttendanceEdit, applyBackfillPlan, applyBatchAttendance, attendanceAmount, batchAttendanceWorkers, budgetVsActual, buildLedgerRows, buildMessage, dihaadiOf, fmtDihaadi, laborTotals, buildPayRun, dateRange, defaultBatchRows, fmtRs, isPayRunLocked, musterRoll, otHourRate, pkGroup, planBackfill, planBatchAttendance, rateForDate, removedItems, resolveAttendanceRate, retentionFor, stockSummary, undoBatchAttendance, voidAttendanceBatch, weekdayName, weekdayOf, weekRange, fmtDateWeek, roundRs, waLink, waNumber, workerLedger, projectTotals } from '../src/lib/logic';
import { demoState, emptyState } from '../src/lib/store';

describe('attendance amounts (acceptance: mistri 1500)', () => {
  it('Full = 1500, Half = 750, Absent = 0', () => {
    expect(attendanceAmount('full', 1500)).toBe(1500);
    expect(attendanceAmount('half', 1500)).toBe(750);
    expect(attendanceAmount('absent', 1500)).toBe(0);
  });
  it('mazdoor 1000 half = 500; fractions 1/3 and 1/4', () => {
    expect(attendanceAmount('half', 1000)).toBe(500);
    expect(attendanceAmount('fraction', 1500, { fraction: 1 / 3 })).toBe(500);
    expect(attendanceAmount('fraction', 1000, { fraction: 0.25 })).toBe(250);
  });
  it('overtime = rate + hours * (rate/8) by default, editable hour rate', () => {
    expect(attendanceAmount('overtime', 1600, { overtimeHours: 2 })).toBe(2000);
    expect(attendanceAmount('overtime', 1500, { overtimeHours: 2, overtimeHourRate: 300 })).toBe(2100);
  });
  it('whole-rupee rounding', () => {
    expect(roundRs(499.5)).toBe(500);
    expect(attendanceAmount('half', 999)).toBe(500);
    expect(attendanceAmount('fraction', 1000, { fraction: 1 / 3 })).toBe(333);
  });
});

describe('Pakistani grouping', () => {
  it('1,50,000 style', () => {
    expect(pkGroup(150000)).toBe('1,50,000');
    expect(pkGroup(1500000)).toBe('15,00,000');
    expect(pkGroup(1000)).toBe('1,000');
    expect(pkGroup(500)).toBe('500');
    expect(pkGroup(-150000)).toBe('-1,50,000');
    expect(fmtRs(150000)).toBe('Rs 1,50,000');
  });
});

describe('rate history', () => {
  const hist = [
    { id: '1', workerId: 'w', rate: 1500, effectiveFrom: '2026-01-01' },
    { id: '2', workerId: 'w', rate: 1800, effectiveFrom: '2026-02-01' },
  ];
  it('rate in force on a date', () => {
    expect(rateForDate(hist, 'w', '2026-01-15', 0)).toBe(1500);
    expect(rateForDate(hist, 'w', '2026-02-01', 0)).toBe(1800);
    expect(rateForDate(hist, 'w', '2026-03-10', 0)).toBe(1800);
  });
  it('changing rate from a chosen date does not change old attendance (stored rateUsed wins)', () => {
    const worker = { id: 'w', dailyRate: 1800 } as never;
    const old = { id: 'a', workerId: 'w', projectId: 'p', date: '2026-01-15', status: 'full', rateUsed: 1500, amount: 1500 } as never;
    expect(resolveAttendanceRate(old, hist, worker, '2026-01-15')).toBe(1500);
    expect(resolveAttendanceRate(undefined, hist, worker, '2026-01-15')).toBe(1500);
    expect(resolveAttendanceRate(undefined, hist, worker, '2026-02-15')).toBe(1800);
  });
});

describe('balances from records; void excluded; advance negative', () => {
  it('demo seed: mistri earned/paid/balance', () => {
    const s = demoState();
    const mistri = s.workers.find(w => w.type === 'mistri')!;
    const led = workerLedger(s, mistri.id);
    expect(led.earned).toBe(5 * 1500);
    expect(led.paid).toBe(5000);
    expect(led.balance).toBe(2500);
    expect(led.fullDays).toBe(5);
  });
  it('half days and absent in demo seed', () => {
    const s = demoState();
    const bilal = s.workers.find(w => w.name.includes('Bilal'))!;
    const led = workerLedger(s, bilal.id);
    expect(led.halfDays).toBe(4); expect(led.absentDays).toBe(1); expect(led.earned).toBe(4 * 500);
  });
  it('void payment excluded from balance but record remains', () => {
    const s = demoState();
    const mistri = s.workers.find(w => w.type === 'mistri')!;
    s.workerPayments.push({ id: 'x', workerId: mistri.id, projectId: mistri.projectId, date: '2026-01-01', amount: 9999, type: 'weekly', note: '', voided: true });
    expect(workerLedger(s, mistri.id).balance).toBe(2500);
    expect(s.workerPayments.some(p => p.id === 'x' && p.voided)).toBe(true);
  });
  it('advance > earned gives negative balance', () => {
    const s = demoState();
    const ali = s.workers.find(w => w.name.includes('Ali'))!;
    s.workerPayments.push({ id: 'y', workerId: ali.id, projectId: ali.projectId, date: '2026-01-01', amount: 10000, type: 'advance', note: '', voided: false });
    const led = workerLedger(s, ali.id);
    expect(led.balance).toBeLessThan(0);
    expect(led.advance).toBe(12000);
  });
  it('project totals: variation increases contract, void owner payment excluded', () => {
    const s = demoState(); const p = s.projects[0];
    s.variations.push({ id: 'v', projectId: p.id, date: '2026-01-01', description: 'extra room', amount: 80000, voided: false });
    s.ownerPayments.push({ id: 'z', projectId: p.id, ownerId: p.ownerId, date: '2026-01-01', amount: 50000, method: 'Cash', note: '', voided: true });
    const tot = projectTotals(s, p);
    expect(tot.contractTotal).toBe(1580000);
    expect(tot.received).toBe(300000);
    expect(tot.remaining).toBe(1280000);
    expect(tot.material).toBe(85000);
  });
  it('contract worker earned = agreed total; supplier earned = bought', () => {
    const s = emptyState();
    s.workers.push({ id: 'cw', name: 'Contract Wala', phone: '', type: 'mistri', projectId: 'p', kind: 'contract', dailyRate: 0, contractTotal: 200000, lang: 'roman' });
    s.workerPayments.push({ id: '1', workerId: 'cw', projectId: 'p', date: '2026-01-01', amount: 50000, type: 'payment', note: '', voided: false });
    expect(workerLedger(s, 'cw').balance).toBe(150000);
    s.workers.push({ id: 'sup', name: 'Store', phone: '', type: 'supplier', projectId: 'p', kind: 'daily', dailyRate: 0, lang: 'roman' });
    s.expenses.push({ id: 'e', projectId: 'p', date: '2026-01-01', category: 'Cement', amount: 85000, supplierId: 'sup', note: '', voided: false });
    expect(workerLedger(s, 'sup').earned).toBe(85000);
  });
});

describe('WhatsApp message privacy (only own data)', () => {
  it('owner message contains no worker name/rate; worker message contains no owner data', () => {
    const s = demoState();
    const owner = s.owners[0]; const mistri = s.workers.find(w => w.type === 'mistri')!;
    const om = buildMessage(s, owner.id, '2026-01-01')!;
    expect(om.text).toContain(owner.name);
    expect(om.text).not.toContain('Rashid');
    expect(om.text).not.toContain('Ali Mazdoor');
    expect(om.text).toContain('Rs 15,00,000');
    const wm = buildMessage(s, mistri.id, '2026-01-01')!;
    expect(wm.text).toContain('Rashid');
    expect(wm.text).not.toContain('Haji Sahib');
    expect(wm.text).not.toContain('15,00,000');
    expect(wm.text).toContain('Rs 7,500'); // earned
    expect(wm.text).toContain('Rs 2,500'); // balance
  });
  it('per-person language picks the right template', () => {
    const s = demoState();
    const bilal = s.workers.find(w => w.name.includes('Bilal'))!; // lang ur
    const m = buildMessage(s, bilal.id, '2026-01-01')!;
    expect(m.lang).toBe('ur');
    expect(m.text).toContain('روزانہ');
  });
  it('wa.me number normalization', () => {
    expect(waNumber('0300-1234567')).toBe('923001234567');
    expect(waNumber('+92 300 1234567')).toBe('923001234567');
    expect(waNumber('')).toBe('');
    expect(waLink('03001234567', 'a b')).toBe('https://wa.me/923001234567?text=a%20b');
  });
});

import { attendanceDayTotal, escHtml, queueProgress } from '../src/lib/logic';
import { monthlyReport } from '../src/lib/phase23';
describe('phase 1 audit fixes', () => {
  it('day total counts default Full Day for workers without a saved record', () => {
    const s = demoState();
    // a date with no records: mistri 1500 + 2 mazdoor 1000 = 3500 (supplier excluded)
    expect(attendanceDayTotal(s, '2099-01-01', s.projects[0].id)).toBe(3500);
    const someDate = s.attendance[0].date;
    const saved = s.attendance.filter(a => a.date === someDate).reduce((x, a) => x + a.amount, 0);
    expect(attendanceDayTotal(s, someDate, s.projects[0].id)).toBe(saved);
  });
  it('queue progress: sent counts only sent, done counts finished', () => {
    const q = [{ status: 'sent' }, { status: 'sent' }, { status: 'skipped' }, { status: 'pending' }];
    expect(queueProgress(q)).toEqual({ total: 4, sent: 2, done: 3, pending: 1 });
  });
  it('escHtml neutralizes markup in printed slips', () => {
    expect(escHtml('<b>"x"</b>')).toBe('&lt;b&gt;&quot;x&quot;&lt;/b&gt;');
  });
});

describe('voided attendance (wrong mark removed, never hard-deleted)', () => {
  it('voided Full 1500 excluded from earned/labor/monthly labor; un-void restores', () => {
    const s = demoState();
    const mistri = s.workers.find(w => w.type === 'mistri')!;
    const rec = s.attendance.find(a => a.workerId === mistri.id)!;
    const date = rec.date; const month = date.slice(0, 7);
    expect(workerLedger(s, mistri.id).earned).toBe(7500); // 5 x 1500
    expect(attendanceDayTotal(s, date, s.projects[0].id)).toBe(3000); // 1500 + 1000 + 500
    expect(projectTotals(s, s.projects[0]).labor).toBe(14500); // 7500 + 5000 + 2000
    const monthLaborBefore = monthlyReport(s, month).labor;
    // Void one mistri Full day (1500) — record stays, totals drop
    rec.voided = true;
    expect(s.attendance.some(a => a.id === rec.id && a.voided)).toBe(true);
    expect(workerLedger(s, mistri.id).earned).toBe(6000);
    expect(workerLedger(s, mistri.id).fullDays).toBe(4);
    expect(workerLedger(s, mistri.id).attendanceCount).toBe(4);
    expect(projectTotals(s, s.projects[0]).labor).toBe(13000);
    expect(monthlyReport(s, month).labor).toBe(monthLaborBefore - 1500);
    // Day total: a voided (removed) record counts Rs 0, NOT default Full — 500 (Bilal half) + 1000 (Ali full) = 1500
    expect(attendanceDayTotal(s, date, s.projects[0].id)).toBe(1500);
    // Undo (un-void) restores everything
    rec.voided = false;
    expect(workerLedger(s, mistri.id).earned).toBe(7500);
    expect(projectTotals(s, s.projects[0]).labor).toBe(14500);
    expect(monthlyReport(s, month).labor).toBe(monthLaborBefore);
  });
  it('voided Full 1500 drops out of the day total (2 workers Full 1500+1000, void one → 1000 only); no record still defaults to Full', () => {
    const s = emptyState();
    s.projects = [{ id: 'p', name: 'Site', ownerId: 'o', contractAmount: 0, startDate: '2026-01-01', status: 'active', notes: '' }];
    s.workers = [
      { id: 'w1', name: 'Mistri', phone: '', type: 'mistri', projectId: 'p', kind: 'daily', dailyRate: 1500, lang: 'roman' },
      { id: 'w2', name: 'Mazdoor', phone: '', type: 'mazdoor', projectId: 'p', kind: 'daily', dailyRate: 1000, lang: 'roman' },
    ];
    const date = '2026-01-05';
    s.attendance = [
      { id: 'a1', workerId: 'w1', projectId: 'p', date, status: 'full', rateUsed: 1500, amount: 1500, voided: false },
      { id: 'a2', workerId: 'w2', projectId: 'p', date, status: 'full', rateUsed: 1000, amount: 1000, voided: false },
    ];
    expect(attendanceDayTotal(s, date, 'p')).toBe(2500);
    expect(workerLedger(s, 'w1').earned).toBe(1500);
    // Void (remove) the mistri's Full day: day total and earned both drop it
    s.attendance.find(a => a.id === 'a1')!.voided = true;
    expect(attendanceDayTotal(s, date, 'p')).toBe(1000);
    expect(workerLedger(s, 'w1').earned).toBe(0);
    // A date with no records at all still defaults to Full for both: 1500 + 1000
    expect(attendanceDayTotal(s, '2026-01-06', 'p')).toBe(2500);
  });
  it('voided Half day also excluded from earned', () => {
    const s = demoState();
    const bilal = s.workers.find(w => w.name.includes('Bilal'))!;
    expect(workerLedger(s, bilal.id).earned).toBe(2000); // 4 x 500, 1 absent
    const rec = s.attendance.find(a => a.workerId === bilal.id && a.status === 'half')!;
    rec.voided = true;
    expect(workerLedger(s, bilal.id).earned).toBe(1500);
    expect(workerLedger(s, bilal.id).halfDays).toBe(3);
  });
});

describe('ledger table (Excel-style, buildLedgerRows)', () => {
  it('Bilal demo: half/absent rows with running balance; voided half drops out but stays visible', () => {
    const s = demoState();
    const bilal = s.workers.find(w => w.name.includes('Bilal'))!;
    const t = buildLedgerRows(s, bilal.id);
    expect(t.rows.length).toBe(5); // 5 attendance rows, no payments
    expect(t.halfDays).toBe(4); expect(t.absentDays).toBe(1); expect(t.fullDays).toBe(0);
    expect(t.rows.map(r => r.label)).toEqual(['half', 'half', 'absent', 'half', 'half']);
    expect(t.rows.map(r => r.balance)).toEqual([500, 1000, 1000, 1500, 2000]); // absent adds 0
    expect(t.earned).toBe(2000); expect(t.balance).toBe(2000);
    // Void one half day: row stays with VOID, running balance drops by 500 from that row on
    s.attendance.find(a => a.workerId === bilal.id && a.status === 'half')!.voided = true;
    const t2 = buildLedgerRows(s, bilal.id);
    expect(t2.rows.length).toBe(5);
    expect(t2.rows[0].voided).toBe(true); expect(t2.rows[0].earned).toBe(0);
    expect(t2.rows.map(r => r.balance)).toEqual([0, 500, 500, 1000, 1500]);
    expect(t2.earned).toBe(1500); expect(t2.halfDays).toBe(3);
  });
  it('mistri demo: attendance + payment rows, overtime counted; voided payment restores balance', () => {
    const s = demoState();
    const mistri = s.workers.find(w => w.type === 'mistri')!;
    const t = buildLedgerRows(s, mistri.id);
    expect(t.rows.length).toBe(6); // 5 full days + 1 weekly payment (payment dated d(-2), before last attendance d(-1))
    const payRow = t.rows.find(r => r.kind === 'payment')!;
    expect(payRow.paid).toBe(5000);
    expect(t.rows[t.rows.length - 1].kind).toBe('attendance');
    expect(t.balance).toBe(2500); expect(t.earned).toBe(7500); expect(t.paid).toBe(5000);
    // Void the payment: row stays, balance goes back to 7500
    s.workerPayments.find(p => p.workerId === mistri.id)!.voided = true;
    const t2 = buildLedgerRows(s, mistri.id);
    expect(t2.rows.length).toBe(6); expect(t2.rows.find(r => r.kind === 'payment')!.voided).toBe(true);
    expect(t2.paid).toBe(0); expect(t2.balance).toBe(7500);
    // Overtime row: hours counted, amount = rate + hours*(rate/8)
    const s2 = emptyState();
    s2.projects = [{ id: 'p', name: 'Site', ownerId: 'o', contractAmount: 0, startDate: '2026-01-01', status: 'active', notes: '' }];
    s2.workers = [{ id: 'w1', name: 'Mistri', phone: '', type: 'mistri', projectId: 'p', kind: 'daily', dailyRate: 1600, lang: 'roman' }];
    s2.attendance = [{ id: 'a1', workerId: 'w1', projectId: 'p', date: '2026-01-05', status: 'overtime', overtimeHours: 2, rateUsed: 1600, amount: 2000, voided: false }];
    const t3 = buildLedgerRows(s2, 'w1');
    expect(t3.overtimeHours).toBe(2); expect(t3.rows[0].label).toBe('overtime');
    expect(t3.rows[0].detail).toBe('+2h'); expect(t3.earned).toBe(2000); expect(t3.balance).toBe(2000);
  });
  it('owner ledger: payments add up as received with running balance', () => {
    const s = demoState();
    const t = buildLedgerRows(s, s.owners[0].id);
    expect(t.rows.length).toBe(1); expect(t.rows[0].kind).toBe('ownerPayment');
    expect(t.rows[0].earned).toBe(300000); expect(t.balance).toBe(300000);
  });
});

describe('attendance edit (Update) + removed items', () => {
  it('Full 1500 edited to Half = 750, rateUsed preserved, day total drops by 750', () => {
    const s = demoState();
    const mistri = s.workers.find(w => w.type === 'mistri')!;
    const rec = s.attendance.find(a => a.workerId === mistri.id)!;
    expect(rec.status).toBe('full'); expect(rec.amount).toBe(1500);
    const before = attendanceDayTotal(s, rec.date);
    const edited = applyAttendanceEdit(rec, { status: 'half' });
    expect(edited.status).toBe('half'); expect(edited.amount).toBe(750);
    expect(edited.rateUsed).toBe(1500); // old date keeps its own rate
    expect(edited.voided).toBe(false);
    Object.assign(rec, edited);
    expect(attendanceDayTotal(s, rec.date)).toBe(before - 750);
    expect(workerLedger(s, mistri.id).earned).toBe(7500 - 750);
  });
  it('voided attendance + payment appear in removed list; restore brings totals back', () => {
    const s = demoState();
    const mistri = s.workers.find(w => w.type === 'mistri')!;
    const rec = s.attendance.find(a => a.workerId === mistri.id)!;
    rec.voided = true;
    s.workerPayments.find(p => p.workerId === mistri.id)!.voided = true;
    const removed = removedItems(s);
    expect(removed.some(r => r.collection === 'attendance' && r.id === rec.id)).toBe(true);
    expect(removed.some(r => r.collection === 'workerPayments')).toBe(true);
    expect(workerLedger(s, mistri.id).earned).toBe(7500 - 1500);
    expect(workerLedger(s, mistri.id).paid).toBe(0);
    // Restore both
    rec.voided = false;
    s.workerPayments.find(p => p.workerId === mistri.id)!.voided = false;
    expect(removedItems(s).filter(r => r.person === mistri.name).length).toBe(0);
    expect(workerLedger(s, mistri.id).earned).toBe(7500);
    expect(workerLedger(s, mistri.id).balance).toBe(2500);
  });
  it('edit of a voided record revives it with the new status', () => {
    const s = demoState();
    const rec = s.attendance[0];
    rec.voided = true;
    const edited = applyAttendanceEdit(rec, { status: 'half' });
    expect(edited.voided).toBe(false); expect(edited.status).toBe('half'); expect(edited.amount).toBe(750);
  });
});

describe('weekday with date', () => {
  it('2026-12-10 is Thursday (جمعرات), 2026-12-12 is Saturday (ہفتہ)', () => {
    expect(weekdayOf('2026-12-10')).toBe(4);
    expect(weekdayName('2026-12-10', 'en')).toBe('Thursday');
    expect(weekdayName('2026-12-10', 'ur')).toBe('جمعرات');
    expect(weekdayOf('2026-12-12')).toBe(6);
    expect(weekdayName('2026-12-12', 'en')).toBe('Saturday');
    expect(weekdayName('2026-12-12', 'ur')).toBe('ہفتہ');
    expect(fmtDateWeek('2026-12-10', 'ur')).toBe('10 Dec · جمعرات');
    expect(fmtDateWeek('2026-12-10', 'en')).toBe('10 Dec · Thursday');
  });
  it('all 7 weekdays map in order (Sun 2026-12-06 .. Sat 2026-12-12)', () => {
    const days = ['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11', '2026-12-12'];
    expect(days.map(d => weekdayName(d, 'en'))).toEqual(['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']);
  });
});

describe('world-best formulas (Top 10)', () => {
  it('OT multiplier: hourly = rate/8 × multiplier (1.5× default setting)', () => {
    expect(otHourRate(1600, 1.5)).toBe(300);
    expect(attendanceAmount('overtime', 1600, { overtimeHours: 2, otMultiplier: 1.5 })).toBe(1600 + 2 * 300);
    expect(attendanceAmount('overtime', 1600, { overtimeHours: 2 })).toBe(2000); // no multiplier = 1× (backward compat)
    expect(attendanceAmount('overtime', 1600, { overtimeHours: 2, otMultiplier: 2 })).toBe(2400);
  });
  it('attendance codes: Leave/Holiday/WeeklyOff unpaid by default, paid when setting ON; Double = 2× rate', () => {
    expect(attendanceAmount('leave', 1500)).toBe(0);
    expect(attendanceAmount('holiday', 1500)).toBe(0);
    expect(attendanceAmount('weeklyoff', 1500)).toBe(0);
    expect(attendanceAmount('leave', 1500, { leavePaid: true })).toBe(1500);
    expect(attendanceAmount('holiday', 1500, { holidayPaid: true })).toBe(1500);
    expect(attendanceAmount('weeklyoff', 1500, { weeklyOffPaid: true })).toBe(1500);
    expect(attendanceAmount('double', 1500)).toBe(3000);
  });
  it('week range: Sat start = Sat–Fri; Mon start = Mon–Sun', () => {
    expect(weekRange('2026-12-10', 'sat')).toEqual({ from: '2026-12-05', to: '2026-12-11' }); // Thu 10 Dec → Sat 5 – Fri 11
    expect(weekRange('2026-12-10', 'mon')).toEqual({ from: '2026-12-07', to: '2026-12-13' });
    expect(weekRange('2026-12-12', 'sat')).toEqual({ from: '2026-12-12', to: '2026-12-18' }); // Saturday itself
  });
  it('pay run: earned from attendance, advance recovered oldest-first capped at net, lock prevents double pay', () => {
    const s = emptyState();
    s.projects = [{ id: 'p', name: 'Site', ownerId: 'o', contractAmount: 0, startDate: '2026-01-01', status: 'active', notes: '' }];
    s.workers = [{ id: 'w1', name: 'Mistri', phone: '', type: 'mistri', projectId: 'p', kind: 'daily', dailyRate: 1500, lang: 'roman' }];
    s.attendance = [
      { id: 'a1', workerId: 'w1', projectId: 'p', date: '2026-12-05', status: 'full', rateUsed: 1500, amount: 1500, voided: false },
      { id: 'a2', workerId: 'w1', projectId: 'p', date: '2026-12-06', status: 'half', rateUsed: 1500, amount: 750, voided: false },
      { id: 'a3', workerId: 'w1', projectId: 'p', date: '2026-12-07', status: 'full', rateUsed: 1500, amount: 1500, voided: true }, // voided: excluded
    ];
    s.workerPayments = [{ id: 'adv', workerId: 'w1', projectId: 'p', date: '2026-12-01', amount: 5000, type: 'advance', note: '', voided: false }];
    const run = buildPayRun(s, 'p', '2026-12-05', '2026-12-11', 'sat');
    expect(run.lines.length).toBe(1);
    expect(run.lines[0].earned).toBe(2250); // 1500 + 750, voided day excluded
    expect(run.lines[0].advanceRecovered).toBe(2250); // capped at net (advance 5000 > earned)
    expect(run.lines[0].net).toBe(0); // never negative
    expect(workerLedger(s, 'w1').advanceOpen).toBe(5000);
    // Approve: simulate — recovered 2250, remaining advance 2750, days locked
    s.payRuns.push({ id: 'r1', projectId: 'p', from: '2026-12-05', to: '2026-12-11', weekStart: 'sat', status: 'approved', lines: run.lines.map(l => ({ ...l, paymentId: 'pay1' })), createdAt: '2026-12-11', approvedAt: '2026-12-11' });
    expect(workerLedger(s, 'w1').advanceOpen).toBe(2750);
    expect(isPayRunLocked(s, 'w1', '2026-12-05')).toBe(true);
    expect(isPayRunLocked(s, 'w1', '2026-12-12')).toBe(false);
    const run2 = buildPayRun(s, 'p', '2026-12-05', '2026-12-11', 'sat');
    expect(run2.lines.length).toBe(0); // locked days never paid twice
  });
  it('retention: 10% held on owner payments, 0% = OFF, released on completion', () => {
    const s = demoState(); const p = s.projects[0];
    expect(retentionFor(s, p).held).toBe(0); // default OFF
    p.retentionPct = 10;
    expect(retentionFor(s, p).held).toBe(30000); // 10% of 300,000 received
    expect(retentionFor(s, p).payableNow).toBe(270000);
    p.retentionReleased = 30000;
    expect(retentionFor(s, p).held).toBe(0);
  });
  it('Naap: qty × unit rate adds to earned and shows in ledger', () => {
    const s = demoState();
    const mistri = s.workers.find(w => w.type === 'mistri')!;
    s.naapEntries.push({ id: 'n1', workerId: mistri.id, projectId: mistri.projectId, date: '2026-01-02', description: 'Plaster', unit: 'sq ft', qty: 1200, unitRate: 45, amount: 54000, voided: false });
    expect(workerLedger(s, mistri.id).earned).toBe(7500 + 54000);
    expect(workerLedger(s, mistri.id).naapEarned).toBe(54000);
    const t = buildLedgerRows(s, mistri.id);
    expect(t.rows.some(r => r.kind === 'naap' && r.amount === 54000)).toBe(true);
    s.naapEntries[0].voided = true;
    expect(workerLedger(s, mistri.id).earned).toBe(7500); // voided Naap excluded, record stays
  });
  it('budget vs actual: 90% alert, variance math', () => {
    const s = demoState(); const p = s.projects[0];
    p.budgetLabor = 10000; p.budgetMaterial = 100000;
    const b = budgetVsActual(s, p);
    expect(b.labor.actual).toBe(14500); expect(b.labor.variance).toBe(4500);
    expect(b.labor.pct).toBe(145); expect(b.labor.overrun).toBe(true);
    expect(b.material.actual).toBe(85000); expect(b.material.overrun).toBe(false); // 85% < 90%
    expect(b.hasBudget).toBe(true);
    const s2 = demoState();
    expect(budgetVsActual(s2, s2.projects[0]).hasBudget).toBe(false); // no budget set
  });
  it('ageing: oldest unpaid date → buckets 0–7 / 8–30 / 31–60 / 60+', () => {
    const s = demoState(); // demo attendance is the last 5 days (Dec 2026), so check 10 days later
    const later = new Date(Date.now() + 15*864e5).toISOString().slice(0,10); const rows = ageingReport(s, later);
    const mistri = rows.find(r => r.name.includes('Rashid'))!;
    expect(mistri.balance).toBe(2500);
    expect(mistri.ageDays).toBeGreaterThan(7);
    expect(mistri.bucket).toBe('8–30');
    // Fresh balance (earned today, nothing old) lands in 0–7
    const s2 = emptyState();
    s2.projects = [{ id: 'p', name: 'Site', ownerId: 'o', contractAmount: 0, startDate: '2026-01-20', status: 'active', notes: '' }];
    s2.workers = [{ id: 'w1', name: 'New', phone: '', type: 'mazdoor', projectId: 'p', kind: 'daily', dailyRate: 1000, lang: 'roman' }];
    s2.attendance = [{ id: 'a1', workerId: 'w1', projectId: 'p', date: '2026-01-20', status: 'full', rateUsed: 1000, amount: 1000, voided: false }];
    const r2 = ageingReport(s2, '2026-01-20');
    expect(r2[0].bucket).toBe('0–7'); expect(r2[0].ageDays).toBe(0);
  });
  it('stock: in − out, value at entry rates, low-stock flag', () => {
    const s = emptyState();
    s.stockEntries = [
      { id: 's1', projectId: 'p', date: '2026-01-01', category: 'Cement', item: 'Cement 50kg', qty: 100, unit: 'bags', unitRate: 1200, direction: 'in', note: '', voided: false },
      { id: 's2', projectId: 'p', date: '2026-01-02', category: 'Cement', item: 'Cement 50kg', qty: 95, unit: 'bags', unitRate: 1200, direction: 'out', note: '', voided: false },
    ];
    const sum1 = stockSummary(s, 'p', 10);
    expect(sum1.rows[0].qty).toBe(5);
    expect(sum1.rows[0].value).toBe(5 * 1200);
    expect(sum1.totalValue).toBe(6000);
    expect(sum1.low.length).toBe(1); // 5 ≤ 10
    s.stockEntries[1].voided = true;
    expect(stockSummary(s, 'p', 10).rows[0].qty).toBe(100); // voided out excluded
  });
  it('muster roll codes: P/½/A/L/H/W/D', () => {
    const s = demoState(); const p = s.projects[0];
    const month = s.attendance[0].date.slice(0, 7);
    const roll = musterRoll(s, p.id, month);
    expect(roll.rows.length).toBe(3);
    expect(roll.rows.flatMap(r => r.days.map(d => d.code)).filter(Boolean)).toContain('P');
    expect(roll.rows.flatMap(r => r.days.map(d => d.code)).filter(Boolean)).toContain('½');
    expect(roll.rows.flatMap(r => r.days.map(d => d.code)).filter(Boolean)).toContain('A');
  });
});

describe('Diya / Baqaya boxes (paid vs balance)', () => {
  it('demo mistri Rashid: kamai 7,500, diya 5,000, baqaya 2,500', () => {
    const s = demoState();
    const rashid = s.workers.find(w => w.type === 'mistri')!;
    const led = workerLedger(s, rashid.id);
    expect(led.earned).toBe(7500);
    expect(led.paid).toBe(5000);
    expect(led.balance).toBe(2500);
  });
  it('adding a payment from the ledger updates Diya and Baqaya instantly', () => {
    const s = demoState();
    const rashid = s.workers.find(w => w.type === 'mistri')!;
    s.workerPayments.unshift({ id: 'pay1', workerId: rashid.id, projectId: rashid.projectId, date: '2026-01-01', amount: 2500, type: 'weekly', method: 'Cash', note: '', voided: false });
    const led = workerLedger(s, rashid.id);
    expect(led.paid).toBe(7500);
    expect(led.balance).toBe(0);
    // voiding it (Removed section) restores the baqaya — never hard-deleted
    s.workerPayments[0].voided = true;
    expect(workerLedger(s, rashid.id).balance).toBe(2500);
  });
  it('overpaying shows negative balance = advance diya', () => {
    const s = demoState();
    const ali = s.workers.find(w => w.name.startsWith('Ali'))!;
    const led = workerLedger(s, ali.id); // earned 5,000, advance paid 2,000
    expect(led.paid).toBe(2000);
    expect(led.balance).toBe(3000);
    s.workerPayments.unshift({ id: 'pay2', workerId: ali.id, projectId: ali.projectId, date: '2026-01-01', amount: 4000, type: 'advance', method: 'Easypaisa', note: '', voided: false });
    expect(workerLedger(s, ali.id).balance).toBe(-1000);
  });
});

describe('Backfill attendance — Pichli Haazri ek click mein', () => {
  // 2026-12-07 is Monday, 2026-12-13 is Sunday (verified with date).
  const setup = () => {
    const s = emptyState();
    s.projects = [{ id: 'p1', name: 'Site', ownerId: 'o1', contractAmount: 100000, startDate: '2026-12-01', status: 'active', notes: '' }];
    s.workers = [
      { id: 'mistri', name: 'Rashid Mistri', phone: '', type: 'mistri', projectId: 'p1', kind: 'daily', dailyRate: 1500, lang: 'roman' },
      { id: 'late', name: 'Naya Mazdoor', phone: '', type: 'mazdoor', projectId: 'p1', kind: 'daily', dailyRate: 1000, lang: 'roman' },
    ];
    s.rateHistory = [
      { id: 'r1', workerId: 'mistri', rate: 1500, effectiveFrom: '2026-12-01' },
      { id: 'r2', workerId: 'late', rate: 1000, effectiveFrom: '2026-12-01' },
    ];
    return s;
  };
  it('date range + Full creates N records at the person rate; skip-Sunday drops Itwaar', () => {
    const s = setup();
    const plan = planBackfill(s, { workerId: 'late', from: '2026-12-07', to: '2026-12-13', mode: 'range', status: 'full', skipSundays: true });
    expect(plan.days.length).toBe(7);
    expect(plan.skippedSundayCount).toBe(1); // 13 Dec = Sunday
    expect(plan.createCount).toBe(6);
    expect(plan.totalAmount).toBe(6000); // 6 × Rs 1,000 (mazdoor rate)
    const ids = applyBackfillPlan(s, plan);
    expect(ids.length).toBe(6);
    expect(workerLedger(s, 'late').earned).toBe(6000);
    expect(s.attendance.some(a => a.date === '2026-12-13')).toBe(false);
  });
  it('copy pattern: statuses copied, amounts at TARGET rate (mistri 1500 → mazdoor 1000)', () => {
    const s = setup();
    const src: [string, 'full' | 'half' | 'absent' | 'overtime', number][] = [
      ['2026-12-07', 'full', 1500], ['2026-12-08', 'half', 750],
      ['2026-12-09', 'absent', 0], ['2026-12-10', 'overtime', 2063],
    ];
    for (const [date, status, amount] of src)
      s.attendance.push({ id: 'src-' + date, workerId: 'mistri', projectId: 'p1', date, status, overtimeHours: status === 'overtime' ? 2 : undefined, rateUsed: 1500, amount });
    const plan = planBackfill(s, { workerId: 'late', from: '2026-12-07', to: '2026-12-11', mode: 'copy', sourceWorkerId: 'mistri' });
    expect(plan.createCount).toBe(4);
    expect(plan.noSourceCount).toBe(1); // 11 Dec: source has no record
    expect(plan.days.map(d => d.status)).toEqual(['full', 'half', 'absent', 'overtime', 'full']);
    // Target amounts at Rs 1,000: 1000 + 500 + 0 + (1000 + 2×188 OT @1.5×) = 2,876
    expect(plan.days.filter(d => d.action === 'create').map(d => d.amount)).toEqual([1000, 500, 0, 1376]);
    expect(plan.totalAmount).toBe(2876);
    applyBackfillPlan(s, plan);
    expect(workerLedger(s, 'late').earned).toBe(2876);
    expect(workerLedger(s, 'mistri').earned).toBe(4313); // source untouched
  });
  it('existing days are skipped, never overwritten; locked (settlement) dates skipped with count', () => {
    const s = setup();
    s.attendance.push({ id: 'old', workerId: 'late', projectId: 'p1', date: '2026-12-08', status: 'half', rateUsed: 1000, amount: 500 });
    s.settlements.push({ id: 'set1', workerId: 'late', from: '2026-12-10', to: '2026-12-10', closedAt: '2026-12-11', unlocked: false });
    const plan = planBackfill(s, { workerId: 'late', from: '2026-12-07', to: '2026-12-11', mode: 'range', status: 'full', skipSundays: true });
    expect(plan.existingCount).toBe(1);
    expect(plan.lockedCount).toBe(1);
    expect(plan.createCount).toBe(3);
    applyBackfillPlan(s, plan);
    const kept = s.attendance.find(a => a.id === 'old')!;
    expect(kept.status).toBe('half'); expect(kept.amount).toBe(500); // unchanged
    expect(s.attendance.some(a => a.workerId === 'late' && a.date === '2026-12-10')).toBe(false);
    expect(workerLedger(s, 'late').earned).toBe(3500); // 500 old + 3×1000
  });
  it('batch Undo voids the whole backfill (never hard-deletes)', () => {
    const s = setup();
    const plan = planBackfill(s, { workerId: 'late', from: '2026-12-07', to: '2026-12-11', mode: 'range', status: 'half', skipSundays: false });
    const ids = applyBackfillPlan(s, plan);
    expect(ids.length).toBe(5);
    expect(workerLedger(s, 'late').earned).toBe(2500); // 5 × 500
    expect(voidAttendanceBatch(s, ids)).toBe(5);
    expect(workerLedger(s, 'late').earned).toBe(0);
    expect(s.attendance.filter(a => a.workerId === 'late').length).toBe(5); // still there, voided
    expect(removedItems(s).filter(i => i.collection === 'attendance').length).toBe(5); // restorable from Removed
  });
  it('rate history respected: old dates use the rate in force then', () => {
    const s = setup();
    s.rateHistory.push({ id: 'r3', workerId: 'late', rate: 1200, effectiveFrom: '2026-12-10' });
    s.workers.find(w => w.id === 'late')!.dailyRate = 1200;
    const plan = planBackfill(s, { workerId: 'late', from: '2026-12-09', to: '2026-12-10', mode: 'range', status: 'full', skipSundays: false });
    expect(plan.days.map(d => d.amount)).toEqual([1000, 1200]);
    expect(dateRange('2026-12-10', '2026-12-09').dates).toEqual([]);
  });
});

describe('Remove Person (Banda Hatayein) — soft-remove, hisaab mehfooz', () => {
  it('removed worker hides from active lists + pay run, data/balance intact, restore returns', () => {
    const s = demoState();
    const bilal = s.workers.find(w => w.name.startsWith('Bilal'))!;
    const before = workerLedger(s, bilal.id);
    expect(before.earned).toBe(2000); // 4 half days × 500, 1 absent
    bilal.archived = true; bilal.archivedAt = '2026-12-14T00:00:00.000Z';
    // Hidden from active lists (people / attendance / send queue all use activeWorkers)
    expect(activeWorkers(s).some(w => w.id === bilal.id)).toBe(false);
    // Pay run excludes him
    const run = buildPayRun(s, bilal.projectId, '2026-01-01', '2027-01-01', 'sat');
    expect(run.lines.some(l => l.workerId === bilal.id)).toBe(false);
    // History + balance untouched
    expect(workerLedger(s, bilal.id)).toEqual(before);
    expect(s.attendance.filter(a => a.workerId === bilal.id).length).toBe(5);
    // Appears in Removed section with balance, restorable
    const removed = removedItems(s).find(i => i.collection === 'workers' && i.id === bilal.id)!;
    expect(removed.person).toContain('Bilal');
    expect(removed.amount).toBe(before.balance);
    bilal.archived = false; bilal.archivedAt = undefined; // restore
    expect(activeWorkers(s).some(w => w.id === bilal.id)).toBe(true);
    expect(workerLedger(s, bilal.id).balance).toBe(before.balance);
    expect(removedItems(s).some(i => i.id === bilal.id)).toBe(false);
  });
  it('removed owner hides from active owners, remaining balance preserved in Removed', () => {
    const s = demoState();
    const owner = s.owners[0];
    owner.archived = true; owner.archivedAt = '2026-12-14T00:00:00.000Z';
    expect(activeOwners(s).length).toBe(0);
    const removed = removedItems(s).find(i => i.collection === 'owners' && i.id === owner.id)!;
    expect(removed.amount).toBe(1200000); // 15,00,000 contract − 3,00,000 received
    owner.archived = false;
    expect(activeOwners(s).length).toBe(1);
  });
});

describe('kul dihaadiyan + kul raqam + diya (2026-12-15)', () => {
  it('dihaadi count: Full=1 Half=½ fraction, OT=1, Double=2, Absent/unpaid leave=0', () => {
    const mk = (status: string, extra = {}) => ({ status, ...extra }) as never;
    expect(dihaadiOf(mk('full'))).toBe(1);
    expect(dihaadiOf(mk('half'))).toBe(0.5);
    expect(dihaadiOf(mk('fraction', { fraction: 0.25 }))).toBe(0.25);
    expect(dihaadiOf(mk('overtime', { overtimeHours: 3 }))).toBe(1);
    expect(dihaadiOf(mk('double'))).toBe(2);
    expect(dihaadiOf(mk('absent'))).toBe(0);
    expect(dihaadiOf(mk('leave'))).toBe(0);
    expect(dihaadiOf(mk('leave'), { leavePaid: true })).toBe(1);
    expect(fmtDihaadi(12)).toBe('12');
    expect(fmtDihaadi(2.5)).toBe('2½');
    expect(fmtDihaadi(0.25)).toBe('¼');
  });
  it('demo totals haath ke hisaab se: kul 12 dihaadi, Rs 14,500, diya 7,000, baqaya 7,500', () => {
    const s = demoState();
    const t = laborTotals(s);
    // Rashid mistri 5 full ×1500; Ali 5 full ×1000; Bilal 4 half + 1 absent
    expect(t.all).toMatchObject({ dihaadi: 12, earned: 14500, paid: 7000, baqaya: 7500, count: 3 });
    expect(t.mistri).toMatchObject({ dihaadi: 5, earned: 7500, paid: 5000, baqaya: 2500 });
    expect(t.mazdoor).toMatchObject({ dihaadi: 7, earned: 7000, paid: 2000, baqaya: 5000 });
    const bilal = s.workers.find(w => w.name.includes('Bilal'))!;
    expect(workerLedger(s, bilal.id).dihaadi).toBe(2); // 4 × ½, absent ginti mein nahi
    expect(buildLedgerRows(s, bilal.id).dihaadi).toBe(2);
  });
  it('removed banda aur voided record totals mein shamil nahi', () => {
    const s = demoState();
    const bilal = s.workers.find(w => w.name.includes('Bilal'))!;
    s.attendance.find(a => a.workerId === bilal.id && a.status === 'half')!.voided = true;
    expect(laborTotals(s).all.dihaadi).toBe(11.5);
    expect(laborTotals(s).all.earned).toBe(14000);
    bilal.archived = true;
    const t = laborTotals(s);
    expect(t.all).toMatchObject({ dihaadi: 10, earned: 12500, paid: 7000, baqaya: 5500, count: 2 });
    // supplier kabhi shamil nahi (demo cement store Rs 85,000)
    expect(t.all.earned).not.toBe(12500 + 85000);
  });
});

describe('badli banda — jagah par gaya, dihaadi asal ke khate mein (2026-12-15)', () => {
  it('badli naam lagne se raqam/balance/dihaadi nahi badalti, ledger row mein dikhta hai', () => {
    const s = demoState();
    const ali = s.workers.find(w => w.name.includes('Ali'))!;
    const before = workerLedger(s, ali.id);
    const rec = s.attendance.find(a => a.workerId === ali.id)!;
    rec.substituteName = 'Ahmed (beta)';
    const after = workerLedger(s, ali.id);
    expect(after).toMatchObject({ earned: before.earned, paid: before.paid, balance: before.balance, dihaadi: before.dihaadi });
    const row = buildLedgerRows(s, ali.id).rows.find(r => r.id === rec.id)!;
    expect(row.substituteName).toBe('Ahmed (beta)');
    expect(row.earned).toBe(1000); // Ali ke rate par, Ali ke khate mein
    // substitute ka apna khata nahi banta
    expect(s.workers.some(w => w.name.includes('Ahmed'))).toBe(false);
  });
  it('edit se badli naam badlo/hatao; field na ho to purana naam rehta hai', () => {
    const s = demoState();
    const ali = s.workers.find(w => w.name.includes('Ali'))!;
    const rec = { ...s.attendance.find(a => a.workerId === ali.id)!, substituteName: 'Ahmed' };
    expect(applyAttendanceEdit(rec, { status: 'half', substituteName: 'Usman' }).substituteName).toBe('Usman');
    expect(applyAttendanceEdit(rec, { status: 'half', substituteName: '' }).substituteName).toBeUndefined();
    expect(applyAttendanceEdit(rec, { status: 'half' }).substituteName).toBe('Ahmed');
    expect(applyAttendanceEdit(rec, { status: 'half', substituteName: 'Usman' }).amount).toBe(500);
  });
  it('WhatsApp message mein badli naam kabhi nahi jata; muster roll par nishan', () => {
    const s = demoState();
    const ali = s.workers.find(w => w.name.includes('Ali'))!;
    const rec = s.attendance.find(a => a.workerId === ali.id)!;
    rec.substituteName = 'Ahmed (beta)';
    const msg = buildMessage(s, ali.id, rec.date)!;
    expect(msg.text).not.toContain('Ahmed');
    const roll = musterRoll(s, ali.projectId, rec.date.slice(0, 7));
    const day = roll.rows.find(r => r.worker.id === ali.id)!.days[Number(rec.date.slice(8)) - 1];
    expect(day.sub).toBe('Ahmed (beta)');
    expect(day.code).toBe('P');
  });
});

describe('Sab ki Haazri — dashboard one-click batch', () => {
  const DATE = '2027-06-15'; // demo seed se door ki tareekh — aaj ki date jo bhi ho, takrao nahi
  it('list mein sirf mistri + mazdoor; supplier/contract/removed nahi; sab marked Full default', () => {
    const s = demoState();
    const bilal = s.workers.find(w => w.name.includes('Bilal'))!;
    s.workers.push({ id: 'ct', name: 'Contract Wala', phone: '', type: 'mazdoor', projectId: bilal.projectId, kind: 'contract', dailyRate: 0, contractTotal: 50000, lang: 'ur' });
    bilal.archived = true;
    expect(batchAttendanceWorkers(s).map(w => w.name)).toEqual(['Rashid Mistri (Demo)', 'Ali Mazdoor (Demo)']);
    const rows = defaultBatchRows(s, DATE);
    expect(rows.every(r => r.marked && r.status === 'full')).toBe(true);
  });
  it('ek click: sirf marked lagein, unmarked bilkul untouched, alag status ki raqam sahi', () => {
    const s = demoState();
    const rashid = s.workers.find(w => w.type === 'mistri')!;
    const ali = s.workers.find(w => w.name.includes('Ali'))!;
    const bilal = s.workers.find(w => w.name.includes('Bilal'))!;
    const rows = defaultBatchRows(s, DATE).map(r =>
      r.workerId === ali.id ? { ...r, status: 'half' as const }
      : r.workerId === bilal.id ? { ...r, marked: false } : r);
    const plan = planBatchAttendance(s, DATE, rows);
    expect(plan.markedCount).toBe(2);
    expect(plan.totalAmount).toBe(1500 + 500);
    const res = applyBatchAttendance(s, DATE, rows);
    expect(res.ok).toBe(true); expect(res.appliedCount).toBe(2);
    expect(s.attendance.find(a => a.workerId === rashid.id && a.date === DATE)?.amount).toBe(1500);
    expect(s.attendance.find(a => a.workerId === ali.id && a.date === DATE)?.amount).toBe(500);
    expect(s.attendance.some(a => a.workerId === bilal.id && a.date === DATE)).toBe(false);
  });
  it('Absent alag se: raqam 0 lekin record lagta hai', () => {
    const s = demoState();
    const ali = s.workers.find(w => w.name.includes('Ali'))!;
    const rows = defaultBatchRows(s, DATE).map(r => r.workerId === ali.id ? { ...r, status: 'absent' as const } : r);
    applyBatchAttendance(s, DATE, rows);
    const rec = s.attendance.find(a => a.workerId === ali.id && a.date === DATE)!;
    expect(rec.status).toBe('absent'); expect(rec.amount).toBe(0);
  });
  it('pehle se lagi haazri prefill + update, badli naam aur rateUsed mehfooz', () => {
    const s = demoState();
    const ali = s.workers.find(w => w.name.includes('Ali'))!;
    s.attendance.push({ id: 'old1', workerId: ali.id, projectId: ali.projectId, date: DATE, status: 'full', rateUsed: 900, amount: 900, substituteName: 'Ahmed (beta)', note: 'purana note' });
    const rows = defaultBatchRows(s, DATE);
    expect(rows.find(r => r.workerId === ali.id)?.status).toBe('full');
    const plan = planBatchAttendance(s, DATE, rows);
    expect(plan.rows.find(r => r.workerId === ali.id)?.existingStatus).toBe('full');
    applyBatchAttendance(s, DATE, rows.map(r => r.workerId === ali.id ? { ...r, status: 'half' as const } : r));
    const rec = s.attendance.find(a => a.id === 'old1')!;
    expect(rec.status).toBe('half'); expect(rec.amount).toBe(450); // purana rateUsed 900 ka aadha
    expect(rec.rateUsed).toBe(900);
    expect(rec.substituteName).toBe('Ahmed (beta)');
    expect(rec.note).toBe('purana note');
    expect(s.attendance.filter(a => a.workerId === ali.id && a.date === DATE)).toHaveLength(1);
  });
  it('voided record revive ho jata hai', () => {
    const s = demoState();
    const ali = s.workers.find(w => w.name.includes('Ali'))!;
    s.attendance.push({ id: 'v1', workerId: ali.id, projectId: ali.projectId, date: DATE, status: 'full', rateUsed: 1000, amount: 1000, voided: true });
    applyBatchAttendance(s, DATE, defaultBatchRows(s, DATE));
    const rec = s.attendance.find(a => a.id === 'v1')!;
    expect(rec.voided).toBe(false); expect(rec.amount).toBe(1000);
  });
  it('locked date: poora batch ruk jata hai, kuch save nahi hota', () => {
    const s = demoState();
    const ali = s.workers.find(w => w.name.includes('Ali'))!;
    s.settlements.push({ id: 'st1', workerId: ali.id, from: '2027-06-01', to: '2027-06-30', closedAt: DATE, unlocked: false });
    const before = s.attendance.length;
    const res = applyBatchAttendance(s, DATE, defaultBatchRows(s, DATE));
    expect(res.ok).toBe(false);
    expect(res.lockedNames).toEqual([ali.name]);
    expect(s.attendance.length).toBe(before);
    // Ali unmark kar dein to baqi lag jate hain
    const res2 = applyBatchAttendance(s, DATE, defaultBatchRows(s, DATE).map(r => r.workerId === ali.id ? { ...r, marked: false } : r));
    expect(res2.ok).toBe(true); expect(res2.appliedCount).toBe(2);
  });
  it('Undo poora batch: naye void, purane wapas exact', () => {
    const s = demoState();
    const ali = s.workers.find(w => w.name.includes('Ali'))!;
    const rashid = s.workers.find(w => w.type === 'mistri')!;
    s.attendance.push({ id: 'old2', workerId: ali.id, projectId: ali.projectId, date: DATE, status: 'half', rateUsed: 1000, amount: 500, substituteName: 'Ahmed' });
    const res = applyBatchAttendance(s, DATE, defaultBatchRows(s, DATE).map(r => r.workerId === ali.id ? { ...r, status: 'full' as const } : r));
    expect(s.attendance.find(a => a.id === 'old2')?.amount).toBe(1000);
    undoBatchAttendance(s, res.snapshot);
    const aliRec = s.attendance.find(a => a.id === 'old2')!;
    expect(aliRec.status).toBe('half'); expect(aliRec.amount).toBe(500); expect(aliRec.substituteName).toBe('Ahmed');
    const rashidRec = s.attendance.find(a => a.workerId === rashid.id && a.date === DATE)!;
    expect(rashidRec.voided).toBe(true); // hard-delete kabhi nahi
    expect(workerLedger(s, rashid.id).earned).toBe(7500);
  });
});
