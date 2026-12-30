import type { AuditEntry, Role } from './types';

/**
 * Hifazat round 2 (v1.8.6, user approve 2026-12-30):
 * 1. Device unlock (WebAuthn platform: ungli/chehra/device PIN) jahan
 *    support ho; PIN + Gmail fallback waisa hi. Support na ho to saaf
 *    batao, jhoota dawa nahi.
 * 2. SBOM: app ke components/versions/licences ki hash-sealed list.
 * 3. Audit hash-chain: tabdeeli ka record chhup kar badla jaye to
 *    check par pakra jaye.
 */

/* ---------------- SHA-256 (sync, chhota) ---------------- */
const K = [
  0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
  0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
  0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
  0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
  0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
  0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
  0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
  0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2,
];
const rotr = (x: number, n: number) => (x >>> n) | (x << (32 - n));

export function sha256Hex(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const bitLen = bytes.length * 8;
  const padded = new Uint8Array(((bytes.length + 9 + 63) >> 6) << 6);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const dv = new DataView(padded.buffer);
  dv.setUint32(padded.length - 4, bitLen >>> 0);
  dv.setUint32(padded.length - 8, Math.floor(bitLen / 2 ** 32));
  let h = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
  const w = new Uint32Array(64);
  for (let off = 0; off < padded.length; off += 64) {
    for (let i = 0; i < 16; i++) w[i] = dv.getUint32(off + i * 4);
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i-15],7) ^ rotr(w[i-15],18) ^ (w[i-15] >>> 3);
      const s1 = rotr(w[i-2],17) ^ rotr(w[i-2],19) ^ (w[i-2] >>> 10);
      w[i] = (w[i-16] + s0 + w[i-7] + s1) | 0;
    }
    let [a,b,c,d,e,f,g,hh] = h;
    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e,6) ^ rotr(e,11) ^ rotr(e,25);
      const ch = (e & f) ^ (~e & g);
      const t1 = (hh + S1 + ch + K[i] + w[i]) | 0;
      const S0 = rotr(a,2) ^ rotr(a,13) ^ rotr(a,22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const t2 = (S0 + maj) | 0;
      hh = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
    }
    h = h.map((v, i) => (v + [a,b,c,d,e,f,g,hh][i]) | 0);
  }
  return h.map(v => (v >>> 0).toString(16).padStart(8, '0')).join('');
}

/* ---------------- Audit hash-chain ----------------
 * Audit list nayi-se-purani (newest first) hai. Har nayi entry par
 * prevHash = us se pehli (purani) entry ka hash, aur hash = is entry
 * ke tamam fields + prevHash ka SHA-256. Koi purani entry chhup kar
 * badli jaye to us ka hash nahi milega aur chain toot jayegi. */
export const AUDIT_GENESIS = 'tdk-audit-genesis-v1';

export function auditEntryHash(e: Omit<AuditEntry, 'hash'>): string {
  return sha256Hex([e.prevHash ?? AUDIT_GENESIS, e.id, e.at, e.action, e.detail,
    e.oldValue ?? '', e.newValue ?? '', e.actor ?? ''].join('|'));
}

/** Nayi entry ko chain mein band karo (prevHash + hash lagao). */
export function sealAuditEntry(e: AuditEntry, prevHash: string | undefined): AuditEntry {
  const sealed: AuditEntry = { ...e, prevHash: prevHash ?? AUDIT_GENESIS };
  sealed.hash = auditEntryHash(sealed);
  return sealed;
}

export interface AuditChainResult {
  ok: boolean; sealed: number; legacy: number;
  /** Tooti hui entry ki id (agar ho). */
  brokenId?: string;
}

/** Poori chain check: har sealed entry ka hash dobara gin kar milao,
 *  aur har entry ka prevHash us se purani sealed entry se jura ho.
 *  Purani (baghair hash) entries legacy ginay jate hain, jhoota fail nahi. */
export function verifyAuditChain(audit: AuditEntry[]): AuditChainResult {
  let sealed = 0, legacy = 0;
  for (let i = 0; i < audit.length; i++) {
    const e = audit[i];
    if (!e.hash) { legacy++; continue; }
    sealed++;
    if (auditEntryHash(e) !== e.hash) return { ok: false, sealed, legacy, brokenId: e.id };
    // prevHash agli (purani) sealed entry ka hash hona chahiye; beech
    // mein legacy entries hon to genesis/legacy par chain shuru samjho.
    const older = audit.slice(i + 1).find(x => x.hash);
    if (older && e.prevHash !== older.hash) return { ok: false, sealed, legacy, brokenId: e.id };
    if (!older && e.prevHash !== AUDIT_GENESIS && legacy === 0 && i !== audit.length - 1) {
      return { ok: false, sealed, legacy, brokenId: e.id };
    }
  }
  return { ok: true, sealed, legacy };
}

/* ---------------- SBOM (components ki sealed list) ---------------- */
export interface SbomComponent { name: string; version: string; license: string; integrity?: string }
export interface Sbom {
  app: string; version: string; generatedAt: string;
  components: SbomComponent[]; hash: string;
}
export const sbomCanonical = (components: SbomComponent[]): string =>
  [...components].sort((a, b) => a.name.localeCompare(b.name))
    .map(c => `${c.name}@${c.version}|${c.license}|${c.integrity ?? ''}`).join('\n');
export const sbomHash = (components: SbomComponent[]): string => sha256Hex(sbomCanonical(components));
export const verifySbom = (sbom: Sbom): boolean =>
  Array.isArray(sbom.components) && sbom.components.length > 0 && sbomHash(sbom.components) === sbom.hash;

/* ---------------- Device unlock (WebAuthn platform) ----------------
 * Ungli/chehra/device-PIN se app unlock — sirf jahan browser/device
 * support kare (secure context + platform authenticator). Yeh is
 * device ka lock hai, server login nahi; PIN + Gmail fallback hamesha.
 * Credential id is device ki hai — backup/sync mein kabhi nahi jati. */
export interface DeviceUnlock { credentialId: string; role: Role; createdAt: string }

const b64url = (buf: ArrayBuffer): string =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const unb64url = (s: string): Uint8Array =>
  Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

export type DeviceUnlockSupport = 'yes' | 'no-secure' | 'no-api' | 'no-platform';

/** Support check — wajah ke saath, taake UI saaf bata sakay. */
export async function deviceUnlockSupport(): Promise<DeviceUnlockSupport> {
  if (typeof window === 'undefined' || !window.isSecureContext) return 'no-secure';
  if (!('PublicKeyCredential' in window) || !navigator.credentials?.create) return 'no-api';
  try {
    const ok = await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
    return ok ? 'yes' : 'no-platform';
  } catch { return 'no-platform'; }
}

/** Is device par ungli/chehra/PIN unlock register karo. */
export async function registerDeviceUnlock(ownerName: string, role: Role): Promise<DeviceUnlock> {
  const cred = await navigator.credentials.create({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name: 'Theke Daar Khata' },
      user: {
        id: crypto.getRandomValues(new Uint8Array(16)),
        name: ownerName || 'owner', displayName: ownerName || 'Owner',
      },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: {
        authenticatorAttachment: 'platform', userVerification: 'required',
        residentKey: 'preferred',
      },
      timeout: 60_000,
    },
  }) as PublicKeyCredential | null;
  if (!cred) throw new Error('Device unlock register nahi hua');
  return { credentialId: b64url(cred.rawId), role, createdAt: new Date().toISOString() };
}

/** Ungli/chehra/device-PIN se unlock verify karo. Fail par false. */
export async function verifyDeviceUnlock(unlock: DeviceUnlock): Promise<boolean> {
  try {
    const cred = await navigator.credentials.get({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        allowCredentials: [{ type: 'public-key', id: unb64url(unlock.credentialId) as BufferSource }],
        userVerification: 'required', timeout: 60_000,
      },
    });
    return !!cred;
  } catch { return false; }
}
