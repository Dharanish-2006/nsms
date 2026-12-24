import { describe, expect, it } from "vitest";
import { buildCells, cellTip, daysForRange, productionDay } from "./timeline";

const H = 3600000;
const start = Date.parse("2026-12-24T06:00:00+05:30");
const tl = (rows, exact = true) => ({
  startMs: start,
  exact,
  hours: Array.from(
    { length: 24 },
    (_, i) => `${String((6 + i) % 24).padStart(2, "0")}:00`,
  ),
  machines: rows,
});

describe("timeline cells", () => {
  const row = {
    hourRunSec: new Array(24).fill(0),
    stretches: [
      { startMs: start + 0.5 * H, endMs: start + 2 * H, ongoing: false },
      { startMs: start + 5 * H, endMs: start + 5.5 * H, ongoing: true },
    ],
  };
  const now = start + 5.75 * H;
  const cells = buildCells(row, tl([row]), now);

  it("marks full hours green, part hours yellow, stopped grey, later hours future", () => {
    expect(cells.map((c) => c.state).slice(0, 7)).toEqual([
      "partial",
      "run",
      "stop",
      "stop",
      "stop",
      "run",
      "future",
    ]);
  });

  it("grows a stretch that is still running up to now", () => {
    expect(cells[5].runSec).toBeCloseTo(0.75 * 3600);
  });

  it("lists start, stop and duration in the tooltip", () => {
    const tip = cellTip("Sheller", cells[0], true);
    expect(tip.lines.join(" ")).toContain("Start 06:30");
    expect(tip.lines.join(" ")).toContain("Stop 08:00");
    expect(tip.lines.join(" ")).toContain("1 hr 30 min");
    expect(cellTip("Sheller", cells[5], true).lines.join(" ")).toContain("still running");
  });

  it("uses the hourly seconds when there are no raw readings", () => {
    const old = { hourRunSec: [3600, 1200, ...new Array(22).fill(0)], stretches: [] };
    const c = buildCells(old, tl([old], false), start + 30 * H);
    expect(c.map((x) => x.state).slice(0, 3)).toEqual(["run", "partial", "stop"]);
  });
});

describe("production days", () => {
  it("counts before 06:00 as the previous day", () => {
    expect(productionDay(Date.parse("2026-12-24T05:30:00+05:30"))).toBe("2026-12-23");
    expect(productionDay(Date.parse("2026-12-24T06:00:00+05:30"))).toBe("2026-12-24");
  });
  it("offers one day for today and seven for last 7 days", () => {
    const now = Date.parse("2026-12-24T10:00:00+05:30");
    expect(daysForRange("today", now)).toEqual(["2026-12-24"]);
    expect(daysForRange("yesterday", now)).toEqual(["2026-12-23"]);
    expect(daysForRange("last7", now)).toHaveLength(7);
    expect(daysForRange("month", now)[0]).toBe("2026-12-24");
    expect(daysForRange("month", now)).toHaveLength(24);
  });
});
