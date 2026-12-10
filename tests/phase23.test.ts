import { describe, expect, it } from 'vitest';
import { can, dueReminders, installmentStatus, kindForAction, monthlyReport, multiSiteTotals, ownerReminderDue, parseAmount, parseVoiceEntry, quotationTotals, supplierLedger } from '../src/lib/phase23';
import { demoState, emptyState, normalizeState } from '../src/lib/store';
import { sendWhatsAppApi, supabaseSync, syncStatus } from '../src/lib/sync';

describe('voice parser (draft only)', () => {
  const people = [
    { id: 'w1', name: 'Rashid Mistri (Demo)', isOwner: false },
    { id: 'w2', name: 'Ali Mazdoor (Demo)', isOwner: false },
    { id: 'o1', name: 'Haji Sahib (Demo Malik)', isOwner: true },
  ];
  it('"Rashid ko 2000 diye" -> worker draft 2000', () => {
    const d = parseVoiceEntry('Rashid ko 2000 diye', people)!;
    expect(d.personId).toBe('w1'); expect(d.amount).toBe(2000); expect(d.direction).toBe('gave');
  });
  it('advance / peshgi and hazar words', () => {
    const d = parseVoiceEntry('Ali ko peshgi 5 hazar diye', people)!;
    expect(d.personId).toBe('w2'); expect(d.amount).toBe(5000); expect(d.type).toBe('advance');
    expect(parseVoiceEntry('Ali ko do hazar diye', people)!.amount).toBe(2000);
    expect(parseAmount('2 lakh')).toBe(200000);
    expect(parseAmount('۵۰۰۰')).toBe(5000); // Urdu digits
  });
  it('owner received; unknown name or no amount -> null (no draft, nothing saved)', () => {
    const d = parseVoiceEntry('Haji Sahib se 50000 liye', people)!;
    expect(d.isOwner).toBe(true); expect(d.direction).toBe('received'); expect(d.amount).toBe(50000);
    expect(parseVoiceEntry('Kisi ko 2000 diye', people)).toBeNull();
    expect(parseVoiceEntry('Rashid ko diye', people)).toBeNull();
    expect(parseVoiceEntry('', people)).toBeNull();
  });
});

describe('role permissions', () => {
  it('owner full; munshi adds but cannot rate/void/settings; viewer read-only', () => {
    expect(can('owner', 'void')).toBe(true);
    expect(can('munshi', 'add-entry')).toBe(true);
    expect(can('munshi', 'attendance')).toBe(true);
    expect(can('munshi', 'edit-rate')).toBe(false);
    expect(can('munshi', 'void')).toBe(false);
    expect(can('munshi', 'delete')).toBe(false);
    expect(can('munshi', 'settings')).toBe(false);
    expect(can('viewer', 'add-entry')).toBe(false);
    expect(can('viewer', 'attendance')).toBe(false);
    expect(can('viewer', 'ui-pref')).toBe(true);
  });
  it('action strings map to kinds', () => {
    expect(kindForAction('rate-change')).toBe('edit-rate');
    expect(kindForAction('void')).toBe('void');
    expect(kindForAction('worker-payment')).toBe('add-entry');
    expect(kindForAction('voice-payment')).toBe('add-entry');
    expect(kindForAction(undefined)).toBe('settings');
  });
});

describe('quotation totals', () => {
  it('qty x rate lines, subtotal, discount, floor at zero', () => {
    const t = quotationTotals([
      { description: 'Room', qty: 2, rate: 40000 },
      { description: 'Plaster', qty: 100, rate: 150 },
    ], 5000);
    expect(t.lines.map(l => l.total)).toEqual([80000, 15000]);
    expect(t.subtotal).toBe(95000); expect(t.total).toBe(90000);
    expect(quotationTotals([{ description: 'x', qty: 1, rate: 100 }], 9999).total).toBe(0);
  });
});

describe('reminder due logic', () => {
  it('installment status overdue / due-soon / upcoming / paid', () => {
    const base = { id: 'i', projectId: 'p', label: 'slab', amount: 1, paid: false };
    expect(installmentStatus({ ...base, dueDate: '2026-01-01' }, '2026-01-10')).toBe('overdue');
    expect(installmentStatus({ ...base, dueDate: '2026-01-12' }, '2026-01-10')).toBe('due-soon');
    expect(installmentStatus({ ...base, dueDate: '2026-02-01' }, '2026-01-10')).toBe('upcoming');
    expect(installmentStatus({ ...base, dueDate: '2026-01-01', paid: true }, '2026-01-10')).toBe('paid');
  });
  it('owner reminder every 7/15 days only when balance due', () => {
    expect(ownerReminderDue(1000, undefined, 7, '2026-01-10')).toBe(true);
    expect(ownerReminderDue(1000, '2026-01-05', 7, '2026-01-10')).toBe(false);
    expect(ownerReminderDue(1000, '2026-01-03', 7, '2026-01-10')).toBe(true);
    expect(ownerReminderDue(1000, '2026-01-03', 15, '2026-01-10')).toBe(false);
    expect(ownerReminderDue(0, undefined, 7, '2026-01-10')).toBe(false);
  });
  it('dueReminders picks owners with due installments', () => {
    const s = demoState();
    s.installments[0].dueDate = '2000-01-01';
    const r = dueReminders(s, '2026-01-10');
    expect(r.installments.length).toBe(1);
    expect(r.ownerIds).toContain(s.owners[0].id);
  });
});

describe('supplier + reports', () => {
  it('supplier bought/paid/remaining with void excluded', () => {
    const s = demoState();
    const sup = s.workers.find(w => w.type === 'supplier')!;
    s.workerPayments.push({ id: 'sp', workerId: sup.id, projectId: sup.projectId, date: '2026-01-02', amount: 40000, type: 'payment', note: '', voided: false });
    s.expenses.push({ id: 'ex', projectId: sup.projectId, date: '2026-01-03', category: 'Steel', amount: 99999, supplierId: sup.id, note: '', voided: true });
    const led = supplierLedger(s, sup.id);
    expect(led.earned).toBe(85000); expect(led.paid).toBe(40000); expect(led.balance).toBe(45000);
  });
  it('monthly report + category breakdown + multi-site totals', () => {
    const s = emptyState();
    s.projects.push({ id: 'p1', name: 'A', ownerId: 'o', contractAmount: 1000000, startDate: '2026-01-01', status: 'active', notes: '' });
    s.projects.push({ id: 'p2', name: 'B', ownerId: 'o', contractAmount: 500000, startDate: '2026-01-01', status: 'active', notes: '' });
    s.ownerPayments.push({ id: '1', projectId: 'p1', ownerId: 'o', date: '2026-01-05', amount: 300000, method: 'Cash', note: '', voided: false });
    s.workerPayments.push({ id: '2', workerId: 'w', projectId: 'p1', date: '2026-01-06', amount: 50000, type: 'weekly', note: '', voided: false });
    s.expenses.push({ id: '3', projectId: 'p1', date: '2026-01-07', category: 'Cement', amount: 85000, note: '', voided: false });
    s.expenses.push({ id: '4', projectId: 'p1', date: '2026-02-07', category: 'Steel', amount: 10000, note: '', voided: false });
    const mr = monthlyReport(s, '2026-01');
    expect(mr.cashIn).toBe(300000); expect(mr.cashOut).toBe(135000); expect(mr.net).toBe(165000);
    expect(mr.byCategory.Cement).toBe(85000); expect(mr.byCategory.Steel).toBeUndefined();
    const multi = multiSiteTotals(s);
    expect(multi.contractTotal).toBe(1500000); expect(multi.received).toBe(300000); expect(multi.remaining).toBe(1200000);
  });
});

describe('honest inactive integrations + migration', () => {
  it('no credentials -> not connected / not sent, never faked', async () => {
    expect(syncStatus('', '', 3).connected).toBe(false);
    const sync = await supabaseSync(emptyState());
    expect(sync.ok).toBe(false);
    const wa = await sendWhatsAppApi('', '', '03001234567', 'hi');
    expect(wa.ok).toBe(false);
    expect(wa.message).toContain('NAHI');
  });
  it('normalizeState fills Phase 2/3 defaults for old saved state', () => {
    const old = { version: 1, owners: [], projects: [], workers: [], settings: { lang: 'ur', pinHash: 'abc' } } as never;
    const s = normalizeState(old);
    expect(s.sitePhotos).toEqual([]); expect(s.quotations).toEqual([]); expect(s.scheduledMessages).toEqual([]);
    expect(s.settings.whatsappMode).toBe('A');
    expect(s.settings.rolePins.owner).toBe('abc'); // legacy PIN becomes owner PIN
    expect(s.settings.templates.owner.roman).toContain('{malik_name}');
  });
});
