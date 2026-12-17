import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { toCsv } from '../src/lib/logic';
import {
  decryptBackup, emptyPinLock, encryptBackup, hashPinSecure, isEncryptedBackup,
  isHttpsUrl, isOfficialUpdateUrl, legacyHashPin, mergeRestoredSecrets,
  pinLockRemainingMs, registerPinFailure, safeLogoSrc, sanitizeStateForExport, verifyPin,
} from '../src/lib/security';
import { demoState } from '../src/lib/store';

describe('PIN hifazat (PBKDF2 + salt + lockout)', () => {
  it('naya hash salted PBKDF2 hai, sahi PIN pass, ghalat fail', async () => {
    const h1 = await hashPinSecure('1234');
    const h2 = await hashPinSecure('1234');
    expect(h1).toMatch(/^pbkdf2\$120000\$/);
    expect(h1).not.toBe(h2); // har dafa naya salt
    expect((await verifyPin('1234', h1)).ok).toBe(true);
    expect((await verifyPin('9999', h1)).ok).toBe(false);
    expect((await verifyPin('1234', h1)).needsUpgrade).toBe(false);
  });
  it('purana SHA-256 PIN verify hota hai aur upgrade flag milta hai', async () => {
    const legacy = await legacyHashPin('4321');
    const v = await verifyPin('4321', legacy);
    expect(v.ok).toBe(true);
    expect(v.needsUpgrade).toBe(true);
    expect((await verifyPin('0000', legacy)).ok).toBe(false);
    expect((await verifyPin('4321', '')).ok).toBe(false);
    expect((await verifyPin('4321', 'pbkdf2$garbage')).ok).toBe(false);
  });
  it('5 ghalat koshishon par 1 minute lock, phir khul jata hai', () => {
    let s = emptyPinLock();
    const t0 = 1_000_000;
    for (let i = 0; i < 4; i++) s = registerPinFailure(s, t0);
    expect(pinLockRemainingMs(s, t0)).toBe(0);
    s = registerPinFailure(s, t0); // 5th
    expect(pinLockRemainingMs(s, t0)).toBe(60_000);
    expect(pinLockRemainingMs(s, t0 + 30_000)).toBe(30_000);
    expect(pinLockRemainingMs(s, t0 + 61_000)).toBe(0);
  });
});

describe('backup/export mein secrets kabhi nahi', () => {
  const stateWithSecrets = () => {
    const s = demoState();
    s.settings.pinHash = 'SECRET-PIN-HASH';
    s.settings.rolePins = { owner: 'SECRET-OWNER', munshi: 'SECRET-MUNSHI', viewer: '' };
    s.settings.whatsappApiToken = 'SECRET-WA-TOKEN';
    s.settings.supabaseAnonKey = 'SECRET-SUPABASE-KEY';
    return s;
  };
  it('sanitize: PIN/token/key khali, hisaab poora, asal state mehfooz', () => {
    const s = stateWithSecrets();
    const out = sanitizeStateForExport(s);
    const json = JSON.stringify(out);
    expect(json).not.toContain('SECRET-');
    expect(out.workers.length).toBe(s.workers.length);
    expect(out.attendance.length).toBe(s.attendance.length);
    expect(s.settings.whatsappApiToken).toBe('SECRET-WA-TOKEN'); // asal state change nahi
  });
  it('restore par is device ke PIN/token mehfooz rehte hain', () => {
    const current = stateWithSecrets();
    const restored = sanitizeStateForExport(demoState());
    const merged = mergeRestoredSecrets(current, restored);
    expect(merged.settings.pinHash).toBe('SECRET-PIN-HASH');
    expect(merged.settings.rolePins.owner).toBe('SECRET-OWNER');
    expect(merged.settings.whatsappApiToken).toBe('SECRET-WA-TOKEN');
    expect(merged.settings.supabaseAnonKey).toBe('SECRET-SUPABASE-KEY');
  });
  it('password-wala backup: sahi password khulta hai, ghalat nahi, secrets phir bhi nahi', async () => {
    const s = stateWithSecrets();
    const env = await encryptBackup(s, 'mera-password');
    expect(isEncryptedBackup(env)).toBe(true);
    expect(JSON.stringify(env)).not.toContain('SECRET-');
    expect(JSON.stringify(env)).not.toContain('Rashid'); // hisaab bhi band hai
    const opened = await decryptBackup(env, 'mera-password');
    expect(opened?.workers.length).toBe(s.workers.length);
    expect(opened?.settings.whatsappApiToken).toBe('');
    expect(await decryptBackup(env, 'ghalat-password')).toBeNull();
  });
});

describe('update sirf official GitHub release se', () => {
  const apk = 'https://github.com/kingaamir022-sketch/theke-daar-khata/releases/download/v1.5.0/Theke-Daar-Khata-Release.apk';
  it('official link pass, nakli sab fail', () => {
    expect(isOfficialUpdateUrl(apk, '1.5.0', 'android')).toBe(true);
    expect(isOfficialUpdateUrl(apk.replace('github.com', 'github.com.evil.test'), '1.5.0', 'android')).toBe(false);
    expect(isOfficialUpdateUrl(apk.replace('https:', 'http:'), '1.5.0', 'android')).toBe(false);
    expect(isOfficialUpdateUrl(apk.replace('/v1.5.0/', '/v9.9.9/'), '1.5.0', 'android')).toBe(false);
    expect(isOfficialUpdateUrl(apk.replace('Release.apk', 'Evil.apk'), '1.5.0', 'android')).toBe(false);
    expect(isOfficialUpdateUrl(null, '1.5.0', 'android')).toBe(false);
  });
  it('Supabase sirf HTTPS, logo sirf data:image', () => {
    expect(isHttpsUrl('https://xxxx.supabase.co')).toBe(true);
    expect(isHttpsUrl('http://xxxx.supabase.co')).toBe(false);
    expect(safeLogoSrc('data:image/png;base64,iVBORw0=')).toContain('data:image/png');
    expect(safeLogoSrc('"><script>alert(1)</script>')).toBe('');
    expect(safeLogoSrc('javascript:alert(1)')).toBe('');
  });
  it('CSV formula injection band hai', () => {
    const csv = toCsv([['=HYPERLINK("http://evil")', '+2+2', 'Ali', 1500]]);
    expect(csv).toContain(`"'=HYPERLINK`);
    expect(csv).toContain(`"'+2+2"`);
    expect(csv).toContain('"Ali"');
    expect(csv).toContain('"1500"');
  });
});

/* -------- patch-android.mjs: nakli Capacitor project par asal test -------- */

function fakeAndroidProject(mainActivity: string): string {
  const root = mkdtempSync(join(tmpdir(), 'tdk-fake-'));
  const javaDir = join(root, 'android/app/src/main/java/com/thekedarkhata/app');
  mkdirSync(javaDir, { recursive: true });
  mkdirSync(join(root, 'android/app/src/main/res/xml'), { recursive: true });
  writeFileSync(join(root, 'android/app/src/main/AndroidManifest.xml'), `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />
    <uses-permission android:name="android.permission.CAMERA" />
    <uses-permission android:name="android.permission.RECORD_AUDIO" />
    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
    <uses-permission android:name="android.permission.READ_CONTACTS" />
    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" />
    <application android:allowBackup="true" android:debuggable="true" android:label="Theke Daar Khata" android:usesCleartextTraffic="true">
        <activity android:name=".MainActivity" android:exported="true" android:launchMode="singleTask">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
        <provider android:name="androidx.core.content.FileProvider" android:authorities="\${applicationId}.fileprovider" android:exported="false" android:grantUriPermissions="true">
            <meta-data android:name="android.support.FILE_PROVIDER_PATHS" android:resource="@xml/file_paths" />
        </provider>
        <service android:name=".SomeService" android:exported="true" />
    </application>
</manifest>
`);
  writeFileSync(join(javaDir, 'MainActivity.java'), mainActivity);
  writeFileSync(join(javaDir, 'UpdateInstallerPlugin.java'), '// purana plugin');
  writeFileSync(join(root, 'android/app/src/main/res/xml/file_paths.xml'), '<paths/>');
  return root;
}

const runPatch = (root: string) =>
  execFileSync('node', [join(process.cwd(), 'scripts/patch-android.mjs')], { cwd: root, encoding: 'utf8' });

describe('patch-android.mjs (Play Protect fix + hardening)', () => {
  it('install permission + FileProvider + plugin hat jata hai, sirf INTERNET rehta hai', () => {
    const root = fakeAndroidProject(`package com.thekedarkhata.app;
import com.getcapacitor.BridgeActivity;
public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(android.os.Bundle savedInstanceState) {
        registerPlugin(UpdateInstallerPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
`);
    const out = runPatch(root);
    runPatch(root); // idempotent: doosri dafa bhi theek
    const manifest = readFileSync(join(root, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
    expect(manifest).not.toContain('REQUEST_INSTALL_PACKAGES');
    expect(manifest).not.toContain('fileprovider');
    expect(manifest).not.toContain('CAMERA');
    expect(manifest).not.toContain('RECORD_AUDIO');
    expect(manifest).not.toContain('ACCESS_FINE_LOCATION');
    expect(manifest).not.toContain('READ_CONTACTS');
    expect(manifest).not.toContain('WRITE_EXTERNAL_STORAGE');
    expect(manifest).toContain('android.permission.INTERNET');
    expect(out).toContain('android.permission.INTERNET');
    // Hardening attributes
    expect(manifest).toContain('android:allowBackup="false"');
    expect(manifest).toContain('android:usesCleartextTraffic="false"');
    expect(manifest).toContain('android:networkSecurityConfig="@xml/network_security_config"');
    expect(manifest).toContain('android:dataExtractionRules="@xml/data_extraction_rules"');
    // debuggable attribute bilkul absent (hardcode karne par
    // lintVitalRelease HardcodedDebugMode FAIL hota hai; release build
    // khud false rakhta hai) — fake manifest mein true tha, hat gaya.
    expect(manifest).not.toContain('android:debuggable');
    // Launcher exported, service nahi
    expect(manifest).toMatch(/MainActivity" android:exported="true"/);
    expect(manifest).toMatch(/SomeService" android:exported="false"/);
    // Plugin + file_paths delete, security XML maujood
    const javaDir = join(root, 'android/app/src/main/java/com/thekedarkhata/app');
    expect(existsSync(join(javaDir, 'UpdateInstallerPlugin.java'))).toBe(false);
    expect(existsSync(join(root, 'android/app/src/main/res/xml/file_paths.xml'))).toBe(false);
    const nsc = readFileSync(join(root, 'android/app/src/main/res/xml/network_security_config.xml'), 'utf8');
    expect(nsc).toContain('cleartextTrafficPermitted="false"');
    expect(nsc).toContain('certificates src="system"');
    expect(nsc).not.toContain('src="user"');
    const main = readFileSync(join(javaDir, 'MainActivity.java'), 'utf8');
    expect(main).not.toContain('UpdateInstallerPlugin');
    expect(main).toContain('setWebContentsDebuggingEnabled(false)');
    expect(main).toContain('setAllowFileAccess(false)');
    expect(main).toContain('MIXED_CONTENT_NEVER_ALLOW');
  });
  it('khali MainActivity (Capacitor default) par bhi hardening lagti hai', () => {
    const root = fakeAndroidProject(`package com.thekedarkhata.app;
import com.getcapacitor.BridgeActivity;
public class MainActivity extends BridgeActivity {}
`);
    runPatch(root);
    runPatch(root);
    const main = readFileSync(
      join(root, 'android/app/src/main/java/com/thekedarkhata/app/MainActivity.java'), 'utf8');
    expect(main).toContain('hardenWebView()');
    expect(main).toContain('super.onCreate(savedInstanceState);');
    const manifest = readFileSync(join(root, 'android/app/src/main/AndroidManifest.xml'), 'utf8');
    expect(manifest).toMatch(/MainActivity" android:exported="true"/);
  });
});
