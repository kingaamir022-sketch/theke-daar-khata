import { sha256Hex } from './hifazat';

/**
 * v1.8.7 behtariyan (user approve 2027-01-01):
 * 1) Feature flags + gradual rollout + kill switch: naya feature
 *    pehle band/thode % par, phir 1/5/25/100%; masla ho to switch
 *    se foran band — naya version bhejna nahi parta. Har flag ka
 *    malik + khatam tareekh; purane (expired) flags khud saaf.
 *    HADD (saaf label): server nahi hai — flag setting is account
 *    ki sync se doosri device par jati hai; jis device par sync
 *    nahi, wahan wahi setting alag karni hogi.
 * 2) Privacy-safe sehat (observability): app khulne ki der, update/
 *    sync kamyabi aur ghaltiyan SIRF is device par ginay jate hain.
 *    Naam, number, Gmail, raqam, token — kuch bhi record nahi hota,
 *    aur koi data bahir nahi bheja jata.
 */

/* ---------------- Feature flags ---------------- */
export const ROLLOUT_STEPS = [0, 1, 5, 25, 100] as const;
export type RolloutPercent = typeof ROLLOUT_STEPS[number];

export interface FlagDef {
  key: string;
  labelUr: string; labelEn: string;
  /** Flag ka malik — purana flag saaf karne ki zimmedari isi ki. */
  owner: string;
  /** Is tareekh ke baad flag khatam: feature sab ko (100%) aur
   *  setting khud saaf ho jati hai. */
  expires: string; // YYYY-MM-DD
  /** Naya feature kitne % se shuru ho. */
  defaultPercent: RolloutPercent;
}

export const FEATURE_FLAGS: FlagDef[] = [
  {
    key: 'app-health',
    labelUr: 'ایپ کی صحت والا کارڈ (Settings)',
    labelEn: 'App health card (Settings)',
    owner: 'Muhammad Aamir',
    expires: '2027-04-01',
    defaultPercent: 25,
  },
  {
    key: 'device-unlock',
    labelUr: 'انگلی/چہرہ unlock',
    labelEn: 'Finger/face unlock',
    owner: 'Muhammad Aamir',
    expires: '2027-04-01',
    defaultPercent: 100,
  },
];

/** Owner ki setting (state mein rehti hai, sync se doosri device par jati hai). */
export interface FlagOverride { percent?: number; killed?: boolean }
export type FlagOverrides = Record<string, FlagOverride>;

export const isExpiredFlag = (def: FlagDef, today: string): boolean => today > def.expires;

/** Percent sirf tay shuda steps par: 0/1/5/25/100. Ghalat value qareebi step. */
export function snapPercent(v: number | undefined, fallback: RolloutPercent): RolloutPercent {
  if (v === undefined || !Number.isFinite(v)) return fallback;
  let best: RolloutPercent = ROLLOUT_STEPS[0];
  for (const s of ROLLOUT_STEPS) if (Math.abs(s - v) < Math.abs(best - v)) best = s;
  return best;
}

/** Is device ka pakka (deterministic) number 0–9999 is flag ke liye.
 *  Wohi device har dafa wohi number — 1% walay 5% mein bhi shamil
 *  rehte hain, feature kabhi achanak gayab nahi hota. */
export function flagBucket(flagKey: string, deviceId: string): number {
  return parseInt(sha256Hex(`${flagKey}|${deviceId}`).slice(0, 8), 16) % 10000;
}

export interface FlagState {
  percent: RolloutPercent; killed: boolean; expired: boolean;
  /** Is device par feature chal raha hai ya nahi. */
  enabledHere: boolean;
}

export function flagState(def: FlagDef, override: FlagOverride | undefined,
  deviceId: string, today: string): FlagState {
  const expired = isExpiredFlag(def, today);
  const killed = !expired && !!override?.killed; // kill switch sab par bhari
  const percent = expired ? 100 : snapPercent(override?.percent, def.defaultPercent);
  const enabledHere = !killed && flagBucket(def.key, deviceId) < percent * 100;
  return { percent, killed, expired, enabledHere };
}

export const isFlagEnabled = (def: FlagDef, overrides: FlagOverrides | undefined,
  deviceId: string, today: string): boolean =>
  flagState(def, overrides?.[def.key], deviceId, today).enabledHere;

export const flagByKey = (key: string): FlagDef =>
  FEATURE_FLAGS.find(f => f.key === key) ?? FEATURE_FLAGS[0];

/** Purane flags saaf: expired ya registry se gayab flag ki setting
 *  hata do, taake purani setting hamesha na pari rahe. */
export function cleanupFlagOverrides(overrides: FlagOverrides | undefined,
  today: string): FlagOverrides {
  const out: FlagOverrides = {};
  for (const [key, ov] of Object.entries(overrides ?? {})) {
    const def = FEATURE_FLAGS.find(f => f.key === key);
    if (!def || isExpiredFlag(def, today)) continue;
    out[key] = { percent: snapPercent(ov.percent, def.defaultPercent), killed: !!ov.killed };
  }
  return out;
}

const DEVICE_ID_KEY = 'tdk-device-id';
/** Is device ki pehchan sirf bucket ke liye — koi zaati maloomat nahi,
 *  kahin bheji nahi jati. */
export function deviceBucketId(storage?: Pick<Storage, 'getItem' | 'setItem'>): string {
  try {
    const s = storage ?? localStorage;
    let id = s.getItem(DEVICE_ID_KEY);
    if (!id) {
      id = Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
      s.setItem(DEVICE_ID_KEY, id);
    }
    return id;
  } catch { return 'device-unknown'; }
}

/* ---------------- Privacy-safe sehat (observability) ----------------
 * Sirf ginti aur der. Event mein sirf tay shuda code (a-z, 0-9, -),
 * version aur milliseconds jate hain — naam/number/Gmail/raqam/
 * token ke liye jagah hi nahi hai. Phir bhi redact hifazat hai. */
export type HealthKind = 'app-open' | 'update-check' | 'sync' | 'error';
export interface HealthEvent {
  at: string; kind: HealthKind; ok: boolean;
  code: string; version: string; durationMs?: number;
}
const HEALTH_KEY = 'tdk-health-v1';
const HEALTH_MAX = 200;

/** Kisi bhi text se zaati/secret cheez hata do: Gmail, number,
 *  CNIC, token, lambi chabi. Record se pehle har code is se guzarta hai. */
export function redactText(text: string): string {
  return text
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[gmail]')
    .replace(/\b\d{5}-\d{7}-\d\b/g, '[cnic]')
    .replace(/bearer\s+\S+/gi, 'bearer [token]')
    .replace(/(token|key|password|secret|pin)\s*[:=]\s*\S+/gi, '$1=[chhupa]')
    .replace(/\+?\d[\d\s-]{6,}\d/g, '[number]')
    .replace(/[A-Za-z0-9_-]{24,}/g, '[chabi]');
}

/** Code sirf chhote haroof/number/dash — is ke ilawa sab saaf. */
export const safeHealthCode = (code: string): string =>
  redactText(code).toLowerCase().replace(/[^a-z0-9-]/g, '-').replace(/-+/g, '-')
    .replace(/^-|-$/g, '').slice(0, 40) || 'unknown';

export function readHealth(storage?: Pick<Storage, 'getItem'>): HealthEvent[] {
  try {
    const raw = (storage ?? localStorage).getItem(HEALTH_KEY);
    const arr = raw ? JSON.parse(raw) : [];
    return Array.isArray(arr)
      ? arr.filter(e => e && typeof e.at === 'string' && typeof e.kind === 'string')
      : [];
  } catch { return []; }
}

/** Sehat ka waqia likho — sirf is device par, bahir kabhi nahi. */
export function recordHealth(ev: Omit<HealthEvent, 'at' | 'code'> & { code: string; at?: string },
  storage?: Pick<Storage, 'getItem' | 'setItem'>): HealthEvent[] {
  const clean: HealthEvent = {
    at: ev.at ?? new Date().toISOString(),
    kind: ev.kind, ok: !!ev.ok,
    code: safeHealthCode(ev.code),
    version: safeHealthCode(ev.version),
    durationMs: ev.durationMs !== undefined && Number.isFinite(ev.durationMs)
      ? Math.max(0, Math.round(ev.durationMs)) : undefined,
  };
  const list = [...readHealth(storage), clean].slice(-HEALTH_MAX);
  try { (storage ?? localStorage).setItem(HEALTH_KEY, JSON.stringify(list)); } catch { /* storage full — sehat best-effort hai */ }
  return list;
}

export function clearHealth(storage?: Pick<Storage, 'removeItem'>): void {
  try { (storage ?? localStorage).removeItem(HEALTH_KEY); } catch { /* ignore */ }
}

/* SLO / error budget: hadaf — 100 dafa app khulne mein zyada se
 * zyada 1 ghalti (99%). Budget khatam ho to sehat card laal ho
 * jata hai aur naya feature aage barhane se pehle masla theek
 * karna hai — yahi pehle se tay shuda usool hai. */
export const SLO_ERROR_BUDGET_PCT = 1;

export interface HealthSummary {
  opens: number; errors: number; updateOk: number; updateFail: number;
  syncOk: number; syncFail: number;
  /** App khulne ki aam der (median ms), data na ho to null. */
  openMedianMs: number | null;
  errorRatePct: number;
  /** Budget ka kitna hissa baqi hai (100 = poora baqi, 0 = khatam). */
  budgetLeftPct: number;
  status: 'green' | 'amber' | 'red' | 'none';
  version: string;
}

export function healthSummary(events: HealthEvent[], version: string,
  sinceIso?: string): HealthSummary {
  const ev = sinceIso ? events.filter(e => e.at >= sinceIso) : events;
  const opens = ev.filter(e => e.kind === 'app-open');
  const errors = ev.filter(e => e.kind === 'error' || (e.kind === 'app-open' && !e.ok)).length;
  const durations = opens.map(e => e.durationMs).filter((d): d is number => d !== undefined)
    .sort((a, b) => a - b);
  const openMedianMs = durations.length
    ? durations[Math.floor((durations.length - 1) / 2)] : null;
  const denom = Math.max(opens.length, 1);
  const errorRatePct = opens.length ? (errors / denom) * 100 : 0;
  const budgetLeftPct = opens.length
    ? Math.max(0, Math.min(100, 100 - (errorRatePct / SLO_ERROR_BUDGET_PCT) * 100)) : 100;
  const status: HealthSummary['status'] = !opens.length && !errors ? 'none'
    : budgetLeftPct <= 0 ? 'red' : budgetLeftPct < 50 ? 'amber' : 'green';
  return {
    opens: opens.length, errors,
    updateOk: ev.filter(e => e.kind === 'update-check' && e.ok).length,
    updateFail: ev.filter(e => e.kind === 'update-check' && !e.ok).length,
    syncOk: ev.filter(e => e.kind === 'sync' && e.ok).length,
    syncFail: ev.filter(e => e.kind === 'sync' && !e.ok).length,
    openMedianMs, errorRatePct, budgetLeftPct, status, version,
  };
}
