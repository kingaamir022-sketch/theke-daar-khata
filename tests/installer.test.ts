import { describe, expect, it } from 'vitest';
import { canOpenUpdateUrl, chooseInstallFlow } from '../src/lib/installer';
import { t } from '../src/lib/i18n';

const APK = 'https://github.com/kingaamir022-sketch/theke-daar-khata/releases/download/v1.5.0/Theke-Daar-Khata-Release.apk';
const SETUP = 'https://github.com/kingaamir022-sketch/theke-daar-khata/releases/download/v1.5.0/Theke-Daar-Khata-Setup-1.5.0.exe';

describe('install flow (Play Protect fix — native installer hata diya)', () => {
  it('Android -> pehle Urdu guide sheet, phir Chrome se download', () => {
    expect(chooseInstallFlow({ platform: 'android', hasUrl: true })).toBe('browser-guide');
  });
  it('Windows -> pehle Edge guide sheet (See more/Keep anyway); web/url na ho -> refresh', () => {
    // v1.8.9: unsigned Setup par Edge "isn't commonly downloaded" deta
    // hai, sirf "See more" dikhta hai — guide pehle, download baad mein.
    expect(chooseInstallFlow({ platform: 'windows', hasUrl: true })).toBe('browser-guide');
    expect(chooseInstallFlow({ platform: 'web', hasUrl: true })).toBe('web-refresh');
    expect(chooseInstallFlow({ platform: 'android', hasUrl: false })).toBe('web-refresh');
  });
  it('sirf official GitHub release link khulta hai', () => {
    expect(canOpenUpdateUrl(APK, '1.5.0', 'android')).toBe(true);
    expect(canOpenUpdateUrl(SETUP, '1.5.0', 'windows')).toBe(true);
    // Nakli / badle hue link kabhi nahi
    expect(canOpenUpdateUrl(APK.replace('github.com', 'evil.example'), '1.5.0', 'android')).toBe(false);
    expect(canOpenUpdateUrl(APK.replace('https:', 'http:'), '1.5.0', 'android')).toBe(false);
    expect(canOpenUpdateUrl(APK, '1.4.0', 'android')).toBe(false); // version mismatch
    expect(canOpenUpdateUrl(APK.replace('kingaamir022-sketch', 'someone-else'), '1.5.0', 'android')).toBe(false);
    expect(canOpenUpdateUrl(SETUP, '1.5.0', 'android')).toBe(false); // ghalat platform asset
    expect(canOpenUpdateUrl(undefined, '1.5.0', 'android')).toBe(false);
  });
});

describe('PC/Edge guide (v1.8.9)', () => {
  it('Urdu guide mein See more -> Keep -> Keep anyway -> file kholein saaf likha hai', () => {
    const L = t('ur');
    for (const w of ['See more', 'Keep anyway', 'Run anyway']) expect(L.pcGuideBody).toContain(w);
    expect(L.pcGuideBody.indexOf('See more')).toBeLessThan(L.pcGuideBody.indexOf('Keep anyway'));
    expect(L.firstInstallGuidePc).toContain('Keep anyway');
    expect(L.installStartingPc).toContain('See more');
    // Mobile guide waisa hi
    expect(L.installGuideBody).toContain('Chrome');
    expect(L.firstInstallGuide).toContain('APK');
  });
});
