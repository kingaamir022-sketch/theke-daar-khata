import { describe, expect, it } from 'vitest';
import { clearOutboxThrough, enqueueOutbox, makeBackupEnvelope, matchesSearch, pendingOutbox, summarizeState, verifyBackupData, verifyStateIntegrity } from '../src/lib/reliability';
import { demoState } from '../src/lib/store';

function fakeStorage() {
  const m = new Map<string, string>();
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => { m.set(k, v); } };
}

describe('offline outbox', () => {
  it('wohi operation do dafa nahi banta, tartib rehti hai', () => {
    const st = fakeStorage();
    enqueueOutbox({ id: 'a', at: '2026-12-29T10:00:00Z', action: 'worker-payment' }, st);
    enqueueOutbox({ id: 'a', at: '2026-12-29T10:00:00Z', action: 'worker-payment' }, st);
    enqueueOutbox({ id: 'b', at: '2026-12-29T09:00:00Z', action: 'attendance' }, st);
    expect(pendingOutbox(st).map(o => o.id)).toEqual(['b', 'a']);
  });
  it('sync ke baad purane operation hat jate hain, naye rehte hain', () => {
    const st = fakeStorage();
    enqueueOutbox({ id: 'a', at: '2026-12-29T10:00:00Z', action: 'x' }, st);
    enqueueOutbox({ id: 'b', at: '2026-12-30T10:00:00Z', action: 'y' }, st);
    expect(clearOutboxThrough('2026-12-29T12:00:00Z', st).map(o => o.id)).toEqual(['b']);
  });
});

describe('verified backup', () => {
  it('sahi backup verify hota hai, ginti/raqam milti hai', () => {
    const s = demoState();
    const env = makeBackupEnvelope(s);
    const v = verifyBackupData(JSON.parse(JSON.stringify(env)));
    expect(v.ok).toBe(true);
    expect(v.summary).toEqual(summarizeState(s));
    expect(v.summary.workers).toBe(s.workers.length);
  });
  it('kharab backup (raqam badli) pakra jata hai, state nahi milta', () => {
    const env = makeBackupEnvelope(demoState());
    const raw = JSON.parse(JSON.stringify(env));
    raw.state.workerPayments[0].amount += 9999;
    const v = verifyBackupData(raw);
    expect(v.ok).toBe(false);
    expect(v.state).toBeUndefined();
  });
  it('duplicate id aur kharab raqam integrity mein pakre jate hain', () => {
    const s = demoState();
    s.workers.push({ ...s.workers[0] });
    expect(verifyStateIntegrity(s).ok).toBe(false);
    const s2 = demoState();
    (s2.workerPayments[0] as { amount: number }).amount = NaN;
    expect(verifyStateIntegrity(JSON.parse(JSON.stringify(s2))).ok).toBe(false); // NaN JSON mein null ban kar bhi pakra jata hai
    expect(verifyStateIntegrity(s2).ok).toBe(false);
  });
  it('purana plain backup bhi verify ho kar chalta hai', () => {
    const v = verifyBackupData(JSON.parse(JSON.stringify(demoState())));
    expect(v.ok).toBe(true);
    expect(v.state?.workers.length).toBeGreaterThan(0);
  });
});

describe('tez search', () => {
  it('naam ke hisse aur number se milta hai', () => {
    expect(matchesSearch('Muhammad Azam 0300-1234567', 'azam')).toBe(true);
    expect(matchesSearch('Muhammad Azam 0300-1234567', '1234567')).toBe(true);
    expect(matchesSearch('Muhammad Azam', 'azam mistri')).toBe(false);
    expect(matchesSearch('Ali Mazdoor', '')).toBe(true);
  });
});
