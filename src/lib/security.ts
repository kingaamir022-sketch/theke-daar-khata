import type { AppState } from './types';

/**
 * Hifazat (security) helpers — user order 2026-12-16: "koi isay hack ya
 * data churi na kar sake."
 *
 * - PIN: salted PBKDF2-HMAC-SHA256 (WebCrypto), purana SHA-256 PIN pehli
 *   sahi entry par khud upgrade ho jata hai. Ghalat PIN par lockout.
 * - Backup/export/sync mein secrets (PIN hash, WhatsApp token, Supabase
 *   key) KABHI nahi jate. Password-wala (AES-GCM encrypted) backup bhi hai.
 * - Update sirf official GitHub release se, HTTPS, exact asset naam.
 */

/* ---------------- PIN hashing (PBKDF2 + salt) ---------------- */

export const PIN_PBKDF2_ITERATIONS = 120_000;
const PIN_FORMAT = 'pbkdf2';

const b64 = (bytes: Uint8Array): string => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
};
const unb64 = (s: string): Uint8Array =>
  Uint8Array.from(atob(s), c => c.charCodeAt(0));

/** Constant-time string compare (timing attack se bachao). */
export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function pbkdf2(pin: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations }, key, 256);
  return new Uint8Array(bits);
}

/** Naya PIN hash: "pbkdf2$120000$<salt b64>$<hash b64>" — har dafa naya salt. */
export async function hashPinSecure(pin: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2(pin, salt, PIN_PBKDF2_ITERATIONS);
  return `${PIN_FORMAT}$${PIN_PBKDF2_ITERATIONS}$${b64(salt)}$${b64(hash)}`;
}

/** Purana (v1.4 tak) unsalted SHA-256 hash — sirf migration verify ke liye. */
export async function legacyHashPin(pin: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('tdk:' + pin));
  return [...new Uint8Array(buf)].map(x => x.toString(16).padStart(2, '0')).join('');
}

export interface PinVerify { ok: boolean; /** Sahi PIN lekin purana hash — naya hash save kar do. */ needsUpgrade: boolean }

/** PIN check: naya PBKDF2 bhi, purana SHA-256 bhi (upgrade flag ke saath). */
export async function verifyPin(pin: string, stored: string): Promise<PinVerify> {
  if (!stored) return { ok: false, needsUpgrade: false };
  if (stored.startsWith(PIN_FORMAT + '$')) {
    const [, iterStr, saltB64, hashB64] = stored.split('$');
    const iterations = Number(iterStr);
    if (!Number.isFinite(iterations) || iterations < 10_000 || !saltB64 || !hashB64) {
      return { ok: false, needsUpgrade: false };
    }
    try {
      const hash = await pbkdf2(pin, unb64(saltB64), iterations);
      return { ok: safeEqual(b64(hash), hashB64), needsUpgrade: false };
    } catch { return { ok: false, needsUpgrade: false }; }
  }
  // Legacy 64-hex SHA-256
  const ok = safeEqual(await legacyHashPin(pin), stored);
  return { ok, needsUpgrade: ok };
}

/* ---------------- PIN lockout (ghalat koshishon par rukawat) ---------------- */

export const PIN_MAX_FAILS = 5;
export const PIN_LOCK_MS = 60_000;
export interface PinLockState { fails: number; lockedUntil: number }

export const emptyPinLock = (): PinLockState => ({ fails: 0, lockedUntil: 0 });

/** Ek ghalat PIN register karo; 5 par 1 minute lock, counter reset. */
export function registerPinFailure(s: PinLockState, now: number = Date.now()): PinLockState {
  const fails = s.fails + 1;
  if (fails >= PIN_MAX_FAILS) return { fails: 0, lockedUntil: now + PIN_LOCK_MS };
  return { fails, lockedUntil: s.lockedUntil };
}

/** Lock mein kitne ms baqi hain (0 = lock nahi). */
export const pinLockRemainingMs = (s: PinLockState, now: number = Date.now()): number =>
  Math.max(0, s.lockedUntil - now);

const PIN_LOCK_KEY = 'tdk-pin-lock';
export function loadPinLock(): PinLockState {
  try {
    const raw = localStorage.getItem(PIN_LOCK_KEY);
    if (!raw) return emptyPinLock();
    const p = JSON.parse(raw) as Partial<PinLockState>;
    return { fails: Number(p.fails) || 0, lockedUntil: Number(p.lockedUntil) || 0 };
  } catch { return emptyPinLock(); }
}
export function savePinLock(s: PinLockState): void {
  try { localStorage.setItem(PIN_LOCK_KEY, JSON.stringify(s)); } catch { /* storage optional */ }
}
export function clearPinLock(): void {
  try { localStorage.removeItem(PIN_LOCK_KEY); } catch { /* storage optional */ }
}

/* ---------------- Secrets: backup/export/sync se bahar ---------------- */

/**
 * Export/backup/sync ke liye state ki copy jis mein secrets nahi hain:
 * PIN hashes, WhatsApp API token, Supabase anon key khali kar diye jate
 * hain. Hisaab ka data poora rehta hai. Asal state change nahi hoti.
 */
export function sanitizeStateForExport(state: AppState): AppState {
  const s = structuredClone(state);
  s.settings.pinHash = '';
  s.settings.rolePins = { owner: '', munshi: '', viewer: '' };
  s.settings.whatsappApiToken = '';
  s.settings.supabaseAnonKey = '';
  s.settings.deviceUnlock = null; // is device ki credential bahar kabhi nahi
  return s;
}

/**
 * Restore/pull par: backup mein secrets khali hote hain, is liye is device
 * ke maujooda PIN/token/key mehfooz rakho — warna restore se PIN hi ur
 * jata aur app baghair lock ke khul jati.
 */
export function mergeRestoredSecrets(current: AppState, restored: AppState): AppState {
  const s = structuredClone(restored);
  if (!s.settings.pinHash) s.settings.pinHash = current.settings.pinHash;
  for (const r of ['owner', 'munshi', 'viewer'] as const) {
    if (!s.settings.rolePins[r]) s.settings.rolePins[r] = current.settings.rolePins[r];
  }
  if (!s.settings.whatsappApiToken) s.settings.whatsappApiToken = current.settings.whatsappApiToken;
  if (!s.settings.supabaseAnonKey) s.settings.supabaseAnonKey = current.settings.supabaseAnonKey;
  s.settings.deviceUnlock = current.settings.deviceUnlock ?? null; // device wali hi rahe
  return s;
}

/* ---------------- Password-wala encrypted backup (AES-GCM) ---------------- */

export interface EncryptedBackup {
  tdkBackup: 1; encrypted: true; kdf: 'PBKDF2-SHA256'; iterations: number;
  salt: string; iv: string; data: string;
}
export const isEncryptedBackup = (x: unknown): x is EncryptedBackup =>
  !!x && typeof x === 'object' && (x as EncryptedBackup).tdkBackup === 1
  && (x as EncryptedBackup).encrypted === true;

async function backupKey(password: string, salt: Uint8Array, iterations: number): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt: salt as BufferSource, iterations },
    base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

/** Poora hisaab password se band (AES-GCM) — file churi ho jaye to bhi nahi khulta. */
export async function encryptBackup(state: AppState, password: string): Promise<EncryptedBackup> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await backupKey(password, salt, PIN_PBKDF2_ITERATIONS);
  const plain = new TextEncoder().encode(JSON.stringify(sanitizeStateForExport(state)));
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv: iv as BufferSource }, key, plain);
  return {
    tdkBackup: 1, encrypted: true, kdf: 'PBKDF2-SHA256',
    iterations: PIN_PBKDF2_ITERATIONS, salt: b64(salt), iv: b64(iv),
    data: b64(new Uint8Array(cipher)),
  };
}

/** Ghalat password par null (AES-GCM authentication fail) — aadha data kabhi nahi. */
export async function decryptBackup(env: EncryptedBackup, password: string): Promise<AppState | null> {
  try {
    const key = await backupKey(password, unb64(env.salt), env.iterations);
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: unb64(env.iv) as BufferSource }, key, unb64(env.data) as BufferSource);
    return JSON.parse(new TextDecoder().decode(plain)) as AppState;
  } catch { return null; }
}

/* ---------------- Update sirf official GitHub release se ---------------- */

export const OFFICIAL_REPO = 'kingaamir022-sketch/theke-daar-khata';

/**
 * Update download URL sirf tab qabool jab: HTTPS, github.com, apna repo,
 * exact version tag, aur exact asset naam. Koi aur link (nakli update)
 * app kabhi nahi kholegi.
 */
export function isOfficialUpdateUrl(
  url: string | null | undefined,
  version: string | null | undefined,
  platform: 'android' | 'windows' | 'web',
): boolean {
  if (!url || !version || platform === 'web') return false;
  let u: URL;
  try { u = new URL(url); } catch { return false; }
  if (u.protocol !== 'https:' || u.hostname !== 'github.com') return false;
  const asset = platform === 'android'
    ? 'Theke-Daar-Khata-Release.apk'
    : `Theke-Daar-Khata-Setup-${version}.exe`;
  return u.pathname === `/${OFFICIAL_REPO}/releases/download/v${version}/${asset}`;
}

/** Supabase URL sirf HTTPS (cleartext par data/token kabhi nahi). */
export const isHttpsUrl = (url: string): boolean => {
  try { return new URL(url.trim()).protocol === 'https:'; } catch { return false; }
};

/** Logo sirf data:image — restored backup se script-injection nahi. */
export const safeLogoSrc = (logo: string | undefined): string =>
  logo && /^data:image\/(png|jpeg|jpg|gif|webp|svg\+xml);base64,/i.test(logo) ? logo : '';
