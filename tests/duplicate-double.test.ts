import { describe, expect, it } from 'vitest';
import { activeProjects, dedupeById, mergeDuplicateOwners, mergeDuplicateSites, projectTotals, removedItems, sharedExpenseTotal, voidExactDuplicateRecords, workerLedger } from '../src/lib/logic';
import { emptyState, normalizeState } from '../src/lib/store';
import type { AppState } from '../src/lib/types';

/** Cheezein double na hon: double-tap, sync-echo, refresh/reopen (v1.8.4). */
function base(): AppState {
  const s = emptyState();
  s.owners = [{ id: 'o1', name: 'Ali Ahmad', phone: '03001234567', address: '', notes: '', lang: 'ur' }];
  s.projects = [{ id: 'p1', name: 'Ali Ahmad Bhagiwal', ownerId: 'o1', contractAmount: 100000, startDate: '2026-12-01', status: 'active', notes: '' }];
  s.workers = [{ id: 'w1', personId: 'w1', name: 'Muhammad Azam', phone: '03001234567', type: 'mistri', projectId: 'p1', kind: 'daily', dailyRate: 2400, lang: 'ur' }];
  s.attendance = [{ id: 'a1', workerId: 'w1', projectId: 'p1', date: '2026-12-10', status: 'full', rateUsed: 2400, amount: 2400 }];
  s.ownerPayments = [{ id: 'op1', projectId: 'p1', ownerId: 'o1', date: '2026-12-09', amount: 30000, method: 'Cash', note: '', voided: false }];
  s.workerPayments = [{ id: 'wp1', workerId: 'w1', projectId: 'p1', date: '2026-12-12', amount: 2000, type: 'weekly', note: '', voided: false }];
  s.sharedExpenses = [{ id: 'se1', projectId: 'p1', date: '2026-12-10', item: 'Chai', amount: 500, note: '', voided: false }];
  s.expenses = [{ id: 'e1', projectId: 'p1', date: '2026-12-10', category: 'Cement', amount: 85000, note: '', voided: false }];
  return s;
}
const counts = (s: AppState) => ({
  owners: s.owners.filter(o => !o.archived).length,
  sites: activeProjects(s).length,
  workers: s.workers.filter(w => !w.archived).length,
  att: s.attendance.filter(a => !a.voided).length,
  received: projectTotals(s, activeProjects(s)[0]).received,
  mushtarka: sharedExpenseTotal(s, 'p1'),
  balance: workerLedger(s, 'w1').balance,
});

describe('Double nahi hoga (v1.8.4)', () => {
  it('double-save: bilkul wohi record dobara = doosra void, hisaab same', () => {
    const s = base();
    // double-tap / doosri device se wohi cheez naye id ke saath
    s.ownerPayments.push({ ...s.ownerPayments[0], id: 'op1-dup' });
    s.workerPayments.push({ ...s.workerPayments[0], id: 'wp1-dup' });
    s.sharedExpenses!.push({ ...s.sharedExpenses![0], id: 'se1-dup' });
    s.expenses.push({ ...s.expenses[0], id: 'e1-dup' });
    s.variations.push(
      { id: 'v1', projectId: 'p1', date: '2026-12-10', description: 'Extra kamra', amount: 50000, voided: false },
      { id: 'v1-dup', projectId: 'p1', date: '2026-12-10', description: 'Extra kamra', amount: 50000, voided: false });
    expect(voidExactDuplicateRecords(s)).toBe(5);
    expect(counts(s)).toMatchObject({ received: 30000, mushtarka: 500, balance: 400 });
    expect(projectTotals(s, s.projects[0]).variations).toBe(50000);
    // dobara chalane par kuch nahi badalta
    expect(voidExactDuplicateRecords(s)).toBe(0);
    // void hue Hatayi gayi mein hain, restore mumkin
    expect(removedItems(s, 'p1').map(i => i.id).sort()).toEqual(['e1-dup', 'op1-dup', 'se1-dup', 'v1-dup', 'wp1-dup']);
  });

  it('sync-echo: wohi id dobara aaye to ek record; refresh par count same', () => {
    const s = base();
    const echo = structuredClone(s);
    // doosri device se poora data wapas merge jaisa echo
    s.workers.push(...structuredClone(echo.workers));
    s.attendance.push(...structuredClone(echo.attendance));
    s.ownerPayments.push(...structuredClone(echo.ownerPayments));
    s.sharedExpenses!.push(...structuredClone(echo.sharedExpenses!));
    expect(dedupeById(s)).toBe(4);
    const once = normalizeState(structuredClone(s));
    const twice = normalizeState(structuredClone(once)); // refresh / app dobara khulna
    expect(counts(twice)).toEqual(counts(once));
    expect(counts(twice)).toMatchObject({ owners: 1, sites: 1, workers: 1, att: 1, received: 30000, mushtarka: 500 });
  });

  it('duplicate site + malik merge: ek site, ek malik, hisaab same', () => {
    const s = base();
    s.owners.push({ id: 'o1-dup', name: 'Ali  Ahmad', phone: '+92 300 1234567', address: '', notes: '', lang: 'ur' });
    s.projects.push({ id: 'p1-dup', name: 'Ali Ahmad Bhagiwal', ownerId: 'o1-dup', contractAmount: 100000, startDate: '2026-12-01', status: 'active', notes: '' });
    s.sharedExpenses!.push({ id: 'se9', projectId: 'p1-dup', date: '2026-12-11', item: 'Rassi', amount: 700, note: '', voided: false });
    expect(mergeDuplicateOwners(s)).toBe(1);
    expect(mergeDuplicateSites(s)).toBe(1);
    expect(activeProjects(s).map(p => p.id)).toEqual(['p1']);
    expect(s.owners.filter(o => !o.archived)).toHaveLength(1);
    expect(sharedExpenseTotal(s, 'p1')).toBe(1200); // duplicate site ka kharcha asal site mein, ghayab nahi
    expect(mergeDuplicateSites(s)).toBe(0);
    expect(mergeDuplicateOwners(s)).toBe(0);
  });

  it('normalize dobara dobara: count kabhi nahi badalta', () => {
    const s = base();
    s.ownerPayments.push({ ...s.ownerPayments[0], id: 'op-dup' });
    s.workers.push({ ...s.workers[0], id: 'w-dup' });
    s.attendance.push({ ...s.attendance[0], id: 'a-dup' });
    const n1 = normalizeState(structuredClone(s));
    const n2 = normalizeState(structuredClone(n1));
    const n3 = normalizeState(structuredClone(n2));
    expect(counts(n3)).toEqual(counts(n1));
    expect(counts(n3)).toMatchObject({ workers: 1, att: 1, received: 30000 });
  });
});
