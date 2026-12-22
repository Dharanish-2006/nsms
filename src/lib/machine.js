// A colour sorter is not a motor load, so it has no power factor or production output.
export const hasPowerQuality = (m) => m.type !== "sortex";

export const utilisationPct = (running, consumed) =>
  consumed > 0
    ? Math.min(100, Math.max(0, Math.round((running / consumed) * 100)))
    : null;

// Energy figures apply to motors; a sorter only has ON/OFF and running time.
export const hasEnergyMetrics = (m) => m.type !== "sortex";

export const PERIODS = [
  { id: "today", label: "Today" },
  { id: "week", label: "This week" },
  { id: "yesterday", label: "Yesterday" },
  { id: "last7", label: "Last 7 days" },
  { id: "month", label: "This month" },
  { id: "total", label: "Total" },
];

// The server's figures for one period, or null when the server did not send any.
export const periodOf = (m, id) => m.periods?.[id] ?? null;
