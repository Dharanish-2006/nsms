import { istDayKey } from "./format";

const H = 3600000;
const TZ = "Asia/Kolkata";

// Green: ran the whole hour. Yellow: ran part of it. Grey: stopped. Future: not reached yet.
export const RUN_FULL = 0.95;

export const clock = (ms) =>
  new Date(ms).toLocaleTimeString("en-GB", {
    timeZone: TZ,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });

export function duration(sec) {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s} sec`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 ? `${h} hr ${m % 60} min` : `${h} hr`;
}

/** Production day (06:00 to 06:00 IST) a moment belongs to, as YYYY-MM-DD. */
export const productionDay = (ms, startHour = 6) => istDayKey(ms - startHour * H);

/** The production days a report range covers, newest first (the day picker's choices). */
export function daysForRange(range, now, startHour = 6) {
  const today = productionDay(now, startHour);
  const at = (key) => Date.parse(`${key}T12:00:00+05:30`);
  const back = (n) => productionDay(at(today) - n * 24 * H, startHour);
  if (range === "yesterday") return [back(1)];
  if (range === "today") return [today];
  if (range === "last7") return Array.from({ length: 7 }, (_, i) => back(i));
  const month = today.slice(0, 7);
  const out = [];
  for (let i = 0; ; i++) {
    const d = back(i);
    if (!d.startsWith(month)) break;
    out.push(d);
  }
  return out;
}

/** Short label for a day choice: "Today", "Yesterday" or "Mon 21 Dec". */
export function dayLabel(key, now, startHour = 6) {
  const today = productionDay(now, startHour);
  if (key === today) return "Today";
  const yesterday = productionDay(
    Date.parse(`${today}T12:00:00+05:30`) - 24 * H,
    startHour,
  );
  if (key === yesterday) return "Yesterday";
  return new Date(`${key}T12:00:00+05:30`).toLocaleDateString("en-GB", {
    timeZone: TZ,
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}

/**
 * The 24 hour cells of one machine's row. With real readings each cell is worked out from the
 * running stretches (so a stretch still in progress grows to `now`); older days only have the
 * seconds run per hour.
 */
export function buildCells(row, timeline, now) {
  const exact = timeline.exact;
  return Array.from({ length: 24 }, (_, i) => {
    const start = timeline.startMs + i * H;
    const end = start + H;
    const elapsedSec = Math.max(0, Math.min(end, now) - start) / 1000;
    const stretches = exact
      ? row.stretches
          .map((s) => ({ ...s, endMs: s.ongoing ? Math.max(s.endMs, now) : s.endMs }))
          .filter((s) => s.endMs > start && s.startMs < end)
      : [];
    const runSec = exact
      ? stretches.reduce(
          (sum, s) =>
            sum + (Math.min(s.endMs, end, now) - Math.max(s.startMs, start)) / 1000,
          0,
        )
      : row.hourRunSec[i];
    let state = "stop";
    if (start >= now) state = "future";
    else if (runSec > 0.5) state = runSec >= RUN_FULL * elapsedSec ? "run" : "partial";
    return {
      index: i,
      label: timeline.hours[i],
      startMs: start,
      endMs: end,
      runSec,
      state,
      stretches,
    };
  });
}

/** Lines for a cell's tooltip. */
export function cellTip(machineName, cell, exact) {
  const lines = [];
  const span = `${clock(cell.startMs)} to ${clock(cell.endMs)}`;
  if (cell.state === "future")
    return { title: `${machineName} · ${span}`, lines: ["Not reached yet"] };
  if (!exact) {
    lines.push(
      cell.runSec > 0 ? `Ran ${duration(cell.runSec)} of this hour` : "Stopped all hour",
    );
    lines.push("Exact start and stop times are kept for 7 days");
    return { title: `${machineName} · ${span}`, lines };
  }
  if (!cell.stretches.length) lines.push("Stopped all hour");
  else {
    lines.push(
      cell.runSec >= RUN_FULL * 3600
        ? "Ran the whole hour"
        : `Ran ${duration(cell.runSec)} of this hour`,
    );
    for (const s of cell.stretches) {
      const stopped = s.ongoing ? "still running" : clock(s.endMs);
      lines.push(
        `Start ${clock(s.startMs)} · Stop ${stopped} · ${duration((s.endMs - s.startMs) / 1000)}`,
      );
    }
  }
  return { title: `${machineName} · ${span}`, lines };
}
