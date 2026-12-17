# Firebase Hosting — Gmail login fix (v1.7.2)

## Masla
github.io par Google login ke baad `auth/internal-error` aata tha:
app domain (kingaamir022-sketch.github.io) aur Firebase authDomain
(theke-daar-khata.firebaseapp.com) alag hain, browser redirect ke
baad third-party storage rok deta hai.

## Hal
App Firebase Hosting par: https://theke-daar-khata.web.app/
Domain aur authDomain ek khandan — login pakka chalega.
PC app ka Gmail login bhi yahi link kholta hai. Purane github.io
link par login screen naye link ka button dikhati hai.

## Deploy — ek dafa ki setting (browser se)
1. Firebase console > project theke-daar-khata > Hosting > Get started
   (site theke-daar-khata ban jayegi).
2. Project settings > Service accounts > Generate new private key
   (JSON file download hogi — kisi ko na bhejein, chat mein nahi).
3. GitHub repo kingaamir022-sketch/theke-daar-khata > Settings >
   Secrets and variables > Actions > New repository secret:
   naam `FIREBASE_SERVICE_ACCOUNT_THEKE_DAAR_KHATA`, value poori JSON.
4. `.github/workflows/deploy-hosting.yml` repo mein upload karein
   (Muse GitHub App workflow file push nahi kar sakta — web UI se).
5. Actions > Deploy Firebase Hosting > Run workflow.
Us ke baad har push par hosting khud update hogi.

## Fori rasta (baghair secret ke)
Firebase console > Hosting > drag-and-drop deploy mein
`Theke-Daar-Khata-Hosting.zip` (dist ka zip) upload kar dein —
app foran web.app par aa jayegi. Har nayi version par dobara
upload karna hoga, is liye upar wala Actions wala tareeqa behtar hai.

## Check
https://theke-daar-khata.web.app/ kholein, v1.7.2 dikhe,
"Google se jari rakhein" dabayein — Google chooser aaye,
Gmail chun kar wapas app mein login ho jaye.
