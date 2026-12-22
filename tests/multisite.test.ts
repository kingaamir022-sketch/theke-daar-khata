import { describe, expect, it } from 'vitest';
import { addWorkerToSite, duplicateWorkerGroups, existingWorkersForSite, findLikelyDuplicate, laborTotals, mergeAllDuplicateWorkers, otherSiteNames, personIdOf, siteWorkers, workerLedger } from '../src/lib/logic';
import { buildExcelSheets } from '../src/lib/excel';
import { emptyState, normalizeState } from '../src/lib/store';
import type { AppState } from '../src/lib/types';

/** Ek banda (Azam) pehli site mein; doosri site mein bhi add hona hai. */
function base(): AppState {
  const s = emptyState();
  s.owners = [
    { id: 'o1', name: 'Ali Ahmad', phone: '', address: '', notes: '', lang: 'ur' },
    { id: 'o2', name: 'Fatima', phone: '', address: '', notes: '', lang: 'ur' },
  ];
  s.projects = [
    { id: 'p1', name: 'Ali Ahmad Bhagiwal', ownerId: 'o1', contractAmount: 0, startDate: '2026-12-01', status: 'active', notes: '' },
    { id: 'p2', name: 'Fatima ka Ghar', ownerId: 'o2', contractAmount: 500000, startDate: '2026-12-01', status: 'active', notes: '' },
  ];
  s.workers = [
    { id: 'w1', personId: 'w1', name: 'Muhammad Azam', phone: '03001234567', type: 'mistri', projectId: 'p1', kind: 'daily', dailyRate: 2400, lang: 'ur' },
    { id: 'w2', personId: 'w2', name: 'Ali Mazdoor', phone: '', type: 'mazdoor', projectId: 'p2', kind: 'daily', dailyRate: 1000, lang: 'ur' },
  ];
  s.attendance = [
    { id: 'a1', workerId: 'w1', projectId: 'p1', date: '2026-12-10', status: 'full', rateUsed: 2400, amount: 2400 },
    { id: 'a2', workerId: 'w1', projectId: 'p1', date: '2026-12-11', status: 'full', rateUsed: 2400, amount: 2400 },
  ];
  s.workerPayments = [
    { id: 'wp1', workerId: 'w1', projectId: 'p1', date: '2026-12-12', amount: 2000, type: 'weekly', note: '', voided: false },
  ];
  return s;
}

describe('Ek banda kai sites (v1.8.3) — data har site ka alag', () => {
  it('doosri site mein add: ek pehchan, alag khata, alag rate', () => {
    const s = base();
    expect(existingWorkersForSite(s, 'p2').map(w => w.id)).toEqual(['w1']);
    const w = addWorkerToSite(s, 'w1', 'p2', { rate: 2600, newId: 'w1b' });
    expect(w).toBeTruthy();
    expect(personIdOf(w!)).toBe('w1');
    expect(w!.dailyRate).toBe(2600);
    expect(siteWorkers(s, 'p1').map(x => x.id)).toEqual(['w1']);
    expect(siteWorkers(s, 'p2').map(x => x.id).sort()).toEqual(['w1b', 'w2']);
    expect(otherSiteNames(s, w!)).toEqual(['Ali Ahmad Bhagiwal']);
    // dobara add nahi hota, aur options mein bhi nahi aata
    expect(addWorkerToSite(s, 'w1', 'p2')).toBeUndefined();
    expect(existingWorkersForSite(s, 'p2')).toEqual([]);
  });

  it('haazri/paisa/totals mix nahi: har site ka hisaab apna', () => {
    const s = base();
    const w = addWorkerToSite(s, 'w1', 'p2', { rate: 2600, newId: 'w1b' })!;
    s.attendance.push({ id: 'a3', workerId: w.id, projectId: 'p2', date: '2026-12-10', status: 'half', rateUsed: 2600, amount: 1300 });
    s.workerPayments.push({ id: 'wp2', workerId: w.id, projectId: 'p2', date: '2026-12-12', amount: 500, type: 'advance', note: '', voided: false });
    const l1 = workerLedger(s, 'w1'); const l2 = workerLedger(s, 'w1b');
    expect(l1).toMatchObject({ dihaadi: 2, earned: 4800, paid: 2000, balance: 2800 });
    expect(l2).toMatchObject({ dihaadi: 0.5, earned: 1300, paid: 500, balance: 800 });
    const t1 = laborTotals(s, 'p1'); const t2 = laborTotals(s, 'p2');
    expect(t1.all).toMatchObject({ dihaadi: 2, earned: 4800, paid: 2000, count: 1 });
    expect(t1.workingDays).toBe(2);
    expect(t2.all).toMatchObject({ dihaadi: 0.5, earned: 1300, paid: 500, count: 2 });
    expect(t2.workingDays).toBe(0.5); // p1 ke din p2 mein nahi gine
  });

  it('duplicate nizam nahi toota: do sites wala banda merge nahi hota, ek site duplicate merge hota hai', () => {
    const s = base();
    addWorkerToSite(s, 'w1', 'p2', { rate: 2400, newId: 'w1b' });
    expect(duplicateWorkerGroups(s)).toEqual([]);
    expect(mergeAllDuplicateWorkers(s)).toBe(0);
    expect(siteWorkers(s, 'p2')).toHaveLength(2);
    // ek hi site mein wohi banda do dafa = duplicate, merge hoga
    s.workers.push({ id: 'w1c', name: 'Muhammad Azam', phone: '+92 300 1234567', type: 'mistri', projectId: 'p1', kind: 'daily', dailyRate: 2400, lang: 'ur' });
    expect(duplicateWorkerGroups(s)).toHaveLength(1);
    expect(mergeAllDuplicateWorkers(s)).toBe(1);
    expect(siteWorkers(s, 'p1').map(x => x.id)).toEqual(['w1']);
    expect(siteWorkers(s, 'p2')).toHaveLength(2); // doosri site wala khata mehfooz
  });

  it('add warning sirf isi site par; doosri site wala banda rok nahi', () => {
    const s = base();
    expect(findLikelyDuplicate(s, { name: 'Muhammad Azam', phone: '03001234567', projectId: 'p2', type: 'mistri', rate: 2400 })).toBeUndefined();
    expect(findLikelyDuplicate(s, { name: 'Muhammad Azam', phone: '03001234567', projectId: 'p1', type: 'mistri', rate: 2400 })?.id).toBe('w1');
  });

  it('purana data migration: naam+mobile ek, sites alag = ek banda, hisaab same', () => {
    const s = base();
    delete s.workers[0].personId;
    s.workers.push({ id: 'w9', name: 'Muhammad Azam', phone: '923001234567', type: 'mistri', projectId: 'p2', kind: 'daily', dailyRate: 2600, lang: 'ur' });
    s.attendance.push({ id: 'a9', workerId: 'w9', projectId: 'p2', date: '2026-12-10', status: 'full', rateUsed: 2600, amount: 2600 });
    const n = normalizeState(structuredClone(s));
    const azams = n.workers.filter(w => w.name === 'Muhammad Azam' && !w.archived);
    expect(azams).toHaveLength(2); // merge nahi hue
    expect(new Set(azams.map(personIdOf)).size).toBe(1); // pehchan ek
    expect(workerLedger(n, 'w1').earned).toBe(4800);
    expect(workerLedger(n, 'w9').earned).toBe(2600);
  });

  it('Excel: har site sheet mein sirf usi site ka khata', () => {
    const s = base();
    const w = addWorkerToSite(s, 'w1', 'p2', { rate: 2600, newId: 'w1b' })!;
    s.attendance.push({ id: 'a3', workerId: w.id, projectId: 'p2', date: '2026-12-10', status: 'full', rateUsed: 2600, amount: 2600 });
    const sheets = buildExcelSheets(s);
    const flat = (name: string) => JSON.stringify(sheets.find(x => x.name.includes(name))?.rows ?? []);
    expect(flat('Ali Ahmad')).toContain('4800');
    expect(flat('Ali Ahmad')).not.toContain('2600');
    expect(flat('Fatima')).toContain('2600');
    expect(flat('Fatima')).not.toContain('4800');
  });
});
