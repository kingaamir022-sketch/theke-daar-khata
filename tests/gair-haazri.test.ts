import { describe, expect, it } from 'vitest';
import { applyBackfillPlan, applyBatchAttendance, buildLedgerRows, buildMessage, dayAttendanceGroups, planBackfill, planBatchAttendance, workerLedger } from '../src/lib/logic';
import { buildExcelSheets } from '../src/lib/excel';
import { emptyState } from '../src/lib/store';
import type { AppState } from '../src/lib/types';

function seed(): AppState {
  const s = emptyState();
  s.owners = [{ id: 'o1', name: 'Ali Ahmad', phone: '', address: '', notes: '', lang: 'ur' }];
  s.projects = [{ id: 'p1', name: 'Ali Ahmad Bhagiwal', ownerId: 'o1', contractAmount: 0, startDate: '2026-12-01', status: 'active', notes: '' }];
  s.workers = [
    { id: 'w1', name: 'Muhammad Azam', phone: '03001', type: 'mistri', projectId: 'p1', kind: 'daily', dailyRate: 2400, lang: 'roman' },
    { id: 'w2', name: 'Muhammad Mustafa', phone: '03002', type: 'mazdoor', projectId: 'p1', kind: 'daily', dailyRate: 1200, lang: 'roman' },
    { id: 'w3', name: 'Muhammad Amjad', phone: '03003', type: 'mistri', projectId: 'p1', kind: 'daily', dailyRate: 2400, lang: 'roman' },
    { id: 'w4', name: 'Ali Ahmad', phone: '', type: 'mazdoor', projectId: 'p1', kind: 'daily', dailyRate: 1200, lang: 'ur' }, // malik record
  ];
  s.attendance = [
    { id: 'a1', workerId: 'w1', projectId: 'p1', date: '2027-01-02', status: 'full', rateUsed: 2400, amount: 2400 },
    { id: 'a2', workerId: 'w2', projectId: 'p1', date: '2027-01-02', status: 'absent', rateUsed: 1200, amount: 0, absentReason: 'Bimar tha' },
    // purani absent baghair wajah
    { id: 'a3', workerId: 'w2', projectId: 'p1', date: '2027-01-01', status: 'absent', rateUsed: 1200, amount: 0 },
    { id: 'a4', workerId: 'w1', projectId: 'p1', date: '2027-01-01', status: 'half', rateUsed: 2400, amount: 1200 },
  ];
  return s;
}

describe('Haazir / Gair Haazir alag + chuti wajah lazmi (v1.8.8)', () => {
  it('us din ki haazir list mein sirf haazir, gair haazir alag, baqi alag; malik kahin nahi', () => {
    const g = dayAttendanceGroups(seed(), '2027-01-02', 'p1');
    expect(g.present.map(x => x.worker.name)).toEqual(['Muhammad Azam']);
    expect(g.absent.map(x => x.worker.name)).toEqual(['Muhammad Mustafa']);
    expect(g.absent[0].rec.absentReason).toBe('Bimar tha');
    expect(g.unmarked.map(w => w.name)).toEqual(['Muhammad Amjad']);
  });

  it('Sab ki Haazri: wajah baghair nayi absent save nahi hoti, kuch bhi nahi lagta', () => {
    const s = seed();
    const rows = [
      { workerId: 'w1', marked: true, status: 'full' as const },
      { workerId: 'w3', marked: true, status: 'absent' as const },
    ];
    const plan = planBatchAttendance(s, '2027-01-03', rows);
    expect(plan.missingReasonNames).toEqual(['Muhammad Amjad']);
    const res = applyBatchAttendance(s, '2027-01-03', rows);
    expect(res.ok).toBe(false);
    expect(s.attendance.some(a => a.date === '2027-01-03')).toBe(false);
  });

  it('wajah ke saath absent save hoti hai aur hisaab nahi badalta', () => {
    const s = seed();
    const before = workerLedger(s, 'w3').balance;
    const res = applyBatchAttendance(s, '2027-01-03', [
      { workerId: 'w3', marked: true, status: 'absent', absentReason: 'Ghar ka kaam' },
    ]);
    expect(res.ok).toBe(true);
    const rec = s.attendance.find(a => a.workerId === 'w3' && a.date === '2027-01-03')!;
    expect(rec.absentReason).toBe('Ghar ka kaam');
    expect(rec.amount).toBe(0);
    expect(workerLedger(s, 'w3').balance).toBe(before);
  });

  it('purani absent baghair wajah waisi hi — dobara apply par wajah nahi mangti', () => {
    const s = seed();
    const plan = planBatchAttendance(s, '2027-01-01', [
      { workerId: 'w2', marked: true, status: 'absent' },
    ]);
    expect(plan.missingReasonNames).toEqual([]);
    expect(applyBatchAttendance(s, '2027-01-01', [{ workerId: 'w2', marked: true, status: 'absent' }]).ok).toBe(true);
  });

  it('backfill absent baghair wajah nahi lagti, wajah ke saath lagti hai', () => {
    const s = seed();
    const noReason = planBackfill(s, { workerId: 'w3', from: '2026-12-28', to: '2026-12-29', mode: 'range', status: 'absent', skipSundays: false });
    expect(noReason.createCount).toBe(0);
    expect(noReason.noReasonCount).toBe(2);
    const withReason = planBackfill(s, { workerId: 'w3', from: '2026-12-28', to: '2026-12-29', mode: 'range', status: 'absent', skipSundays: false, absentReason: 'Barish' });
    expect(withReason.createCount).toBe(2);
    applyBackfillPlan(s, withReason);
    expect(s.attendance.filter(a => a.workerId === 'w3').every(a => a.absentReason === 'Barish')).toBe(true);
  });

  it('ledger + Excel mein wajah dikhti hai', () => {
    const s = seed();
    const row = buildLedgerRows(s, 'w2').rows.find(r => r.date === '2027-01-02')!;
    expect(row.absentReason).toBe('Bimar tha');
    const flat = buildExcelSheets(s).flatMap(sh => sh.rows.flat()).join(' ');
    expect(flat).toContain('Bimar tha');
    expect(flat).toContain('چھٹی کی وجہ');
  });

  it('WhatsApp mein sirf apni wajah, doosre ki kabhi nahi', () => {
    const s = seed();
    const mine = buildMessage(s, 'w2', '2027-01-02')!;
    expect(mine.text).toContain('Bimar tha');
    const other = buildMessage(s, 'w1', '2027-01-02')!;
    expect(other.text).not.toContain('Bimar tha');
    expect(other.text).not.toContain('Muhammad Mustafa');
  });
});
