// Firebase lazy load (v1.8.5): app khulte hi bara Firebase code load
// nahi hota — halke mobile par app tez khulti hai. Login/sync ke
// waqt hi dynamic import se aata hai.
import type { FirebaseApp } from 'firebase/app';
import type { Auth, User } from 'firebase/auth';
import type { Firestore } from 'firebase/firestore';
import type { AppState } from './types';
import { sanitizeStateForExport } from './security';
import { normalizeState } from './store';

/**
 * Gmail login + per-Gmail cloud data (v1.6.0, user order 2026-12-16):
 * jis Gmail se login karke data dala, kisi bhi device par usi Gmail
 * login se wahi saara data; doosri Gmail ka data alag/private.
 *
 * Backend: Firebase (Spark free, asia-south1) — Google Auth + Firestore.
 * Data doc: users/{uid}/state/main, rules sirf apna uid.
 * Secrets (PIN hash, WhatsApp token, Supabase key) cloud par KABHI nahi
 * jate (v1.5 rule) — sanitizeStateForExport har push par lagta hai.
 * Login forced nahi: baghair login app local chalti rehti hai.
 */

/** Public client config (secret nahi — Firebase web config app mein embed hota hai). */
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyCH4ikw6-AhFyfzp8hdpUbAfbWjDhHVMi4',
  authDomain: 'theke-daar-khata.firebaseapp.com',
  projectId: 'theke-daar-khata',
  storageBucket: 'theke-daar-khata.firebasestorage.app',
  messagingSenderId: '716015791357',
  appId: '1:716015791357:web:ea7319199ddada4f106294',
};

/** Firestore doc ki hadd 1 MiB hai — is se bara snapshot push nahi hoga. */
export const MAX_CLOUD_BYTES = 950_000;

export interface GmailUser { uid: string; email: string; name: string; photo: string; emailVerified: boolean; provider: string }

/**
 * Koi bhi Gmail login ho sakti hai — owner Gmail tak mehdood NAHI
 * (user dobara tasdeeq 2026-12-16). Provider par na 'hd' (domain rok)
 * hai na 'login_hint' (ek Gmail fix) — sirf account chunne ka prompt,
 * taake har banda apni Gmail chune. Har Gmail ka data us ke apne
 * users/{uid}/state/main mein alag/private; doosri device par usi
 * Gmail login se wahi data aata hai.
 */
export const GOOGLE_PROVIDER_PARAMS: Record<string, string> = { prompt: 'select_account' };

/** Har Gmail (uid) ka apna alag cloud doc rasta. */
export function cloudDocPath(uid: string): string {
  return `users/${uid}/state/main`;
}

/** PC app se Gmail login ke liye online link (browser mein khulta hai).
 * Firebase Hosting wala link: app domain aur authDomain ek hi khandan
 * (web.app / firebaseapp.com) hon to Google login redirect ke baad
 * browser third-party storage nahi rokta. Purane github.io link par
 * auth/internal-error aata tha (user video 2026-12-17) — is liye
 * online link ab Firebase Hosting hai. */
export const ONLINE_APP_URL = 'https://theke-daar-khata.web.app/';

/** Jin hosts par app domain authDomain ke saath ek hai — login pakka. */
export const AUTH_DOMAIN_HOSTS = ['theke-daar-khata.web.app', 'theke-daar-khata.firebaseapp.com', 'localhost'];
export function isAuthDomainHost(host: string): boolean {
  return AUTH_DOMAIN_HOSTS.includes(host.toLowerCase());
}
/** Is host par login ruk sakta hai — naye link ka button dikhao. */
export function needsHostingLink(host: string, protocol = 'https:'): boolean {
  return protocol !== 'file:' && !isAuthDomainHost(host);
}
export type SyncPhase = 'no-login' | 'syncing' | 'synced' | 'waiting-net' | 'conflict' | 'error';
export interface CloudDoc { stateJson: string; updatedAt: string; device: string; appVersion: string }

/** Asal hisaab hai? Demo/khali state cloud par nahi chadhta, cloud se bharta hai. */
export function hasRealData(s: AppState): boolean {
  if (s.demo) return false;
  return s.workers.length + s.projects.length + s.owners.length
    + s.attendance.length + s.workerPayments.length + s.ownerPayments.length
    + s.expenses.length > 0;
}

export type SyncDecision = 'push' | 'pull' | 'conflict' | 'none';

/**
 * Sync faisla — khamoshi se overwrite kabhi nahi.
 * lastSyncedAt = is device par is Gmail ke saath aakhri kamyab sync ka
 * cloud updatedAt. Dono taraf us ke baad change ho to conflict (user
 * khud chune ga: Cloud wala / Is device wala).
 */
export function decideSync(args: {
  local: AppState;
  cloud: CloudDoc | null;
  lastSyncedAt: string | null;
}): SyncDecision {
  const { local, cloud, lastSyncedAt } = args;
  const localReal = hasRealData(local);
  if (!cloud) return localReal ? 'push' : 'none';
  if (!localReal) return 'pull';
  const localAt = local.updatedAt ?? '';
  if (localAt && localAt === cloud.updatedAt) return 'none';
  if (!lastSyncedAt) return 'conflict'; // pehli dafa, dono taraf asal data
  const localChanged = localAt > lastSyncedAt;
  const cloudChanged = cloud.updatedAt > lastSyncedAt;
  if (localChanged && cloudChanged) return 'conflict';
  if (cloudChanged) return 'pull';
  if (localChanged) return 'push';
  return 'none';
}

/** Cloud doc banao — secrets strip, size check. Bara ho to null + wajah. */
export function buildCloudDoc(
  state: AppState, device: string, appVersion: string,
): { doc: CloudDoc } | { error: string } {
  const clean = sanitizeStateForExport(state);
  clean.pendingChanges = 0;
  const stateJson = JSON.stringify(clean);
  if (new TextEncoder().encode(stateJson).length > MAX_CLOUD_BYTES) {
    return { error: 'Data boht bara hai (tasveerein zyada hain) — cloud sync nahi hua, hisaab is device par mehfooz hai. Tasveerein kam karke dobara koshish karein.' };
  }
  return {
    doc: {
      stateJson,
      updatedAt: state.updatedAt ?? new Date().toISOString(),
      device, appVersion,
    },
  };
}

/** Cloud doc se state — kharab data par null, aadha hisaab kabhi nahi. */
export function parseCloudDoc(doc: CloudDoc | null | undefined): AppState | null {
  if (!doc?.stateJson) return null;
  try {
    const raw = JSON.parse(doc.stateJson) as Partial<AppState>;
    if (!Array.isArray(raw.workers) || !Array.isArray(raw.projects)) return null;
    return normalizeState(raw);
  } catch { return null; }
}

/** Device ka chhota naam (conflict sheet mein dikhane ke liye). */
export function deviceLabel(ua: string = navigator.userAgent): string {
  if (/Android/i.test(ua)) return 'Android phone';
  if (/Electron/i.test(ua)) return 'PC app';
  if (/Windows/i.test(ua)) return 'Windows PC';
  if (/iPhone|iPad/i.test(ua)) return 'iPhone/iPad';
  return 'Browser';
}

/* ---------- per-Gmail sync meta (is device par) ---------- */
const metaKey = (uid: string) => `tdk-gmail-sync-${uid}`;
export interface SyncMeta { lastSyncedAt: string; lastSyncAt: string }
export function loadSyncMeta(uid: string): SyncMeta | null {
  try {
    const raw = localStorage.getItem(metaKey(uid));
    return raw ? JSON.parse(raw) as SyncMeta : null;
  } catch { return null; }
}
export function saveSyncMeta(uid: string, meta: SyncMeta): void {
  try { localStorage.setItem(metaKey(uid), JSON.stringify(meta)); } catch { /* optional */ }
}

/* ---------- Firebase (lazy init, app baghair login bhi chalti hai) ---------- */

type Fb = { app: FirebaseApp; auth: Auth; db: Firestore;
  authMod: typeof import('firebase/auth'); fsMod: typeof import('firebase/firestore') };
let fbPromise: Promise<Fb> | null = null;
async function fb(): Promise<Fb> {
  if (!fbPromise) {
    fbPromise = (async () => {
      const [{ initializeApp }, authMod, fsMod] = await Promise.all([
        import('firebase/app'), import('firebase/auth'), import('firebase/firestore'),
      ]);
      const app = initializeApp(FIREBASE_CONFIG);
      const auth = authMod.getAuth(app);
      try { await authMod.setPersistence(auth, authMod.browserLocalPersistence); } catch { /* default chalega */ }
      return { app, auth, db: fsMod.getFirestore(app), authMod, fsMod };
    })();
  }
  return fbPromise;
}

const toUser = (u: User | null): GmailUser | null =>
  u ? { uid: u.uid, email: u.email ?? '', name: u.displayName ?? '', photo: u.photoURL ?? '',
        emailVerified: !!u.emailVerified,
        provider: u.providerData?.[0]?.providerId ?? '' } : null;

/** Email/password account hai aur Gmail tasdeeq baqi hai? */
export function needsEmailVerification(u: GmailUser | null): boolean {
  return !!u && u.provider === 'password' && !u.emailVerified;
}

/** Login state suno. Redirect se wapas aaye hon to woh bhi pakro. */
export async function watchGmailUser(
  cb: (u: GmailUser | null) => void,
  onError?: (message: string) => void,
): Promise<() => void> {
  const { auth, authMod } = await fb();
  authMod.getRedirectResult(auth).catch(e => { onError?.(gmailErrorMessage(e)); });
  return authMod.onAuthStateChanged(auth, u => cb(toUser(u)));
}

/** Popup fail ho to redirect par jane wale error code. */
export const REDIRECT_FALLBACK_CODES = [
  'auth/popup-blocked', 'auth/popup-closed-by-user',
  'auth/cancelled-popup-request',
  'auth/operation-not-supported-in-this-environment',
  'auth/web-storage-unsupported', 'auth/internal-error',
];

/** Asal Firebase error ka saaf Urdu matlab + code chhoti line mein. */
export function gmailErrorMessage(e: unknown, host: string = typeof location !== 'undefined' ? location.hostname : ''): string {
  const code = (e as { code?: string })?.code ?? '';
  const matlab: Record<string, string> = {
    'auth/popup-blocked': 'Browser ne login wali window rok di',
    'auth/popup-closed-by-user': 'Login wali window band ho gayi',
    'auth/cancelled-popup-request': 'Login wali window ruk gayi',
    'auth/unauthorized-domain': 'Is address se Gmail login ki ijazat nahi — online link ya phone app se login karein',
    'auth/operation-not-allowed': 'Yeh login tareeqa abhi on nahi hai (Firebase mein Email/Password on karna hai)',
    'auth/network-request-failed': 'Internet nahi hai — internet aane par login karein, hisaab is device par mehfooz hai',
    'auth/web-storage-unsupported': 'Browser ne login ki jagah rok di',
    'auth/internal-error': 'Login mein rukawat aa gayi',
    'auth/invalid-api-key': 'App ki Google setting mein masla hai',
    'auth/app-not-authorized': 'App ki Google setting mein masla hai',
    'auth/user-disabled': 'Yeh Gmail band hai',
    'auth/email-already-in-use': 'Yeh Gmail pehle se hai — Login karein, ya Google wala button dabayein',
    'auth/invalid-email': 'Gmail sahi likhein, jaisay name@gmail.com',
    'auth/weak-password': 'Password kamzor hai — kam az kam 6 harf, number mila kar rakhein',
    'auth/wrong-password': 'Password ghalat hai — dobara check karke likhein',
    'auth/user-not-found': 'Is Gmail ka account nahi hai — pehle Sign Up karein',
    'auth/invalid-credential': 'Gmail ya password ghalat hai — check karke dobara likhein',
    'auth/too-many-requests': 'Boht zyada koshishein ho gayin — thodi der ruk kar dobara koshish karein',
    'auth/missing-password': 'Password likhein',
  };
  // Cross-domain (github.io) par internal-error ka asal matlab:
  // browser ne redirect ke baad storage roka — naye link par login.
  if (code === 'auth/internal-error' && host && !isAuthDomainHost(host)) {
    return 'Is purane link par browser Gmail login rokta hai — naye link theke-daar-khata.web.app par login karein (auth/internal-error)';
  }
  const base = matlab[code] ?? 'Gmail login nahi hua — dobara koshish karein';
  return code ? `${base} (${code})` : base;
}

/**
 * Google sign-in: popup pehle; popup band/block ho to redirect.
 * Electron (file://) mein Google login wapas nahi aa sakta — saaf
 * Urdu error, jhoota dawa nahi (online link se login ho sakta hai).
 */
export async function signInWithGmail(): Promise<void> {
  if (location.protocol === 'file:') {
    // PC (Electron) app ke andar Google login wapas nahi aa sakta.
    // Best mumkin tareeqa: online link default browser mein khol do —
    // wahan kisi bhi Gmail se login karke usi Gmail ka data milega.
    // Saaf baat: PC app ka local hisaab us se khud sync NAHI hoga.
    try { window.open(ONLINE_APP_URL, '_blank', 'noopener'); } catch { /* browser na khule to paigham hi kaafi */ }
    throw new Error('Online link browser mein khul gaya hai — wahan apni Gmail se login karke wahi data milega. PC app ke andar Gmail login nahi hota, aur PC app ka local hisaab online se khud sync nahi hoga.');
  }
  const { auth, authMod } = await fb();
  const provider = new authMod.GoogleAuthProvider();
  provider.setCustomParameters(GOOGLE_PROVIDER_PARAMS);
  try {
    await authMod.signInWithPopup(auth, provider);
  } catch (e) {
    const code = (e as { code?: string }).code ?? '';
    // Popup wala tareeqa Edge/Chrome ki rok (popup block, third-party
    // storage, window band) se rukta hai — khud redirect par chale
    // jao, wahi page Google par jayega aur login karke wapas ayega.
    if (REDIRECT_FALLBACK_CODES.includes(code)) {
      try { await authMod.signInWithRedirect(auth, provider); return; }
      catch (e2) { throw new Error(gmailErrorMessage(e2)); }
    }
    throw new Error(gmailErrorMessage(e));
  }
}


/* ---------- Sign Up / Login: Gmail + password + tasdeeqi email ----------
 * User order 2026-12-17: "sign up wala gmail create password ur otp
 * gmail par jay". Firebase email verification bhejta hai — Gmail par
 * tasdeeqi link/code wala email jata hai, us par click karne se
 * account tasdeeq ho jata hai, phir login. Har account ka data us ke
 * apne users/{uid} mein alag; doosri device usi account se wahi data.
 * NOTE: Firebase console mein Authentication -> Sign-in method ->
 * Email/Password ON hona chahiye, warna auth/operation-not-allowed. */

export const MIN_PASSWORD = 6;
export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
}
/** Password mazbooti 0-3 (kamzor / theek / mazboot). */
export function passwordStrength(pw: string): 0 | 1 | 2 | 3 {
  if (pw.length < MIN_PASSWORD) return 0;
  let score = 1;
  if (pw.length >= 10) score++;
  if (/[0-9]/.test(pw) && /[a-zA-Z]/.test(pw)) score++;
  return Math.min(3, score) as 0 | 1 | 2 | 3;
}
/** Sign-up form check — ghalti ho to saaf Urdu wajah, warna null. */
export function validateSignup(name: string, email: string, pw: string): string | null {
  if (!name.trim()) return 'Apna naam likhein';
  if (!isValidEmail(email)) return 'Gmail sahi likhein, jaisay name@gmail.com';
  if (pw.length < MIN_PASSWORD) return `Password kam az kam ${MIN_PASSWORD} harf ka rakhein`;
  return null;
}
export function validateLogin(email: string, pw: string): string | null {
  if (!isValidEmail(email)) return 'Gmail sahi likhein, jaisay name@gmail.com';
  if (!pw) return 'Password likhein';
  return null;
}

const verifySettings = () => ({ url: ONLINE_APP_URL, handleCodeInApp: false });

/** Naya account banao + Gmail par tasdeeqi email bhejo. */
export async function signUpWithEmail(name: string, email: string, pw: string): Promise<void> {
  const bad = validateSignup(name, email, pw);
  if (bad) throw new Error(bad);
  const { auth, authMod } = await fb();
  try {
    const cred = await authMod.createUserWithEmailAndPassword(auth, email.trim(), pw);
    try { await authMod.updateProfile(cred.user, { displayName: name.trim() }); } catch { /* naam optional */ }
    await authMod.sendEmailVerification(cred.user, verifySettings());
  } catch (e) { throw new Error(gmailErrorMessage(e)); }
}

/** Gmail + password se login. */
export async function signInWithEmail(email: string, pw: string): Promise<void> {
  const bad = validateLogin(email, pw);
  if (bad) throw new Error(bad);
  const { auth, authMod } = await fb();
  try { await authMod.signInWithEmailAndPassword(auth, email.trim(), pw); }
  catch (e) { throw new Error(gmailErrorMessage(e)); }
}

/** Tasdeeqi email dobara bhejo (login hue account par). */
export async function resendVerification(): Promise<void> {
  const { auth, authMod } = await fb();
  if (!auth.currentUser) throw new Error('Pehle login karein, phir tasdeeqi email dobara bhejein');
  try { await authMod.sendEmailVerification(auth.currentUser, verifySettings()); }
  catch (e) { throw new Error(gmailErrorMessage(e)); }
}

/** "Tasdeeq kar li" check: account taza karke verified hai ya nahi. */
export async function refreshVerification(): Promise<boolean> {
  const { auth, authMod } = await fb();
  if (!auth.currentUser) return false;
  try {
    await authMod.reload(auth.currentUser);
    return !!auth.currentUser.emailVerified;
  } catch (e) { throw new Error(gmailErrorMessage(e)); }
}

/** Password bhool gaye: Gmail par reset link bhejo. */
export async function sendPasswordReset(email: string): Promise<void> {
  if (!isValidEmail(email)) throw new Error('Gmail sahi likhein, jaisay name@gmail.com');
  const { auth, authMod } = await fb();
  try { await authMod.sendPasswordResetEmail(auth, email.trim(), verifySettings()); }
  catch (e) { throw new Error(gmailErrorMessage(e)); }
}

export async function signOutGmail(): Promise<void> {
  const { auth, authMod } = await fb();
  await authMod.signOut(auth);
}

async function stateDocRef(uid: string) {
  const { db, fsMod } = await fb();
  return fsMod.doc(db, cloudDocPath(uid));
}

export async function fetchCloudDoc(uid: string): Promise<CloudDoc | null> {
  const { fsMod } = await fb();
  const snap = await fsMod.getDoc(await stateDocRef(uid));
  return snap.exists() ? snap.data() as CloudDoc : null;
}

export async function pushCloudDoc(uid: string, docData: CloudDoc): Promise<void> {
  const { fsMod } = await fb();
  await fsMod.setDoc(await stateDocRef(uid), docData);
}

/** Realtime listener (v1.8.0): doosri device par kuch bhi add/change
 *  ho to yahan khud aa jaye — manual refresh nahi. Wahi Gmail, wahi
 *  doc; PC app aur mobile app dono isi se bandhe hain. */
export async function watchCloudDoc(
  uid: string,
  cb: (cloud: CloudDoc | null) => void,
  onError?: () => void,
): Promise<() => void> {
  const ref = await stateDocRef(uid);
  const { fsMod } = await fb();
  return fsMod.onSnapshot(ref,
    snap => cb(snap.exists() ? snap.data() as CloudDoc : null),
    () => onError?.());
}
