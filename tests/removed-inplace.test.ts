import { describe, expect, it } from 'vitest';
import { laborTotals, removedItems, siteWorkers, activeWorkers, workerLedger, sharedExpenseTotal, projectTotals, buildLedgerRows } from '../src/lib/logic';
import { emptyState } from '../src/lib/store';
import type { AppState } from '../src/lib/types';

/** Removed cheez asal list mein NA dikhe, sirf Hatayi gayi mein jaye (v1.8.4). */
function base(): AppState {
  const s = emptyState();
  s.owners = [
    { id: 'o1', name: 'Ali Ahmad', phone: '', address: '', notes: '', lang: 'ur' },
    { id: 'o2', name: 'Fatima', phone: '', address: '', notes: '', lang: 'ur' },
  ];
  s.projects = [
    { id: 'p1', name: 'Ali Ahmad Bhagiwal', ownerId: 'o1', contractAmount: 100000, startDate: '2026-12-01', status: 'active', notes: '' },
    { id: 'p2', name: 'Fatima ka Ghar', ownerId: 'o2', contractAmount: 500000, startDate: '2026-12-01', status: 'active', notes: '' },
  ];
  s.workers = [
    { id: 'w1', personId: 'w1', name: 'Muhammad Azam', phone: '03001234567', type: 'mistri', projectId: 'p1', kind: 'daily', dailyRate: 2400, lang: 'ur' },
    { id: 'w1b', personId: 'w1', name: 'Muhammad Azam', phone: '03001234567', type: 'mistri', projectId: 'p2', kind: 'daily', dailyRate: 2600, lang: 'ur' },
    { id: 'w2', personId: 'w2', name: 'Ali Mazdoor', phone: '', type: 'mazdoor', projectId: 'p1', kind: 'daily', dailyRate: 1000, lang: 'ur' },
  ];
  s.attendance = [
    { id: 'a1', workerId: 'w1', projectId: 'p1', date: '2026-12-10', status: 'full', rateUsed: 2400, amount: 2400 },
    { id: 'a2', workerId: 'w1', projectId: 'p1', date: '2026-12-11', status: 'full', rateUsed: 2400, amount: 2400, voided: true },
    { id: 'a3', workerId: 'w2', projectId: 'p1', date: '2026-12-10', status: 'full', rateUsed: 1000, amount: 1000 },
  ];
  s.workerPayments = [
    { id: 'wp1', workerId: 'w1', projectId: 'p1', date: '2026-12-12', amount: 2000, type: 'weekly', note: '', voided: false },
    { id: 'wp2', workerId: 'w1', projectId: 'p1', date: '2026-12-12', amount: 500, type: 'advance', note: '', voided: true },
  ];
  s.ownerPayments = [
    { id: 'op1', projectId: 'p1', ownerId: 'o1', date: '2026-12-09', amount: 30000, method: 'Cash', note: '', voided: false },
    { id: 'op2', projectId: 'p1', ownerId: 'o1', date: '2026-12-09', amount: 30000, method: 'Cash', note: '', voided: true },
  ];
  s.sharedExpenses = [
    { id: 'se1', projectId: 'p1', date: '2026-12-10', item: 'Chai', amount: 500, note: '', voided: false },
    { id: 'se2', projectId: 'p1', date: '2026-12-10', item: 'Rassi', amount: 700, note: '', voided: true },
    { id: 'se3', projectId: 'p2', date: '2026-12-10', item: 'Chai', amount: 300, note: '', voided: true },
  ];
  return s;
}

describe('Removed asal list se gayab, Hatayi gayi mein (v1.8.4)', () => {
  it('removed member asal Log list mein nahi, sirf Hatayi gayi mein', () => {
    const s = base();
    s.workers[0].archived = true; s.workers[0].archivedAt = '2026-12-20T00:00:00.000Z';
    // asal list mein nazar nahi aata
    expect(activeWorkers(s).filter(w => w.projectId === 'p1').map(w => w.id)).toEqual(['w2']);
    // Hatayi gayi mein sirf apni site ka removed member
    expect(removedItems(s, 'p1').filter(i => i.collection === 'workers').map(i => i.id)).toEqual(['w1']);
    expect(removedItems(s, 'p2').filter(i => i.collection === 'workers')).toEqual([]);
    // active count aur totals mein removed nahi
    expect(siteWorkers(s, 'p1').map(w => w.id)).toEqual(['w2']);
    const t = laborTotals(s, 'p1');
    expect(t.all.count).toBe(1);
    expect(t.all.earned).toBe(1000); // sirf Ali Mazdoor, Azam ki 2400 nahi
    // doosri site par asar nahi: wahan Azam active hai
    expect(siteWorkers(s, 'p2').map(w => w.id)).toEqual(['w1b']);
    expect(activeWorkers(s).filter(w => w.projectId === 'p2').map(w => w.id)).toEqual(['w1b']);
    // restore karne se wapas count mein
    s.workers[0].archived = false;
    expect(siteWorkers(s, 'p1')).toHaveLength(2);
    expect(laborTotals(s, 'p1').all.earned).toBe(3400);
  });

  it('voided attendance/payment hisaab mein nahi, Hatayi gayi mein hai', () => {
    const s = base();
    const led = workerLedger(s, 'w1');
    expect(led).toMatchObject({ dihaadi: 1, earned: 2400, paid: 2000, balance: 400 });
    const rows = buildLedgerRows(s, 'w1').rows;
    const voidAtt = rows.find(r => r.id === 'a2');
    expect(voidAtt).toMatchObject({ date: '2026-12-11', voided: true, earned: 0 });
    const voidPay = rows.find(r => r.id === 'wp2');
    expect(voidPay).toMatchObject({ date: '2026-12-12', voided: true, paid: 0 });
    // restore (voided=false) se hisaab wapas
    s.attendance[1].voided = false; s.workerPayments[1].voided = false;
    expect(workerLedger(s, 'w1')).toMatchObject({ dihaadi: 2, earned: 4800, paid: 2500, balance: 2300 });
  });

  it('malik payment + mushtarka voided totals mein nahi, Hatayi gayi mein site-wise', () => {
    const s = base();
    expect(projectTotals(s, s.projects[0]).received).toBe(30000); // voided 30000 dobara nahi
    expect(sharedExpenseTotal(s, 'p1')).toBe(500);
    const removedP1 = removedItems(s, 'p1');
    expect(removedP1.map(i => i.collection + ':' + i.id).sort()).toEqual(
      ['attendance:a2', 'ownerPayments:op2', 'sharedExpenses:se2', 'workerPayments:wp2']);
    // doosri site ki removed cheez is site mein nahi dikhti
    expect(removedItems(s, 'p2').map(i => i.id)).toEqual(['se3']);
  });
});
