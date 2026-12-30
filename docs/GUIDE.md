# NSMS: usage and setup guide

Rice mill energy monitoring. Energy meters → an industrial gateway → AWS → the Django backend → the React
dashboard. This guide covers setup from zero, how each kind of user works with it, how to connect a
gateway, and how to go to production. Deeper reference: [`../backend/README.md`](../backend/README.md),
[`API.md`](API.md), [`AWS-IOT.md`](AWS-IOT.md), and [`DEPLOY.md`](DEPLOY.md) for putting it on a server.

## 1. Who uses what

| Role                     | Who                                 | Where                   | Can do                                                                                                                   |
| ------------------------ | ----------------------------------- | ----------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| **Plant owner** (`user`) | The mill owner, your customer       | `/` (dashboard)         | See live data, reports, alerts of the gateways connected to them. Set alert limits, report emails, machine names and HP. |
| **Admin**                | You, owner of the Smart Mill system | `/admin` (Admin Portal) | Approve owners, assign gateways, connect or disconnect them, read the audit log. **Cannot see any machine data.**        |

An admin who signs in is sent to `/admin`; an owner who opens `/admin` is sent back to `/`.

## 2. Run it locally

You need Python 3.12+ and Node 20+ with pnpm.

### Backend

```bash
cd backend
python -m venv .venv && . .venv/bin/activate        # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
cp .env.example .env                                # then edit, see section 3
python manage.py migrate
python manage.py seed_demo                          # creates an admin, a demo owner, a gateway, 4 machines
daphne -b 127.0.0.1 -p 8000 config.asgi:application # or: python manage.py runserver
```

`seed_demo` prints the demo logins and the gateway key (shown once). **The demo passwords are in the
command's source: change them, and never run `seed_demo` on a real server.** On a real server create the
admin yourself:

```bash
python manage.py createsuperuser        # username, email, password
```

It creates an active **admin** (role and status are set automatically). The Django admin site is at `/django-admin/` on the backend (for example `http://127.0.0.1:8000/django-admin/`); `/admin` is the React Admin Portal. Admins are never created from the sign-up form.

Leave `DATABASE_URL` empty for a local SQLite file. A remote database (for example Neon) makes every
request slow from a laptop.

### Frontend

```bash
pnpm install
```

The frontend has two modes:

- **Demo mode** (`VITE_USE_MOCK=true`, the default in `.env.development`): no backend needed. Data is
  simulated and stored in the browser. Logins: `admin` / `admin123` (admin), `ram` / `owner123`
  (approved owner), `ravi` / `owner123` (pending owner).
- **Real backend**: create `.env.development.local` (it overrides `.env.development`):

```
VITE_USE_MOCK=false
VITE_DEV_API_PROXY=http://127.0.0.1:8000
```

Restart `pnpm dev` after any env change. If the Network tab shows no `/api` calls you are still in demo mode.

### Test everything

```bash
cd backend && pytest          # 111 tests
pnpm check                    # lint, 28 tests, build
```

## 3. Backend configuration (`backend/.env`)

Copy `.env.example`. The settings that matter:

| Setting                                                            | Meaning                                                                                             |
| ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `DJANGO_SECRET_KEY`                                                | Required when `DJANGO_DEBUG=0`. Generate a long random value.                                       |
| `DJANGO_DEBUG`                                                     | `1` locally, `0` in production.                                                                     |
| `DJANGO_ALLOWED_HOSTS`                                             | Your hostnames. WebSocket origins are checked against it.                                           |
| `DATABASE_URL`                                                     | Empty = SQLite. Production: `postgres://user:pass@host:5432/nsms`.                                  |
| `REDIS_URL`                                                        | Empty = in-memory (one process only). Needed as soon as you run more than one process.              |
| `CORS_ALLOWED_ORIGINS`                                             | Only if the dashboard is on another origin than the API.                                            |
| `EMAIL_*`, `DEFAULT_FROM_EMAIL`                                    | SMTP for OTP codes and report emails. Console backend just prints.                                  |
| `GATEWAY_PROVISION_KEY`                                            | Shared key gateways use to register themselves. Empty = off.                                        |
| `ENQUIRY_NOTIFY_EMAIL`                                             | Who is emailed for each Contact-form enquiry (comma separated). Empty = saved only, nobody emailed. |
| `IOT_RULE_SECRET`                                                  | Shared secret for the AWS IoT Rule. Empty = off.                                                    |
| `AUTO_REPORT_HOUR`                                                 | IST hour (0-23) after which automatic reports go out. Default 6.                                    |
| `NOMINAL_VOLTAGE`                                                  | Used when a gateway does not send voltage (default 415).                                            |
| `DEFAULT_PLANT_NAME`                                               | Plant given to self-registered gateways.                                                            |
| `STALE_AFTER_SEC`, `RAW_SAMPLE_INTERVAL_SEC`, `RAW_RETENTION_DAYS` | Telemetry tuning.                                                                                   |

### Sending email (OTP and reports) with Gmail

1. Turn on 2-step verification on the Gmail account and create an **app password**.
2. In `.env`:

```
EMAIL_BACKEND=django.core.mail.backends.smtp.EmailBackend
EMAIL_HOST=smtp.gmail.com
EMAIL_PORT=587
EMAIL_USE_TLS=1
EMAIL_HOST_USER=you@gmail.com
EMAIL_HOST_PASSWORD=<app password>
DEFAULT_FROM_EMAIL=you@gmail.com
```

3. Restart the server. Never commit `.env` or paste the password anywhere; if it leaks, revoke it. For
   production use Amazon SES instead of Gmail.

## 4. The two background jobs

The web server alone does not roll up reports or send automatic emails. Run one worker process:

```bash
python manage.py run_maintenance --loop 300
```

It rebuilds daily reports, deletes raw samples older than `RAW_RETENTION_DAYS`, expires tokens and sends
due automatic reports. To send reports by hand: `python manage.py send_auto_reports` (`--now` ignores `AUTO_REPORT_HOUR`,
`--user NAME` sends for one owner only). Without a worker, automatic reports are never sent.

## 5. Day-to-day flow

### Admin

1. Sign in at `/login` with an admin account. You land on the Admin Portal.
2. **User approval**: new owners register and wait as _Pending_. Approve, or reject with a reason.
3. **Gateways**: a freshly installed gateway registers itself with its first message and is approved
   automatically. There is no approval step. It appears in the list as _Available_ and reaches no owner until
   you assign and connect it.
4. **Assign** an available gateway to an approved owner. The owner still sees nothing.
5. **Machines are named by the owner.** Open the gateway (Admin Portal → Gateways → click its name) to see
   the meters that have reported, by **Meter ID**. You cannot rename them and never see readings. Each meter
   shows up for the owner at once as "Meter <id>"; the owner renames it with the **Rename** button on the
   machine page.
6. **Connect**. From now on the owner sees that gateway's named machines, reports and alerts.

7. **Disconnect** frees the gateway. The owner loses live access but keeps reports for the period they
   were connected. A disconnected record can be reconnected, or the gateway assigned to someone else.
8. **New key** issues a fresh gateway key (replaced or reset device). The old key stops at once and the new
   one is shown once.
9. **Enquiries**: messages from the public Smart Milling page (see below). Mark each one _Contacted_ or
   _Closed_ after you have called the person. The dashboard counts new ones.
10. **Audit log** lists every action with admin, time, target and remarks. It cannot be edited.

### Raw data from Node-RED (admin)

Open Admin Portal → Gateways → a gateway. The **Raw data from Node-RED** panel at the bottom shows the exact
JSON the gateway last sent, newest first, with the time, whether it came by HTTP or AWS IoT, and how many
readings were accepted or rejected. It updates every few seconds while **Live** is on; **Pause** stops it, and
**Copy JSON** or **Copy all** copies it. The latest 50 payloads per gateway are kept in the database.

### Plant owner

1. Register on `/register` (email code, optional phone code). Wait for approval.
2. After the admin connects a gateway and names its machines, the dashboard shows them. Names and types are
   set by the admin only. You can set each motor's **HP** with **Edit** on the machine page
   (confirmation required).
3. **Settings**: alert limit for power factor and **automatic report** (email a CSV daily,
   weekly or monthly). Turning it on or changing the frequency means the first report is for the next period.
4. **Reports** and each machine page show usage for the periods you were connected.

### The login page (Smart Milling System and Contact form)

The login page (`/login`) also shows the Smart Milling System text, the three intelligence cards, the benefits,
the founders text and a Contact form (name, mobile, requirement), all visible before signing in. Each enquiry
is saved in the database (even if email fails), emailed to `ENQUIRY_NOTIFY_EMAIL`, and listed in Admin Portal →
Enquiries. It is limited to 5 enquiries an hour per IP address and has a hidden spam trap. The words are in
`src/content/smartMilling.js`, the pictures are the `sm-*.svg` files in `src/assets/images`. The address,
phone and email beside the logo come from `COMPANY_*` in `deploy/prod.env`.

## 6. Connecting a gateway

The backend does not care about the gateway model. Pick one path:

**A. HTTPS (simplest).** First boot: `POST /api/gateways/provision` with header `X-Provision-Key`, body
`{ "serial": "...", "name": "..." }` → returns an `apiKey` once. Then send readings:

```
POST /api/ingest        X-Gateway-Key: <apiKey>
{ "readings": [ { "meterId": "1", "ts": 1762400000000, "kw": 26.1, "kwh": 1042.7, "on": true } ] }
```

Only `meterId` and `kw` are required; send up to 500 readings per call, oldest first after an outage.
Retries are safe.

**B. MQTT through AWS IoT Core** (typical for Modbus gateways). The gateway publishes to
`mill/<serial>/readings`; an IoT Rule POSTs it to `/api/iot/ingest` with `X-IoT-Secret`. Full steps
(Thing, certificate, policy, rule, destination confirmation) are in [`AWS-IOT.md`](AWS-IOT.md).
This path is not yet tested against a real AWS account.

Meters: the Selec MFM384 speaks Modbus RTU over RS485. Confirm every register address and the kWh
registers against the meter's manual before relying on the numbers.

Hardware under consideration: Teltonika TRB145 (RS485 Modbus master, MQTT with TLS certificates). Check
that it buffers readings while offline, and that its JSON can be shaped to the format above.

Test without hardware: `python manage.py simulate_gateway --key gw_...`.

## 7. Going to production (AWS)

- **App**: the `backend/Dockerfile` image on ECS Fargate or EC2 behind an ALB. Health check
  `/api/healthz`. Raise the ALB idle timeout (for example 3600 s) for WebSockets. Set
  `TRUST_PROXY_SSL_HEADER=1` and `NUM_PROXIES=1`.
- **Database**: RDS PostgreSQL. **Redis**: ElastiCache.
- **Worker**: a second task running `run_maintenance --loop 300`.
- **Secrets**: keep `DJANGO_SECRET_KEY`, database, Redis and SMTP credentials in Secrets Manager.
- **Frontend**: `pnpm build`, serve `dist/` from S3 + CloudFront or nginx, and route `/api/` (REST and
  WebSocket) to the backend (`deploy/nginx.conf` has an example). Build with `VITE_USE_MOCK=false`.
- **Before launch**: change or remove the `seed_demo` passwords, rotate any credential that was ever
  committed.

## 8. Troubleshooting

| Symptom                                                | Cause and fix                                                                                                                    |
| ------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------- |
| Login page shows mock data / no `/api` calls           | `VITE_USE_MOCK` is still true. Use `.env.development.local` and restart.                                                         |
| "Wrong username or password" on the real backend       | Demo accounts only exist in demo mode. Use the `seed_demo` or `createsuperuser` account.                                         |
| Create account does nothing                            | Check the message under the form; both the email (and phone, if given) must be verified first.                                   |
| OTP request returns 429                                | Rate limit on OTP sending: wait a few minutes.                                                                                   |
| OTP request returns 503 or `Name or service not known` | `EMAIL_HOST` is empty or wrong.                                                                                                  |
| Owner sees no machines                                 | A gateway must be assigned **and connected** to them, and have sent data.                                                        |
| Gateway data rejected                                  | The gateway is disabled, or the key is old (issue a new key).                                                                    |
| Automatic report never arrives                         | The worker is not running, SMTP is not configured, or the owner has no connected machine.                                        |
| Admin opens `/` and is sent to `/admin`                | By design: admins have no machine data.                                                                                          |
| App shows "The server is being updated right now"      | A deploy is swapping containers (502/503). Wait a minute; the app retries by itself. If it lasts, `nsms ps` and `nsms logs web`. |
| App shows "You're not connected to the internet"       | The device is offline. Saved screens still open and live data returns when the connection does.                                  |
| Contact-form enquiries are saved but no email arrives  | `ENQUIRY_NOTIFY_EMAIL` is empty or SMTP is not set up. The enquiry is still in Admin Portal → Enquiries.                         |

### Error messages users see

Every error is shown as a cause and a next step, never as technical text. The wording lives in
`src/api/client.js` (`MESSAGES`, `STATUS_MESSAGES`, `userMessage`). Pages call `userMessage(err)` instead of
reading `err.message`, so an unexpected code error can never reach the screen. A crashed page shows the
"This page ran into a problem" screen with a **Reload page** button and clears when the user navigates.
A red bar appears on every page when the device is offline, and a green "Back online." bar when it returns.
