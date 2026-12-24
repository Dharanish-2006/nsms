# RicemillMart – Google Play release worksheet

Status key: **Evidence** = verified in source · **Proposed** = my recommended answer · **Owner** = only you / Play Console can confirm.
Never write passwords, keystores or the Firebase service account in this file.

## 0. Facts from the source (2026-12-19)

| Item                                        | Value                                                                                                                             |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| Package name (cannot change after creation) | `com.ricemillmart.app`                                                                                                            |
| App name                                    | RicemillMart                                                                                                                      |
| Version                                     | code 2, name 1.1 (raise code for every upload)                                                                                    |
| minSdk / targetSdk                          | 24 / 36                                                                                                                           |
| Declared permissions                        | INTERNET only in source manifest; check the merged release manifest for POST_NOTIFICATIONS (push plugin) and that AD_ID is absent |
| Backup                                      | `allowBackup="false"`                                                                                                             |
| SDKs                                        | Capacitor 8, @capacitor/push-notifications (Firebase Messaging). No ads, analytics or crash SDK                                   |
| Policy URLs                                 | https://ricemillmart.com/privacy · https://ricemillmart.com/delete-account                                                        |
| Audit result (play-policy-insights)         | Compliant. Only action item: reviewer login + deletion link in Console                                                            |

Open points before upload

1. `android/app/google-services.json` is tracked in the public repo. It is client config, not a secret, but restrict its API key to the package + your signing SHA-1/SHA-256 in Google Cloud Console.
2. Set `VITE_COMPANY_EMAIL` (and phone) on the server build so the policy pages show a real support email.
3. Build a **signed release .aab** (Android Studio → Build → Generate Signed Bundle, keep the keystore out of git). Enrol in Play App Signing when asked.
4. After building, inspect the merged manifest: `android/app/build/intermediates/merged_manifests/release*/AndroidManifest.xml`.

## 1. Create app

| Field            | Value                                                 |
| ---------------- | ----------------------------------------------------- |
| App name         | RicemillMart                                          |
| Default language | English (India) – en-IN                               |
| App or game      | App                                                   |
| Free or paid     | Free                                                  |
| Declarations     | Developer Program Policies, US export laws: tick both |

## 2. Store settings

| Field              | Value                                                             |
| ------------------ | ----------------------------------------------------------------- |
| Category           | Business (alternative: Productivity)                              |
| Tags               | Business tools, Productivity                                      |
| Support email      | Owner: your monitored public email (same as `VITE_COMPANY_EMAIL`) |
| Website            | https://ricemillmart.com                                          |
| Phone              | Optional, international format e.g. +91…                          |
| External marketing | Owner preference                                                  |

## 3. Main store listing

Short description (≤80):
`Live power, motor load and alerts for rice mills, on your phone.`

Full description (≤4000):

```
RicemillMart shows what your rice mill is doing right now.

Connect your energy meters through the RicemillMart gateway and see, in one place:
• Live power (kW), voltage, current and power factor for every motor
• Motor load against rated horsepower, with idle, under-load, optimal and overload bands
• Running hours and energy (kWh) for the production day, 6 AM to 6 AM
• Alerts for overload, over/under voltage, low power factor and machines that stop
• Push notifications on your phone when something needs attention
• Daily, weekly and monthly reports with PDF download
• Production Bottleneck - AI Forecast, which shows how a different motor load changes kWh

Built for mill owners and operators. Sign in with the account created for your plant.
Account deletion: Settings → Delete account, or ricemillmart.com/delete-account.
```

Graphics (ready, in `docs/play-assets/`): `icon-512.png` (512×512, 32-bit with alpha), `feature-graphic-1024x500.png` (24-bit RGB), `screenshots/1-dashboard.png`, `2-machines.png`, `3-reports.png`, `4-bottleneck-forecast.png`, `5-alerts.png` (1080×1920, 24-bit RGB, upload in this order). They are captured from the app in demo mode with sample data.

## 4. App access

- Restricted: **Yes** (dashboard, alerts, reports, settings are behind login).
- Add two entries in Console (credentials only there, never in the repo): "Mill user" (normal user account on a demo plant with sample data) and, only if reviewers should see it, "Admin".
- Additional info: "Sign in with the username/password. Dashboard, Alerts, Reports and Settings are in the bottom menu. Delete account: Settings → Delete account. No OTP is required for these accounts."
- Owner: create a dedicated review account on production with a demo gateway or stored readings so screens are not empty; confirm it signs in on the release build.

## 5. App content declarations (Proposed)

| Declaration        | Answer                                                                                                                      | Evidence                                                  |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Privacy policy     | https://ricemillmart.com/privacy                                                                                            | PolicyPage                                                |
| Ads                | No ads                                                                                                                      | no ad SDK                                                 |
| Advertising ID     | No                                                                                                                          | no AD_ID, no ad/analytics SDK; confirm in merged manifest |
| Content rating     | Category: Utility, Productivity or other. All violence/sexual/drugs/gambling/UGC/location/purchases: No. Expect Everyone/3+ | IARC questionnaire                                        |
| Target audience    | 18 and over only                                                                                                            | industrial tool                                           |
| News app           | No                                                                                                                          |                                                           |
| Government app     | No                                                                                                                          |                                                           |
| Financial features | My app doesn't provide any financial features (select alone, Next, leave Documentation empty, Save)                         | no payments                                               |
| Health             | No health features                                                                                                          |                                                           |
| Data safety        | See section 6                                                                                                               |                                                           |
| Trader status      | Owner: choose Trader if RicemillMart is a business; account status shows in Console                                         |                                                           |

## 6. Data safety (Proposed – verify against registration form)

Step 1: collects data **Yes**. Step 2: encrypted in transit **Yes** (HTTPS, MQTT/TLS); account creation: username + password, with mobile OTP at sign-up; delete-account URL https://ricemillmart.com/delete-account; partial deletion offered **No** (leave delete-data URL empty) unless you add one.

| Category            | Type                                           | Collected | Shared | Optional                               | Purpose                               |
| ------------------- | ---------------------------------------------- | --------- | ------ | -------------------------------------- | ------------------------------------- |
| Personal info       | Name                                           | Yes       | No     | Required                               | App functionality, account management |
| Personal info       | Email address                                  | Yes       | No     | Required                               | App functionality, account management |
| Personal info       | User IDs (username)                            | Yes       | No     | Required                               | App functionality, account management |
| Personal info       | Phone number (package order and enquiry forms) | Yes       | No     | Optional                               | App functionality                     |
| Messages            | Other in-app messages (enquiry form)           | Yes       | No     | Optional                               | App functionality                     |
| Device or other IDs | Push token                                     | Yes       | No     | Optional (user turns notifications on) | App functionality                     |

Not collected: location, financial info, health, photos/video, audio, files, contacts, calendar, web browsing, app performance/crash logs, advertising ID.
"Shared = No" relies on the service-provider exception (AWS hosting, Google Firebase push, email provider). Machine readings are the mill's operational data, stored on your servers; they are not personal data of the app user.
Preview must match the privacy page: raw readings ≈7 days, alert history 400 days.

## 7. Testing and release

- Personal developer account: closed test with ≥12 testers for 14 days first, then apply for production. Organization account: can go straight to production.
- Closed test: Test and release → Testing → Closed testing → Create release → upload `app-release.aab` → notes → add tester emails → Save → Send for review.
- Production draft: countries India (+ any others), release name `1.1`, notes:

```
<en-IN>
First Play Store release: live mill monitoring, alerts, reports, push notifications and in-app account deletion.
</en-IN>
```

- Publishing overview: confirm version code 2, track, then Send changes for review. If managed publishing is on, press Publish changes after approval.
- Record AAB path and SHA-256 here after the build: `sha256sum app-release.aab`.

## 8. Status log

| Date       | Item                            | Status                                           |
| ---------- | ------------------------------- | ------------------------------------------------ |
| 2026-12-19 | Policy audit                    | Compliant, reviewer login + deletion link needed |
| 2026-12-19 | Account deletion + policy pages | Pushed (d6e0fa1, 7bb7b77)                        |
|            | Signed .aab                     | Owner                                            |
|            | Console sections                | Owner                                            |
