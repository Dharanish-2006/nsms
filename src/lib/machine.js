// A colour sorter has no power factor or production output: only ON/OFF and running time.
export const hasPowerQuality = (m) => m.type !== "sortex";

export const utilisationPct = (running, consumed) =>
  consumed > 0
    ? Math.min(100, Math.max(0, Math.round((running / consumed) * 100)))
    : null;

export const hasEnergyMetrics = (m) => m.type !== "sortex";

export const PERIODS = [
  { id: "today", label: "Today" },
  { id: "week", label: "This week" },
  { id: "yesterday", label: "Yesterday" },
  { id: "last7", label: "Last 7 days" },
  { id: "month", label: "This month" },
  { id: "total", label: "Total" },
];

export const periodOf = (m, id) => m.periods?.[id] ?? null;
