import { fmt, fmtRuntime, istDate } from "./format";
import { kwToHp, mechanicalOutput } from "./motor";
import {
  hasEnergyMetrics,
  periodOf,
  powerRangeText,
  rangeValue,
  verdictOf,
} from "./machine";

const GREEN = [22, 128, 57];
const HEAD_BG = [220, 240, 214];
const INK = [24, 30, 38];
const MUTED = [90, 100, 112];
const LINE = [222, 226, 230];
const PILL = {
  ok: { bg: [214, 243, 222], fg: [22, 101, 52] },
  warn: { bg: [253, 236, 190], fg: [133, 77, 14] },
  bad: { bg: [254, 215, 215], fg: [153, 27, 27] },
  idle: { bg: [233, 236, 240], fg: [75, 85, 99] },
};

// Small line icons, drawn with plain strokes so no image assets are needed.
const ICONS = {
  clock: (d, x, y) => {
    d.circle(x, y, 3.4);
    d.line(x, y, x, y - 2);
    d.line(x, y, x + 1.6, y + 0.8);
  },
  bolt: (d, x, y) => {
    d.lines(
      [
        [-2, 0.5],
        [1.6, 0],
        [-1.2, 3.2],
        [3.4, -4.2],
        [-1.8, 0],
        [1.2, -2.8],
      ],
      x + 0.4,
      y - 3.2,
    );
  },
  gear: (d, x, y) => {
    d.circle(x, y, 3);
    d.circle(x, y, 1.1);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      d.line(
        x + Math.cos(a) * 3,
        y + Math.sin(a) * 3,
        x + Math.cos(a) * 4,
        y + Math.sin(a) * 4,
      );
    }
  },
  bars: (d, x, y) => {
    d.roundedRect(x - 3.6, y + 0.8, 1.8, 2.4, 0.5, 0.5, "S");
    d.roundedRect(x - 0.9, y - 1.2, 1.8, 4.4, 0.5, 0.5, "S");
    d.roundedRect(x + 1.8, y - 3.4, 1.8, 6.6, 0.5, 0.5, "S");
  },
  plug: (d, x, y) => {
    d.line(x - 1.4, y - 3.4, x - 1.4, y - 1.4);
    d.line(x + 1.4, y - 3.4, x + 1.4, y - 1.4);
    d.roundedRect(x - 2.6, y - 1.4, 5.2, 3, 1, 1, "S");
    d.line(x, y + 1.6, x, y + 3.4);
  },
};

function rowsFor(m, period) {
  const today = periodOf(m, period);
  const rows = [["clock", "Running time", fmtRuntime(today ? today.runSec : m.todaySec)]];
  if (!hasEnergyMetrics(m)) return rows;
  rows.push(["bolt", "Total energy used", today ? `${fmt(today.energyKwh)} kWh` : "N/A"]);
  const v = verdictOf(today?.standard);
  const range = rangeValue(today);
  rows.push([
    "gear",
    "Industrial standard",
    range ? `${range.replace(" – ", "–")} kWh` : "N/A",
    {
      sub: powerRangeText(m)
        ? `Motor input: ${powerRangeText(m).replace(" – ", "–")}`
        : null,
      verdict: v,
    },
  ]);
  const pfValue =
    period === "yesterday" || period === "last7" ? today?.avgPf : m.avgPfRun;
  rows.push(["bars", "Average power factor", pfValue ? fmt(pfValue, 3) : "N/A"]);
  const hp = m.ratedKw ? kwToHp(m.ratedKw) : 0;
  const hrs = today ? today.runSec / 3600 : 0;
  const load = hp && hrs > 0 ? mechanicalOutput(today.energyKwh / hrs, hp) : null;
  rows.push([
    "plug",
    "Motor load",
    load
      ? `${fmt(load.loadPct, 0)} %  (${fmt(load.outputHp, 1)} of ${fmt(hp, 1)} HP)`
      : "N/A",
  ]);
  return rows;
}

export async function downloadReportPdf({ machines, now, filename, period = "today" }) {
  const title =
    {
      today: "Daily",
      yesterday: "Yesterday",
      last7: "Last 7 Days",
      week: "Weekly",
      month: "Monthly",
    }[period] + " Energy Report";
  const { jsPDF } = await import("jspdf");
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  const W = 210;
  const M = 16;
  const tw = W - M * 2;
  const colX = M + 20;
  const readX = M + 100;
  let y = 0;

  const header = () => {
    y = 16;
    doc
      .setFont("helvetica", "bold")
      .setFontSize(10.5)
      .setTextColor(...INK);
    doc.text(istDate(now), W - M, y, { align: "right" });
    y += 10;
    doc
      .setFont("helvetica", "bold")
      .setFontSize(26)
      .setTextColor(...GREEN);
    doc.text("PTR RICE AND DHALL MILL", W / 2, y, { align: "center" });
    y += 9;
    doc
      .setFont("helvetica", "bold")
      .setFontSize(13)
      .setTextColor(...INK);
    doc.text(title, W / 2, y, {
      align: "center",
    });
    y += 12;
  };
  header();

  machines.forEach((m) => {
    const rows = rowsFor(m, period);
    const heights = rows.map((r) => (r[3] ? 24 : 15));
    const need = 22 + heights.reduce((a, b) => a + b, 0);
    if (y + need > 285) {
      doc.addPage();
      header();
    }
    doc
      .setFont("helvetica", "bold")
      .setFontSize(12)
      .setTextColor(...INK);
    doc.text(m.name, M, y + 4);
    y += 8;

    const top = y;
    const total = 11 + heights.reduce((a, b) => a + b, 0);
    doc.setDrawColor(...LINE).setLineWidth(0.3);
    doc.roundedRect(M, top, tw, total, 3, 3, "S");
    doc.setFillColor(...HEAD_BG);
    doc.roundedRect(M + 0.15, top + 0.15, tw - 0.3, 11, 3, 3, "F");
    doc.rect(M + 0.15, top + 6, tw - 0.3, 5.2, "F");
    doc
      .setFont("helvetica", "bold")
      .setFontSize(12)
      .setTextColor(...GREEN);
    doc.text("Metric", colX, top + 7.4);
    doc.text("Reading", readX, top + 7.4);

    let ry = top + 11;
    rows.forEach(([icon, label, value, extra], i) => {
      const h = heights[i];
      const cy = ry + h / 2;
      doc.setDrawColor(...LINE).line(M, ry, M + tw, ry);
      doc.setDrawColor(...GREEN).setLineWidth(0.5);
      ICONS[icon](doc, M + 9, cy);
      doc.setLineWidth(0.3);
      doc
        .setFont("helvetica", "bold")
        .setFontSize(12)
        .setTextColor(...INK);
      doc.text(label, colX, extra ? cy - 6 + 6 : cy + 1.5 - (extra ? 0 : 0));
      doc.text(value, readX, extra ? ry + 7 : cy + 1.5);
      if (extra) {
        if (extra.sub) {
          doc
            .setFont("helvetica", "normal")
            .setFontSize(9.5)
            .setTextColor(...MUTED);
          doc.text(extra.sub, readX, ry + 12.2);
        }
        if (extra.verdict) {
          const p = PILL[extra.verdict.tone] ?? PILL.idle;
          doc.setFont("helvetica", "bold").setFontSize(9.5);
          const pw = doc.getTextWidth(extra.verdict.label) + 8;
          doc.setFillColor(...p.bg).roundedRect(readX, ry + 14.2, pw, 6.6, 2, 2, "F");
          doc.setTextColor(...p.fg).text(extra.verdict.label, readX + 4, ry + 18.8);
        }
      }
      ry += h;
    });
    y = top + total + 9;
  });

  doc
    .setFont("helvetica", "normal")
    .setFontSize(8.5)
    .setTextColor(...MUTED);
  doc.text(
    "Industrial standard: lowest = HP × 0.746 ÷ 0.90 × hours, highest = HP × 0.746 ÷ 0.80 × hours.",
    M,
    290,
  );
  doc.save(filename);
}
