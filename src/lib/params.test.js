import { describe, expect, it } from "vitest";
import { fmtParam, PARAMS } from "./params";
import { sortAlerts } from "./alerts";
import { statusOf } from "./status";

describe("parameters", () => {
  it("formats limits with their unit, or says there is none", () => {
    expect(fmtParam("powerFactor", 0.9)).toBe("0.90");
    expect(fmtParam("powerFactor", null)).toBe("No limit");
  });

  it("ignores electrical readings while a machine is off", () => {
    const off = { on: false, pf: 0.5, updatedAt: 0 };
    expect(PARAMS.powerFactor.get(off)).toBeNull();
  });
});

describe("machine status", () => {
  const m = { on: true, updatedAt: 1_000_000 };
  it("is on or off while data is fresh", () => {
    expect(statusOf(m, 1_010_000)).toBe("on");
    expect(statusOf({ ...m, on: false }, 1_010_000)).toBe("off");
  });
  it("is unknown, never off, when data has gone stale", () => {
    expect(statusOf(m, 1_000_000 + 121_000)).toBe("unknown");
  });
});

describe("alert ordering", () => {
  const a = (key, status, since, recoveredAt) => ({ key, status, since, recoveredAt });
  it("lists active alerts newest first, then recovered ones", () => {
    const sorted = sortAlerts([
      a("rec", "recovered", 1, 50),
      a("old", "active", 10),
      a("new", "active", 30),
    ]).map((x) => x.key);
    expect(sorted).toEqual(["new", "old", "rec"]);
  });
});
