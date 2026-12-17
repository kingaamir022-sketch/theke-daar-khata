import { describe, expect, it } from 'vitest';
import pkg from '../package.json';
import {
  APP_VERSION, checkForUpdate, compareVersions, detectPlatform, evaluateRelease,
  isNewerVersion, mergeUpdateCheck, parseVersion, pickAsset, sanitizeCachedUpdate, shouldAutoCheck, shouldShowUpdateBanner, UPDATE_CHECK_INTERVAL_MS,
} from '../src/lib/version';

const DL = 'https://github.com/kingaamir022-sketch/theke-daar-khata/releases/download/v1.2.0';
const assets = [
  { name: 'Theke-Daar-Khata-Release.apk', browser_download_url: `${DL}/Theke-Daar-Khata-Release.apk` },
  { name: 'Theke-Daar-Khata-Portable-1.2.0.exe', browser_download_url: `${DL}/Theke-Daar-Khata-Portable-1.2.0.exe` },
  { name: 'Theke-Daar-Khata-Setup-1.2.0.exe', browser_download_url: `${DL}/Theke-Daar-Khata-Setup-1.2.0.exe` },
];
const release = (tag: string) => ({ tag_name: tag, body: 'notes', assets });

describe('version parsing & comparison', () => {
  it('APP_VERSION matches package.json (single source of truth)', () => {
    expect(APP_VERSION).toBe(pkg.version);
    expect(parseVersion(APP_VERSION)).not.toBeNull();
  });
  it('parses v-prefix, short and suffixed versions', () => {
    expect(parseVersion('v1.2.3')).toEqual([1, 2, 3]);
    expect(parseVersion('1.2')).toEqual([1, 2, 0]);
    expect(parseVersion('2')).toEqual([2, 0, 0]);
    expect(parseVersion('v1.2.3-beta')).toEqual([1, 2, 3]);
    expect(parseVersion('garbage')).toBeNull();
    expect(parseVersion('')).toBeNull();
    expect(parseVersion(undefined)).toBeNull();
  });
  it('compares numerically, not as strings (1.10 > 1.9)', () => {
    expect(compareVersions('1.10.0', '1.9.9')).toBe(1);
    expect(compareVersions('v1.1.0', '1.1.0')).toBe(0);
    expect(compareVersions('1.0.9', '1.1.0')).toBe(-1);
    expect(isNewerVersion('1.2.0', '1.1.0')).toBe(true);
    expect(isNewerVersion('1.1.0', '1.1.0')).toBe(false);
    expect(isNewerVersion('1.0.0', '1.1.0')).toBe(false);
  });
});

describe('platform + asset picking', () => {
  it('detects android / windows / web', () => {
    expect(detectPlatform({ userAgent: 'Mozilla Android 14', capacitorNative: true })).toBe('android');
    expect(detectPlatform({ userAgent: 'Mozilla (Linux; Android 13)' })).toBe('android');
    expect(detectPlatform({ userAgent: 'Mozilla Windows NT Electron/31' })).toBe('windows');
    expect(detectPlatform({ userAgent: 'Mozilla (Windows NT 10.0)' })).toBe('windows');
    expect(detectPlatform({ userAgent: 'Mozilla (Windows NT 10.0)', standalone: true })).toBe('web');
    expect(detectPlatform({ userAgent: 'Mozilla (iPhone)' })).toBe('web');
  });
  it('picks APK for android and Setup (not Portable) for windows', () => {
    expect(pickAsset(assets, 'android', '1.2.0')).toBe(`${DL}/Theke-Daar-Khata-Release.apk`);
    expect(pickAsset(assets, 'windows', '1.2.0')).toBe(`${DL}/Theke-Daar-Khata-Setup-1.2.0.exe`);
    expect(pickAsset(assets, 'web')).toBeUndefined();
    expect(pickAsset([], 'android', '1.2.0')).toBeUndefined();
    expect(pickAsset(undefined, 'windows', '1.2.0')).toBeUndefined();
  });
});

describe('release evaluation', () => {
  it('newer release -> update with platform download', () => {
    const a = evaluateRelease(release('v1.2.0'), 'android', '1.1.0');
    expect(a.status).toBe('update'); expect(a.version).toBe('1.2.0');
    expect(a.url).toBe(`${DL}/Theke-Daar-Khata-Release.apk`);
    expect(evaluateRelease(release('v1.2.0'), 'windows', '1.1.0').url).toBe(`${DL}/Theke-Daar-Khata-Setup-1.2.0.exe`);
    const web = evaluateRelease(release('v1.2.0'), 'web', '1.1.0');
    expect(web.status).toBe('update'); expect(web.url).toBeUndefined();
  });
  it('same or older release -> latest (honest, no fake update)', () => {
    expect(evaluateRelease(release('v1.1.0'), 'android', '1.1.0').status).toBe('latest');
    expect(evaluateRelease(release('v1.0.0'), 'android', '1.1.0').status).toBe('latest');
  });
  it('malformed payload -> unknown', () => {
    expect(evaluateRelease(null, 'android').status).toBe('unknown');
    expect(evaluateRelease({}, 'android').status).toBe('unknown');
    expect(evaluateRelease({ tag_name: 'nightly' }, 'android').status).toBe('unknown');
  });
});

describe('checkForUpdate fails soft', () => {
  const ok = (json: unknown) => async () => ({ ok: true, status: 200, json: async () => json });
  it('returns update from a mocked newer release', async () => {
    const info = await checkForUpdate('android', ok(release('v9.9.9')), '1.1.0');
    expect(info.status).toBe('update'); expect(info.version).toBe('9.9.9');
  });
  it('404 (no release yet) and 403 (rate limit) -> unknown, never throws', async () => {
    const notFound = async () => ({ ok: false, status: 404, json: async () => ({}) });
    const limited = async () => ({ ok: false, status: 403, json: async () => ({}) });
    expect((await checkForUpdate('android', notFound)).status).toBe('unknown');
    expect((await checkForUpdate('android', limited)).status).toBe('unknown');
  });
  it('offline (fetch throws) -> unknown', async () => {
    const offline = async () => { throw new Error('offline'); };
    expect((await checkForUpdate('windows', offline)).status).toBe('unknown');
  });
});

describe('auto-check interval (v1.6.1: 6 ghante wali rok khatam)', () => {
  it('periodic check har 30 minute; launch/online/manual par rok nahi', () => {
    expect(UPDATE_CHECK_INTERVAL_MS).toBe(30 * 60 * 1000);
    const now = 1_000_000_000;
    expect(shouldAutoCheck(null, now)).toBe(true);
    expect(shouldAutoCheck(0, now)).toBe(true);
    expect(shouldAutoCheck(now - 1000, now)).toBe(false);
    expect(shouldAutoCheck(now - UPDATE_CHECK_INTERVAL_MS, now)).toBe(true);
  });
});

describe('mergeUpdateCheck — notification set (v1.6.1)', () => {
  const upd = (version: string) => ({ status: 'update' as const, version, platform: 'android' as const });
  it('unknown (offline) par purana banner mehfooz, ghayab nahi', () => {
    const m = mergeUpdateCheck(upd('1.7.0'), { status: 'unknown', platform: 'android' }, null, '1.6.1');
    expect(m.info?.status).toBe('update');
    expect(shouldShowUpdateBanner(m.info, m.dismissedVersion, '1.6.1')).toBe(true);
  });
  it('update ho gaya (latest) to banner khatam + dismiss saaf', () => {
    const m = mergeUpdateCheck(upd('1.7.0'), { status: 'latest', version: '1.7.0', platform: 'android' }, '1.7.0', '1.7.0');
    expect(m.info?.status).toBe('latest');
    expect(m.dismissedVersion).toBeNull();
    expect(shouldShowUpdateBanner(m.info, m.dismissedVersion, '1.7.0')).toBe(false);
  });
  it('"Baad mein" sirf usi version; agli version par banner phir aye', () => {
    const same = mergeUpdateCheck(null, upd('1.7.0'), '1.7.0', '1.6.1');
    expect(shouldShowUpdateBanner(same.info, same.dismissedVersion, '1.6.1')).toBe(false);
    const next = mergeUpdateCheck(same.info, upd('1.8.0'), same.dismissedVersion, '1.6.1');
    expect(next.dismissedVersion).toBeNull();
    expect(shouldShowUpdateBanner(next.info, next.dismissedVersion, '1.6.1')).toBe(true);
  });
  it('purani cache (update ho chuka) unknown check par bhi banner nahi', () => {
    const m = mergeUpdateCheck(upd('1.6.1'), { status: 'unknown', platform: 'android' }, null, '1.6.1');
    expect(m.info?.status).toBe('latest');
    expect(shouldShowUpdateBanner(m.info, m.dismissedVersion, '1.6.1')).toBe(false);
  });
});

describe('update ke baad banner hat jaye (user rule 2026-12-16)', () => {
  const upd = (version: string) => ({ status: 'update' as const, version, url: `https://github.com/kingaamir022-sketch/theke-daar-khata/releases/download/v${version}/Theke-Daar-Khata-Release.apk`, platform: 'android' as const });
  it('latest = current version -> banner nahi, latest status', () => {
    expect(evaluateRelease(release('v1.3.0'), 'android', '1.3.0').status).toBe('latest');
    expect(shouldShowUpdateBanner(upd('1.3.0'), null, '1.3.0')).toBe(false);
  });
  it('latest purana -> banner nahi', () => {
    expect(evaluateRelease(release('v1.2.0'), 'android', '1.3.0').status).toBe('latest');
    expect(shouldShowUpdateBanner(upd('1.2.0'), null, '1.3.0')).toBe(false);
  });
  it('latest naya -> banner aye', () => {
    expect(shouldShowUpdateBanner(upd('1.4.0'), null, '1.3.0')).toBe(true);
  });
  it('update ke baad purani cached state ke saath bhi banner nahi', () => {
    // v1.2.0 par banner cache hua, user ne update karke v1.3.0 laga liya
    const cached = upd('1.3.0');
    expect(sanitizeCachedUpdate(cached, '1.3.0')?.status).toBe('latest');
    expect(shouldShowUpdateBanner(cached, null, '1.3.0')).toBe(false);
    // cached us se bhi purana
    expect(sanitizeCachedUpdate(upd('1.2.0'), '1.3.0')?.status).toBe('latest');
    // waqai nayi cached update mehfooz rahe
    expect(sanitizeCachedUpdate(upd('1.4.0'), '1.3.0')?.status).toBe('update');
    expect(sanitizeCachedUpdate(null, '1.3.0')).toBeNull();
  });
  it('"Baad mein" dismiss sirf usi version ke liye', () => {
    expect(shouldShowUpdateBanner(upd('1.4.0'), '1.4.0', '1.3.0')).toBe(false);
    expect(shouldShowUpdateBanner(upd('1.5.0'), '1.4.0', '1.3.0')).toBe(true);
  });
});
