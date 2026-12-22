import { describe, expect, it } from 'vitest';
import { ageingReport, defaultBatchRows, ensureSiteLinks, laborTotals, moveWorkerToSite, projectTotals, resolveSiteId, siteMembers, siteSummary, workerLedger } from '../src/lib/logic';
import { buildExcelSheets } from '../src/lib/excel';
import { monthlyReport } from '../src/lib/phase23';
import { emptyState, normalizeState } from '../src/lib/store';
import type { AppState } from '../src/lib/types';

/** Do makan: Ahmed ka ghar (Rashid mistri) + Fatima ka ghar (Ali mazdoor). */
function twoSites(): AppState {
  const s = emptyState();
  s.owners = [
    { id: 'o1', name: 'Ahmed Malik', phone: '03001', address: '', notes: '', lang: 'ur' },
    { id: 'o2', name: 'Fatima Malik', phone: '03002', address: '', notes: '', lang: 'ur' },
  ];
  s.projects = [
    { id: 'p1', name: 'Ahmed ka Ghar', ownerId: 'o1', contractAmount: 1000000, startDate: '2026-12-01', status: 'active', notes: '' },
    { id: 'p2', name: 'Fatima ka Ghar', ownerId: 'o2', contractAmount: 500000, startDate: '2026-12-01', status: 'active', notes: '' },
  ];
  s.workers = [
    { id: 'w1', name: 'Rashid Mistri', phone: '', type: 'mistri', projectId: 'p1', kind: 'daily', dailyRate: 1500, lang: 'ur' },
    { id: 'w2', name: 'Ali Mazdoor', phone: '', type: 'mazdoor', projectId: 'p2', kind: 'daily', dailyRate: 1000, lang: 'ur' },
  ];
  s.attendance = [
    { id: 'a1', workerId: 'w1', projectId: 'p1', date: '2026-12-10', status: 'full', rateUsed: 1500, amount: 1500 },
    { id: 'a2', workerId: 'w1', projectId: 'p1', date: '2026-12-11', status: 'half', rateUsed: 1500, amount: 750 },
    { id: 'a3', workerId: 'w2', projectId: 'p2', date: '2026-12-10', status: 'full', rateUsed: 1000, amount: 1000 },
  ];
  s.workerPayments = [
    { id: 'wp1', workerId: 'w1', projectId: 'p1', date: '2026-12-12', amount: 2000, type: 'weekly', note: '', voided: false },
    { id: 'wp2', workerId: 'w2', projectId: 'p2', date: '2026-12-12', amount: 400, type: 'advance', note: '', voided: false },
  ];
  s.ownerPayments = [
    { id: 'op1', projectId: 'p1', ownerId: 'o1', date: '2026-12-05', amount: 300000, method: 'Cash', note: '', voided: false },
    { id: 'op2', projectId: 'p2', ownerId: 'o2', date: '2026-12-06', amount: 100000, method: 'Bank', note: '', voided: false },
  ];
  s.expenses = [
    { id: 'e1', projectId: 'p1', date: '2026-12-07', category: 'Cement', amount: 50000, note: '', voided: false },
    { id: 'e2', projectId: 'p2', date: '2026-12-07', category: 'Steel', amount: 20000, note: '', voided: false },
  ];
  return s;
}

describe('Site-wise system (v1.7.0) — har makan alag', () => {
  it('members sirf apni site ke', () => {
    const s = twoSites();
    expect(siteMembers(s, 'p1').map(w => w.name)).toEqual(['Rashid Mistri']);
    expect(siteMembers(s, 'p2').map(w => w.name)).toEqual(['Ali Mazdoor']);
  });

  it('totals alag alag: dihaadi, kamai, diya, baqaya mix nahi', () => {
    const s = twoSites();
    const t1 = laborTotals(s, 'p1'); const t2 = laborTotals(s, 'p2');
    expect(t1.all).toMatchObject({ dihaadi: 1.5, earned: 2250, paid: 2000, baqaya: 250, count: 1 });
    expect(t2.all).toMatchObject({ dihaadi: 1, earned: 1000, paid: 400, baqaya: 600, count: 1 });
    expect(laborTotals(s).all.earned).toBe(3250); // kul phir bhi sahi
  });

  it('site summary: malik se mila + baqaya lena har makan ka alag', () => {
    const s = twoSites();
    const a = siteSummary(s, s.projects[0]); const b = siteSummary(s, s.projects[1]);
    expect(a).toMatchObject({ received: 300000, remaining: 700000, memberCount: 1, paidToMembers: 2000, baqayaMembers: 250, material: 50000 });
    expect(b).toMatchObject({ received: 100000, remaining: 400000, memberCount: 1, paidToMembers: 400, baqayaMembers: 600, material: 20000 });
    expect(a.owner?.name).toBe('Ahmed Malik'); expect(b.owner?.name).toBe('Fatima Malik');
  });

  it('Sab ki Haazri sirf chuni site ke member', () => {
    const s = twoSites();
    expect(defaultBatchRows(s, '2026-12-13', 'p1').map(r => r.workerId)).toEqual(['w1']);
    expect(defaultBatchRows(s, '2026-12-13', 'p2').map(r => r.workerId)).toEqual(['w2']);
  });

  it('monthly report + ageing site ke hisaab se', () => {
    const s = twoSites();
    expect(monthlyReport(s, '2026-12', 'p1')).toMatchObject({ cashIn: 300000, labor: 2250, material: 50000 });
    expect(monthlyReport(s, '2026-12', 'p2')).toMatchObject({ cashIn: 100000, labor: 1000, material: 20000 });
    const age1 = ageingReport(s, '2026-12-20', 'p1').map(r => r.name);
    expect(age1).toContain('Rashid Mistri'); expect(age1).not.toContain('Ali Mazdoor');
    expect(age1).toContain('Ahmed Malik'); expect(age1).not.toContain('Fatima Malik');
  });

  it('Excel: har makan ki alag sheet, sirf usi ke member + malik ke paisay', () => {
    const s = twoSites();
    const sheets = buildExcelSheets(s);
    expect(sheets.map(x => x.name)).toEqual(['Summary', 'Ahmed ka Ghar', 'Fatima ka Ghar', '_data']);
    const ahmed = sheets[1].rows.map(r => r.join('|')).join('\n');
    const fatima = sheets[2].rows.map(r => r.join('|')).join('\n');
    expect(ahmed).toContain('Rashid Mistri'); expect(ahmed).not.toContain('Ali Mazdoor');
    expect(fatima).toContain('Ali Mazdoor'); expect(fatima).not.toContain('Rashid Mistri');
    // malik se aa chuke paisay + baqaya lena sheet mein number ke saath
    expect(sheets[1].rows.find(r => String(r[0]).includes('Received from owner'))?.[1]).toBe(300000);
    expect(sheets[1].rows.find(r => String(r[0]).includes('Remaining to receive'))?.[1]).toBe(700000);
    expect(sheets[2].rows.find(r => String(r[0]).includes('Received from owner'))?.[1]).toBe(100000);
    // member ka pay kiya + rehta hai
    const rashid = sheets[1].rows.find(r => r[0] === 'Rashid Mistri');
    expect(rashid?.[6]).toBe(2000); expect(rashid?.[7]).toBe(250);
    const ali = sheets[2].rows.find(r => r[0] === 'Ali Mazdoor');
    expect(ali?.[6]).toBe(400); expect(ali?.[7]).toBe(600);
    // Summary har makan ek line
    expect(sheets[0].rows).toHaveLength(4);
  });

  it('migration: purana record site se jud jaye, hisaab ek rupiya na badle', () => {
    const s = twoSites();
    const before1 = workerLedger(s, 'w1').balance;
    const before2 = workerLedger(s, 'w2').balance;
    // purane data jaisa: kuch record ka projectId khali/ghalat
    s.attendance[0].projectId = ''; s.workerPayments[1].projectId = 'ghalat';
    s.ownerPayments[0].projectId = ''; s.expenses[1].projectId = '';
    const fixed = ensureSiteLinks(s);
    expect(fixed).toBeGreaterThanOrEqual(4);
    expect(s.attendance[0].projectId).toBe('p1');       // bande ki site
    expect(s.workerPayments[1].projectId).toBe('p2');   // bande ki site
    expect(s.ownerPayments[0].projectId).toBe('p1');    // malik ki site
    expect(workerLedger(s, 'w1').balance).toBe(before1);
    expect(workerLedger(s, 'w2').balance).toBe(before2);
    expect(laborTotals(s, 'p1').all.earned).toBe(2250);
    // normalizeState bhi migration chalata hai (load/restore par)
    const raw = twoSites(); raw.attendance[2].projectId = '';
    expect(normalizeState(raw).attendance[2].projectId).toBe('p2');
  });
});

describe('Site-wise fix v1.7.4 — user shikayat: set nahi hua', () => {
  it('siteId khali/ghalat ho to pehli site chuni jati hai (member baghair site save nahi)', () => {
    const s = twoSites();
    expect(resolveSiteId(s, '')).toBe('p1');
    expect(resolveSiteId(s, 'ghalat')).toBe('p1');
    expect(resolveSiteId(s, 'p2')).toBe('p2');
    expect(resolveSiteId(emptyState(), '')).toBe('');
  });
  it('member doosri site move: haazri/paisay saath, balance waisa hi, lists alag', () => {
    const s = twoSites();
    const before = workerLedger(s, 'w2').balance;
    expect(moveWorkerToSite(s, 'w2', 'p1')).toBeGreaterThan(1);
    expect(siteMembers(s, 'p1').map(w => w.id).sort()).toEqual(['w1', 'w2']);
    expect(siteMembers(s, 'p2')).toEqual([]);
    expect(s.attendance.find(a => a.id === 'a3')?.projectId).toBe('p1');
    expect(s.workerPayments.find(p => p.id === 'wp2')?.projectId).toBe('p1');
    expect(workerLedger(s, 'w2').balance).toBe(before);
    expect(defaultBatchRows(s, '2026-12-13', 'p2')).toEqual([]);
    expect(moveWorkerToSite(s, 'w2', 'p1')).toBe(0); // wahi site, kuch nahi
    expect(moveWorkerToSite(s, 'w2', 'ghalat')).toBe(0);
  });
});

describe('Contract qismein v1.7.5 — kul raqam / dihaadi par, malik paisay hisaab', () => {
  it('dihaadi par: kamai dihaadiyan x malik rate, mila/baqaya lena saaf', () => {
    const s = twoSites();
    s.projects[0].contractType = 'daily'; s.projects[0].ownerDailyRate = 2000; s.projects[0].contractAmount = 0;
    // p1 haazri: full + half = 1.5 dihaadi x 2000 = 3000; malik se mila twoSites mein dekho
    const t = projectTotals(s, s.projects[0]);
    expect(t.isDaily).toBe(true); expect(t.ownerDihaadi).toBe(1.5); expect(t.contractTotal).toBe(3000);
    expect(t.remaining).toBe(3000 - t.received);
    s.ownerPayments.push({ id: 'opx', projectId: 'p1', ownerId: 'o1', date: '2026-12-12', amount: 1000, method: 'Cash', note: '', voided: false });
    const t2 = projectTotals(s, s.projects[0]);
    expect(t2.received).toBe(t.received + 1000); expect(t2.remaining).toBe(t.remaining - 1000);
  });
  it('kul raqam purana hisaab waisa hi (contractType na ho)', () => {
    const s = twoSites(); const t = projectTotals(s, s.projects[1]);
    expect(t.isDaily).toBe(false); expect(t.contractTotal).toBe(500000);
  });
});

describe('Malik se mile paisay (v1.7.7) — add, void, restore, Excel', () => {
  it('kul raqam: paisay add hon to mila barhta, baqaya lena ghatta; void par wapas, restore par phir', () => {
    const s = twoSites();
    s.ownerPayments.unshift({ id: 'op3', projectId: 'p1', ownerId: 'o1', date: '2026-12-18', amount: 50000, method: 'Easypaisa', note: 'doosri qist', voided: false });
    let t = projectTotals(s, s.projects[0]);
    expect(t.received).toBe(350000); expect(t.remaining).toBe(650000);
    s.ownerPayments.find(x => x.id === 'op3')!.voided = true;
    t = projectTotals(s, s.projects[0]);
    expect(t.received).toBe(300000); expect(t.remaining).toBe(700000);
    s.ownerPayments.find(x => x.id === 'op3')!.voided = false;
    expect(projectTotals(s, s.projects[0]).received).toBe(350000);
    // doosra makan bilkul alag
    expect(projectTotals(s, s.projects[1]).received).toBe(100000);
  });
  it('dihaadi par: mila/baqaya dihaadiyon ke hisaab se', () => {
    const s = twoSites();
    s.projects[0].contractType = 'daily'; s.projects[0].ownerDailyRate = 2000; s.projects[0].contractAmount = 0;
    s.ownerPayments = [{ id: 'op9', projectId: 'p1', ownerId: 'o1', date: '2026-12-18', amount: 1000, method: 'JazzCash', note: '', voided: false }];
    const t = projectTotals(s, s.projects[0]); // 1.5 dihaadi x 2000 = 3000
    expect(t.received).toBe(1000); expect(t.remaining).toBe(2000);
  });
  it('Excel sheet mein malik se mile paisay history ke saath', () => {
    const s = twoSites();
    s.ownerPayments.unshift({ id: 'op3', projectId: 'p1', ownerId: 'o1', date: '2026-12-18', amount: 50000, method: 'Easypaisa', note: 'doosri qist', voided: false });
    const sheet = buildExcelSheets(s).find(x => x.name.includes('Ahmed'))!;
    const flat = sheet.rows.map(r => r.join('|')).join('\n');
    expect(flat).toContain('مالک سے ملے پیسے');
    expect(flat).toContain('Easypaisa'); expect(flat).toContain('50000');
    expect(flat).not.toContain('Fatima Malik');
  });
});

describe('Duplicate member v1.7.8 — name + mobile pehchan, jitne add utne show', () => {
  const mk = (nA: number, nB: number) => {
    const s = twoSites(); s.workers = []; s.attendance = []; s.workerPayments = [];
    for (let i = 0; i < nA; i++) s.workers.push({ id: 'a' + i, name: 'SiteA Banda ' + i, phone: '0300111000' + i, type: 'mazdoor', projectId: 'p1', kind: 'daily', dailyRate: 1000, lang: 'ur' });
    for (let i = 0; i < nB; i++) s.workers.push({ id: 'b' + i, name: 'SiteB Banda ' + i, phone: '0300222000' + i, type: 'mistri', projectId: 'p2', kind: 'daily', dailyRate: 1500, lang: 'ur' });
    return s;
  };
  it('mukhtalif counts: har site ki attendance list mein sirf utne hi jitne add', () => {
    for (const [nA, nB] of [[4, 4], [1, 7], [6, 0], [0, 3], [9, 2]] as const) {
      const s = mk(nA, nB);
      const rowsA = defaultBatchRows(s, '2026-12-21', 'p1');
      const rowsB = defaultBatchRows(s, '2026-12-21', 'p2');
      expect(rowsA).toHaveLength(nA); expect(rowsB).toHaveLength(nB);
      expect(rowsA.every(r => r.workerId.startsWith('a'))).toBe(true);
      expect(rowsB.every(r => r.workerId.startsWith('b'))).toBe(true);
      expect(siteMembers(s, 'p1')).toHaveLength(nA);
      expect(laborTotals(s, 'p1').all.count).toBe(nA);
    }
  });
  it('pehchan: spaces/capital aur mobile format (+92 / 03xx / dashes) ek hi banda', async () => {
    const { findDuplicateWorker, normalizePhone } = await import('../src/lib/logic');
    const s = mk(1, 0);
    s.workers[0].name = 'Ali  Raza'; s.workers[0].phone = '0300-1234567';
    expect(normalizePhone('+92 300 1234567')).toBe('03001234567');
    expect(normalizePhone('923001234567')).toBe('03001234567');
    expect(normalizePhone('00923001234567')).toBe('03001234567');
    expect(findDuplicateWorker(s, ' ali raza ', '+923001234567')?.id).toBe('a0');
    expect(findDuplicateWorker(s, 'Ali Raza', '03009999999')).toBeUndefined(); // number alag = alag banda
    expect(findDuplicateWorker(s, 'Ali Raza', '')).toBeUndefined(); // number nahi = pehchan pakki nahi
    expect(findDuplicateWorker(s, 'Bilal', '03001234567')).toBeUndefined(); // naam alag
  });
  it('4 log dobara add (8 record) merge par 4 reh jate hain, hisaab mehfooz', async () => {
    const { mergeAllDuplicateWorkers, duplicateWorkerGroups } = await import('../src/lib/logic');
    const s = mk(4, 0);
    // wohi 4 dobara add — naam/mobile format thora alag
    for (let i = 0; i < 4; i++) s.workers.push({ id: 'dup' + i, name: ' sitea banda ' + i + ' ', phone: '+92' + ('300111000' + i), type: 'mazdoor', projectId: 'p1', kind: 'daily', dailyRate: 1000, lang: 'ur' });
    // asal par haazri+payment, duplicate par alag din haazri + payment, ek din dono par
    s.attendance = [
      { id: 'x1', workerId: 'a0', projectId: 'p1', date: '2026-12-20', status: 'full', rateUsed: 1000, amount: 1000 },
      { id: 'x2', workerId: 'dup0', projectId: 'p1', date: '2026-12-19', status: 'full', rateUsed: 1000, amount: 1000 },
      { id: 'x3', workerId: 'dup0', projectId: 'p1', date: '2026-12-20', status: 'full', rateUsed: 1000, amount: 1000 },
    ];
    s.workerPayments = [
      { id: 'y1', workerId: 'a0', projectId: 'p1', date: '2026-12-20', amount: 500, type: 'weekly', note: '', voided: false },
      { id: 'y2', workerId: 'dup0', projectId: 'p1', date: '2026-12-20', amount: 300, type: 'advance', note: '', voided: false },
    ];
    expect(duplicateWorkerGroups(s)).toHaveLength(4);
    expect(defaultBatchRows(s, '2026-12-21', 'p1')).toHaveLength(8); // merge se pehle 8
    expect(mergeAllDuplicateWorkers(s)).toBe(4);
    expect(mergeAllDuplicateWorkers(s)).toBe(0); // dobara chalane par kuch nahi
    expect(defaultBatchRows(s, '2026-12-21', 'p1')).toHaveLength(4); // ab sirf 4
    expect(siteMembers(s, 'p1')).toHaveLength(4);
    const led = workerLedger(s, 'a0');
    expect(led.earned).toBe(2000); // 19 + 20 Dec, 20 ki duplicate dihaadi void
    expect(led.paid).toBe(800);    // dono payments mehfooz
    expect(led.balance).toBe(1200);
    expect(s.workers.find(w => w.id === 'dup0')?.archived).toBe(true); // delete nahi, archive
    expect(s.attendance.find(a => a.id === 'x3')?.voided).toBe(true);  // record maujood, void
    // normalizeState (load/restore) khud merge karta hai
    const raw = mk(2, 0);
    raw.workers.push({ id: 'd0', name: 'SiteA Banda 0', phone: '03001110000', type: 'mazdoor', projectId: 'p1', kind: 'daily', dailyRate: 1000, lang: 'ur' });
    const norm = normalizeState(raw);
    expect(siteMembers(norm, 'p1')).toHaveLength(2);
    expect(norm.audit[0]?.action).toBe('duplicate-merge');
  });
});

describe('Mushtarka Kharcha v1.7.8 — alag hisaab, kisi khate mein nahi', () => {
  it('add/void/restore: member + malik hisaab nahi badalta, sirf mushtarka total', async () => {
    const { sharedExpenseTotal, sharedExpensesOf } = await import('../src/lib/logic');
    const s = twoSites();
    const beforeLed = workerLedger(s, 'w1').balance;
    const beforeTot = projectTotals(s, s.projects[0]);
    s.sharedExpenses = [
      { id: 'm1', projectId: 'p1', date: '2026-12-15', item: 'Mushtarka cement', amount: 20000, note: '', voided: false },
      { id: 'm2', projectId: 'p1', date: '2026-12-16', item: 'Rassi', amount: 1500, note: '', voided: false },
      { id: 'm3', projectId: 'p2', date: '2026-12-16', item: 'Doosri site ki cheez', amount: 9999, note: '', voided: false },
    ];
    expect(sharedExpenseTotal(s, 'p1')).toBe(21500);
    expect(sharedExpenseTotal(s, 'p2')).toBe(9999); // site alag
    expect(sharedExpensesOf(s, 'p1').map(x => x.id)).toEqual(['m2', 'm1']); // tareekh-war
    expect(workerLedger(s, 'w1').balance).toBe(beforeLed);
    expect(projectTotals(s, s.projects[0])).toEqual(beforeTot); // malik mila/baqaya/material/profit same
    expect(laborTotals(s, 'p1').all.baqaya).toBe(250);
    s.sharedExpenses[0].voided = true;
    expect(sharedExpenseTotal(s, 'p1')).toBe(1500);
    s.sharedExpenses[0].voided = false; // restore
    expect(sharedExpenseTotal(s, 'p1')).toBe(21500);
    // Excel mein alag section + total
    const sheets = buildExcelSheets(s);
    const ahmed = sheets[1].rows.map(r => r.join('|')).join('\n');
    expect(ahmed).toContain('Mushtarka cement'); expect(ahmed).not.toContain('Doosri site ki cheez');
    expect(sheets[1].rows.find(r => String(r[0]).includes('Mushtarka total'))?.[1]).toBe(21500);
    // purana data (sharedExpenses nahi) normalize par khali list
    const raw = twoSites(); delete (raw as Partial<AppState>).sharedExpenses;
    expect(normalizeState(raw).sharedExpenses).toEqual([]);
  });
});

describe('v1.7.9 — malik worker nahi, dihaadi totals saaf, site mix nahi', () => {
  it('malik ka naam worker record mein ho to count/haazri/dihaadi mein kabhi nahi', async () => {
    const { isMalikWorker, siteWorkers, malikNameMatch } = await import('../src/lib/logic');
    const s = twoSites();
    // Screenshot wala case: malik "Ahmed Malik" galti se worker bhi add
    s.workers.push({ id: 'mw', name: 'Ahmed Malik', phone: '', type: 'mazdoor', projectId: 'p1', kind: 'daily', dailyRate: 1200, lang: 'ur' });
    s.attendance.push({ id: 'ma', workerId: 'mw', projectId: 'p1', date: '2026-12-10', status: 'full', rateUsed: 1200, amount: 1200 });
    expect(isMalikWorker(s, s.workers.find(w => w.id === 'mw')!)).toBe(true);
    expect(siteWorkers(s, 'p1').map(w => w.id)).toEqual(['w1']);
    expect(siteSummary(s, s.projects[0]).memberCount).toBe(1);
    expect(defaultBatchRows(s, '2026-12-21', 'p1').map(r => r.workerId)).toEqual(['w1']);
    const lt = laborTotals(s, 'p1');
    expect(lt.all.count).toBe(1); expect(lt.all.dihaadi).toBe(1.5); expect(lt.all.earned).toBe(2250);
    expect(projectTotals(s, s.projects[0]).labor).toBe(2250); // malik ki 1200 shamil nahi
    expect(malikNameMatch(s, 'p1', ' ahmed  malik ', '')?.id).toBe('o1');
    const sheet = buildExcelSheets(s)[1].rows.map(r => r.join('|')).join('\n');
    expect(sheet).not.toContain('mazdoor|'); // malik member row nahi
    // record delete/archive nahi hua — khata mehfooz
    expect(s.workers.find(w => w.id === 'mw')?.archived).toBeFalsy();
    expect(workerLedger(s, 'mw').earned).toBe(1200);
  });
  it('ek naam, alag mobile = alag banda, count hota hai', async () => {
    const { isMalikWorker } = await import('../src/lib/logic');
    const s = twoSites();
    s.owners[0].phone = '03001111111';
    s.workers.push({ id: 'mw', name: 'Ahmed Malik', phone: '03229999999', type: 'mazdoor', projectId: 'p1', kind: 'daily', dailyRate: 1200, lang: 'ur' });
    expect(isMalikWorker(s, s.workers.find(w => w.id === 'mw')!)).toBe(false);
    expect(laborTotals(s, 'p1').all.count).toBe(2);
  });
  it('dihaadi totals har shakhs ke ledger ke jod ke barabar; doosri site mix nahi', () => {
    const s = twoSites();
    s.workers.push({ id: 'w3', name: 'Bilal', phone: '', type: 'mazdoor', projectId: 'p1', kind: 'daily', dailyRate: 1000, lang: 'ur' });
    s.attendance.push(
      { id: 'b1', workerId: 'w3', projectId: 'p1', date: '2026-12-10', status: 'full', rateUsed: 1000, amount: 1000 },
      { id: 'b2', workerId: 'w3', projectId: 'p1', date: '2026-12-11', status: 'half', rateUsed: 1000, amount: 500 },
      { id: 'b3', workerId: 'w3', projectId: 'p1', date: '2026-12-12', status: 'absent', rateUsed: 1000, amount: 0 },
      { id: 'b4', workerId: 'w3', projectId: 'p1', date: '2026-12-13', status: 'full', rateUsed: 1000, amount: 1000, voided: true },
    );
    s.workerPayments.push({ id: 'bp', workerId: 'w3', projectId: 'p1', date: '2026-12-14', amount: 900, type: 'weekly', note: '', voided: false });
    const lt = laborTotals(s, 'p1');
    const ledgers = ['w1', 'w3'].map(id => workerLedger(s, id, 'p1'));
    expect(lt.all.dihaadi).toBe(ledgers.reduce((n, l) => n + l.dihaadi, 0)); // 1.5+1.5=3
    expect(lt.all.dihaadi).toBe(3);
    expect(lt.all.earned).toBe(3750); expect(lt.all.paid).toBe(2900); expect(lt.all.baqaya).toBe(850);
    expect(lt.mistri.dihaadi).toBe(1.5); expect(lt.mazdoor.dihaadi).toBe(1.5);
    // Fatima site ka Ali is mein bilkul nahi
    expect(laborTotals(s, 'p2').all.earned).toBe(1000);
  });
  it('ek din ki do haazri: normalize par duplicate void, dihaadi ek dafa', () => {
    const s = twoSites();
    s.attendance.push({ id: 'dup', workerId: 'w1', projectId: 'p1', date: '2026-12-10', status: 'full', rateUsed: 1500, amount: 1500 });
    const norm = normalizeState(s);
    expect(norm.attendance.find(a => a.id === 'dup')?.voided).toBe(true); // record maujood
    expect(workerLedger(norm, 'w1').dihaadi).toBe(1.5);
    expect(laborTotals(norm, 'p1').all.earned).toBe(2250);
  });
  it('record par ghalat site likhi ho to bande ki site par aa jata hai', () => {
    const s = twoSites();
    s.attendance[0].projectId = 'p2'; s.workerPayments[0].projectId = 'p2';
    ensureSiteLinks(s);
    expect(s.attendance[0].projectId).toBe('p1');
    expect(laborTotals(s, 'p2').all.earned).toBe(1000); // sirf Ali
    expect(laborTotals(s, 'p1').all.earned).toBe(2250);
  });
  it('contract 0 + received 30000: contractSet false (negative display nahi)', () => {
    const s = twoSites();
    s.projects[0].contractAmount = 0;
    s.ownerPayments = [{ id: 'op', projectId: 'p1', ownerId: 'o1', date: '2026-12-15', amount: 30000, method: 'Cash', note: '', voided: false }];
    const tot = projectTotals(s, s.projects[0]);
    expect(tot.received).toBe(30000); expect(tot.contractSet).toBe(false);
    const sheet = buildExcelSheets(s)[1].rows.map(r => r.join('|')).join('\n');
    expect(sheet).toContain('Contract raqam set nahi');
    expect(sheet).not.toContain('-30000');
  });
});

describe('v1.7.9 — Total Dihaadiyan: jitni asal lagi, utni hi show', () => {
  it('site par kul 7 dihaadiyan lagi hon to total 7 hi (malik/duplicate/doosri site/void/absent nahi)', async () => {
    const { attendanceDayTotal } = await import('../src/lib/logic');
    const s = twoSites();
    // Site p1: Rashid mistri 4 full = 4, Bilal mazdoor 2 full + 2 half = 3 → kul 7
    s.workers.push({ id: 'w3', name: 'Bilal', phone: '', type: 'mazdoor', projectId: 'p1', kind: 'daily', dailyRate: 1000, lang: 'ur' });
    s.attendance = [
      ...[10, 11, 12, 13].map(d => ({ id: 'r' + d, workerId: 'w1', projectId: 'p1', date: `2026-12-${d}`, status: 'full' as const, rateUsed: 1500, amount: 1500 })),
      { id: 'b10', workerId: 'w3', projectId: 'p1', date: '2026-12-10', status: 'full', rateUsed: 1000, amount: 1000 },
      { id: 'b11', workerId: 'w3', projectId: 'p1', date: '2026-12-11', status: 'full', rateUsed: 1000, amount: 1000 },
      { id: 'b12', workerId: 'w3', projectId: 'p1', date: '2026-12-12', status: 'half', rateUsed: 1000, amount: 500 },
      { id: 'b13', workerId: 'w3', projectId: 'p1', date: '2026-12-13', status: 'half', rateUsed: 1000, amount: 500 },
      { id: 'b14', workerId: 'w3', projectId: 'p1', date: '2026-12-14', status: 'absent', rateUsed: 1000, amount: 0 },
      { id: 'b15', workerId: 'w3', projectId: 'p1', date: '2026-12-15', status: 'full', rateUsed: 1000, amount: 1000, voided: true },
      // doosri site ki haazri + malik-record ki haazri — dono shamil nahi
      { id: 'a3', workerId: 'w2', projectId: 'p2', date: '2026-12-10', status: 'full', rateUsed: 1000, amount: 1000 },
    ];
    s.workers.push({ id: 'mw', name: 'Ahmed Malik', phone: '', type: 'mazdoor', projectId: 'p1', kind: 'daily', dailyRate: 1200, lang: 'ur' });
    s.attendance.push({ id: 'ma', workerId: 'mw', projectId: 'p1', date: '2026-12-10', status: 'full', rateUsed: 1200, amount: 1200 });
    const lt = laborTotals(s, 'p1');
    expect(lt.all.dihaadi).toBe(7);
    expect(lt.mistri.dihaadi + lt.mazdoor.dihaadi).toBe(lt.all.dihaadi);
    expect(workerLedger(s, 'w1', 'p1').dihaadi).toBe(4);
    expect(workerLedger(s, 'w3', 'p1').dihaadi).toBe(3);
    expect(lt.all.earned).toBe(4 * 1500 + 3000);
    // jis din kisi ki haazri lagi hi nahi, day total 0 — default/andaaza nahi
    expect(attendanceDayTotal(s, '2026-12-20', 'p1')).toBe(0);
    expect(attendanceDayTotal(s, '2026-12-10', 'p1')).toBe(2500); // Rashid 1500 + Bilal 1000, malik nahi
  });
});

describe('v1.7.9 — Total Dihaadiyan = site par kaam ke din (user confirm)', () => {
  it('5 bande ek din aayein to 1 din; sirf half ho to ½; members jod alag', async () => {
    const { siteWorkingDays } = await import('../src/lib/logic');
    const s = twoSites();
    s.workers.push({ id: 'w3', name: 'Bilal', phone: '', type: 'mazdoor', projectId: 'p1', kind: 'daily', dailyRate: 1000, lang: 'ur' });
    s.attendance = [
      { id: 'r10', workerId: 'w1', projectId: 'p1', date: '2026-12-10', status: 'full', rateUsed: 1500, amount: 1500 },
      { id: 'b10', workerId: 'w3', projectId: 'p1', date: '2026-12-10', status: 'full', rateUsed: 1000, amount: 1000 },
      { id: 'r11', workerId: 'w1', projectId: 'p1', date: '2026-12-11', status: 'half', rateUsed: 1500, amount: 750 },
      { id: 'b11', workerId: 'w3', projectId: 'p1', date: '2026-12-11', status: 'half', rateUsed: 1000, amount: 500 },
      { id: 'b12', workerId: 'w3', projectId: 'p1', date: '2026-12-12', status: 'absent', rateUsed: 1000, amount: 0 },
      { id: 'a3', workerId: 'w2', projectId: 'p2', date: '2026-12-10', status: 'full', rateUsed: 1000, amount: 1000 },
    ];
    expect(siteWorkingDays(s, 'p1')).toBe(1.5); // 10 Dec full din + 11 Dec aadha din
    expect(laborTotals(s, 'p1').workingDays).toBe(1.5);
    expect(laborTotals(s, 'p1').all.dihaadi).toBe(3); // members jod alag number
    // malik dihaadi contract bhi site ke kaam ke dinon par
    s.projects[0].contractType = 'daily'; s.projects[0].ownerDailyRate = 2000; s.projects[0].contractAmount = 0;
    expect(projectTotals(s, s.projects[0]).ownerDihaadi).toBe(1.5);
    expect(projectTotals(s, s.projects[0]).contractTotal).toBe(3000);
  });
});

describe('v1.8.0 — owner approval: guzri tareekh / lagi haazri', () => {
  it('munshi past-date change approval mange, owner na mange, aaj ki nayi na mange', async () => {
    const { needsOwnerApproval, addApprovalRequest, decideApproval, pendingApprovals } = await import('../src/lib/logic');
    const s = twoSites();
    const existing = s.attendance[0]; // w1 2026-12-10 full
    expect(needsOwnerApproval({ role: 'munshi', date: '2026-12-10', todayStr: '2026-12-21', existing, newStatus: 'half' })).toBe(true);
    expect(needsOwnerApproval({ role: 'munshi', date: '2026-12-09', todayStr: '2026-12-21', existing: null, newStatus: 'full' })).toBe(true);
    expect(needsOwnerApproval({ role: 'owner', date: '2026-12-10', todayStr: '2026-12-21', existing, newStatus: 'half' })).toBe(false);
    expect(needsOwnerApproval({ role: 'munshi', date: '2026-12-21', todayStr: '2026-12-21', existing: null, newStatus: 'full' })).toBe(false);
    expect(needsOwnerApproval({ role: 'munshi', date: '2026-12-21', todayStr: '2026-12-21', existing: { ...existing, date: '2026-12-21' }, newStatus: 'half' })).toBe(true);
    // request -> reject: kuch nahi lagta
    const req = addApprovalRequest(s, [{ workerId: 'w1', workerName: 'Rashid Mistri', projectId: 'p1', date: '2026-12-10', oldStatus: 'full', oldAmount: 1500, newStatus: 'half' }], 'Munshi · PC app');
    expect(pendingApprovals(s)).toHaveLength(1);
    expect(decideApproval(s, req.id, false, 'Owner')).toBe(0);
    expect(s.attendance[0].status).toBe('full');
    // request -> accept: lag jata hai, rate usi tareekh ka
    const req2 = addApprovalRequest(s, [{ workerId: 'w1', workerName: 'Rashid Mistri', projectId: 'p1', date: '2026-12-10', oldStatus: 'full', oldAmount: 1500, newStatus: 'half' }], 'Munshi');
    expect(decideApproval(s, req2.id, true, 'Owner')).toBe(1);
    expect(s.attendance[0].status).toBe('half'); expect(s.attendance[0].amount).toBe(750);
    expect(pendingApprovals(s)).toHaveLength(0);
    expect(s.approvalRequests).toHaveLength(2); // audit mehfooz, delete nahi
    // purana data normalize: approvalRequests khali list
    const raw = twoSites(); delete (raw as Partial<AppState>).approvalRequests;
    expect(normalizeState(raw).approvalRequests).toEqual([]);
  });
});

describe('v1.8.1 — duplicate banda mobile khali ho tab bhi (Azam video case)', () => {
  it('ek site, ek naam, wohi rate, mobile khali: merge, ek hi dikhe, hisaab sahi', async () => {
    const { findLikelyDuplicate } = await import('../src/lib/logic');
    const s = twoSites();
    // Video case: Muhammad Azam Mistri 2400 do dafa, wohi 10½ din
    s.workers = [
      { id: 'azam1', name: 'Muhammad Azam', phone: '', type: 'mistri', projectId: 'p1', kind: 'daily', dailyRate: 2400, lang: 'ur' },
      { id: 'azam2', name: 'Muhammad Azam', phone: '', type: 'mistri', projectId: 'p1', kind: 'daily', dailyRate: 2400, lang: 'ur' },
    ];
    s.attendance = [];
    for (let d = 1; d <= 10; d++) {
      const date = `2026-12-${String(d).padStart(2, '0')}`;
      s.attendance.push({ id: 'a1-' + d, workerId: 'azam1', projectId: 'p1', date, status: 'full', rateUsed: 2400, amount: 2400 });
      s.attendance.push({ id: 'a2-' + d, workerId: 'azam2', projectId: 'p1', date, status: 'full', rateUsed: 2400, amount: 2400 });
    }
    s.attendance.push({ id: 'a1-11', workerId: 'azam1', projectId: 'p1', date: '2026-12-11', status: 'half', rateUsed: 2400, amount: 1200 });
    s.attendance.push({ id: 'a2-11', workerId: 'azam2', projectId: 'p1', date: '2026-12-11', status: 'half', rateUsed: 2400, amount: 1200 });
    s.workerPayments = [{ id: 'p1x', workerId: 'azam1', projectId: 'p1', date: '2026-12-12', amount: 20000, type: 'weekly', note: '', voided: false }];
    expect(findLikelyDuplicate(s, { name: 'Muhammad Azam', phone: '', projectId: 'p1', type: 'mistri', rate: 2400 })?.id).toBe('azam1');
    const norm = normalizeState(s);
    expect(siteMembers(norm, 'p1')).toHaveLength(1);
    const led = workerLedger(norm, 'azam1');
    expect(led.dihaadi).toBe(10.5); expect(led.earned).toBe(25200);
    expect(led.paid).toBe(20000); expect(led.balance).toBe(5200);
    expect(laborTotals(norm, 'p1').all.count).toBe(1);
    expect(norm.workers.find(w => w.id === 'azam2')?.archived).toBe(true); // delete nahi
    // alag banda confirm (duplicateOk) ho to merge nahi
    const s2 = twoSites();
    s2.workers = s.workers.map(w => ({ ...w, archived: false, duplicateOk: true }));
    s2.attendance = [];
    expect(siteMembers(normalizeState(s2), 'p1')).toHaveLength(2);
  });
  it('malik payment bilkul wohi do dafa: doosri void, received ek dafa', () => {
    const s = twoSites();
    s.ownerPayments = [
      { id: 'op1', projectId: 'p1', ownerId: 'o1', date: '2026-12-15', amount: 30000, method: 'Cash', note: '', voided: false },
      { id: 'op2', projectId: 'p1', ownerId: 'o1', date: '2026-12-15', amount: 30000, method: 'Cash', note: '', voided: false },
      { id: 'op3', projectId: 'p1', ownerId: 'o1', date: '2026-12-16', amount: 30000, method: 'Cash', note: '', voided: false },
    ];
    const norm = normalizeState(s);
    expect(projectTotals(norm, norm.projects[0]).received).toBe(60000); // 15 + 16 Dec, duplicate nahi
    expect(norm.ownerPayments.find(p => p.id === 'op2')?.voided).toBe(true);
  });
});
