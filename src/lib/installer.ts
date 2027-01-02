/**
 * Update install flow — Play Protect fix (v1.5.0).
 *
 * Masla (user screenshot 2026-12-16): Google Play Protect ne
 * "Harmful app blocked" dikhaya. Bari wajah v1.3.0 mein add ki gayi
 * REQUEST_INSTALL_PACKAGES permission thi — jo app khud doosri apps
 * install kar sake, Play Protect usay khatarnak samajhta hai.
 *
 * Fix: woh permission aur native installer plugin dono HATA diye.
 * Ab update Chrome/browser se download hota hai aur user Chrome se
 * Open karke Install karta hai — app ke andar saaf Urdu 3-step guide
 * ke saath. App ke paas ab sirf INTERNET permission hai.
 *
 * Saaf baat: Play Store par na hone ki wajah se Play Protect kabhi
 * kabhi phir bhi warning de sakta hai ("Install anyway") — lekin
 * harmful-block wali bari wajah (install permission) khatam ho gayi.
 */
import { isOfficialUpdateUrl } from './security';

export type InstallFlow = 'browser-guide' | 'browser-download' | 'web-refresh';

/** Pure decision: update button dabane par kya ho. */
export function chooseInstallFlow(opts: {
  platform: 'android' | 'windows' | 'web';
  hasUrl: boolean;
}): InstallFlow {
  if (!opts.hasUrl || opts.platform === 'web') return 'web-refresh';
  // Android par pehle guide sheet (Chrome se download + Open + Install),
  // taake permission usi app (Chrome) ko mile jis se APK khule.
  // Windows par bhi pehle guide sheet (v1.8.9, user screenshot): Setup
  // EXE par code-signing certificate nahi, is liye Edge "isn't commonly
  // downloaded" warning deta hai aur sirf "See more" dikhta hai — user
  // atak gaya. Guide pehle se bata deti hai: See more -> Keep ->
  // Keep anyway -> file kholein. Certificate paiso wala hai, zero
  // budget mein warning khatam karna mumkin nahi, guide hi asal hal hai.
  return 'browser-guide';
}

/**
 * Update link kholne se pehle official hona lazmi hai — nakli ya badla
 * hua link app kabhi nahi kholegi.
 */
export function canOpenUpdateUrl(
  url: string | null | undefined,
  version: string | null | undefined,
  platform: 'android' | 'windows' | 'web',
): boolean {
  return isOfficialUpdateUrl(url, version, platform);
}
