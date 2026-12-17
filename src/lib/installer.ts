/**
 * In-app update install flow (Android).
 *
 * Problem (user, 2026-12-16): mobile par install nahi ho rahi, bar bar
 * permission wali screen par chali jati hai. Cause: update button sirf
 * download link kholta tha — browser se download, phir jis app se kholo
 * usi ko "unknown apps" permission chahiye, loop ban jata tha.
 *
 * Fix: native UpdateInstaller plugin (scripts/patch-android.mjs) APK ko
 * app cache mein download karke FileProvider se seedha Android installer
 * kholta hai. Permission na mili ho to app ke andar Urdu guide + seedha
 * isi app ki unknown-apps settings kholne ka button.
 *
 * Phone ki setting code se nahi badal sakti: "Allow from this source"
 * ek dafa user ko khud ON karna hoga — guide wahi samjhati hai.
 */
export interface UpdateInstallerPlugin {
  canInstall(): Promise<{ allowed: boolean }>;
  openInstallSettings(): Promise<void>;
  downloadAndInstall(options: { url: string }): Promise<{ path: string; size: number }>;
}

// Capacitor bridge global se plugin lo — @capacitor/core import ki
// zaroorat nahi, web/PWA build halki rehti hai.
function nativePlugin(): UpdateInstallerPlugin {
  const cap = (window as unknown as {
    Capacitor?: { registerPlugin?: (name: string) => UpdateInstallerPlugin; Plugins?: Record<string, UpdateInstallerPlugin> };
  }).Capacitor;
  if (cap?.registerPlugin) return cap.registerPlugin('UpdateInstaller');
  if (cap?.Plugins?.UpdateInstaller) return cap.Plugins.UpdateInstaller;
  throw new Error('UpdateInstaller plugin unavailable');
}

/** True when running inside the Capacitor Android app with our plugin. */
export function hasNativeInstaller(): boolean {
  try {
    const cap = (window as unknown as {
      Capacitor?: { isNativePlatform?: () => boolean; getPlatform?: () => string };
    }).Capacitor;
    return !!cap?.isNativePlatform?.() && cap.getPlatform?.() === 'android';
  } catch {
    return false;
  }
}

export type InstallFlow = 'native-install' | 'native-guide' | 'browser-download' | 'web-refresh';

/** Pure decision: update button dabane par kya ho. */
export function chooseInstallFlow(opts: {
  platform: 'android' | 'windows' | 'web';
  nativeInstaller: boolean;
  canInstall: boolean | null;
  hasUrl: boolean;
}): InstallFlow {
  if (!opts.hasUrl || opts.platform === 'web') return 'web-refresh';
  if (opts.platform === 'android' && opts.nativeInstaller) {
    return opts.canInstall ? 'native-install' : 'native-guide';
  }
  return 'browser-download';
}

export async function nativeCanInstall(): Promise<boolean | null> {
  try {
    const r = await nativePlugin().canInstall();
    return !!r.allowed;
  } catch {
    return null;
  }
}

export async function openNativeInstallSettings(): Promise<boolean> {
  try {
    await nativePlugin().openInstallSettings();
    return true;
  } catch {
    return false;
  }
}

export async function nativeDownloadAndInstall(url: string): Promise<boolean> {
  try {
    await nativePlugin().downloadAndInstall({ url });
    return true;
  } catch {
    return false;
  }
}
