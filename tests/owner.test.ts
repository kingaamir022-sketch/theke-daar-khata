import { describe, expect, it } from 'vitest';
import { actorLabel, appOwnerOf, applyAppOwnerChange, buildMessage, canChangeAppOwner, isValidEmail, ownerSignatureLine, signatureName } from '../src/lib/logic';
import { can, kindForAction } from '../src/lib/phase23';
import { demoState, emptyState, normalizeState } from '../src/lib/store';
import { DEFAULT_APP_OWNER } from '../src/lib/types';

describe('App Owner account (Muhammad Aamir / kingaamir022@gmail.com)', () => {
  it('nayi install par default owner set hai', () => {
    const s = emptyState();
    expect(s.appOwner).toEqual({ name: 'Muhammad Aamir', email: 'kingaamir022@gmail.com' });
    expect(appOwnerOf(s)).toEqual(DEFAULT_APP_OWNER);
    expect(demoState().appOwner.email).toBe('kingaamir022@gmail.com');
  });

  it('migration: purane data mein appOwner na ho to default lag jata hai, hisaab mehfooz', () => {
    const old = demoState() as unknown as Record<string, unknown>;
    const earnedBefore = (old.attendance as { amount: number }[]).reduce((a, x) => a + x.amount, 0);
    delete old.appOwner;
    const s = normalizeState(old as never);
    expect(s.appOwner).toEqual(DEFAULT_APP_OWNER);
    expect(s.attendance.reduce((a, x) => a + x.amount, 0)).toBe(earnedBefore);
    expect(s.workers.length).toBe(4);
    // khali email bhi default par wapas
    const s2 = normalizeState({ ...demoState(), appOwner: { name: '', email: '  ' } });
    expect(s2.appOwner).toEqual(DEFAULT_APP_OWNER);
    // maujooda owner migration mein badalta nahi
    const s3 = normalizeState({ ...demoState(), appOwner: { name: 'Aamir Bhai', email: 'Aamir@Example.COM' } });
    expect(s3.appOwner).toEqual({ name: 'Aamir Bhai', email: 'aamir@example.com' });
  });

  it('munshi/viewer owner email nahi badal sakta, owner bhi PIN confirm ke baghair nahi', () => {
    const s = demoState();
    expect(canChangeAppOwner('munshi', true)).toBe(false);
    expect(canChangeAppOwner('viewer', true)).toBe(false);
    expect(canChangeAppOwner('owner', false)).toBe(false);
    expect(canChangeAppOwner('owner', true)).toBe(true);
    expect(applyAppOwnerChange(s, 'munshi', true, 'X', 'x@gmail.com')).toEqual({ ok: false, error: 'role' });
    expect(applyAppOwnerChange(s, 'viewer', true, 'X', 'x@gmail.com').ok).toBe(false);
    expect(applyAppOwnerChange(s, 'owner', false, 'X', 'x@gmail.com')).toEqual({ ok: false, error: 'pin' });
    expect(s.appOwner.email).toBe('kingaamir022@gmail.com'); // kuch nahi badla
    // permission gate bhi owner-only hai
    expect(kindForAction('app-owner')).toBe('roles');
    expect(can('munshi', kindForAction('app-owner'))).toBe(false);
    expect(can('viewer', kindForAction('app-owner'))).toBe(false);
    expect(can('owner', kindForAction('app-owner'))).toBe(true);
  });

  it('owner PIN confirm ke saath badal sakta hai; ghalat email ruk jata hai', () => {
    const s = demoState();
    expect(applyAppOwnerChange(s, 'owner', true, 'Muhammad Aamir', 'ghalat-email')).toEqual({ ok: false, error: 'email' });
    expect(isValidEmail('kingaamir022@gmail.com')).toBe(true);
    expect(isValidEmail('kingaamir022@')).toBe(false);
    const r = applyAppOwnerChange(s, 'owner', true, '  Muhammad Aamir  ', ' KingAamir022@Gmail.com ');
    expect(r.ok).toBe(true);
    expect(s.appOwner).toEqual({ name: 'Muhammad Aamir', email: 'kingaamir022@gmail.com' });
  });

  it('audit pehchan: Owner apni Gmail ke saath', () => {
    const s = demoState();
    expect(actorLabel(s, 'owner')).toBe('Owner (kingaamir022@gmail.com)');
    expect(actorLabel(s, 'munshi')).toBe('Munshi');
    expect(actorLabel(s, 'viewer')).toBe('Viewer');
  });

  it('signature: profile khali ho to owner naam; WhatsApp mein owner naam + Gmail', () => {
    const s = demoState();
    s.profile = { businessName: '', phone: '', address: '' };
    expect(signatureName(s)).toBe('Muhammad Aamir');
    expect(ownerSignatureLine(s)).toBe('Muhammad Aamir · kingaamir022@gmail.com');
    const mistri = s.workers.find(w => w.type === 'mistri')!;
    const msg = buildMessage(s, mistri.id, '2026-01-01')!;
    expect(msg.text).toContain('Muhammad Aamir');
    expect(msg.text).toContain('kingaamir022@gmail.com');
    const malik = s.owners[0];
    const om = buildMessage(s, malik.id, '2026-01-01')!;
    expect(om.text).toContain('kingaamir022@gmail.com');
    // business naam ho to signature woh, owner line phir bhi saath
    s.profile.businessName = 'Aamir Construction';
    expect(signatureName(s)).toBe('Aamir Construction');
    const msg2 = buildMessage(s, mistri.id, '2026-01-01')!;
    expect(msg2.text).toContain('Aamir Construction');
    expect(msg2.text).toContain('Muhammad Aamir · kingaamir022@gmail.com');
    // privacy: doosre bande ka naam/rate message mein nahi
    expect(msg2.text).not.toContain('Ali Mazdoor');
  });
});
