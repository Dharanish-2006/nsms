import { describe, expect, it } from "vitest";
import { baselineKwh, forecastFor, scaleLoads, totals } from "./forecast";

const m = (id, load, kw, hours = 10) => ({
  machineId: id,
  avgLoadPct: load,
  avgRunKw: kw,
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
  it("energy follows load linearly over last month's running hours", () => {
    expect(forecastFor(A, 50).kwh).toBeCloseTo(100); // unchanged
    expect(forecastFor(A, 60).kw).toBeCloseTo(12);
    expect(forecastFor(A, 60).kwh).toBeCloseTo(120);
  });

  it("judges against the standard at the load being tried, not at full load", () => {
    // the range is worked out at the average load, so it moves with the load
    expect(forecastFor(A, 50).status).toBe("within");
    expect(forecastFor(A, 30).status).toBe("within"); // 6 kW vs 4.8 - 7.2
    expect(forecastFor(A, 90).status).toBe("within"); // 18 kW vs 14.4 - 21.6
    const high = { ...A, expectedMinKw: 5, expectedMaxKw: 8 }; // running above its range
    expect(forecastFor(high, 50).status).toBe("above");
    expect(forecastFor(high, 100).status).toBe("above"); // 20 kW vs 10 - 16
  });

  it("totals the change across machines", () => {
    const loads = scaleLoads([A, B], "a", 60);
    const t = totals([A, B], loads);
    expect(t.before).toBeCloseTo(baselineKwh(A) + baselineKwh(B));
    expect(t.after).toBeCloseTo(120 + 96);
    expect(t.delta).toBeCloseTo(t.after - t.before);
  });
});
