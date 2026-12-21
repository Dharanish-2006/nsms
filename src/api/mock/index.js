import { ApiError } from "../client";
import { istDayKey } from "../../lib/format";
import { tokenStore } from "../token";
import {
  getPhones,
  getThresholds,
  listAlerts,
  listMachines,
  machineTrend,
  machineSummary,
  plants,
  renamePlant,
  reportsAnalytics,
  reevaluate,
  setMachineDetails,
  setPhones,
  setRatedKw,
  setThresholds,
} from "./engine";
import { createAdminMock } from "./admin";
import { MACHINES } from "./sim";
import { hash, load, save, uid } from "./storage";
import { RANGE_DAYS, usageTotals } from "./usage";

const USERS_KEY = "rmm.mock.users";
const NOTIFY_KEY = "rmm.mock.notifications";
const DEFAULT_NOTIFY = {
  alertsEnabled: true,
  autoReports: false,
  reportFrequency: "day",
};
const FREQUENCIES = ["day", "week", "month"];
const OTP_TTL_MS = 5 * 60 * 1000;
const OTP_MAX_TRIES = 5;
const otps = new Map();
const proofs = new Map();
const otpKey = (channel, target) => `${channel}:${String(target).trim().toLowerCase()}`;
const checkTarget = (channel, target) => {
  if (channel === "email" && !/^\S+@\S+\.\S+$/.test(target))
    fail(422, "Enter a valid email.", "validation");
  if (channel === "phone" && !/^\d{10}$/.test(target))
    fail(422, "Enter a valid 10-digit number.", "validation");
  if (channel !== "email" && channel !== "phone")
    fail(422, "Unknown channel.", "validation");
};
const PARAMS = [
  "powerFactor",
  "overVoltage",
  "underVoltage",
  "overCurrent",
  "motorOverload",
  "noPaddyRunning",
];

let seeding = null;
function ensureSeed() {
  seeding ??= (async () => {
    if (load(USERS_KEY, []).length === 0) {
      save(USERS_KEY, [
        {
          id: uid(),
          username: "admin",
          fullName: "Administrator",
          email: "",
          mobile: "",
          role: "admin",
          status: "active",
          passHash: await hash("admin123"),
        },
        ...(await Promise.all(
          [
            ["ram", "Ram Traders", "active"],
            ["ravi", "Ravi Rice Mill", "pending"],
          ].map(async ([username, fullName, status]) => ({
            id: uid(),
            username,
            fullName,
            email: `${username}@example.com`,
            mobile: "",
            role: "user",
            status,
            registeredAt: Date.now() - 86_400_000,
            passHash: await hash("owner123"),
          })),
        )),
      ]);
    }
  })();
  return seeding;
}

const users = () => load(USERS_KEY, []);
const publicUser = ({ passHash: _omit, ...rest }) => rest;
const fail = (status, message, code) => {
  throw new ApiError(message, { status, code });
};

async function currentUser() {
  await ensureSeed();
  const u = users().find((x) => x.id === tokenStore.get() && x.status === "active");
  return u ?? fail(401, "Please sign in again.", "unauthenticated");
}
async function requireAdmin() {
  const u = await currentUser();
  if (u.role !== "admin") fail(403, "Only administrators can do this.", "forbidden");
  return u;
}

function checkThreshold(t) {
  if (!PARAMS.includes(t.param)) fail(422, "Unknown parameter.", "validation");
  if (!Number.isFinite(t.limit) || t.limit <= 0)
    fail(422, "Enter a limit above 0.", "validation");
}

const MOCK_PACKAGES = [
  {
    code: "rr5",
    name: "RR-5",
    summary: "Monitoring for the five core machines of a rice mill.",
    machines: ["Sheller", "Whitener 1", "Whitener 2", "Color Sortex", "Compressor"],
    setupInr: 10000,
    monthlyInr: 1000,
  },
  {
    code: "br10",
    name: "BR-10",
    summary:
      "Monitoring for a full mill line, from pre-cleaning to the dryer and boiler.",
    machines: [
      "Sheller",
      "Whitener 1",
      "Whitener 2",
      "Color Sortex",
      "Compressor",
      "Pre Cleaner",
      "Dryer Paddy Loading Elevator",
      "Dryer Elevator",
      "Boiler Pump",
    ],
    setupInr: 10000,
    monthlyInr: 1000,
  },
];

const adminApi = createAdminMock({
  users,
  saveUsers: (list) => save(USERS_KEY, list),
  requireAdmin,
  fail,
});

export const mockApi = {
  auth: {
    async login(username, password) {
      await ensureSeed();
      const u = users().find(
        (x) => x.username.toLowerCase() === String(username).trim().toLowerCase(),
      );
      if (!u || u.passHash !== (await hash(password)))
        fail(401, "Wrong username or password.", "invalid_credentials");
      if (u.status === "rejected")
        fail(403, "Your registration was not approved.", "rejected");
      if (u.status === "pending")
        fail(
          403,
          "Your account is waiting for administrator approval.",
          "pending_approval",
        );
      tokenStore.set(u.id);
      return publicUser(u);
    },
    async sendOtp(channel, target) {
      checkTarget(channel, target);
      const code = String(Math.floor(100000 + Math.random() * 900000));
      otps.set(otpKey(channel, target), {
        code,
        expires: Date.now() + OTP_TTL_MS,
        tries: 0,
      });
      return { demoCode: code };
    },
    async verifyOtp(channel, target, code) {
      checkTarget(channel, target);
      const key = otpKey(channel, target);
      const rec = otps.get(key);
      if (!rec || rec.expires < Date.now())
        fail(400, "That code has expired. Request a new one.", "otp_expired");
      if (rec.tries >= OTP_MAX_TRIES) {
        otps.delete(key);
        fail(429, "Too many attempts. Request a new code.", "otp_locked");
      }
      if (rec.code !== String(code).trim()) {
        rec.tries += 1;
        fail(400, "Incorrect code.", "otp_invalid");
      }
      otps.delete(key);
      const token = uid();
      proofs.set(token, key);
      return { token };
    },
    async register(input) {
      await ensureSeed();
      const needProof = (channel, target, token) => {
        if (proofs.get(token) !== otpKey(channel, target))
          fail(400, `Verify your ${channel} first.`, "not_verified");
        proofs.delete(token);
      };
      needProof("email", input.email, input.emailToken);
      if (input.mobile) needProof("phone", input.mobile, input.phoneToken);
      const list = users();
      if (
        list.some((u) => u.username.toLowerCase() === input.username.trim().toLowerCase())
      )
        fail(409, "That username is already taken.", "username_taken");
      save(USERS_KEY, [
        ...list,
        {
          id: uid(),
          username: input.username.trim(),
          fullName: input.fullName.trim(),
          email: input.email.trim(),
          mobile: input.mobile || "",
          role: "user",
          status: "pending",
          registeredAt: Date.now(),
          passHash: await hash(input.password),
        },
      ]);
    },
    async me() {
      return publicUser(await currentUser());
    },
    async logout() {
      tokenStore.clear();
    },
    async deleteAccount(password) {
      const me = await currentUser();
      if (me.passHash !== (await hash(password)))
        fail(400, "Password is incorrect.", "wrong_password");
      save(
        USERS_KEY,
        users().filter((u) => u.id !== me.id),
      );
      tokenStore.clear();
    },
    async changePassword(current, next) {
      const me = await currentUser();
      if (me.passHash !== (await hash(current)))
        fail(400, "Current password is incorrect.", "wrong_password");
      const passHash = await hash(next);
      save(
        USERS_KEY,
        users().map((u) => (u.id === me.id ? { ...u, passHash } : u)),
      );
    },
  },

  packages: {
    async list() {
      return { packages: MOCK_PACKAGES, payOnline: false };
    },
    async order(input) {
      if (input.website) return { orderId: "", payOnline: false };
      const digits = String(input.mobile ?? "")
        .replace(/\D/g, "")
        .replace(/^(91|0)(?=\d{10}$)/, "");
      if (!String(input.name ?? "").trim()) fail(422, "Enter your name.", "validation");
      if (!/^[6-9]\d{9}$/.test(digits))
        fail(422, "Enter a valid 10-digit mobile number.", "validation");
      if (!/^\S+@\S+\.\S+$/.test(String(input.email ?? "")))
        fail(422, "Enter a valid email address.", "validation");
      if (String(input.address ?? "").trim().length < 8)
        fail(422, "Enter the full delivery address.", "validation");
      if (!/^[1-9]\d{5}$/.test(String(input.pincode ?? "").replace(/\s/g, "")))
        fail(422, "Enter a valid 6-digit pincode.", "validation");
      const pkg = MOCK_PACKAGES.find((p) => p.code === input.package);
      if (!pkg) fail(422, "Choose a package.", "validation");
      const list = load("rmm.mock.orders", []);
      save("rmm.mock.orders", [
        {
          id: (list[0]?.id ?? 0) + 1,
          package: pkg.name,
          name: input.name.trim(),
          mobile: digits,
          email: input.email,
          address: `${input.address} - ${input.pincode}`,
          gstin: input.gstin ?? "",
          notes: input.notes ?? "",
          setupInr: pkg.setupInr,
          monthlyInr: pkg.monthlyInr,
          status: "requested",
          paymentId: "",
          createdAt: Date.now(),
          paidAt: null,
        },
        ...list,
      ]);
      return { orderId: String(list.length + 1), payOnline: false };
    },
    async verify() {
      fail(400, "Payments are not available in demo mode.", "payment_invalid");
    },
  },

  contact: {
    async send({ name, mobile, requirement, website }) {
      if (website) return { ok: true };
      const digits = String(mobile ?? "")
        .replace(/\D/g, "")
        .replace(/^(91|0)(?=\d{10}$)/, "");
      if (!String(name ?? "").trim()) fail(422, "Enter your name.", "validation");
      if (!/^[6-9]\d{9}$/.test(digits))
        fail(422, "Enter a valid 10-digit mobile number.", "validation");
      if (String(requirement ?? "").trim().length < 5)
        fail(422, "Please describe your requirement.", "validation");
      const list = load("rmm.mock.enquiries", []);
      save("rmm.mock.enquiries", [
        {
          id: (list[0]?.id ?? 0) + 1,
          name: name.trim(),
          mobile: digits,
          requirement: requirement.trim(),
          status: "new",
          emailed: false,
          createdAt: Date.now(),
          handledAt: null,
          handledBy: null,
        },
        ...list,
      ]);
      return { ok: true };
    },
  },

  admin: adminApi,

  plants: {
    async list() {
      await currentUser();
      return plants();
    },
    async rename(name, newName) {
      await currentUser();
      return renamePlant(name, newName);
    },
  },

  machines: {
    async list(plant) {
      await currentUser();
      return listMachines(plant);
    },
    async usage(plant, range) {
      await currentUser();
      const days = RANGE_DAYS[range];
      if (!days) fail(422, "Unknown range.", "validation");
      const defs = MACHINES.filter((m) => !plant || m.plant === plant);
      return usageTotals(defs, days, istDayKey(Date.now()));
    },
    async trend(id, hours) {
      await currentUser();
      return machineTrend(id, hours) ?? fail(404, "Machine not found.", "not_found");
    },
    async summary(id, hours) {
      await currentUser();
      return machineSummary(id, hours) ?? fail(404, "Machine not found.", "not_found");
    },
    async update(id, patch) {
      await currentUser();
      if (patch?.name !== undefined || patch?.type !== undefined) {
        const details = {};
        if (patch.name !== undefined) {
          details.name = String(patch.name).trim();
          if (!details.name) fail(422, "Enter a machine name.", "validation");
        }
        if (patch.type !== undefined) {
          if (!["sheller", "whitener", "sortex"].includes(patch.type))
            fail(422, "Pick a machine type.", "validation");
          details.type = patch.type;
        }
        return (
          setMachineDetails(id, details) ?? fail(404, "Machine not found.", "not_found")
        );
      }
      const kw = patch?.ratedKw;
      if (!Number.isFinite(kw) || kw <= 0 || kw > 1000 * 0.7457)
        fail(422, "Enter a motor rating above 0.", "validation");
      return setRatedKw(id, kw) ?? fail(404, "Machine not found.", "not_found");
    },
  },

  alerts: {
    async list(plant) {
      await currentUser();
      return listAlerts(plant);
    },
  },

  reports: {
    async forecast(plant, range = "month") {
      await currentUser();
      // The demo has no history, so "last month" is the demo's month-to-date figures.
      const rows = reportsAnalytics(
        plant,
        range === "last7" ? "last7" : "month",
        null,
      ).machines;
      const prev = new Date();
      prev.setMonth(prev.getMonth() - 1);
      const machines = [];
      const unavailable = [];
      for (const r of rows) {
        if (r.type === "sortex") continue;
        if (!(r.ratedKw > 0)) {
          unavailable.push({
            machineName: r.machineName,
            reason: "Motor HP is not set.",
          });
        } else if (!(r.runSec > 0)) {
          unavailable.push({
            machineName: r.machineName,
            reason: "It did not run in this period.",
          });
        } else {
          const hours = r.runSec / 3600;
          machines.push({
            machineId: r.machineId,
            machineName: r.machineName,
            type: r.type,
            ratedHp: r.ratedHp,
            ratedKw: r.ratedKw,
            runHours: Number(hours.toFixed(2)),
            avgRunKw: r.runKwh / hours,
            avgLoadPct: r.avgLoadPct,
          });
        }
      }
      return {
        period: {
          start: 0,
          end: 0,
          label:
            range === "last7"
              ? "Last 7 days"
              : prev.toLocaleString("en-IN", { month: "long", year: "numeric" }),
        },
        machines,
        unavailable,
        lastRunAt: Date.now(),
      };
    },
    async analytics(plant, range, machineId) {
      await currentUser();
      if (!["today", "yesterday", "last7", "month"].includes(range ?? "today"))
        fail(422, "Unknown range.", "validation");
      return reportsAnalytics(plant, range ?? "today", machineId ?? null);
    },
  },

  thresholds: {
    async list() {
      await currentUser();
      return getThresholds();
    },
    async save(t) {
      await currentUser();
      checkThreshold(t);
      const list = getThresholds();
      const row = { ...t, id: t.id ?? uid() };
      setThresholds(t.id ? list.map((x) => (x.id === t.id ? row : x)) : [...list, row]);
      reevaluate();
      return row;
    },
    async remove(id) {
      await currentUser();
      setThresholds(getThresholds().filter((x) => x.id !== id));
      reevaluate();
    },
  },

  // Phone notifications need a real server, so the demo only reports them as unavailable.
  push: {
    async config() {
      await currentUser();
      return { enabled: false, publicKey: "", fcm: false, devices: 0 };
    },
    async subscribe() {
      fail(503, "Notifications are not available in demo mode.", "unavailable");
    },
    async unsubscribe() {},
    async test() {
      return { sent: 0 };
    },
  },

  phones: {
    async list() {
      await currentUser();
      return getPhones();
    },
    async save(p) {
      await currentUser();
      if (!/^\d{10}$/.test(p.digits))
        fail(422, "Enter a valid 10-digit number.", "validation");
      const list = getPhones();
      if (list.some((x) => x.digits === p.digits && x.id !== p.id))
        fail(409, "That number is already added.", "duplicate");
      const row = { ...p, id: p.id ?? uid() };
      setPhones(p.id ? list.map((x) => (x.id === p.id ? row : x)) : [...list, row]);
      return row;
    },
    async remove(id) {
      await currentUser();
      setPhones(getPhones().filter((x) => x.id !== id));
    },
  },

  notifications: {
    async get() {
      await currentUser();
      return { ...DEFAULT_NOTIFY, ...load(NOTIFY_KEY, {}) };
    },
    async save(n) {
      await currentUser();
      if (!FREQUENCIES.includes(n.reportFrequency))
        fail(422, "Choose day, week or month.", "validation");
      const row = {
        alertsEnabled: Boolean(n.alertsEnabled),
        autoReports: Boolean(n.autoReports),
        reportFrequency: n.reportFrequency,
      };
      save(NOTIFY_KEY, row);
      return row;
    },
  },
};
