# Update System — bar bar download khatam

## User ke liye (Aamir)
- App khulte hi khud check kar leti hai ke nayi update aayi hai ya nahi
  (din mein zyada se zyada chand dafa, internet na ho to khamoshi se ruk jati hai).
- Nayi update ho to Home screen par banner aata hai: **"Nayi update aa gayi
  hai — vX.Y.Z"** aur ek button **"Abhi update karen"**.
- Ek click: nayi app download hoti hai, Android Install poochta hai,
  Install dabayein — nayi app purani ke **oopar** lag jati hai.
  **Saara hisaab/data mehfooz rehta hai, uninstall/backup ki zaroorat nahi.**
- Settings mein bhi **"App Update"** card hai: maujooda version dikhta hai
  aur "Update check karen" button hai.
- PC (EXE) par bhi wahi banner/button nayi Setup file download karta hai.
- Online (browser/PWA) wali app khud hi hamesha latest hoti hai.

### Ek aakhri dafa ki takleef (sirf is dafa)
Purani APK har dafa alag signing key se banti thi, is liye v1.1.0 wali
(permanent key wali) pehli APK purani ke oopar nahi lagegi:
1. Purani app: Settings → Backup (JSON) le lein.
2. Purani app uninstall karen.
3. Nayi v1.1.0 APK install karen, backup Restore kar lein.
Is ke baad har update ek click mein oopar lagegi, data safe rahega.

## Kaise kaam karta hai (technical)
- Version ka single source: `package.json` ka `version`
  (`src/lib/version.ts` ka `APP_VERSION` usi ke barabar — test guard karta hai).
- CI (`.github/workflows/build-apps.yml`) har build par GitHub Release
  `v<version>` banata/refresh karta hai: APK + Setup + Portable assets.
- App `https://api.github.com/repos/kingaamir022-sketch/theke-daar-khata/releases/latest`
  check karti hai, tag ko apne version se compare karti hai, platform ke
  hisaab se `.apk` ya Setup `.exe` asset chunti hai.
  Offline / rate-limit (403) / abhi koi release nahi (404) = khamoshi,
  koi error spam nahi, koi jhooti update nahi.
- Android `versionName` package.json se, `versionCode` CI run number se
  (hamesha barhta hai, is liye Android update qabool karta hai).
- Signing: **permanent keystore** AES-256 encrypted repo mein hai
  (`signing/release.keystore.enc.b64`), CI usay sirf short password
  secret `ANDROID_KEYSTORE_PASSWORD` se decrypt karta hai (alias
  `thekedarkhata`, PKCS12). Lamba `ANDROID_KEYSTORE_BASE64` secret ab
  istemal nahi hota (form mein type karne se corrupt ho gaya tha) — usay
  GitHub se delete kar sakte hain. Password secret ghayab/ghalat ho to
  build fail ho jata hai — ghalti se per-run key wali APK kabhi ship
  nahi hogi.
  Keystore ki backup copy: `~/workspace/theke-daar-khata-release.keystore`
  aur secrets file `~/workspace/theke-daar-khata-signing-secrets.txt`
  (dono chmod 600, kabhi commit nahi karna). **Key kho gayi to update
  oopar nahi lagegi** — is file ko mehfooz rakhen.

## Nayi release nikalna
1. `package.json` mein `version` barhayein (masalan 1.1.0 → 1.2.0).
2. `src/lib/version.ts` mein `APP_VERSION` bhi wahi karen (test yaad dilayega).
3. Push karen — CI APK/EXE bana kar Release `v1.2.0` publish kar dega.
4. Users ko app mein banner nazar aayega; ek click update.

## Install permission loop fix (v1.3.0, user: "bar bar permission wali screen")
- Pehle update button sirf download link kholta tha — browser se download,
  phir jis app se kholo usi ko "unknown apps" permission, loop ban jata tha.
- Ab Android app ke andar native installer hai (`scripts/patch-android.mjs`
  CI mein `cap add android` ke baad chalta hai): manifest mein
  `REQUEST_INSTALL_PACKAGES`, FileProvider
  (`com.thekedarkhata.app.fileprovider`), aur `UpdateInstallerPlugin` —
  APK app cache mein download ho kar seedha Android Install screen khulti hai.
- Permission na mili ho to app Urdu guide sheet dikhati hai aur seedha isi
  app ki unknown-apps Settings kholti hai: "Allow from this source" ON →
  Back → Install. **Yeh ek dafa phone par user ko khud karna hai** —
  Android ki security hai, code se ON nahi ho sakta. Ek dafa ke baad
  har update seedha Install screen par jayegi.
- Pehli manual install: APK Chrome se download + Chrome se hi open;
  dialog ke Settings se Chrome Allow; Samsung Auto Blocker OFF.
  Yahi guide app ki Settings → App Update card mein bhi hai.
- Update ho jane ke baad banner hat jata hai: cached purana "update"
  state current version se compare ho kar saaf ho jata hai
  (`sanitizeCachedUpdate`), "Baad mein" dismiss sirf usi version ke liye.
- CI merged manifest mein permission + FileProvider grep se verify karta hai.
