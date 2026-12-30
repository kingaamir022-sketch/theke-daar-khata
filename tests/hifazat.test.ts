import { describe, expect, it } from 'vitest';
import { sealAuditEntry, sha256Hex, verifyAuditChain, verifySbom, sbomHash } from '../src/lib/hifazat';
import { mergeRestoredSecrets, sanitizeStateForExport } from '../src/lib/security';
import { emptyState } from '../src/lib/store';
import type { AuditEntry } from '../src/lib/types';
import sbom from '../src/lib/sbom.json';

const entry = (id: string, detail: string): AuditEntry =>
  ({ id, at: '2026-12-30T00:00:00.000Z', action: 'worker-payment', detail, actor: 'Owner' });

describe('hifazat round 2 (v1.8.6)', () => {
  it('sha256 sahi hai (known vector)', () => {
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(sha256Hex('')).toBe(
      'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });

  it('audit chain: nayi entries band, check ok; chhup kar tabdeeli pakri jaye', () => {
    const a1 = sealAuditEntry(entry('1', 'Rs 5,000 diya'), undefined);
    const a2 = sealAuditEntry(entry('2', 'Rs 3,000 diya'), a1.hash);
    const a3 = sealAuditEntry(entry('3', 'haazri lagi'), a2.hash);
    const audit = [a3, a2, a1]; // newest first
    expect(verifyAuditChain(audit)).toMatchObject({ ok: true, sealed: 3, legacy: 0 });
    // Purani entry chhup kar badlo — chain tootni chahiye
    const tampered = [a3, { ...a2, detail: 'Rs 30,000 diya' }, a1];
    const r = verifyAuditChain(tampered);
    expect(r.ok).toBe(false);
    expect(r.brokenId).toBe('2');
    // Entry ghayab kar do — prevHash nahi milega
    expect(verifyAuditChain([a3, a1]).ok).toBe(false);
  });

  it('legacy (baghair mohar) entries jhoota fail nahi karti', () => {
    const old = entry('old', 'purana record');
    const a1 = sealAuditEntry(entry('1', 'naya'), undefined);
    expect(verifyAuditChain([a1, old])).toMatchObject({ ok: true, sealed: 1, legacy: 1 });
    expect(verifyAuditChain([old])).toMatchObject({ ok: true, sealed: 0, legacy: 1 });
  });

  it('SBOM sealed list verify hoti hai, tabdeeli pakri jati hai', () => {
    expect(sbom.components.length).toBeGreaterThan(100);
    expect(verifySbom(sbom as never)).toBe(true);
    const names = sbom.components.map(c => c.name);
    for (const n of ['react', 'dexie', 'firebase', '@capacitor/core']) expect(names).toContain(n);
    for (const c of sbom.components) { expect(c.version).toBeTruthy(); expect(c.license).toBeTruthy(); }
    const bad = { ...sbom, components: sbom.components.map((c, i) => i === 0 ? { ...c, version: '9.9.9' } : c) };
    expect(verifySbom(bad as never)).toBe(false);
    expect(sbomHash(sbom.components as never)).toBe(sbom.hash);
  });

  it('device unlock credential backup/sync mein nahi jati, restore par device wali rehti hai', () => {
    const s = emptyState();
    s.settings.deviceUnlock = { credentialId: 'abc123', role: 'owner', createdAt: '2026-12-30' };
    const exported = sanitizeStateForExport(s);
    expect(exported.settings.deviceUnlock).toBeNull();
    expect(JSON.stringify(exported)).not.toContain('abc123');
    const restored = mergeRestoredSecrets(s, exported);
    expect(restored.settings.deviceUnlock?.credentialId).toBe('abc123');
  });
});
