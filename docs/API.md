# Backend API contract

The frontend talks to the backend only through `src/api/http.js`. This file is the
contract that backend must meet. A runnable reference that answers every endpoint
with fake data is in `scripts/dev-api.mjs` (`pnpm dev:api`).

## Conventions

- Base URL: `VITE_API_URL` (default `/api`). All bodies are JSON.
- Times are **milliseconds since the Unix epoch (UTC)**. The UI shows them in IST.
- Authentication: `Authorization: Bearer <token>` on every request except
  login and register. If the backend prefers an httpOnly session cookie, set
  `VITE_API_CREDENTIALS=true`, return no `token` from login, and enable CORS
  credentials (or serve both from one origin).
- **401** on any authenticated call signs the user out in the app.
- Errors: any non-2xx response should be `{ "message": "…", "code": "snake_case" }`.
  `message` is shown to the user as-is for 4xx, so keep it plain and safe.
  For 5xx the UI shows its own plain message and ignores the body. Unknown URLs and unhandled server
  crashes also answer in JSON: `404 {"code": "not_found"}` and `500 {"code": "server_error"}`.
- **Enforce permissions on the server.** The UI hides admin controls from regular
  users, but that is only a convenience. Admin-only endpoints must return 403 to
  non-admins.
- Never return password hashes.

## Auth

| Method | Path                    | Body                                                        | Response                                                                                                                                                                                        |
| ------ | ----------------------- | ----------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/auth/login`           | `{ username, password, logoutSessionId? }`                  | `{ token, user }`. 401 wrong credentials; 403 with `code: "pending_approval"` if not yet approved; 409 `session_limit` when the login is already signed in on its allowed number of devices (1) |
| POST   | `/auth/otp/send`        | `{ channel: "email", target }`                              | 204. Generate a 6-digit code server-side, expire it in ~5 min, send it out of band. Rate-limit per target and IP                                                                                |
| POST   | `/auth/otp/verify`      | `{ channel, target, code }`                                 | `{ token }` (short-lived, single-use proof). 400 wrong/expired code; 429 after 5 wrong tries                                                                                                    |
| POST   | `/auth/register`        | `{ fullName, username, email, emailToken, password, role }` | 201. `emailToken` is required and must match `email`. Starts as `pending`. 409 if username is taken. Treat `role: "admin"` as a _request_ only                                                  |
| GET    | `/auth/me`              |                                                             | `user`                                                                                                                                                                                          |
| POST   | `/auth/logout`          |                                                             | 204                                                                                                                                                                                             |
| POST   | `/auth/change-password` | `{ currentPassword, newPassword }`                          | 204. 400 if current password is wrong                                                                                                                                                           |

**Device limit.** Each login (owner or sub-account) can be signed in on `MAX_SESSIONS_PER_ACCOUNT` (default 1)
device at once; admins are not limited. A further login with the right password gets 409 `session_limit`
with `details: { limit, sessions: [{ id, device, createdAt, lastUsedAt }] }`. Repeat the login with
`logoutSessionId` set to one of those ids to end that sign-in and continue.

`user`: `{ id, username, fullName, email, role: "admin" | "user", status: "active" | "pending", isSubAccount }`

**District and state owners.** Roles `district_owner` and `state_owner` are read-only logins that cover a
district or a state (Tamil Nadu only for now; `user.state` / `user.district` say which). They see every
mill whose plant has that district/state, with its dashboard, reports and alerts, and get 403 on every
write. They get no push notifications and cannot reach the admin portal. Admins manage them under
`/admin-portal/viewers` (GET list + `locations`, POST create, PATCH/DELETE `:id`) and set a mill's place
with `GET /admin-portal/plants` and `PUT /admin-portal/plants/:id/location` `{ state, district }`.
A mill with no district is hidden from them, and so is any gateway in it that no owner is connected to.
`GET /mills` lists their mills (`name, district, owner, machines, running, alerts, lastDataMs`) for the mills page.

**Sub-accounts.** An admin can give a mill owner extra logins (up to the count the owner has bought).
A sub-account has its own username and password and one session at a time, sees and changes what the
owner does (mills, thresholds, notification settings, reports) and gets the owner's alert pushes. It
cannot delete the owner's account, and it is removed with the owner.

Rate-limit login and registration on the server.

## Users (admin only)

Served by the Admin Portal; plant owners get a 403.

| Method | Path                                        | Response                                                                                                                                                                                                 |
| ------ | ------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GET    | `/admin-portal/users?status=pending`        | `[user]`                                                                                                                                                                                                 |
| POST   | `/admin-portal/users/:id/approve`           | the updated user                                                                                                                                                                                         |
| POST   | `/admin-portal/users/:id/reject`            | the updated user. Body `{ reason? }`                                                                                                                                                                     |
| GET    | `/admin-portal/users/:id/sub-accounts`      | `{ limit, accounts: [{ id, username, fullName, email, active, createdAt, signedIn }] }`                                                                                                                  |
| POST   | `/admin-portal/users/:id/sub-accounts`      | Body `{ fullName?, email? }` (username and password are generated and the password is returned once; `username`/`password` may still be sent). 201. 409 `sub_account_limit` when the owner has none left |
| PUT    | `/admin-portal/users/:id/sub-account-limit` | Body `{ limit }`: how many sub-accounts the owner has bought. Cannot go below the number that exist                                                                                                      |
| PATCH  | `/admin-portal/sub-accounts/:id`            | Body `{ active?, password?, generatePassword?, fullName? }` (`generatePassword` returns the new password once). Disabling or a new password signs it out                                                 |
| DELETE | `/admin-portal/sub-accounts/:id`            | 204                                                                                                                                                                                                      |

## Plants, machines, alerts (any signed-in user)

| Method | Path                                            | Response                                                                                                                |
| ------ | ----------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| GET    | `/plants`                                       | `["Plant 1"]`                                                                                                           |
| GET    | `/machines?plant=Plant 1`                       | `{ serverTime, machines: [machine] }`                                                                                   |
| GET    | `/machines/usage?plant=&range=day\|week\|month` | `{ consumedKwh, actualKwh }` plant totals for the last 7 / 30 days (the dashboard computes "last day" from `hourlyKwh`) |
| GET    | `/machines/:id/summary?hours=12\|24\|168\|720`  | `{ hours, kwh, runKwh, runSeconds, avgLoadFactor, avgPf }` for one machine over the window (hourly reports)             |
| GET    | `/machines/:id/trend?hours=6`                   | `[{ t, pf, current, kw }]`, oldest first                                                                                |
| GET    | `/alerts?plant=Plant 1`                         | `[alert]`, active first (newest first), then recovered (newest first). All alerts have the same priority                |
| POST   | `/plants/rename`                                | body `{ name, newName }` renames one of the caller's plants. See "Plant names" below                                    |

The app calls `/machines` and `/alerts` every `VITE_POLL_INTERVAL_MS` (5 s).
Keep them fast. It backs off automatically when they fail.

Any signed-in user can rename a machine they can see and change its rating, from the Reports and machine pages: `PUT /machines/:id` with
`{ "name": "Sheller 1", "ratedKw": 37.285 }` (409 `name_in_use` if another machine on the gateway has that name) (404 for a machine they cannot see) returns the updated `machine`. The UI shows and
edits horsepower and converts at 1 HP = 0.7457 kW, so `ratedKw` stays the stored value and
`loadFactor` is recomputed from it.

`machine`:

```json
{
  "id": "sheller-1",
  "name": "Sheller 1",
  "plant": "Plant 1",
  "type": "sheller",
  "ratedKw": 36,
  "on": true,
  "updatedAt": 1762320000000,
  "kw": 26.1,
  "pf": 0.93,
  "kva": 28.1,
  "kvar": 10.4,
  "current": 39.1,
  "voltage": 230.4,
  "loadFactor": 72.5,
  "totalKwh": 41250.4,
  "totalKvarh": 24337.7,
  "totalKvah": 47850.5,
  "runKwh": 143.0,
  "runStart": 1762291200000,
  "lastStop": null,
  "runSec": 28800,
  "todaySec": 28800,
  "todayIdleSec": 1900,
  "todayAvgKva": 18.4,
  "totalRuntimeSec": 11232000,
  "avgPfRun": 0.93,
  "hourlyKwh": [/* 24 numbers, hour 0..23 IST, energy used in that hour */],
  "hourOn": [/* 24 values: 1 ran, 0 did not, 2 hour not reached yet */]
}
```

- `type` is one of `sheller | whitener | sortex`; it picks the picture. Machines of type `sortex` have no power factor or production output: the UI hides them and the backend must not raise any alert for them.
- `serverTime` is the server's clock. The UI compares it with `updatedAt` to decide
  whether a machine is "unknown" (no data for 2 minutes), so it never relies on the
  viewer's clock.
- Send `0` for electrical values and `avgPfRun: null` while a machine is off.
- `runStart` / `lastStop` are epoch ms or `null`.

`alert`:

```json
{
  "key": "t1:whitener-2",
  "thresholdId": "t1",
  "machineId": "whitener-2",
  "machineName": "Whitener 2",
  "plant": "Plant 1",
  "param": "overCurrent",
  "status": "active",
  "reading": 12.4,
  "limit": 10,
  "since": 1762319000000,
  "recoveredAt": null
}
```

`status`: `active | recovered`. `key` must be stable for the same threshold and machine.
There is no severity: every alert has the same priority.

`param` (one limit each; `dir` says which side of the limit raises the alert):

| `param`          | Alert name       | dir   | Reading used                    | Default limit | Only while the machine is ON |
| ---------------- | ---------------- | ----- | ------------------------------- | ------------- | ---------------------------- |
| `overVoltage`    | Over Voltage     | above | voltage (V)                     | 250 V         | no                           |
| `underVoltage`   | Under Voltage    | below | voltage (V)                     | 200 V         | no                           |
| `overCurrent`    | Over Current     | above | current (A)                     | 10 A          | yes                          |
| `motorOverload`  | Motor Overload   | above | motor load (%)                  | 90 %          | yes                          |
| `noPaddyRunning` | No Paddy Running | below | motor load (%)                  | 30 %          | yes                          |
| `powerFactor`    | Low power factor | below | power factor (kept, no default) | none          | yes                          |

Motor load % = output HP / rated HP x 100, where output HP = kW x efficiency / 0.746 and
efficiency is 0.80 up to 5 HP, 0.85 up to 15 HP and 0.90 up to 50 HP (N/A outside 1-50 HP or
when no rating is set). Colour sortex machines never raise alerts.

Industrial standard (expected kWh): rated kW x average load / efficiency x hours run, with the
lowest at 90 % efficiency and the highest at 80 %. The average load is the machine's own average
load over the period (energy / hours run, as a share of its rating), not full load. Above 50 HP
the middle efficiency (85 %) is used to work out that load.

Alerts are evaluated **by the backend** on every reading (so they fire even when nobody has the
page open, and so owners get a push notification). An alert recovers on its own when the reading is back inside its limit. Alerts are only
re-checked when data arrives, so if a gateway goes offline an active alert stays active with its
last reading. The UI shows such an alert as "No data since HH:MM" (machine `updatedAt` older than
2 minutes) and the normal re-check happens as soon as data returns.

## Thresholds

Per owner: each plant owner manages their own thresholds and sees only theirs.

| Method | Path              | Body                   | Response        |
| ------ | ----------------- | ---------------------- | --------------- |
| GET    | `/thresholds`     |                        | `[threshold]`   |
| POST   | `/thresholds`     | threshold without `id` | 201 `threshold` |
| PUT    | `/thresholds/:id` | threshold              | 200             |
| DELETE | `/thresholds/:id` |                        | 204             |

`threshold`: `{ id, param, machineId: "all" | "<machine id>", limit: number }`. One limit per
alert type. A threshold for one machine overrides the "all machines" one for that machine.
Validation (422): `powerFactor` above 0 and at most 1; `overVoltage` / `underVoltage` 1-1000;
`overCurrent` above 0 and at most 10000; `motorOverload` 1-300; `noPaddyRunning` 1-100.
Duplicate `param` + machine is 409.

Every owner starts with the five default limits in the table above, created automatically for all
machines the first time the owner's data arrives or the owner opens thresholds. Owners can edit
or delete them; a deleted default is not re-created.

## Production forecast

`GET /api/reports/forecast?plant=&range=month|last7` (plant owner). Starting figures (last calendar month, or the last 7 days) for the Production
Forecast on the Reports page; the page does the what-if arithmetic (`src/lib/forecast.js`).

```json
{
  "period": { "start": 1761935400000, "end": 1764527400000, "label": "November 2026" },
  "machines": [
    {
      "machineId": "sheller-1",
      "machineName": "Sheller",
      "type": "sheller",
      "ratedHp": 48.3,
      "ratedKw": 36,
      "runHours": 410.5,
      "avgRunKw": 18.2,
      "avgLoadPct": 31.5
    }
  ],
  "unavailable": [{ "machineName": "Whitener 2", "reason": "It did not run last month." }]
}
```

Only motor machines with a rated HP and some running time appear in `machines`; the colour sorter is left out and
the other motors are listed in `unavailable` with the reason. The month runs on the 06:00 production day.

## Phone notifications (push)

All need a signed-in plant owner. An alert that is raised (not one that only gets worse) sends one
notification to every device of the owner, unless alerts are switched off in the notification settings.

| Method and path              | Body                                                                                                  | Result                                                         |
| ---------------------------- | ----------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `GET /api/push/config`       |                                                                                                       | `{ enabled, publicKey, fcm, devices }`                         |
| `POST /api/push/subscribe`   | `{ kind: "webpush", subscription: { endpoint, keys: { p256dh, auth } } }` or `{ kind: "fcm", token }` | `201 { ok, devices }`. Saving the same endpoint again is fine. |
| `POST /api/push/unsubscribe` | `{ endpoint }` or `{ token }`                                                                         | `204`                                                          |
| `POST /api/push/test`        |                                                                                                       | `{ sent }`: how many of your devices received a test message   |

A device whose browser or app has been uninstalled is removed automatically the first time sending fails.

## Notification settings

| Method | Path                      | Body          | Response              |
| ------ | ------------------------- | ------------- | --------------------- |
| GET    | `/settings/notifications` |               | `notifications` (own) |
| PUT    | `/settings/notifications` | notifications | 200 `notifications`   |

`notifications`: `{ alertsEnabled: boolean, autoReports: boolean, reportFrequency: "day" | "week" | "month" }`.
When `alertsEnabled` is false the backend must not send alert messages. The Settings screen no
longer shows these options. `autoReports` and `reportFrequency` are kept for compatibility but
**ignored**: see "Monthly report e-mail" below.

## Monthly report e-mail

No opt-in. From the 1st of every month (after `AUTO_REPORT_HOUR`, default 06:00 IST) every active
mill owner with an e-mail address and data gets last month's report: on 1 December, November's.
Month boundaries are production days (06:00 to 06:00), the same as the dashboard. The e-mail
carries `rice-mill-report-YYYY-MM.pdf` (mill name, date, and a Metric / Reading table per
machine: running time, total energy used, average power factor, motor load) and a
CSV with the same month. Each owner is sent a month once (`last_report_key`); a run on a later day
catches up a missed 1st, and a failed send is retried. Owners with no data that month get nothing.
It is sent by `run_maintenance` (the worker container).

## Plant names

Every new gateway gets its own plant, named after the gateway (or its serial number), made unique
by adding a number when the name is taken. `POST /plants/rename` `{ name, newName }`: 422 blank,
409 name already used (case-insensitive), 404 plant not visible to the caller. If the plant is
shared with a gateway that belongs to someone else, the caller's gateways move to a new plant
with `newName` and the shared plant keeps its name; otherwise the plant is renamed in place.

## Backend additions (Django, `backend/`)

Everything above is implemented as written. The backend adds the pieces below; see
`backend/README.md` for setup and deployment.

**Gateway ingest.** `POST /api/ingest` with header `X-Gateway-Key: gw_…`.
Body `{"readings":[{"meterId":"1","ts":1762400000000,"kw":26.1,"pf":0.93,"kwh":1042.7}]}`
(a single reading object is also accepted). Only `meterId` and `kw` are required; `ts` may be epoch
seconds, epoch ms or ISO 8601 (defaults to now). Optional: `kva kvar current voltage frequency
kwh kvarh kvah on`. Reply `202 {accepted, rejected:[{index,error}], unknownMeters}`; `4xx` means
fix the data (do not retry), `5xx` / network errors mean retry (duplicates are ignored).

**Gateways and assignment (admin).** Use the Admin Portal endpoints: `GET /admin-portal/gateways?availability=&q=`,
`GET /admin-portal/gateways/:id/machines` (list of meters, no readings),
`GET /admin-portal/gateways/:id/raw?after=<id>` (admin only: the raw JSON the gateway sent, newest first, at most 50,
only items newer than `after`; each item has `id`, `receivedAt`, `source` `http|iot`, `accepted`, `rejected`, `payload`;
the server keeps the latest 50 per gateway),
`PUT /admin-portal/machines/:id` (admin sets `name`, `type` and `ratedKw`; 409 `name_in_use`),
`POST /admin-portal/gateways/:id/rotate-key` (the key is returned once, never again),
`GET/POST /admin-portal/assignments`, and `POST /admin-portal/assignments/:id/connect|disconnect`.
`PUT /admin-portal/gateways/:id/plant` `{ name }` puts a gateway in a plant (created if new, matched
case-insensitively; blank is 422); gateways of one owner that share a plant show as one mill, otherwise
the owner switches between plants with the dashboard dropdown. Gateway rows include `plant`.
A gateway is approved by its first message; there is no verify step. Owners see only the machines,
plants and alerts of gateways connected to them, and rename a machine or change its motor rating with `PUT /machines/:id`.

**Reports.** `GET /reports/daily?plant=&date=YYYY-MM-DD` returns the consolidated per-machine day
(energy, running energy, runtime, average/max power, average power factor).
`GET /reports/analytics?plant=&range=today|yesterday|last7|month&machineId=` returns plant-wide
idle runtime, repeated alert occurrences by alert type, motor load overview, energy consumption
ranking, and selected-machine load-band insight & kVA demand series. Each machine row carries
`switchOns` / `switchOffs`: how many times it was switched ON / OFF in the range (counted from
when the feature was deployed; earlier days show 0).
Repeated-problem history
starts accumulating after the alert-event migration is applied; older alert occurrences are not
backfilled.
`usage`: `consumedKwh` is all metered energy over the last 7 / 30 IST days (today included);
`actualKwh` is the part used while the machine was running.

`GET /reports/timeline?plant=&date=YYYY-MM-DD` (date defaults to today, not in the future) returns
one production day (06:00 to 06:00) for the Machine Run Timeline: `startMs`, `endMs`, `nowMs`, `hours`
(24 labels), `exact`, and per machine `hourRunSec` (24 values: seconds run in each hour) and
`stretches` (`{startMs, endMs, ongoing}`: each real running stretch, start to stop). Stretches come
from the raw readings, which are kept 7 days; for older days `exact` is false and `stretches` is
empty, so only `hourRunSec` is available.

**Realtime.** WebSocket `/api/live/`: send `{"type":"auth","token":"…"}` first, then receive
`snapshot`, `machines`, `alert` and `alerts` messages (details in
`backend/apps/telemetry/consumers.py`). The REST endpoints keep working, so polling is a fallback.

**Health.** `GET /api/healthz` (no auth, checks the database) for load balancer checks. The `web`
container health check calls it on `127.0.0.1`, which is why that host is always in `ALLOWED_HOSTS`.

2 cmp

day
week
mont

### Contact form and enquiries

| Method | Path                                                    | Notes                                                                                                                                                                                                                                                                                                                                                     |
| ------ | ------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| POST   | `/contact`                                              | Public, no token. Body `{ name, mobile, requirement, website }`. `website` is a hidden spam trap and must be empty. `mobile` is a 10-digit Indian mobile (`+91` or `0` prefix accepted). Returns `201 { ok: true }`; `422` on bad input; `429` after 5 enquiries an hour from one IP. The enquiry is saved first, then `ENQUIRY_NOTIFY_EMAIL` is emailed. |
| GET    | `/admin-portal/enquiries?status=new\|contacted\|closed` | Admin only. Rows `{ id, name, mobile, requirement, status, emailed, createdAt, handledAt, handledBy }`, newest first.                                                                                                                                                                                                                                     |
| PUT    | `/admin-portal/enquiries/:id`                           | Admin only. Body `{ status }`.                                                                                                                                                                                                                                                                                                                            |

The admin dashboard also returns `newEnquiries` (count of enquiries still `new`).

## Package orders and payment (public)

| Method    | Path                                                        | Notes                                                                                                                                                                                                                                                                    |
| --------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GET       | `/api/packages`                                             | The packages (`code`, `name`, `machines`, `setupInr`, `monthlyInr`) and `payOnline` (true only when Razorpay is fully configured). Prices live in `apps/orders/packages.py`.                                                                                             |
| POST      | `/api/orders`                                               | Body: `package`, `name`, `mobile`, `email`, `address`, `pincode`, optional `gstin`, `notes`. Throttled (10/hour). With Razorpay on it returns `subscriptionId` and `keyId` for the checkout window; otherwise the order is saved as `requested` and the team is emailed. |
| POST      | `/api/orders/<id>/verify`                                   | Body: `paymentId`, `subscriptionId`, `signature`. Checks Razorpay's signature, then marks the order `paid`.                                                                                                                                                              |
| POST      | `/api/razorpay/webhook`                                     | Razorpay events (`subscription.authenticated`, `.activated`, `.charged`, `.cancelled`, `.completed`). Rejected unless the `X-Razorpay-Signature` header matches `RAZORPAY_WEBHOOK_SECRET`.                                                                               |
| GET / PUT | `/api/admin-portal/orders`, `/api/admin-portal/orders/<pk>` | Admin only. List (optional `status`) and set `fulfilled`, `cancelled` or `requested`.                                                                                                                                                                                    |

The customer pays the setup charge when they approve the monthly mandate (a Razorpay subscription with an
upfront add-on); the monthly fee starts 30 days later. Razorpay settings are in `deploy/prod.env.example`;
create each package's monthly plan with `manage.py create_razorpay_plan rr5` (and `br10`). In the Razorpay
dashboard add a webhook to `https://ricemillmart.com/api/razorpay/webhook` for the subscription events
above. Keys belong only in `prod.env`.
