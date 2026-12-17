/**
 * Patch the Capacitor-generated android/ project (CI runs `cap add android`
 * fresh every build) — SECURITY HARDENING (v1.5.0).
 *
 * Play Protect "Harmful app blocked" fix: v1.3.0 added
 * REQUEST_INSTALL_PACKAGES + a native installer plugin; Play Protect flags
 * apps that can install other apps as harmful. Both are REMOVED here.
 * Updates now download via Chrome and the user installs from Chrome
 * (in-app Urdu guide). The app keeps only INTERNET (+ network state).
 *
 * Hardening applied:
 *  1. Strip every permission except INTERNET / ACCESS_NETWORK_STATE
 *     (no camera, mic, location, contacts, storage, install-packages).
 *  2. Remove our old FileProvider + UpdateInstallerPlugin if present.
 *  3. allowBackup=false (adb/cloud backup se data churi nahi),
 *     usesCleartextTraffic=false + networkSecurityConfig (sirf HTTPS,
 *     sirf system CA — nakli certificate wala MITM nahi),
 *     dataExtractionRules/fullBackupContent (sab exclude).
 *  4. Exported components: sirf launcher activity exported, baqi sab false.
 *  5. MainActivity: WebView debugging OFF, file access OFF,
 *     mixed content kabhi nahi, safe browsing ON.
 *
 * Idempotent: safe to run twice. Fails loudly if the generated project
 * shape is not what we expect, so CI never ships an unhardened APK.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const APP_ID = 'com.thekedarkhata.app';
const root = process.cwd();
const manifestPath = join(root, 'android/app/src/main/AndroidManifest.xml');
const javaDir = join(root, 'android/app/src/main/java', ...APP_ID.split('.'));
const mainActivityPath = join(javaDir, 'MainActivity.java');
const pluginPath = join(javaDir, 'UpdateInstallerPlugin.java');
const xmlDir = join(root, 'android/app/src/main/res/xml');

for (const p of [manifestPath, mainActivityPath]) {
  if (!existsSync(p)) {
    console.error(`patch-android: missing ${p} — run after "npx cap add android"`);
    process.exit(1);
  }
}

/* 1. Old installer plugin file hatao (agar purani build se reh gaya ho) */
if (existsSync(pluginPath)) rmSync(pluginPath);
const oldFilePaths = join(xmlDir, 'file_paths.xml');
if (existsSync(oldFilePaths)) rmSync(oldFilePaths);

/* 2. Manifest hardening */
let manifest = readFileSync(manifestPath, 'utf8');

// 2a. Permissions: sirf allowlist rakho, baqi sab hatao
const ALLOWED_PERMISSIONS = new Set([
  'android.permission.INTERNET',
  'android.permission.ACCESS_NETWORK_STATE',
]);
manifest = manifest.replace(
  /[ \t]*<uses-permission[^>]*android:name="([^"]+)"[^>]*\/>\n?/g,
  (whole, name) => (ALLOWED_PERMISSIONS.has(name) ? whole : ''),
);
// INTERNET lazmi hai (update check, WhatsApp) — na ho to add karo
if (!manifest.includes('android.permission.INTERNET')) {
  manifest = manifest.replace(
    /(<manifest[^>]*>)/,
    `$1\n    <uses-permission android:name="android.permission.INTERNET" />`,
  );
}

// 2b. Purana FileProvider block hatao
manifest = manifest.replace(
  /[ \t]*<provider[^>]*\.fileprovider"[^>]*>[\s\S]*?<\/provider>\n?/g, '',
);
manifest = manifest.replace(
  /[ \t]*<provider[^>]*\.fileprovider"[^>]*\/>\n?/g, '',
);

// 2c. Application attributes: backup band, cleartext band, NSC, extraction rules
const setAppAttr = (xml, attr, value) => {
  const re = new RegExp(`(<application[^>]*?)\\s+android:${attr}="[^"]*"`);
  if (re.test(xml)) return xml.replace(re, `$1 android:${attr}="${value}"`);
  return xml.replace(/<application/, `<application android:${attr}="${value}"`);
};
manifest = setAppAttr(manifest, 'allowBackup', 'false');
manifest = setAppAttr(manifest, 'usesCleartextTraffic', 'false');
manifest = setAppAttr(manifest, 'networkSecurityConfig', '@xml/network_security_config');
manifest = setAppAttr(manifest, 'dataExtractionRules', '@xml/data_extraction_rules');
manifest = setAppAttr(manifest, 'fullBackupContent', '@xml/backup_rules');
// debuggable HARDCODE MAT KARO: android:debuggable="false" likhne par
// lintVitalRelease HardcodedDebugMode se FAIL hota hai. Release build
// khud debuggable=false rakhta hai, is liye attribute maujood ho to
// hata do — manifest mein debuggable bilkul nahi hona chahiye.
manifest = manifest.replace(/\s+android:debuggable="[^"]*"/g, '');

// 2d. Exported: sirf launcher (MAIN/LAUNCHER intent-filter wali activity)
//     exported=true, baqi har component exported=false.
const setExported = (attrs, want) => (/android:exported="[^"]*"/.test(attrs)
  ? attrs.replace(/android:exported="[^"]*"/, `android:exported="${want}"`)
  : `${attrs} android:exported="${want}"`);
// Paired tags (closing tag lazmi — warna lazy match sirf opening tag pakarta hai)
manifest = manifest.replace(
  /<(activity|activity-alias|service|receiver|provider)\b([^>]*[^/])>([\s\S]*?)<\/\1>/g,
  (whole, tag, attrs, inner) => {
    const isLauncher = tag.startsWith('activity')
      && /android\.intent\.action\.MAIN/.test(inner)
      && /android\.intent\.category\.LAUNCHER/.test(inner);
    return `<${tag}${setExported(attrs, isLauncher ? 'true' : 'false')}>${inner}</${tag}>`;
  },
);
// Self-closing tags: kabhi launcher nahi hote
manifest = manifest.replace(
  /<(activity|activity-alias|service|receiver|provider)\b([^>]*)\/>/g,
  (whole, tag, attrs) => `<${tag}${setExported(attrs, 'false')}/>`,
);

if (manifest.includes('REQUEST_INSTALL_PACKAGES') || manifest.includes('.fileprovider')
    || manifest.includes('android:debuggable')) {
  console.error('patch-android: install permission/FileProvider/debuggable ab bhi manifest mein hai — FAIL');
  process.exit(1);
}
writeFileSync(manifestPath, manifest);

/* 3. Network security config: sirf HTTPS, sirf system certificates */
mkdirSync(xmlDir, { recursive: true });
writeFileSync(join(xmlDir, 'network_security_config.xml'), `<?xml version="1.0" encoding="utf-8"?>
<!-- Sirf HTTPS; user-installed (nakli) certificates qabool nahi. -->
<network-security-config>
    <base-config cleartextTrafficPermitted="false">
        <trust-anchors>
            <certificates src="system" />
        </trust-anchors>
    </base-config>
</network-security-config>
`);
/* Backup/extraction: kuch bhi cloud backup ya device-transfer mein nahi. */
writeFileSync(join(xmlDir, 'data_extraction_rules.xml'), `<?xml version="1.0" encoding="utf-8"?>
<data-extraction-rules>
    <cloud-backup>
        <exclude domain="root" path="." />
        <exclude domain="file" path="." />
        <exclude domain="database" path="." />
        <exclude domain="sharedpref" path="." />
        <exclude domain="external" path="." />
    </cloud-backup>
    <device-transfer>
        <exclude domain="root" path="." />
        <exclude domain="file" path="." />
        <exclude domain="database" path="." />
        <exclude domain="sharedpref" path="." />
        <exclude domain="external" path="." />
    </device-transfer>
</data-extraction-rules>
`);
writeFileSync(join(xmlDir, 'backup_rules.xml'), `<?xml version="1.0" encoding="utf-8"?>
<full-backup-content>
    <exclude domain="root" path="." />
    <exclude domain="file" path="." />
    <exclude domain="database" path="." />
    <exclude domain="sharedpref" path="." />
    <exclude domain="external" path="." />
</full-backup-content>
`);

/* 4. MainActivity: purani plugin registration hatao, WebView hardening lagao */
let main = readFileSync(mainActivityPath, 'utf8');
main = main.replace(/[ \t]*registerPlugin\(UpdateInstallerPlugin\.class\);\n?/g, '');

const HARDEN_MARKER = '// TDK-SECURITY-HARDENING v1.5.0';
if (!main.includes(HARDEN_MARKER)) {
  const hardening = `
    ${HARDEN_MARKER}: WebView debugging/file-access band, mixed content kabhi nahi.
    private void hardenWebView() {
        android.webkit.WebView.setWebContentsDebuggingEnabled(false);
        try {
            android.webkit.WebView webView = getBridge().getWebView();
            android.webkit.WebSettings s = webView.getSettings();
            s.setAllowFileAccess(false);
            s.setAllowFileAccessFromFileURLs(false);
            s.setAllowUniversalAccessFromFileURLs(false);
            s.setMixedContentMode(android.webkit.WebSettings.MIXED_CONTENT_NEVER_ALLOW);
            if (android.os.Build.VERSION.SDK_INT >= android.os.Build.VERSION_CODES.O) {
                s.setSafeBrowsingEnabled(true);
            }
        } catch (Exception ignored) {
            // Bridge tayyar na ho to bhi app chale; manifest hardening phir bhi hai.
        }
    }
`;
  if (/public class MainActivity extends BridgeActivity \{\s*\}/.test(main)) {
    main = main.replace(
      /public class MainActivity extends BridgeActivity \{\s*\}/,
      `public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(android.os.Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        hardenWebView();
    }
${hardening}}`,
    );
  } else if (main.includes('super.onCreate(savedInstanceState);')) {
    main = main.replace(
      'super.onCreate(savedInstanceState);',
      'super.onCreate(savedInstanceState);\n        hardenWebView();',
    );
    // class ke aakhri } se pehle method lagao
    const idx = main.lastIndexOf('}');
    main = main.slice(0, idx) + hardening + main.slice(idx);
  } else {
    console.error('patch-android: MainActivity shape unexpected:\n' + main);
    process.exit(1);
  }
}
if (main.includes('UpdateInstallerPlugin')) {
  console.error('patch-android: UpdateInstallerPlugin ab bhi MainActivity mein hai — FAIL');
  process.exit(1);
}
writeFileSync(mainActivityPath, main);

const perms = [...manifest.matchAll(/<uses-permission[^>]*android:name="([^"]+)"/g)].map(m => m[1]);
console.log('patch-android: SECURITY OK — permissions:', perms.join(', ') || '(none)');
console.log('patch-android: allowBackup=false, cleartext=false, NSC, exported sirf launcher, WebView hardened');
