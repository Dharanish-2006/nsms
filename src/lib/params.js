import { kwToHp, mechanicalOutput } from "./motor";

const motorLoad = (m) => {
  if (!m.on || m.type === "sortex" || !m.ratedKw) return null;
  const out = mechanicalOutput(m.kw, kwToHp(m.ratedKw));
  return out ? out.loadPct : null;
};
const electrical = (m, field) =>
  m.type === "sortex" || !m[field] ? null : m[field];

// Every alert type has one limit. dir says which side of it raises the alert.
export const PARAMS = {
  powerFactor: {
    label: "Low power factor",
    unit: "",
    dir: "below",
    decimals: 2,
    hint: "e.g. 0.90",
    get: (m) => (m.on && m.type !== "sortex" ? m.pf : null),
  },
  overVoltage: {
    label: "Over Voltage",
    unit: "V",
    dir: "above",
    decimals: 0,
    hint: "e.g. 440",
    get: (m) => electrical(m, "voltage"),
  },
  underVoltage: {
    label: "Under Voltage",
    unit: "V",
    dir: "below",
    decimals: 0,
    hint: "e.g. 380",
    get: (m) => electrical(m, "voltage"),
  },
  overCurrent: {
    label: "Over Current",
    unit: "A",
    dir: "above",
    decimals: 1,
    hint: "e.g. 60",
    get: (m) => (m.on && m.type !== "sortex" ? m.current : null),
  },
  motorOverload: {
    label: "Motor Overload",
    unit: "%",
    dir: "above",
    decimals: 0,
    hint: "e.g. 100",
    get: motorLoad,
  },
  noPaddyRunning: {
    label: "No Paddy Running",
    unit: "%",
    dir: "below",
    decimals: 0,
    hint: "e.g. 20",
    get: motorLoad,
  },
};

export const fmtParam = (p, v) =>
  v === null || v === undefined
    ? "No limit"
    : `${v.toFixed(PARAMS[p].decimals)}${PARAMS[p].unit ? ` ${PARAMS[p].unit}` : ""}`;
