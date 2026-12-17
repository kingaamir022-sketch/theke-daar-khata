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

## Play Protect "Harmful app blocked" fix + Hifazat (v1.5.0)
- v1.3.0 ka native installer (`REQUEST_INSTALL_PACKAGES` permission)
  Play Protect ko "harmful" laga — user screenshot 2026-12-16.
  v1.5.0 mein woh permission aur installer plugin dono HATA diye.
- Ab update Chrome se download hota hai, user Chrome se Open karke
  Install karta hai; app ke andar Urdu 3-step guide sheet hai.
  "Unknown apps" aye to dialog ke Settings se Chrome Allow (ek dafa).
  Play Store par na hone se kabhi kabhi warning phir bhi aa sakti hai
  ("Install anyway") — harmful-block wali bari wajah khatam hai.
- App ki permissions: sirf INTERNET (+ ACCESS_NETWORK_STATE agar ho).
  Camera/mic/location/contacts/storage/install — kuch nahi.
  `scripts/patch-android.mjs` CI mein hardening lagata hai:
  allowBackup=false, usesCleartextTraffic=false, networkSecurityConfig
  (sirf HTTPS, sirf system CA), dataExtractionRules (sab exclude),
  exported sirf launcher, WebView debugging/file-access band.
- CI merged manifest verify karta hai ke REQUEST_INSTALL_PACKAGES
  NAHI hai, saari permissions ki list log mein print hoti hai.
- PIN: salted PBKDF2 hash, purana PIN pehli sahi entry par upgrade,
  5 ghalat koshishon par 1 minute lock.
- Backup/export/sync mein PIN hash, WhatsApp token, Supabase key kabhi
  nahi jate. Password-wala AES-GCM encrypted backup bhi hai.
  Restore par is device ke PIN/token mehfooz rehte hain.
- Update sirf official GitHub release se (HTTPS, exact asset naam);
  nakli link app nahi kholti. Supabase sync sirf HTTPS.
- Update ho jane ke baad banner hat jata hai (`sanitizeCachedUpdate`).
