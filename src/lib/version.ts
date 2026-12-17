import { isOfficialUpdateUrl } from './security';

/**
 * In-app update system.
 *
 * Single source of truth for the app version is package.json "version";
 * APP_VERSION below must match it (a unit test guards the drift, because
 * the Android versionName / Electron version / GitHub Release tag are all
 * derived from package.json in CI).
 *
 * Update check: the app asks GitHub for the latest Release of its own repo
 * and compares the release tag (v1.2.0) with APP_VERSION. If newer, one tap
 * opens the matching release asset (APK on Android, Setup EXE on Windows)
 * so the OS downloads it and asks to install. Because every APK is signed
 * with the same permanent keystore, the update installs OVER the old app
 * and all khata data stays. The online/PWA copy already auto-updates via
 * the network-first service worker, so it honestly reports "latest".
 *
 * Everything here fails soft: offline, rate-limited (HTTP 403), no release
 * yet (404) or a malformed response all return status "unknown" and the
 * app carries on silently — never error spam, never a fake "update".
 */

/** Bump together with package.json "version" for every release. */
export const APP_VERSION = '1.7.1';

export const RELEASES_LATEST_API =
  'https://api.github.com/repos/kingaamir022-sketch/theke-daar-khata/releases/latest';

/** App khuli rahe to itni der baad dobara auto-check. App khulte hi aur
 * internet wapas aane par check hamesha hota hai (koi rok nahi) — pehle
 * 6 ghante wali rok se nayi update ka banner der se aata tha (user
 * shikayat 2026-12-16: "update walay notification set karo"). */
export const UPDATE_CHECK_INTERVAL_MS = 30 * 60 * 1000;

export type UpdatePlatform = 'android' | 'windows' | 'web';

export interface UpdateInfo {
  status: 'update' | 'latest' | 'unknown';
  /** Latest release version, e.g. "1.2.0" (when known). */
  version?: string;
  /** Direct download URL of the asset for this platform (when update). */
  url?: string;
  /** Release notes text from GitHub (when present). */
  notes?: string;
  platform: UpdatePlatform;
}

/** "v1.2.3" / "1.2" / "1.2.3-beta" -> [1,2,3]; garbage -> null. */
export function parseVersion(v: string | null | undefined): [number, number, number] | null {
  if (!v) return null;
  const m = String(v).trim().replace(/^v/i, '').match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2] ?? 0), Number(m[3] ?? 0)];
}

/** -1 if a<b, 0 if equal, 1 if a>b. Unparseable counts as 0.0.0. */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a) ?? [0, 0, 0];
  const pb = parseVersion(b) ?? [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    if (pa[i] !== pb[i]) return pa[i] < pb[i] ? -1 : 1;
  }
  return 0;
}

export const isNewerVersion = (candidate: string, current: string = APP_VERSION) =>
  compareVersions(candidate, current) > 0;

export interface PlatformEnv {
  userAgent: string;
  /** True inside the Capacitor Android app. */
  capacitorNative?: boolean;
  /** True when launched as an installed PWA (standalone display mode). */
  standalone?: boolean;
}

/**
 * Which download this device needs:
 * - Capacitor app or any Android browser -> APK
 * - Electron app or any Windows browser -> Setup EXE
 * - Installed PWA / iPhone / anything else -> web (auto-updates itself)
 */
export function detectPlatform(env: PlatformEnv): UpdatePlatform {
  const ua = env.userAgent || '';
  if (env.capacitorNative || /Android/i.test(ua)) return 'android';
  if (/Electron/i.test(ua)) return 'windows';
  if (env.standalone) return 'web';
  if (/Windows/i.test(ua)) return 'windows';
  return 'web';
}

/** Platform of the running app (browser globals; safe defaults elsewhere). */
export function currentPlatform(): UpdatePlatform {
  try {
    const w = window as unknown as {
      Capacitor?: { isNativePlatform?: () => boolean };
      navigator: Navigator & { standalone?: boolean };
    };
    return detectPlatform({
      userAgent: w.navigator.userAgent,
      capacitorNative: !!w.Capacitor?.isNativePlatform?.(),
      standalone:
        window.matchMedia?.('(display-mode: standalone)').matches || !!w.navigator.standalone,
    });
  } catch {
    return 'web';
  }
}

interface ReleaseAsset { name?: string; browser_download_url?: string }
interface ReleaseJson { tag_name?: string; name?: string; body?: string; assets?: ReleaseAsset[] }

/**
 * Pick the download for a platform from a release's asset list.
 * SECURITY: sirf official repo + exact version tag + exact asset naam
 * qabool hai — nakli/badla hua link kabhi update nahi banta.
 */
export function pickAsset(
  assets: ReleaseAsset[] | undefined,
  platform: UpdatePlatform,
  version?: string,
): string | undefined {
  const list = (assets ?? []).filter(a => a?.browser_download_url && a?.name);
  const official = list.filter(a => isOfficialUpdateUrl(a.browser_download_url, version, platform));
  return official[0]?.browser_download_url;
}

/** Pure evaluation of a GitHub "latest release" JSON payload. */
export function evaluateRelease(
  json: unknown,
  platform: UpdatePlatform,
  current: string = APP_VERSION,
): UpdateInfo {
  const rel = (json ?? {}) as ReleaseJson;
  const version = parseVersion(rel.tag_name) ? rel.tag_name!.trim().replace(/^v/i, '') : undefined;
  if (!version) return { status: 'unknown', platform };
  if (!isNewerVersion(version, current)) return { status: 'latest', version, platform };
  const url = pickAsset(rel.assets, platform, version);
  // A newer release without a download for this platform (or the web copy,
  // which refreshes itself) still counts as an update we can announce.
  return { status: 'update', version, url, notes: rel.body?.trim() || undefined, platform };
}

type FetchFn = (url: string, init?: RequestInit) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

/**
 * Ask GitHub for the latest release. Never throws:
 * offline / 403 rate-limit / 404 no-release-yet / bad JSON -> "unknown".
 */
export async function checkForUpdate(
  platform: UpdatePlatform = currentPlatform(),
  fetchFn: FetchFn = fetch as unknown as FetchFn,
  current: string = APP_VERSION,
): Promise<UpdateInfo> {
  try {
    const res = await fetchFn(RELEASES_LATEST_API, {
      headers: { Accept: 'application/vnd.github+json' },
      cache: 'no-store',
    });
    if (!res.ok) return { status: 'unknown', platform };
    return evaluateRelease(await res.json(), platform, current);
  } catch {
    return { status: 'unknown', platform };
  }
}

/**
 * Cached update state from a PREVIOUS install must never resurrect the
 * banner after the user has updated: if the cached "update" version is
 * not newer than the version now running, it becomes "latest" (banner
 * gone, Settings honestly shows up-to-date). User rule 2026-12-16:
 * "jab update ho jaye to update wala notification hat jaye."
 */
export function sanitizeCachedUpdate(
  info: UpdateInfo | null | undefined,
  current: string = APP_VERSION,
): UpdateInfo | null {
  if (!info || typeof info !== 'object') return null;
  if (info.status === 'update' && (!info.version || !isNewerVersion(info.version, current))) {
    return { status: 'latest', version: current, platform: info.platform ?? 'web' };
  }
  // Cached link official na ho to hata do — app nakli link nahi kholegi.
  if (info.status === 'update' && info.url
      && !isOfficialUpdateUrl(info.url, info.version, info.platform ?? 'web')) {
    return { ...info, url: undefined };
  }
  return info;
}

/** Banner sirf tab, jab waqai nayi version ho aur usi version ko dismiss na kiya ho. */
export function shouldShowUpdateBanner(
  info: UpdateInfo | null | undefined,
  dismissedVersion: string | null | undefined,
  current: string = APP_VERSION,
): boolean {
  const clean = sanitizeCachedUpdate(info, current);
  return !!clean && clean.status === 'update' && !!clean.version && clean.version !== dismissedVersion;
}

/** Periodic (app khuli rehne par) check ki rok; launch/online/manual par nahi. */
export function shouldAutoCheck(lastCheckAt: number | null | undefined, now: number = Date.now()): boolean {
  if (!lastCheckAt || !Number.isFinite(lastCheckAt)) return true;
  return now - lastCheckAt >= UPDATE_CHECK_INTERVAL_MS;
}

/**
 * Fresh check ka natija purani halat par lagao — saaf usool:
 * - "unknown" (offline/rate-limit): purani halat jaisi hai waisi rahe,
 *   banner ghayab na ho, jhooti "latest" bhi na bane.
 * - "latest" (update ho chuka / sab se naya): banner khatam, dismiss saaf.
 * - "update": banner aye; "Baad mein" sirf usi version ke liye, agli
 *   version par dismiss khud khatam aur banner phir aye.
 */
export function mergeUpdateCheck(
  prev: UpdateInfo | null | undefined,
  fresh: UpdateInfo,
  dismissedVersion: string | null | undefined,
  current: string = APP_VERSION,
): { info: UpdateInfo | null; dismissedVersion: string | null } {
  if (fresh.status === 'unknown') {
    return { info: sanitizeCachedUpdate(prev, current), dismissedVersion: dismissedVersion ?? null };
  }
  const clean = sanitizeCachedUpdate(fresh, current) ?? fresh;
  if (clean.status !== 'update') return { info: clean, dismissedVersion: null };
  return {
    info: clean,
    dismissedVersion: dismissedVersion === clean.version ? (dismissedVersion ?? null) : null,
  };
}

/**
 * Update button click par download ka faisla (v1.6.2 PC bug fix).
 * Wajah: purani install mein cached banner (masalan v1.2.0) chipka raha
 * aur click par baghair fresh check wahi purana Setup baar baar download
 * hota raha, jabke latest us se kahin nayi thi.
 * Usool: download SIRF fresh check se hoga —
 * - fresh "update": hamesha sab se nayi release ka asset download ho.
 * - fresh "latest": kuch download nahi, banner saaf (update ho chuka).
 * - fresh "unknown" (offline/rate-limit): cached purana version KABHI
 *   download nahi hoga; user ko check-fail ka saaf paigham milega.
 */
export type UpdateDownloadDecision =
  | { action: 'download'; info: UpdateInfo }
  | { action: 'already-latest'; info: UpdateInfo }
  | { action: 'check-failed' };

export function resolveUpdateDownload(
  cached: UpdateInfo | null | undefined,
  fresh: UpdateInfo,
  current: string = APP_VERSION,
): UpdateDownloadDecision {
  void cached; // cached version download ke liye kabhi istemal nahi hota
  if (fresh.status === 'unknown') return { action: 'check-failed' };
  const clean = sanitizeCachedUpdate(fresh, current) ?? fresh;
  if (clean.status === 'update' && clean.version && isNewerVersion(clean.version, current)) {
    return { action: 'download', info: clean };
  }
  return { action: 'already-latest', info: clean };
}
