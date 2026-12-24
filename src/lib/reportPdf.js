import { periodSummary } from "./summary";
import { fmt, fmtRuntime, istDate } from "./format";
import { hexToRgb, timelineColor } from "./timelineColors";
import { OPTIMAL_MIN_PCT, OVERLOAD_PCT, kwToHp, mechanicalOutput } from "./motor";
import { hasEnergyMetrics, periodOf } from "./machine";

const GREEN = [22, 128, 57];
const AMBER = [217, 119, 6];
const RED = [185, 59, 54];
const TEAL = [15, 118, 110];
const TEAL_SOFT = [153, 246, 228];
const BLUE = [59, 130, 246];
const PURPLE = [124, 58, 237];
const ORANGE = [234, 88, 12];
const PROBLEM_TYPES = [
  ["powerFactor", "Low PF", AMBER],
  ["overVoltage", "Over voltage", RED],
  ["underVoltage", "Under voltage", BLUE],
  ["overCurrent", "Overcurrent", PURPLE],
  ["motorOverload", "Motor overload", ORANGE],
  ["noPaddyRunning", "No paddy", GREEN],
];
const TRACK = [238, 242, 237];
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

function rowsFor(m, period, analytics) {
  const today = periodOf(m, period);
  const am = analytics?.machines?.find((x) => x.machineId === m.id);
  const rows = [["clock", "Running time", fmtRuntime(today ? today.runSec : m.todaySec)]];
  rows.push([
    "plug",
    "Switched ON / OFF",
    am ? `${am.switchOns ?? 0} times ON · ${am.switchOffs ?? 0} times OFF` : "N/A",
  ]);
  if (!hasEnergyMetrics(m)) return rows;
  rows.push(["bolt", "Total energy used", today ? `${fmt(today.energyKwh)} kWh` : "N/A"]);
  const pfValue = am
    ? am.avgPf
    : period === "yesterday" || period === "last7"
      ? today?.avgPf
      : period === "today"
        ? m.avgPfRun
        : null;
  rows.push(["bars", "Average power factor", pfValue ? fmt(pfValue, 3) : "N/A"]);
  const hp = m.ratedKw ? kwToHp(m.ratedKw) : 0;
  const hrs = today ? today.runSec / 3600 : 0;
  const load = hp && hrs > 0 ? mechanicalOutput(today.energyKwh / hrs, hp) : null;
  rows.push([
    "plug",
    "Motor load",
    load
      ? `${fmt(load.loadPct, 0)} %  (${fmt(load.outputHp, 1)} of ${fmt(hp, 1)} HP)`
      : hp
        ? "N/A"
        : "Set motor HP",
  ]);
  if (am) {
    rows.push([
      "clock",
      "Suspected idle runtime",
      am.runSec > 0
        ? `${fmtRuntime(am.idleSec)} (${am.idlePct.toFixed(0)}% · ${fmt(am.idleKwh)} kWh)`
        : "N/A",
    ]);
    rows.push([
      "bars",
      "Peak kVA demand",
      am.peakDemandKva != null
        ? `${fmt(am.peakDemandKva)} kVA (${am.demandKvaSource === "METER" ? "Meter" : "15m calc"})`
        : "N/A",
    ]);
  }
  return rows;
}

function drawHorizontalChartCard(doc, { x, y, w, title, subtitle, rows, drawRow }) {
  const rowH = 9.5;
  const headerH = 14;
  const totalH = headerH + Math.max(rows.length, 1) * rowH + 6;
  doc
    .setDrawColor(...LINE)
    .setLineWidth(0.3)
    .roundedRect(x, y, w, totalH, 3, 3, "S");
  doc.setFillColor(...HEAD_BG).roundedRect(x + 0.15, y + 0.15, w - 0.3, 10, 3, 3, "F");
  doc.rect(x + 0.15, y + 5, w - 0.3, 5.2, "F");
  doc
    .setFont("helvetica", "bold")
    .setFontSize(10.5)
    .setTextColor(...GREEN);
  doc.text(title, x + 5, y + 6.8);
  if (subtitle) {
    doc
      .setFont("helvetica", "normal")
      .setFontSize(8)
      .setTextColor(...MUTED);
    doc.text(subtitle, x + w - 5, y + 6.8, { align: "right" });
  }
  if (!rows.length) {
    doc
      .setFont("helvetica", "normal")
      .setFontSize(9)
      .setTextColor(...MUTED);
    doc.text("No motor data available for this period.", x + 5, y + headerH + 5);
    return totalH;
  }
  rows.forEach((row, i) => {
    const ry = y + headerH + i * rowH;
    drawRow(row, ry, i);
  });
  return totalH;
}

function drawTimelineCard(doc, { x, y, w, timeline }) {
  const machines = timeline?.machines ?? [];
  const chartH = 56;
  const legendRows = Math.ceil(machines.length / 3);
  const totalH = 16 + chartH + 10 + legendRows * 5 + 3;
  doc
    .setDrawColor(...LINE)
    .setLineWidth(0.3)
    .roundedRect(x, y, w, totalH, 3, 3, "S");
  doc.setFillColor(...HEAD_BG).roundedRect(x + 0.15, y + 0.15, w - 0.3, 10, 3, 3, "F");
  doc.rect(x + 0.15, y + 5, w - 0.3, 5.2, "F");
  doc
    .setFont("helvetica", "bold")
    .setFontSize(10.5)
    .setTextColor(...GREEN);
  doc.text("Machine Run Timeline", x + 5, y + 6.8);
  doc
    .setFont("helvetica", "normal")
    .setFontSize(8)
    .setTextColor(...MUTED);
  doc.text(
    timeline?.days > 1
      ? `Share of each hour running, average of ${timeline.days} days`
      : "Share of each hour running (06:00 to 06:00)",
    x + w - 5,
    y + 6.8,
    { align: "right" },
  );
  if (!machines.length) {
    doc.text("No machine data available for this period.", x + 5, y + 18);
    return totalH;
  }
  const L = x + 14;
  const cw = w - 14 - 8;
  const top = y + 15;
  const px = (i) => L + (i / 23) * cw;
  const py = (v) => top + chartH - (v / 100) * chartH;
  doc.setLineWidth(0.15).setDrawColor(...LINE);
  [0, 25, 50, 75, 100].forEach((v) => {
    doc.line(L, py(v), L + cw, py(v));
    doc.setFontSize(7).setTextColor(...MUTED);
    doc.text(`${v}%`, L - 2, py(v) + 1, { align: "right" });
  });
  timeline.hours.forEach((h, i) => {
    if (i % 3 === 0) doc.text(h, px(i), top + chartH + 4.5, { align: "center" });
  });
  machines.forEach((m, idx) => {
    doc.setDrawColor(...hexToRgb(timelineColor(idx))).setLineWidth(0.6);
    for (let i = 1; i < 24; i++) {
      doc.line(px(i - 1), py(m.runPct[i - 1]), px(i), py(m.runPct[i]));
    }
  });
  const colW = (w - 10) / 3;
  machines.forEach((m, idx) => {
    const lx = x + 5 + (idx % 3) * colW;
    const ly = top + chartH + 10 + Math.floor(idx / 3) * 5;
    doc.setFillColor(...hexToRgb(timelineColor(idx))).rect(lx, ly - 2.4, 4, 2.4, "F");
    doc.setFontSize(7.5).setTextColor(...INK);
    doc.text(
      m.machineName.length > 22 ? `${m.machineName.slice(0, 21)}…` : m.machineName,
      lx + 6,
      ly,
    );
  });
  return totalH;
}

function drawAnalyticsSection(doc, analytics, { M, tw, header, startY }) {
  const machines = analytics?.machines ?? [];
  if (!machines.length) return startY;
  const motors = machines.filter((m) => m.type !== "sortex");
  const labelW = 42;
  const rightW = 42;
  const barW = tw - labelW - rightW - 10;
  const barX = M + 5 + labelW;
  const short = (s) => (s && s.length > 18 ? `${s.slice(0, 17)}…` : s || "");

  let y = startY;
  const ensureSpace = (need) => {
    if (y + need > 282) {
      doc.addPage();
      y = header();
    }
  };

  doc.addPage();
  y = header();
  doc
    .setFont("helvetica", "bold")
    .setFontSize(13)
    .setTextColor(...INK);
  doc.text("Pictorial Plant & Motor Analytics", M, y + 2);
  y += 8;

  // Overall performance: the five plant-wide figures for the period
  {
    const sum = periodSummary(machines);
    const cards = [
      ["Total units", `${fmt(sum.kwh)} kWh`],
      ["Avg power factor", sum.avgPf == null ? "N/A" : fmt(sum.avgPf)],
      ["Avg run time", fmtRuntime(sum.avgRunSec)],
      ["Avg kVA", sum.avgKva == null ? "N/A" : `${fmt(sum.avgKva)} kVA`],
      ["Idle time", sum.avgIdleSec == null ? "N/A" : fmtRuntime(sum.avgIdleSec)],
    ];
    const gap = 2.5;
    const cw = (tw - gap * 4) / 5;
    ensureSpace(24);
    doc
      .setFont("helvetica", "bold")
      .setFontSize(10)
      .setTextColor(...INK);
    doc.text("Overall Performance", M, y + 1);
    y += 4;
    cards.forEach(([label, value], i) => {
      const cx = M + i * (cw + gap);
      doc
        .setDrawColor(...LINE)
        .setLineWidth(0.3)
        .roundedRect(cx, y, cw, 14, 2, 2, "S");
      doc
        .setFont("helvetica", "normal")
        .setFontSize(7)
        .setTextColor(...MUTED);
      doc.text(label, cx + 2.5, y + 5);
      doc
        .setFont("helvetica", "bold")
        .setFontSize(9)
        .setTextColor(...INK);
      doc.text(value, cx + 2.5, y + 10.5, { maxWidth: cw - 4 });
    });
    y += 18;
  }

  // 0. Machine Run Timeline
  if (analytics.runTimeline) {
    const th =
      16 + 56 + 10 + Math.ceil(analytics.runTimeline.machines.length / 3) * 5 + 3;
    ensureSpace(th + 6);
    y += drawTimelineCard(doc, { x: M, y, w: tw, timeline: analytics.runTimeline }) + 6;
  }

  // 1. High Energy Consuming Motors
  const rankedEnergy = machines.slice().sort((a, b) => b.kwh - a.kwh);
  const maxKwh = Math.max(...rankedEnergy.map((m) => m.kwh), 1);
  ensureSpace(22 + rankedEnergy.length * 9.5);
  y +=
    drawHorizontalChartCard(doc, {
      x: M,
      y,
      w: tw,
      title: "High Energy Consuming Motors",
      subtitle: `Total: ${fmt(analytics.totals?.totalKwh ?? 0)} kWh`,
      rows: rankedEnergy,
      drawRow: (m, ry, idx) => {
        doc
          .setFont("helvetica", "bold")
          .setFontSize(8.5)
          .setTextColor(...INK);
        doc.text(`${idx + 1}. ${short(m.machineName)}`, M + 5, ry + 5.2);
        doc.setFillColor(...TRACK).roundedRect(barX, ry + 1.8, barW, 4.6, 1.2, 1.2, "F");
        const bw = (m.kwh / maxKwh) * barW;
        if (bw > 0) {
          const c = GREEN;
          doc.setFillColor(...c).roundedRect(barX, ry + 1.8, bw, 4.6, 1.2, 1.2, "F");
        }
        doc
          .setFont("helvetica", "normal")
          .setFontSize(8.5)
          .setTextColor(...INK);
        doc.text(
          `${fmt(m.kwh)} kWh (${m.energySharePct.toFixed(0)}%)`,
          barX + barW + 4,
          ry + 5.2,
        );
      },
    }) + 7;

  // 2. Suspected Idle Runtime
  const idleMotors = motors.slice().sort((a, b) => b.idleSec - a.idleSec);
  const maxRun = Math.max(...idleMotors.map((m) => m.runSec), 1);
  ensureSpace(22 + Math.max(idleMotors.length, 1) * 9.5);
  y +=
    drawHorizontalChartCard(doc, {
      x: M,
      y,
      w: tw,
      title: "Suspected Idle Runtime (up to 10% load)",
      subtitle: `Idle kWh: ${fmt(analytics.totals?.totalIdleKwh ?? 0)} kWh`,
      rows: idleMotors,
      drawRow: (m, ry) => {
        doc
          .setFont("helvetica", "bold")
          .setFontSize(8.5)
          .setTextColor(...INK);
        doc.text(short(m.machineName), M + 5, ry + 5.2);
        doc.setFillColor(...TRACK).roundedRect(barX, ry + 1.8, barW, 4.6, 1.2, 1.2, "F");
        const totW = (m.runSec / maxRun) * barW;
        const loadW = m.runSec > 0 ? (m.loadedSec / m.runSec) * totW : 0;
        const idleW = Math.max(0, totW - loadW);
        if (loadW > 0) doc.setFillColor(...GREEN).rect(barX, ry + 1.8, loadW, 4.6, "F");
        if (idleW > 0)
          doc.setFillColor(...AMBER).rect(barX + loadW, ry + 1.8, idleW, 4.6, "F");
        doc
          .setFont("helvetica", "normal")
          .setFontSize(8.5)
          .setTextColor(...INK);
        doc.text(
          m.runSec > 0
            ? `${(m.idleSec / 3600).toFixed(2)}h (${m.idlePct.toFixed(0)}%)`
            : "No run",
          barX + barW + 4,
          ry + 5.2,
        );
      },
    }) + 7;

  // 3. Motor Load Overview
  const maxPct = Math.max(100, ...motors.map((m) => m.peakLoadPct || 0));
  ensureSpace(22 + Math.max(motors.length, 1) * 9.5);
  y +=
    drawHorizontalChartCard(doc, {
      x: M,
      y,
      w: tw,
      title: "Motor Load Overview",
      subtitle: `Shaded zone: ${OPTIMAL_MIN_PCT}-${OVERLOAD_PCT}% optimal | Tick: Peak %`,
      rows: motors,
      drawRow: (m, ry) => {
        doc
          .setFont("helvetica", "bold")
          .setFontSize(8.5)
          .setTextColor(...INK);
        doc.text(short(m.machineName), M + 5, ry + 5.2);
        doc.setFillColor(...TRACK).roundedRect(barX, ry + 1.8, barW, 4.6, 1.2, 1.2, "F");
        // Optimal guide band
        const optX = barX + (OPTIMAL_MIN_PCT / maxPct) * barW;
        const optW = ((OVERLOAD_PCT - OPTIMAL_MIN_PCT) / maxPct) * barW;
        doc.setFillColor(220, 252, 231).rect(optX, ry + 1.3, optW, 5.6, "F");
        if (m.ratedKw > 0 && m.avgLoadPct > 0) {
          const bw = (Math.min(m.avgLoadPct, maxPct) / maxPct) * barW;
          const c =
            m.avgLoadPct > OVERLOAD_PCT
              ? RED
              : m.avgLoadPct >= OPTIMAL_MIN_PCT
                ? GREEN
                : AMBER;
          doc.setFillColor(...c).rect(barX, ry + 2.2, bw, 3.8, "F");
          const px = barX + (Math.min(m.peakLoadPct, maxPct) / maxPct) * barW;
          doc
            .setDrawColor(...INK)
            .setLineWidth(0.6)
            .line(px, ry + 1.1, px, ry + 7.1);
        }
        doc
          .setFont("helvetica", "normal")
          .setFontSize(8.5)
          .setTextColor(...INK);
        doc.text(
          m.ratedKw > 0
            ? `${m.avgLoadPct.toFixed(0)}% avg / ${m.peakLoadPct.toFixed(0)}% pk`
            : "Set HP",
          barX + barW + 4,
          ry + 5.2,
        );
      },
    }) + 7;

  // 4. Repeated Problems (alert threshold transitions)
  const probMotors = motors.slice().sort((a, b) => b.problemCount - a.problemCount);
  const maxProb = Math.max(...probMotors.map((m) => m.problemCount), 1);
  ensureSpace(22 + Math.max(probMotors.length, 1) * 9.5);
  y +=
    drawHorizontalChartCard(doc, {
      x: M,
      y,
      w: tw,
      title: "Repeated Problems (Alert Occurrences)",
      subtitle: `Total occurrences: ${analytics.totals?.totalProblems ?? 0}`,
      rows: probMotors,
      drawRow: (m, ry) => {
        doc
          .setFont("helvetica", "bold")
          .setFontSize(8.5)
          .setTextColor(...INK);
        doc.text(short(m.machineName), M + 5, ry + 5.2);
        doc.setFillColor(...TRACK).roundedRect(barX, ry + 1.8, barW, 4.6, 1.2, 1.2, "F");
        let offset = 0;
        for (const [key, _label, color] of PROBLEM_TYPES) {
          const width = ((m.problemCounts?.[key] ?? 0) / maxProb) * barW;
          if (width > 0)
            doc.setFillColor(...color).rect(barX + offset, ry + 1.8, width, 4.6, "F");
          offset += width;
        }
        doc
          .setFont("helvetica", "normal")
          .setFontSize(8.5)
          .setTextColor(...INK);
        doc.text(
          `${m.problemCount} occurrence${m.problemCount === 1 ? "" : "s"}`,
          barX + barW + 4,
          ry + 5.2,
        );
      },
    }) + 7;

  // 5 & 6. Selected Machine Deep Dive (Motor Load Insight + KVA Demand)
  const sm = analytics.selectedMachine;
  if (sm && sm.type !== "sortex") {
    ensureSpace(64);
    const boxH = 58;
    doc
      .setDrawColor(...LINE)
      .setLineWidth(0.3)
      .roundedRect(M, y, tw, boxH, 3, 3, "S");
    doc.setFillColor(...HEAD_BG).roundedRect(M + 0.15, y + 0.15, tw - 0.3, 10, 3, 3, "F");
    doc.rect(M + 0.15, y + 5, tw - 0.3, 5.2, "F");
    doc
      .setFont("helvetica", "bold")
      .setFontSize(10.5)
      .setTextColor(...GREEN);
    doc.text(`${sm.machineName} · Motor Load Insight & KVA Demand`, M + 5, y + 6.8);

    const bands = sm.loadBands ?? {};
    const bandTotal =
      (bands.idleSec || 0) +
      (bands.underloadSec || 0) +
      (bands.optimalSec || 0) +
      (bands.overloadSec || 0);
    doc
      .setFont("helvetica", "bold")
      .setFontSize(9)
      .setTextColor(...INK);
    doc.text(sm.insight?.headline || "Load Insight", M + 5, y + 16);
    doc
      .setFont("helvetica", "normal")
      .setFontSize(8)
      .setTextColor(...MUTED);
    doc.text(sm.insight?.detail || "", M + 5, y + 20.5);

    const bandBarW = tw - 10;
    doc.setFillColor(...TRACK).roundedRect(M + 5, y + 23, bandBarW, 5.5, 1.5, 1.5, "F");
    if (bandTotal > 0) {
      let cx = M + 5;
      for (const [val, col] of [
        [bands.idleSec || 0, AMBER],
        [bands.underloadSec || 0, BLUE],
        [bands.optimalSec || 0, GREEN],
        [bands.overloadSec || 0, RED],
      ]) {
        const w = (val / bandTotal) * bandBarW;
        if (w > 0) {
          doc.setFillColor(...col).rect(cx, y + 23, w, 5.5, "F");
          cx += w;
        }
      }
    }

    const kd = sm.kvaDemand ?? {};
    const series = kd.series ?? [];
    doc
      .setFont("helvetica", "bold")
      .setFontSize(8.5)
      .setTextColor(...INK);
    doc.text(
      `Peak 15m kVA Demand: ${kd.peakDemandKva != null ? `${fmt(kd.peakDemandKva)} kVA` : "N/A"}` +
        `   |   Avg kVA: ${fmt(kd.avgKva ?? 0)}   |   Avg kW: ${fmt(kd.avgKw ?? 0)}`,
      M + 5,
      y + 34,
    );

    if (series.length) {
      const gx = M + 5;
      const gy = y + 37;
      const gw = tw - 10;
      const gh = 16;
      const maxKva = Math.max(
        kd.peakDemandKva || 0,
        ...series.map((s) => s.peakKva || 0),
        1,
      );
      const step = gw / series.length;
      const cw = Math.max(1.5, Math.min(6, step * 0.6));
      series.forEach((pt, idx) => {
        const px = gx + idx * step + (step - cw) / 2;
        const pkH = (pt.peakKva / maxKva) * gh;
        const avH = (pt.avgKva / maxKva) * gh;
        if (pkH > 0) doc.setFillColor(...TEAL_SOFT).rect(px, gy + gh - pkH, cw, pkH, "F");
        if (avH > 0) doc.setFillColor(...TEAL).rect(px, gy + gh - avH, cw, avH, "F");
      });
      if (kd.peakDemandKva > 0) {
        const dy = gy + gh - (kd.peakDemandKva / maxKva) * gh;
        doc
          .setDrawColor(...RED)
          .setLineWidth(0.4)
          .line(gx, dy, gx + gw, dy);
      }
    }
    y += boxH + 6;
  }
  return y;
}

export async function downloadReportPdf({
  machines,
  analytics = null,
  now,
  filename,
  period = "today",
  plant = "",
}) {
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
    const millName = (plant || analytics?.plant || "Rice mill").toUpperCase();
    // A long mill name gets a smaller title so it always fits the page.
    for (let size = 26; size > 12 && doc.getTextWidth(millName) > W - 2 * M; size -= 1)
      doc.setFontSize(size);
    doc.text(millName, W / 2, y, { align: "center" });
    y += 9;
    doc
      .setFont("helvetica", "bold")
      .setFontSize(13)
      .setTextColor(...INK);
    doc.text(title, W / 2, y, {
      align: "center",
    });
    y += 12;
    return y;
  };
  header();

  machines.forEach((m) => {
    const rows = rowsFor(m, period, analytics);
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

  if (analytics) {
    y = drawAnalyticsSection(doc, analytics, { M, tw, header, startY: y });
  }

  doc.save(filename);
}
