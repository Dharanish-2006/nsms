// One fixed colour per machine position, so the web chart and the PDF match.
export const TIMELINE_COLORS = [
  "#176b3a",
  "#2563eb",
  "#d97706",
  "#7c3aed",
  "#b93b36",
  "#0891b2",
  "#c026d3",
  "#65a30d",
  "#475569",
  "#e11d48",
];
export const timelineColor = (i) => TIMELINE_COLORS[i % TIMELINE_COLORS.length];
export const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
