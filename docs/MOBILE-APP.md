# Mobile app (PWA and Android)

The website is also an installable app. There are two ways to get it on a phone, and both use the
same React code, so every website fix reaches the app too.

## 1. PWA (works now, no store)

Built in: `vite-plugin-pwa` generates `manifest.webmanifest` and the service worker `sw.js` at build
time, and `src/pwa.js` registers it (production builds only).

- **Install:** Android Chrome shows an "Install" banner (`src/components/InstallPrompt.jsx`). On an
  iPhone, open the site in Safari, tap Share, then Add to Home Screen (the banner explains this).
- **What is cached:** only the app shell (pages, scripts, styles, icons) so the app opens instantly and
  shows the "Connection problem" banner offline. Readings are never cached: `/api` always goes to the
  network.
- **Updates:** a new deploy is picked up on the next open (`autoUpdate`, `skipWaiting`).
- **Server:** `deploy/nginx.conf` serves `sw.js` and the manifest with `no-cache`. Do not cache them.
- **Demo mode** (`VITE_USE_MOCK=true`) does not register the service worker.

To check it: open the site in Chrome, DevTools > Application > Manifest / Service Workers, and run
Lighthouse > Progressive Web App.

## 2. Android app (Capacitor)

Capacitor puts the built website inside a native Android app. The project is in `android/`; the app
id is `com.ricemillmart.app` (`capacitor.config.json`). The app has no website to share an address with,
so `.env.capacitor` makes it call `https://ricemillmart.com/api`.

### One-time setup on your computer

1. Install **Node 22+**, **Android Studio** (it brings the Android SDK and a JDK), and pnpm.
2. `pnpm install`
3. Server: add the app's origins to `CORS_ALLOWED_ORIGINS` in `deploy/prod.env` and restart:
   ```
   CORS_ALLOWED_ORIGINS=https://ricemillmart.com,https://localhost,capacitor://localhost
   ```
   Then `nsms up -d`. Without this the app's login fails with a network error.

### Build and run

```
pnpm build:app        # builds the website in "capacitor" mode and copies it into android/
pnpm app:android      # same, then opens Android Studio
```

In Android Studio press Run (a USB phone with developer mode, or an emulator). The `capacitor` build has
no service worker, since the app ships its own copy of the files.

Every time the website changes, run `pnpm build:app` again before building the app. A new
version means raising `versionCode` and `versionName` in `android/app/build.gradle`.

### Publish on Google Play

1. Create a developer account (one-time fee, about 25 USD).
2. In Android Studio: Build > Generate Signed App Bundle > Android App Bundle. Create a **keystore**
   and keep it, with its passwords, in a safe place **outside the repository**. Losing it means you can
   never update the app.
3. Upload the `.aab` in Play Console, fill in the store listing, privacy policy and data-safety form,
   and submit for review.

### Icons and splash screen

`resources/icon-only.png` (old phones), `resources/icon-foreground.png` + `icon-background.png`
(Android 8 and newer, the adaptive icon) and `resources/splash.png` are the sources. After changing
them run `pnpm app:icons`. Without the foreground and background files, newer phones show the
default Capacitor icon.

### iPhone

Not set up: it needs a Mac with Xcode and an Apple developer account (99 USD a year). On the Mac:
`pnpm add -D @capacitor/ios@8 && npx cap add ios`, then `pnpm build:app` with `cap sync ios`.
Until then, iPhone users can install the PWA from Safari.

## 3. Push notifications (alerts when the app is closed)

When an alert is raised, the server sends a notification to every phone or browser the owner turned
notifications on for (Settings > Phone notifications > Turn on for this phone). It uses the same rule as
SMS: one notification per alert, not one per reading, and nothing if alerts are switched off. Logging out
turns notifications off for that phone.

- **Browsers and the installed PWA** use Web Push. It is free and needs only two keys.
- **The Android app** (a WebView, which cannot do Web Push) uses Firebase Cloud Messaging (free).

### Server setup for Web Push (once)

```
nsms exec web python manage.py generate_vapid
```

Paste the two lines it prints into `deploy/prod.env` (the private key is a secret: never commit it or
paste it into chat), set `VAPID_SUBJECT=mailto:<your email>`, then `nsms up -d` (and rebuild the bridge
as usual). Open Settings on a phone and turn notifications on, then press "Send a test".

On an iPhone it works only after Add to Home Screen (iOS 16.4 or newer), then open the app from that icon.

### Android app setup (Firebase, once)

1. Go to the Firebase console, create a project, and add an **Android app** with the package name
   `com.ricemillmart.app`. Download `google-services.json` and put it in `android/app/`.
   It holds only public app settings, so it may be committed.
2. Firebase console > Project settings > Service accounts > **Generate new private key**. Save the file as
   `deploy/certs/fcm-service-account.json` on the server (it is a secret: never commit it).
3. In `deploy/prod.env` set `FCM_CREDENTIALS_FILE=/certs/fcm-service-account.json` and run `nsms up -d`.
4. Rebuild the app (`pnpm build:app`, run it from Android Studio). In the app, Settings > Phone
   notifications > Turn on for this phone. Android 13+ asks for permission once.

### Checking it

- `POST /api/push/test` (the "Send a test" button) sends to your own devices and reports how many got it.
- A device that no longer exists is deleted automatically.
- Sending errors are logged by the `web` container: `nsms logs web | grep -i push`.

### Not included yet

Notifications for alerts that recover, a daily summary, and per-machine mute. iPhone store app (see above).
