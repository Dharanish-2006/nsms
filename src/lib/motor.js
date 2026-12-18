// The API stores a machine's rating in kW (`ratedKw`); operators think of
// motors in horsepower. 1 mechanical HP = 0.7457 kW.
export const KW_PER_HP = 0.7457;
export const MAX_HP = 1000;

// Load bands shared by the dashboard, the charts and the PDF: below 50 % is underloaded,
// 50 to 95 % is the optimal band and above 95 % is an overload.
export const OPTIMAL_MIN_PCT = 50;
export const OVERLOAD_PCT = 95;

export const kwToHp = (kw) => Math.round((kw / KW_PER_HP) * 10) / 10;

export const hpToKw = (hp) => Math.round(hp * KW_PER_HP * 1000) / 1000;

export function parseHp(text) {
  const s = String(text ?? "").trim();
  if (!/^\d+(\.\d)?$/.test(s)) return null;
  const n = Number(s);
  return n > 0 && n <= MAX_HP ? n : null;
}

// Assumed motor efficiency by rated size (from the Smart Milling motor-load guide).
// Sizes between the guide's bands (for example 5.5 HP) use the next band up.
export function efficiencyForHp(hp) {
  if (!(hp >= 1) || hp > 50) return null;
  if (hp <= 5) return 0.8;
  if (hp <= 15) return 0.85;
  return 0.9;
}

// Output HP = active power (kW) x efficiency / KW_PER_HP ; motor load % = output HP / rated HP x 100.
export function mechanicalOutput(kw, ratedHp) {
  const eff = efficiencyForHp(ratedHp);
  if (eff === null || !Number.isFinite(kw) || kw < 0) return null;
  const outputHp = (kw * eff) / KW_PER_HP;
  return { efficiency: eff, outputHp, loadPct: (outputHp / ratedHp) * 100 };
}
