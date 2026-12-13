const TZ = "Asia/Kolkata";
export const istTime = (ms) =>
  new Date(ms).toLocaleTimeString("en-GB", {
    timeZone: TZ,
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
export const istHm = (ms) =>
  new Date(ms).toLocaleTimeString("en-GB", {
    timeZone: TZ,
    hourCycle: "h23",
    hour: "2-digit",
    minute: "2-digit",
  });
export const istDay = (ms) =>
  new Date(ms).toLocaleDateString("en-GB", {
    timeZone: TZ,
    day: "2-digit",
    month: "short",
  });
export const istDate = (ms) =>
  new Date(ms).toLocaleDateString("en-US", {
    timeZone: TZ,
    month: "short",
    day: "2-digit",
    year: "numeric",
  });
export const istClock = (ms) =>
  new Date(ms).toLocaleTimeString("en-US", {
    timeZone: TZ,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
export const istHm12 = (ms) =>
  new Date(ms).toLocaleTimeString("en-US", {
    timeZone: TZ,
    hour: "2-digit",
    minute: "2-digit",
  });
const dayKey = (ms) => new Date(ms).toLocaleDateString("en-CA", { timeZone: TZ });
export const istWhen = (ms, now = Date.now()) => {
  const d = dayKey(ms);
  const label =
    d === dayKey(now) ? "Today" : d === dayKey(now - 86400000) ? "Yesterday" : istDay(ms);
  return `${label} ${istHm12(ms)}`;
};
export const istStamp = (ms) => `${istDay(ms)}, ${istHm(ms)}`;
export const istStamp12 = (ms) => `${istDay(ms)}, ${istHm12(ms)}`;
export const istDayKey = (ms) =>
  new Date(ms).toLocaleDateString("en-CA", { timeZone: TZ });
export const istHour = (ms) =>
  parseInt(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: TZ,
      hourCycle: "h23",
      hour: "2-digit",
    }).format(ms),
    10,
  );
export const fmtDuration = (sec) => {
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  return `${h.toLocaleString("en-IN")} h ${m} min`;
};
export const fmt = (v, d = 2) =>
  v.toLocaleString("en-IN", {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  });
export const fmtPhone = (digits) => `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
export function downloadCsv(filename, rows) {
  const esc = (v) => {
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const blob = new Blob([rows.map((r) => r.map(esc).join(",")).join("\n")], {
    type: "text/csv;charset=utf-8",
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

// Running time as "4 hrs 35 mins". Days are folded into hours (26 hrs 3 mins).
export const fmtRuntime = (sec) => {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const days = d ? `${d} ${d === 1 ? "day" : "days"} ` : "";
  return `${days}${h} ${h === 1 ? "hr" : "hrs"} ${m} ${m === 1 ? "min" : "mins"}`;
};
export const istMonthDay = (ms) =>
  new Date(ms).toLocaleDateString("en-US", {
    timeZone: TZ,
    month: "short",
    day: "2-digit",
  });

// Morning shift 06:00 to 18:00, night shift 18:00 to 06:00 next day (IST).
export function shiftWindow(now) {
  const H = 3600000;
  const midnight = Date.parse(`${istDayKey(now)}T00:00:00+05:30`);
  const h = istHour(now);
  if (h < 6)
    return { name: "Night shift", start: midnight - 6 * H, end: midnight + 6 * H };
  if (h < 18)
    return { name: "Morning shift", start: midnight + 6 * H, end: midnight + 18 * H };
  return { name: "Night shift", start: midnight + 18 * H, end: midnight + 30 * H };
}
