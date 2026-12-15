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

`resources/icon-only.png` and `resources/splash.png` are the sources. After changing them run
`pnpm app:icons`.

### iPhone

Not set up: it needs a Mac with Xcode and an Apple developer account (99 USD a year). On the Mac:
`pnpm add -D @capacitor/ios@8 && npx cap add ios`, then `pnpm build:app` with `cap sync ios`.
Until then, iPhone users can install the PWA from Safari.

### Not included yet

Push notifications to the phone (alerts when the app is closed). The website cannot do that without a
push service: it needs `web-push` on the backend for the PWA and Firebase for the Android app.
