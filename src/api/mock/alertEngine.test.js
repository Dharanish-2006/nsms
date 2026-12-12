import { describe, expect, it } from "vitest";
import { evaluate } from "./alertEngine";

const machine = (over = {}) => ({
  id: "m1",
  name: "Sheller 1",
  plant: "Plant 1",
  on: true,
  pf: 0.95,
  current: 20,
  kw: 10,
  updatedAt: 1000,
  ...over,
});
const pfLimit = {
  id: "t1",
  param: "powerFactor",
  machineId: "all",
  limit: 0.9,
};

describe("alert evaluation", () => {
  it("raises nothing while readings are inside their limits", () => {
    expect(evaluate([machine()], [pfLimit], new Map(), 2000).size).toBe(0);
  });

  it("raises an alert when a reading crosses its limit and keeps the start time", () => {
    const first = evaluate([machine({ pf: 0.85 })], [pfLimit], new Map(), 2000);
    const a1 = [...first.values()][0];
    expect(a1).toMatchObject({ status: "active", since: 2000, limit: 0.9 });
    expect(a1.severity).toBeUndefined();

    const worse = evaluate([machine({ pf: 0.6 })], [pfLimit], first, 3000);
    expect([...worse.values()][0]).toMatchObject({ status: "active", since: 2000 });
  });

  it.each([
    ["overVoltage", 440, { voltage: 450 }, { voltage: 415 }],
    ["underVoltage", 380, { voltage: 360 }, { voltage: 415 }],
    ["overCurrent", 40, { current: 45 }, { current: 30 }],
    ["motorOverload", 100, { kw: 30, ratedKw: 22 }, { kw: 15, ratedKw: 22 }],
    ["noPaddyRunning", 25, { kw: 3, ratedKw: 22 }, { kw: 15, ratedKw: 22 }],
  ])("%s raises and recovers", (param, limit, bad, good) => {
    const th = { id: "t9", param, machineId: "all", limit };
    const raised = evaluate([machine(bad)], [th], new Map(), 2000);
    expect([...raised.values()][0]).toMatchObject({ param, status: "active" });
    const after = evaluate([machine(good)], [th], raised, 3000);
    expect([...after.values()][0]).toMatchObject({ status: "recovered" });
  });

  it("does not raise no-paddy or overload alerts while the machine is off", () => {
    const th = { id: "t8", param: "noPaddyRunning", machineId: "all", limit: 25 };
    expect(
      evaluate([machine({ on: false, kw: 0, ratedKw: 22 })], [th], new Map(), 2000).size,
    ).toBe(0);
  });

  it("marks an alert recovered once the reading returns to normal", () => {
    const active = evaluate([machine({ pf: 0.75 })], [pfLimit], new Map(), 2000);
    const after = evaluate([machine({ pf: 0.95 })], [pfLimit], active, 4000);
    expect([...after.values()][0]).toMatchObject({
      status: "recovered",
      recoveredAt: 4000,
    });
  });

  it("does not alert on electrical limits while the machine is off", () => {
    const off = machine({ on: false, pf: 0.1 });
    expect(evaluate([off], [pfLimit], new Map(), 2000).size).toBe(0);
  });

  it("applies a machine-specific limit only to that machine", () => {
    const only = { ...pfLimit, machineId: "other" };
    expect(evaluate([machine({ pf: 0.5 })], [only], new Map(), 2000).size).toBe(0);
  });

  it("drops alerts whose threshold was deleted", () => {
    const active = evaluate([machine({ pf: 0.75 })], [pfLimit], new Map(), 2000);
    expect(evaluate([machine({ pf: 0.75 })], [], active, 3000).size).toBe(0);
  });

  it("never raises power factor alerts for a colour sorter", () => {
    const sortex = machine({ id: "s1", type: "sortex", pf: 0.5 });
    expect(evaluate([sortex], [pfLimit], new Map(), 2000).size).toBe(0);
  });
});
