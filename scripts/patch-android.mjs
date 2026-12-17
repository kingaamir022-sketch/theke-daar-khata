/**
 * Patch the Capacitor-generated android/ project (CI runs `cap add android`
 * fresh every build) so in-app update installs properly instead of the
 * permission loop the user hit:
 *
 *  1. REQUEST_INSTALL_PACKAGES permission in AndroidManifest.
 *  2. FileProvider (authority <applicationId>.fileprovider) + file_paths.xml
 *     so the downloaded APK in app cache can be handed to the installer.
 *  3. UpdateInstallerPlugin (custom Capacitor plugin):
 *     - canInstall()            -> packageManager.canRequestPackageInstalls()
 *     - openInstallSettings()   -> ACTION_MANAGE_UNKNOWN_APP_SOURCES for
 *                                  THIS app (the exact toggle screen)
 *     - downloadAndInstall(url) -> download APK to cache, then ACTION_VIEW
 *                                  install intent (package-archive MIME)
 *  4. MainActivity registers the plugin.
 *
 * Idempotent: safe to run twice. Fails loudly if the generated project
 * shape is not what we expect, so CI never ships a broken installer.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const APP_ID = 'com.thekedarkhata.app';
const root = process.cwd();
const manifestPath = join(root, 'android/app/src/main/AndroidManifest.xml');
const javaDir = join(root, 'android/app/src/main/java', ...APP_ID.split('.'));
const mainActivityPath = join(javaDir, 'MainActivity.java');
const pluginPath = join(javaDir, 'UpdateInstallerPlugin.java');
const filePathsPath = join(root, 'android/app/src/main/res/xml/file_paths.xml');

for (const p of [manifestPath, mainActivityPath]) {
  if (!existsSync(p)) {
    console.error(`patch-android: missing ${p} — run after "npx cap add android"`);
    process.exit(1);
  }
}

/* 1+2. Manifest: permission + FileProvider */
let manifest = readFileSync(manifestPath, 'utf8');
if (!manifest.includes('REQUEST_INSTALL_PACKAGES')) {
  manifest = manifest.replace(
    /(<manifest[^>]*>)/,
    `$1\n    <uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />`,
  );
}
if (!manifest.includes('.fileprovider')) {
  const provider = `
        <provider
            android:name="androidx.core.content.FileProvider"
            android:authorities="\${applicationId}.fileprovider"
            android:exported="false"
            android:grantUriPermissions="true">
            <meta-data
                android:name="android.support.FILE_PROVIDER_PATHS"
                android:resource="@xml/file_paths" />
        </provider>`;
  manifest = manifest.replace(/(\s*<\/application>)/, `${provider}$1`);
}
if (!manifest.includes('REQUEST_INSTALL_PACKAGES') || !manifest.includes('.fileprovider')) {
  console.error('patch-android: manifest patch failed');
  process.exit(1);
}
writeFileSync(manifestPath, manifest);

mkdirSync(dirname(filePathsPath), { recursive: true });
writeFileSync(filePathsPath, `<?xml version="1.0" encoding="utf-8"?>
<paths>
    <cache-path name="updates" path="updates/" />
    <files-path name="files" path="." />
</paths>
`);

/* 3. Native plugin */
writeFileSync(pluginPath, `package ${APP_ID};

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import androidx.core.content.FileProvider;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * In-app update installer: downloads the release APK into app cache and
 * opens the Android installer directly (ACTION_VIEW, package-archive),
 * so the user sees the Install screen instead of a permission loop.
 */
@CapacitorPlugin(name = "UpdateInstaller")
public class UpdateInstallerPlugin extends Plugin {

    @PluginMethod
    public void canInstall(PluginCall call) {
        JSObject ret = new JSObject();
        boolean allowed = Build.VERSION.SDK_INT < Build.VERSION_CODES.O
            || getContext().getPackageManager().canRequestPackageInstalls();
        ret.put("allowed", allowed);
        call.resolve(ret);
    }

    @PluginMethod
    public void openInstallSettings(PluginCall call) {
        try {
            Intent intent = new Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + getContext().getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception e) {
            call.reject("settings-open-failed", e);
        }
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        String url = call.getString("url");
        if (url == null || url.isEmpty()) {
            call.reject("url-missing");
            return;
        }
        new Thread(() -> {
            try {
                File dir = new File(getContext().getCacheDir(), "updates");
                if (!dir.exists()) dir.mkdirs();
                File apk = new File(dir, "Theke-Daar-Khata-Update.apk");
                HttpURLConnection conn = (HttpURLConnection) new URL(url).openConnection();
                conn.setInstanceFollowRedirects(true);
                conn.setConnectTimeout(30000);
                conn.setReadTimeout(120000);
                conn.connect();
                if (conn.getResponseCode() != HttpURLConnection.HTTP_OK) {
                    call.reject("download-http-" + conn.getResponseCode());
                    return;
                }
                try (InputStream in = conn.getInputStream();
                     FileOutputStream out = new FileOutputStream(apk)) {
                    byte[] buf = new byte[65536];
                    int n;
                    while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
                }
                Uri uri = FileProvider.getUriForFile(
                    getContext(), getContext().getPackageName() + ".fileprovider", apk);
                Intent intent = new Intent(Intent.ACTION_VIEW);
                intent.setDataAndType(uri, "application/vnd.android.package-archive");
                intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION
                    | Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(intent);
                JSObject ret = new JSObject();
                ret.put("path", apk.getAbsolutePath());
                ret.put("size", apk.length());
                call.resolve(ret);
            } catch (Exception e) {
                call.reject("install-failed", e);
            }
        }).start();
    }
}
`);

/* 4. Register plugin in MainActivity */
let main = readFileSync(mainActivityPath, 'utf8');
if (!main.includes('UpdateInstallerPlugin')) {
  if (/public class MainActivity extends BridgeActivity \{\s*\}/.test(main)) {
    main = main.replace(
      /public class MainActivity extends BridgeActivity \{\s*\}/,
      `public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(android.os.Bundle savedInstanceState) {
        registerPlugin(UpdateInstallerPlugin.class);
        super.onCreate(savedInstanceState);
    }
}`,
    );
  } else if (main.includes('super.onCreate(savedInstanceState);')) {
    main = main.replace(
      'super.onCreate(savedInstanceState);',
      'registerPlugin(UpdateInstallerPlugin.class);\n        super.onCreate(savedInstanceState);',
    );
  } else {
    console.error('patch-android: MainActivity shape unexpected:\\n' + main);
    process.exit(1);
  }
  writeFileSync(mainActivityPath, main);
}

console.log('patch-android: REQUEST_INSTALL_PACKAGES + FileProvider + UpdateInstallerPlugin OK');
