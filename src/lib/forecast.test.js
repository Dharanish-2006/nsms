import { describe, expect, it } from "vitest";
import { baselineKwh, forecastFor, scaleLoads, totals } from "./forecast";

const m = (id, load, kw, hours = 10) => ({
  machineId: id,
  avgLoadPct: load,
  avgRunKw: kw,
  ratedKw: kw * 2,
  runHours: hours,
  expectedMinKw: kw * 0.8,
  expectedMaxKw: kw * 1.2,
});
const A = m("a", 50, 10);
const B = m("b", 40, 8);
const C = m("c", 80, 16);

describe("scaleLoads", () => {
  it("applies the same factor to every machine", () => {
    const r = scaleLoads([A, B], "a", 60); // factor 1.2
    expect(r.a.loadPct).toBeCloseTo(60);
    expect(r.b.loadPct).toBeCloseTo(48);
    expect(r.a.capped || r.b.capped).toBe(false);
  });

  it("stops at 100 % and says which machines were capped", () => {
    const r = scaleLoads([A, C], "a", 75); // factor 1.5, C would be 120
    expect(r.c.loadPct).toBe(100);
    expect(r.c.capped).toBe(true);
    expect(r.a.loadPct).toBeCloseTo(75);
  });

  it("scales down too", () => {
    const r = scaleLoads([A, B], "b", 20); // factor 0.5
    expect(r.a.loadPct).toBeCloseTo(25);
    expect(r.b.loadPct).toBeCloseTo(20);
  });

  it("keeps the last-month values when nothing is selected", () => {
    const r = scaleLoads([A, B], null, 99);
    expect(r.a.loadPct).toBe(50);
    expect(r.b.loadPct).toBe(40);
  });

  it("clamps an out-of-range target", () => {
    expect(scaleLoads([A], "a", 500).a.loadPct).toBe(100);
    expect(scaleLoads([A], "a", -5).a.loadPct).toBeCloseTo(1);
  });
});

describe("forecastFor and totals", () => {
  it("gives the straight-line figure at one end and the no-load-draw figure at the other", () => {
    // A: 50 % load at 10 kW over 10 h, rated 20 kW, so 6 kW of fixed no-load draw
    const up = forecastFor(A, 100); // straight 20 kW; with fixed 6 + 4 x 2 = 14 kW
    expect(up.kwh).toBeCloseTo(200);
    expect(up.kwhLow).toBeCloseTo(140);
    expect(up.kwhHigh).toBeCloseTo(200);
    const down = forecastFor(A, 25); // straight 5 kW; with fixed 6 + 4 x 0.5 = 8 kW
    expect(down.kwhLow).toBeCloseTo(50);
    expect(down.kwhHigh).toBeCloseTo(80);
  });

  it("has no spread when the load is unchanged", () => {
    const same = forecastFor(A, 50);
    expect(same.kwhLow).toBeCloseTo(100);
    expect(same.kwhHigh).toBeCloseTo(100);
  });

  it("totals the range across machines", () => {
    const loads = scaleLoads([A, B], "a", 100); // A x2, B x2 (to 80 %)
    const t = totals([A, B], loads);
    expect(t.before).toBeCloseTo(180);
    expect(t.afterHigh).toBeCloseTo(360); // straight line: 200 + 160
    expect(t.afterLow).toBeLessThan(t.afterHigh);
    expect(t.deltaHigh).toBeCloseTo(180);
  });

  it("reports last month's energy per machine", () => {
    expect(baselineKwh(A)).toBe(100);
  });
});
