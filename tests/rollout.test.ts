import { describe, expect, it } from 'vitest';
import {
  FEATURE_FLAGS, cleanupFlagOverrides, flagBucket, flagByKey, flagState,
  healthSummary, isFlagEnabled, readHealth, recordHealth, redactText,
  safeHealthCode, snapPercent, type HealthEvent,
} from '../src/lib/rollout';
import { sanitizeStateForExport } from '../src/lib/security';
import { emptyState } from '../src/lib/store';

const mem = () => {
  const m = new Map<string, string>();
  return {
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => { m.set(k, v); },
    removeItem: (k: string) => { m.delete(k); },
    dump: () => [...m.values()].join(' '),
  };
};
const TODAY = '2027-01-01';

describe('feature flags gradual rollout + kill switch (v1.8.7)', () => {
  it('har flag ka malik + khatam tareekh hai', () => {
    for (const f of FEATURE_FLAGS) {
      expect(f.owner.length).toBeGreaterThan(0);
      expect(f.expires).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    }
  });

  it('percent sirf 0/1/5/25/100 steps par', () => {
    expect(snapPercent(0, 25)).toBe(0);
    expect(snapPercent(3, 25)).toBe(1); // barabar doori par mehfooz (chhota) step
    expect(snapPercent(60, 25)).toBe(25);
    expect(snapPercent(90, 25)).toBe(100);
    expect(snapPercent(undefined, 25)).toBe(25);
  });

  it('bucket deterministic hai aur rollout monotonic (1% walay 5/25/100 mein bhi)', () => {
    const def = flagByKey('app-health');
    let at1 = 0;
    for (let i = 0; i < 2000; i++) {
      const dev = `device-${i}`;
      expect(flagBucket(def.key, dev)).toBe(flagBucket(def.key, dev));
      const on = (pct: number) => isFlagEnabled(def, { [def.key]: { percent: pct } }, dev, TODAY);
      if (on(1)) { at1++; expect(on(5)).toBe(true); expect(on(25)).toBe(true); expect(on(100)).toBe(true); }
      if (on(25)) expect(on(100)).toBe(true);
      expect(on(0)).toBe(false);
    }
    expect(at1).toBeGreaterThan(0); // 1% par kuch device zaroor
    expect(at1).toBeLessThan(100); // lekin sab nahi
  });

  it('kill switch percent par bhari — 100% par bhi foran band', () => {
    const def = flagByKey('app-health');
    for (let i = 0; i < 50; i++) {
      const st = flagState(def, { percent: 100, killed: true }, `device-${i}`, TODAY);
      expect(st.killed).toBe(true);
      expect(st.enabledHere).toBe(false);
    }
  });

  it('naya feature band/thode % se shuru, purana 100% par', () => {
    expect(flagByKey('app-health').defaultPercent).toBe(25);
    expect(flagState(flagByKey('app-health'), undefined, 'd1', TODAY).percent).toBe(25);
    expect(flagState(flagByKey('device-unlock'), undefined, 'd1', TODAY).percent).toBe(100);
  });

  it('expired flag: sab ko mil jata hai, purani setting khud saaf', () => {
    const def = flagByKey('app-health');
    const after = '2027-04-02';
    const st = flagState(def, { percent: 0, killed: true }, 'koi-device', after);
    expect(st.expired).toBe(true);
    expect(st.enabledHere).toBe(true);
    const cleaned = cleanupFlagOverrides(
      { 'app-health': { percent: 5 }, 'gayab-flag': { percent: 5 }, 'device-unlock': { percent: 25 } },
      TODAY);
    expect(cleaned['gayab-flag']).toBeUndefined(); // registry se gayab = saaf
    expect(cleaned['app-health'].percent).toBe(5);
    expect(cleanupFlagOverrides({ 'app-health': { percent: 5 } }, after)).toEqual({});
  });
});

describe('privacy-safe sehat / SLO (v1.8.7)', () => {
  it('redact: Gmail, number, CNIC, token, chabi — kuch nahi bachta', () => {
    const dirty = 'user kingaamir022@gmail.com phone 0300-1234567 cnic 35202-1234567-1 '
      + 'token=abc123secret Bearer xyz98765 key sk-1234567890abcdefghijklmnop';
    const clean = redactText(dirty);
    expect(clean).not.toContain('@gmail.com');
    expect(clean).not.toContain('0300');
    expect(clean).not.toContain('35202');
    expect(clean).not.toContain('abc123secret');
    expect(clean).not.toContain('xyz98765');
    expect(clean).not.toContain('sk-1234');
  });

  it('health record mein sirf code/version/der — zaati cheez ghus hi nahi sakti', () => {
    const s = mem();
    recordHealth({ kind: 'error', ok: false, code: 'Fail kingaamir022@gmail.com 03001234567',
      version: '1.8.7', durationMs: 120 }, s);
    const raw = s.dump();
    expect(raw).not.toContain('@');
    expect(raw).not.toContain('0300');
    const ev = readHealth(s)[0];
    expect(ev.code).toMatch(/^[a-z0-9-]+$/);
    expect(safeHealthCode('Sync Error!!')).toBe('sync-error');
  });

  it('sehat record state/backup/sync mein nahi jata (device par hi rehta hai)', () => {
    const s = mem();
    recordHealth({ kind: 'app-open', ok: true, code: 'opened', version: '1.8.7' }, s);
    const state = emptyState();
    const exported = JSON.stringify(sanitizeStateForExport(state));
    expect(exported).not.toContain('tdk-health');
    expect(exported).not.toContain('app-open');
    expect(readHealth(s)).toHaveLength(1); // sirf local storage mein
  });

  it('SLO budget: 1% se zyada ghalti = budget khatam, laal', () => {
    const ev = (kind: HealthEvent['kind'], ok: boolean, ms?: number): HealthEvent =>
      ({ at: '2027-01-01T00:00:00Z', kind, ok, code: 'x', version: '1-8-7', durationMs: ms });
    const good = healthSummary(
      [...Array(100)].map(() => ev('app-open', true, 800)), '1.8.7');
    expect(good.opens).toBe(100);
    expect(good.openMedianMs).toBe(800);
    expect(good.budgetLeftPct).toBe(100);
    expect(good.status).toBe('green');

    const bad = healthSummary(
      [...[...Array(100)].map(() => ev('app-open', true, 800)),
        ev('error', false), ev('error', false)], '1.8.7');
    expect(bad.errors).toBe(2);
    expect(bad.budgetLeftPct).toBe(0);
    expect(bad.status).toBe('red');

    const half = healthSummary(
      [...[...Array(200)].map(() => ev('app-open', true)), ev('error', false)], '1.8.7');
    expect(half.budgetLeftPct).toBe(50);
    expect(half.status).toBe('green');

    expect(healthSummary([], '1.8.7').status).toBe('none');
  });

  it('update/sync kamyabi-nakami alag ginti, purane record hadd mein', () => {
    const s = mem();
    for (let i = 0; i < 250; i++) {
      recordHealth({ kind: 'sync', ok: i % 2 === 0, code: 'push', version: '1.8.7' }, s);
    }
    const list = readHealth(s);
    expect(list.length).toBeLessThanOrEqual(200);
    const sum = healthSummary(list, '1.8.7');
    expect(sum.syncOk + sum.syncFail).toBe(list.length);
  });
});
