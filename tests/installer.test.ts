import { describe, expect, it } from 'vitest';
import { chooseInstallFlow } from '../src/lib/installer';

describe('install flow (permission loop fix)', () => {
  it('Android app + permission mili hui -> seedha native install', () => {
    expect(chooseInstallFlow({ platform: 'android', nativeInstaller: true, canInstall: true, hasUrl: true })).toBe('native-install');
  });
  it('Android app + permission nahi -> pehle Urdu guide, phir settings', () => {
    expect(chooseInstallFlow({ platform: 'android', nativeInstaller: true, canInstall: false, hasUrl: true })).toBe('native-guide');
    expect(chooseInstallFlow({ platform: 'android', nativeInstaller: true, canInstall: null, hasUrl: true })).toBe('native-guide');
  });
  it('browser/PC -> download link; web -> refresh', () => {
    expect(chooseInstallFlow({ platform: 'android', nativeInstaller: false, canInstall: null, hasUrl: true })).toBe('browser-download');
    expect(chooseInstallFlow({ platform: 'windows', nativeInstaller: false, canInstall: null, hasUrl: true })).toBe('browser-download');
    expect(chooseInstallFlow({ platform: 'web', nativeInstaller: false, canInstall: null, hasUrl: false })).toBe('web-refresh');
  });
});
