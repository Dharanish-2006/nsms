import { useState } from "react";
import { fmt, fmtRuntime } from "../lib/format";
import { IDLE_MAX_PCT, OPTIMAL_MIN_PCT, OVERLOAD_PCT } from "../lib/motor";
import { timelineColor } from "../lib/timelineColors";

const COLOR = {
  green: "#176b3a",
  greenSoft: "#84cc9b",
  amber: "#d97706",
  blue: "#2563eb",
  purple: "#7c3aed",
  orange: "#ea580c",
  amberSoft: "#fde68a",
  red: "#b93b36",
  redSoft: "#fecaca",
  slate: "#64748b",
  slateSoft: "#cbd5e1",
  teal: "#0f766e",
  tealSoft: "#99f6e4",
  ink: "#1d2b22",
  muted: "#647168",
  line: "#e2e9e2",
};

const BAND_META = [
  { key: "idleSec", label: `Idle (≤${IDLE_MAX_PCT}%)`, color: COLOR.amber },
  {
    key: "underloadSec",
    label: `Underload (${IDLE_MAX_PCT}–${OPTIMAL_MIN_PCT}%)`,
    color: "#3b82f6",
  },
  {
    key: "optimalSec",
    label: `Optimal (${OPTIMAL_MIN_PCT}–${OVERLOAD_PCT}%)`,
    color: COLOR.green,
  },
  { key: "overloadSec", label: `Overload (>${OVERLOAD_PCT}%)`, color: COLOR.red },
];

const SHARE_PALETTE = [
  "#176b3a",
  "#0f766e",
  "#2563eb",
  "#d97706",
  "#7c3aed",
  "#b93b36",
  "#475569",
];

const fmtHrs = (sec) => {
  const hrs = (sec || 0) / 3600;
  return hrs >= 10 ? `${hrs.toFixed(1)} h` : `${hrs.toFixed(2)} h`;
};

const shortName = (name, max = 16) =>
  name && name.length > max ? `${name.slice(0, max - 1)}…` : name || "";

function ChartEmpty({ title, message }) {
  return (
    <div className="chart-empty" role="status" aria-label={title}>
      <p>{message}</p>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 1. Suspected Idle Runtime (Plant-wide Horizontal Stacked Bar Chart)        */
/* -------------------------------------------------------------------------- */
export function IdleRuntimeChart({ machines = [], totals }) {
  const motors = machines
    .filter((m) => m.type !== "sortex")
    .slice()
    .sort((a, b) => b.idleSec - a.idleSec || b.runSec - a.runSec);

  if (!motors.length) {
    return (
      <ChartEmpty
        title="Suspected Idle Runtime"
        message="No motors available in this plant."
      />
    );
  }

  const maxRun = Math.max(...motors.map((m) => m.runSec), 1);
  const W = 520;
  const labelW = 122;
  const rightW = 128;
  const barW = W - labelW - rightW;
  const rowH = 34;
  const H = 20 + motors.length * rowH + 14;

  return (
    <div className="chart-body">
      <div className="chart-kpis">
        <span className="chart-kpi warn">
          Idle total: <strong>{fmtRuntime(totals?.totalIdleSec ?? 0)}</strong>
        </span>
        <span className="chart-kpi">
          Est. wasted energy: <strong>{fmt(totals?.totalIdleKwh ?? 0)} kWh</strong>
        </span>
      </div>
      <svg
        className="report-svg"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Suspected idle runtime versus loaded runtime per motor"
      >
        {motors.map((m, idx) => {
          const y = 14 + idx * rowH;
          const totalPx = (m.runSec / maxRun) * barW;
          const loadedPx = m.runSec > 0 ? (m.loadedSec / m.runSec) * totalPx : 0;
          const idlePx = Math.max(0, totalPx - loadedPx);
          return (
            <g key={m.machineId}>
              <text
                x={labelW - 8}
                y={y + 14}
                textAnchor="end"
                fontSize="11"
                fontWeight="650"
                fill={COLOR.ink}
              >
                {shortName(m.machineName)}
              </text>
              <rect x={labelW} y={y + 3} width={barW} height={15} rx={4} fill="#f1f5f1" />
              {loadedPx > 0 && (
                <rect
                  x={labelW}
                  y={y + 3}
                  width={loadedPx}
                  height={15}
                  rx={idlePx > 0 ? 0 : 4}
                  fill={COLOR.green}
                >
                  <title>{`${m.machineName}: Loaded ${fmtRuntime(m.loadedSec)}`}</title>
                </rect>
              )}
              {idlePx > 0 && (
                <rect
                  x={labelW + loadedPx}
                  y={y + 3}
                  width={idlePx}
                  height={15}
                  rx={4}
                  fill={COLOR.amber}
                >
                  <title>{`${m.machineName}: Suspected idle ${fmtRuntime(m.idleSec)} (${m.idlePct}%, ${fmt(m.idleKwh)} kWh)`}</title>
                </rect>
              )}
              <text
                x={labelW + barW + 8}
                y={y + 14}
                fontSize="10.5"
                fontWeight="650"
                fill={m.idlePct >= 25 ? COLOR.amber : COLOR.muted}
              >
                {m.runSec > 0
                  ? `${fmtHrs(m.idleSec)} (${m.idlePct.toFixed(0)}%)`
                  : "No run"}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="chart-legend">
        <span>
          <i style={{ background: COLOR.green }} /> Loaded (above 10% load)
        </span>
        <span>
          <i style={{ background: COLOR.amber }} /> Suspected idle (up to 10% load)
        </span>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 2. Repeated Problems (Alert Occurrences: Bars + Timeline)                  */
/* -------------------------------------------------------------------------- */
const PROBLEM_TYPES = [
  { key: "powerFactor", label: "Low PF", color: COLOR.amber },
  { key: "overVoltage", label: "Over voltage", color: COLOR.red },
  { key: "underVoltage", label: "Under voltage", color: COLOR.blue },
  { key: "overCurrent", label: "Overcurrent", color: COLOR.purple },
  { key: "motorOverload", label: "Motor overload", color: COLOR.orange },
  { key: "noPaddyRunning", label: "No paddy", color: COLOR.green },
];

export function RepeatedProblemsChart({ machines = [], timeline = [], totals }) {
  const motors = machines
    .filter((m) => m.type !== "sortex")
    .slice()
    .sort((a, b) => b.problemCount - a.problemCount);

  if (!motors.length) {
    return (
      <ChartEmpty
        title="Repeated Problems"
        message="No motors are available for alert history."
      />
    );
  }

  const totalProblems = totals?.totalProblems ?? 0;
  const maxCount = Math.max(...motors.map((m) => m.problemCount), 1);
  const W = 520;
  const labelW = 122;
  const rightW = 90;
  const barW = W - labelW - rightW;
  const rowH = 30;
  const barsH = 12 + motors.length * rowH;

  const tlMax = Math.max(
    ...timeline.map((t) =>
      Object.values(t.problemCounts ?? {}).reduce((a, b) => a + b, 0),
    ),
    1,
  );
  const tlH = 74;
  const tlPad = 24;
  const tlW = W - tlPad * 2;

  return (
    <div className="chart-body">
      <div className="chart-kpis">
        <span className={`chart-kpi ${totalProblems > 0 ? "bad" : "ok"}`}>
          Alert occurrences: <strong>{totalProblems}</strong>
        </span>
        <span className="chart-kpi">
          Affected motors:{" "}
          <strong>{motors.filter((m) => m.problemCount > 0).length}</strong> /{" "}
          {motors.length}
        </span>
      </div>
      <svg
        className="report-svg"
        viewBox={`0 0 ${W} ${barsH}`}
        role="img"
        aria-label="Alert occurrence count per motor"
      >
        {motors.map((m, idx) => {
          const y = 8 + idx * rowH;
          return (
            <g key={m.machineId}>
              <text
                x={labelW - 8}
                y={y + 13}
                textAnchor="end"
                fontSize="11"
                fontWeight="650"
                fill={COLOR.ink}
              >
                {shortName(m.machineName)}
              </text>
              <rect x={labelW} y={y + 2} width={barW} height={14} rx={4} fill="#f1f5f1" />
              {PROBLEM_TYPES.map(({ key, label, color }, typeIndex) => {
                const count = m.problemCounts?.[key] ?? 0;
                const width = (count / maxCount) * barW;
                const before = PROBLEM_TYPES.slice(0, typeIndex).reduce(
                  (sum, type) =>
                    sum + ((m.problemCounts?.[type.key] ?? 0) / maxCount) * barW,
                  0,
                );
                const x = labelW + before;
                return width > 0 ? (
                  <rect key={key} x={x} y={y + 2} width={width} height={14} fill={color}>
                    <title>{`${m.machineName}: ${count} ${label} occurrence${count === 1 ? "" : "s"}`}</title>
                  </rect>
                ) : null;
              })}
              <text
                x={labelW + barW + 8}
                y={y + 13}
                fontSize="10.5"
                fontWeight="700"
                fill={m.problemCount > 0 ? COLOR.ink : COLOR.muted}
              >
                {m.problemCount} {m.problemCount === 1 ? "issue" : "issues"}
              </text>
            </g>
          );
        })}
      </svg>

      {timeline.length > 0 && (
        <div className="subchart-wrap">
          <div className="subchart-title">Breach frequency over period</div>
          <svg
            className="report-svg"
            viewBox={`0 0 ${W} ${tlH}`}
            role="img"
            aria-label="Alert occurrence timeline"
          >
            <line
              x1={tlPad}
              x2={W - tlPad}
              y1={tlH - 18}
              y2={tlH - 18}
              stroke={COLOR.line}
            />
            {timeline.map((pt, i) => {
              const slotW = tlW / Math.max(timeline.length, 1);
              const bw = Math.max(4, Math.min(18, slotW * 0.65));
              const x = tlPad + i * slotW + (slotW - bw) / 2;
              const chartH = tlH - 26;
              const base = tlH - 18;
              return (
                <g key={pt.t ?? i}>
                  {PROBLEM_TYPES.map(({ key, label, color }, typeIndex) => {
                    const count = pt.problemCounts?.[key] ?? 0;
                    const height = (count / tlMax) * chartH;
                    const before = PROBLEM_TYPES.slice(0, typeIndex).reduce(
                      (sum, type) =>
                        sum + ((pt.problemCounts?.[type.key] ?? 0) / tlMax) * chartH,
                      0,
                    );
                    const y = base - before - height;
                    return height > 0 ? (
                      <rect key={key} x={x} y={y} width={bw} height={height} fill={color}>
                        <title>{`${pt.label}: ${count} ${label} occurrence${count === 1 ? "" : "s"}`}</title>
                      </rect>
                    ) : null;
                  })}
                  {(i === 0 ||
                    i === timeline.length - 1 ||
                    i === Math.floor(timeline.length / 2)) && (
                    <text
                      x={x + bw / 2}
                      y={tlH - 4}
                      fontSize="9"
                      fill={COLOR.muted}
                      textAnchor="middle"
                    >
                      {pt.label}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
        </div>
      )}

      <div className="chart-legend">
        {PROBLEM_TYPES.map(({ key, label, color }) => (
          <span key={key}>
            <i style={{ background: color }} /> {label}
          </span>
        ))}
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 3. Motor Load Overview (Plant-wide Avg & Peak Load % with Optimal Band)    */
/* -------------------------------------------------------------------------- */
export function MotorLoadOverviewChart({ machines = [] }) {
  const motors = machines.filter((m) => m.type !== "sortex");
  if (!motors.length) {
    return (
      <ChartEmpty
        title="Motor Load Overview"
        message="No motors available in this plant."
      />
    );
  }

  const maxPct = Math.max(100, ...motors.map((m) => m.peakLoadPct || 0));
  const scaleMax = Math.ceil(maxPct / 10) * 10;
  const W = 520;
  const labelW = 122;
  const rightW = 112;
  const barW = W - labelW - rightW;
  const rowH = 34;
  const topPad = 18;
  const H = topPad + motors.length * rowH + 22;
  const px = (pct) => labelW + (Math.min(pct, scaleMax) / scaleMax) * barW;

  const loadColor = (pct) =>
    pct > OVERLOAD_PCT ? COLOR.red : pct >= OPTIMAL_MIN_PCT ? COLOR.green : COLOR.amber;

  return (
    <div className="chart-body">
      <svg
        className="report-svg"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Average and peak motor load percentage across all motors"
      >
        {/* Zone bands */}
        <rect
          x={px(0)}
          y={topPad - 4}
          width={px(IDLE_MAX_PCT) - px(0)}
          height={motors.length * rowH}
          fill="#fef3c7"
          opacity="0.55"
        />
        <rect
          x={px(IDLE_MAX_PCT)}
          y={topPad - 4}
          width={px(OPTIMAL_MIN_PCT) - px(IDLE_MAX_PCT)}
          height={motors.length * rowH}
          fill="#f1f5f9"
          opacity="0.7"
        />
        <rect
          x={px(OPTIMAL_MIN_PCT)}
          y={topPad - 4}
          width={px(OVERLOAD_PCT) - px(OPTIMAL_MIN_PCT)}
          height={motors.length * rowH}
          fill="#dcfce7"
          opacity="0.7"
        />
        <rect
          x={px(OVERLOAD_PCT)}
          y={topPad - 4}
          width={px(scaleMax) - px(OVERLOAD_PCT)}
          height={motors.length * rowH}
          fill="#fee2e2"
          opacity="0.65"
        />

        {[0, IDLE_MAX_PCT, OPTIMAL_MIN_PCT, OVERLOAD_PCT].map(
          (tick) =>
            tick <= scaleMax && (
              <g key={tick}>
                <line
                  x1={px(tick)}
                  x2={px(tick)}
                  y1={topPad - 4}
                  y2={topPad - 4 + motors.length * rowH}
                  stroke="#cbd5e1"
                  strokeDasharray={
                    tick === OPTIMAL_MIN_PCT || tick === OVERLOAD_PCT ? "3 2" : undefined
                  }
                />
                <text
                  x={px(tick)}
                  y={H - 5}
                  fontSize="9.5"
                  fill={COLOR.muted}
                  textAnchor="middle"
                >
                  {tick}%
                </text>
              </g>
            ),
        )}

        {motors.map((m, idx) => {
          const y = topPad + idx * rowH;
          const hasRating = m.ratedKw > 0;
          const avgW = hasRating ? Math.max(0, px(m.avgLoadPct) - labelW) : 0;
          const peakX = hasRating && m.peakLoadPct > 0 ? px(m.peakLoadPct) : null;
          return (
            <g key={m.machineId}>
              <text
                x={labelW - 8}
                y={y + 14}
                textAnchor="end"
                fontSize="11"
                fontWeight="650"
                fill={COLOR.ink}
              >
                {shortName(m.machineName)}
              </text>
              {avgW > 0 && (
                <rect
                  x={labelW}
                  y={y + 4}
                  width={avgW}
                  height={13}
                  rx={3}
                  fill={loadColor(m.avgLoadPct)}
                >
                  <title>{`${m.machineName}: Avg ${m.avgLoadPct}% · Peak ${m.peakLoadPct}%`}</title>
                </rect>
              )}
              {peakX !== null && (
                <line
                  x1={peakX}
                  x2={peakX}
                  y1={y + 1}
                  y2={y + 20}
                  stroke={COLOR.ink}
                  strokeWidth="2.2"
                >
                  <title>{`Peak load: ${m.peakLoadPct}%`}</title>
                </line>
              )}
              <text
                x={labelW + barW + 8}
                y={y + 14}
                fontSize="10.5"
                fontWeight="650"
                fill={hasRating ? COLOR.ink : COLOR.muted}
              >
                {!hasRating
                  ? "Set HP"
                  : m.runSec > 0
                    ? `${m.avgLoadPct.toFixed(0)}% / ${m.peakLoadPct.toFixed(0)}%`
                    : "No run"}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="chart-legend">
        <span>
          <i style={{ background: COLOR.green }} /> Avg load % (bar)
        </span>
        <span>
          <i style={{ background: COLOR.ink, width: 3, height: 11 }} /> Peak load % (tick)
        </span>
        <span>
          <i style={{ background: "#dcfce7", border: "1px solid #86efac" }} /> Optimal{" "}
          {OPTIMAL_MIN_PCT}–{OVERLOAD_PCT}%
        </span>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 4. Motor Load Insight (Selected Machine: Donut + Bands + HP Gauge)         */
/* -------------------------------------------------------------------------- */
export function MotorLoadInsightChart({ machine }) {
  if (!machine) {
    return (
      <ChartEmpty
        title="Motor Load Insight"
        message="Select a machine to view its load insight."
      />
    );
  }
  if (machine.type === "sortex") {
    return (
      <ChartEmpty
        title="Motor Load Insight"
        message={`${machine.machineName} is a colour sorter (non-motor load). Select a motor to inspect load bands and HP efficiency.`}
      />
    );
  }

  const bands = machine.loadBands ?? {};
  const totalSec = BAND_META.reduce((s, b) => s + (bands[b.key] || 0), 0);
  const R = 42;
  const C = 2 * Math.PI * R;
  const segments = BAND_META.reduce((acc, b) => {
    const sec = bands[b.key] || 0;
    if (!sec || !totalSec) return acc;
    const dash = (sec / totalSec) * C;
    const prev = acc.length ? acc[acc.length - 1] : null;
    acc.push({ ...b, sec, dash, offset: prev ? prev.offset + prev.dash : 0 });
    return acc;
  }, []);

  const hpPct =
    machine.ratedHp > 0
      ? Math.min(115, (machine.avgOutputHp / machine.ratedHp) * 100)
      : 0;

  return (
    <div className="chart-body">
      {machine.insight && (
        <div className={`insight-callout ${machine.insight.tone || "idle"}`}>
          <strong>{machine.insight.headline}</strong>
          <span>{machine.insight.detail}</span>
        </div>
      )}

      {bands.available && totalSec > 0 ? (
        <div className="donut-layout">
          <svg
            className="donut-svg"
            viewBox="0 0 120 120"
            role="img"
            aria-label={`Load band distribution for ${machine.machineName}`}
          >
            <circle cx="60" cy="60" r={R} fill="none" stroke="#eef2ed" strokeWidth="16" />
            {segments.map((seg) => (
              <circle
                key={seg.key}
                cx="60"
                cy="60"
                r={R}
                fill="none"
                stroke={seg.color}
                strokeWidth="16"
                strokeDasharray={`${seg.dash} ${C - seg.dash}`}
                strokeDashoffset={-seg.offset}
                transform="rotate(-90 60 60)"
              >
                <title>{`${seg.label}: ${fmtRuntime(seg.sec)} (${((seg.sec / totalSec) * 100).toFixed(0)}%)`}</title>
              </circle>
            ))}
            <text
              x="60"
              y="57"
              textAnchor="middle"
              fontSize="16"
              fontWeight="800"
              fill={COLOR.ink}
            >
              {Math.round(machine.avgLoadPct || 0)}%
            </text>
            <text
              x="60"
              y="71"
              textAnchor="middle"
              fontSize="9"
              fontWeight="650"
              fill={COLOR.muted}
            >
              AVG LOAD
            </text>
          </svg>

          <div className="band-bars">
            {BAND_META.map((b) => {
              const sec = bands[b.key] || 0;
              const pct = totalSec > 0 ? (sec / totalSec) * 100 : 0;
              return (
                <div className="band-row" key={b.key}>
                  <div className="band-row-head">
                    <span>
                      <i style={{ background: b.color }} /> {b.label}
                    </span>
                    <strong>
                      {pct.toFixed(0)}% · {fmtHrs(sec)}
                    </strong>
                  </div>
                  <div className="band-track">
                    <span
                      style={{
                        width: `${Math.min(100, pct)}%`,
                        background: b.color,
                      }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <ChartEmpty
          title="Motor Load Insight"
          message="Load-band breakdown will appear once motor runtime readings are recorded with a configured HP."
        />
      )}

      {machine.ratedHp > 0 && (
        <div className="hp-capacity-box">
          <div className="band-row-head">
            <span>Mechanical Output vs. Rated Capacity</span>
            <strong>
              {fmt(machine.avgOutputHp, 1)} / {fmt(machine.ratedHp, 1)} HP
              {` · ${Math.round(hpPct)}%`}
            </strong>
          </div>
          <div className="band-track tall">
            <span
              style={{
                width: `${Math.min(100, hpPct)}%`,
                background:
                  hpPct > OVERLOAD_PCT
                    ? COLOR.red
                    : hpPct >= OPTIMAL_MIN_PCT
                      ? COLOR.green
                      : COLOR.amber,
              }}
            />
          </div>
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 5. High Energy Consuming Motors (Ranked Bar Chart + Share Strip)           */
/* -------------------------------------------------------------------------- */
export function HighEnergyMotorsChart({ machines = [], totals }) {
  const ranked = machines.slice().sort((a, b) => b.kwh - a.kwh);
  const totalKwh = totals?.totalKwh ?? ranked.reduce((s, m) => s + m.kwh, 0);

  if (!ranked.length) {
    return (
      <ChartEmpty
        title="High Energy Consuming Motors"
        message="No machines available in this plant."
      />
    );
  }

  const maxKwh = Math.max(...ranked.map((m) => m.kwh), 1);
  const W = 520;
  const labelW = 122;
  const rightW = 126;
  const barW = W - labelW - rightW;
  const rowH = 34;
  const H = 16 + ranked.length * rowH + 14;

  return (
    <div className="chart-body">
      <div className="chart-kpis">
        <span className="chart-kpi">
          Plant total: <strong>{fmt(totalKwh)} kWh</strong>
        </span>
        {ranked[0] && ranked[0].kwh > 0 && (
          <span className="chart-kpi">
            Top consumer: <strong>{ranked[0].machineName}</strong> (
            {ranked[0].energySharePct.toFixed(0)}%)
          </span>
        )}
      </div>

      {totalKwh > 0 && (
        <div
          className="share-strip"
          role="img"
          aria-label="Share of total plant energy by machine"
        >
          {ranked.map((m, idx) =>
            m.energySharePct > 0 ? (
              <span
                key={m.machineId}
                style={{
                  width: `${m.energySharePct}%`,
                  background: SHARE_PALETTE[idx % SHARE_PALETTE.length],
                }}
                title={`${m.machineName}: ${fmt(m.kwh)} kWh (${m.energySharePct}%)`}
              />
            ) : null,
          )}
        </div>
      )}

      <svg
        className="report-svg"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Ranked energy consumption by machine"
      >
        {ranked.map((m, idx) => {
          const y = 10 + idx * rowH;
          const w = (m.kwh / maxKwh) * barW;
          return (
            <g key={m.machineId}>
              <text
                x={labelW - 8}
                y={y + 14}
                textAnchor="end"
                fontSize="11"
                fontWeight="650"
                fill={COLOR.ink}
              >
                {`${idx + 1}. ${shortName(m.machineName, 14)}`}
              </text>
              <rect x={labelW} y={y + 3} width={barW} height={15} rx={4} fill="#f1f5f1" />
              {w > 0 && (
                <rect
                  x={labelW}
                  y={y + 3}
                  width={w}
                  height={15}
                  rx={4}
                  fill={COLOR.green}
                >
                  <title>
                    {`${m.machineName}: ${fmt(m.kwh)} kWh (${m.energySharePct}%)`}
                  </title>
                </rect>
              )}
              <text
                x={labelW + barW + 8}
                y={y + 14}
                fontSize="10.5"
                fontWeight="650"
                fill={COLOR.ink}
              >
                {fmt(m.kwh)} kWh ({m.energySharePct.toFixed(0)}%)
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 6. Motor KVA Demand (Selected Machine: Columns + Active kW Overlay + Peak) */
/* -------------------------------------------------------------------------- */
export function MotorKvaDemandChart({ machine }) {
  if (!machine) {
    return (
      <ChartEmpty
        title="Motor KVA Demand"
        message="Select a machine to view kVA demand."
      />
    );
  }
  if (machine.type === "sortex") {
    return (
      <ChartEmpty
        title="Motor KVA Demand"
        message={`${machine.machineName} is a colour sorter. Apparent kVA demand charts apply to motors only.`}
      />
    );
  }

  const kd = machine.kvaDemand ?? {};
  const series = kd.series ?? [];
  const peakDemand = kd.peakDemandKva ?? null;
  const W = 520;
  const H = 190;
  const padL = 38;
  const padR = 14;
  const padT = 18;
  const padB = 26;
  const chartW = W - padL - padR;
  const chartH = H - padT - padB;

  const maxVal = Math.max(
    peakDemand || 0,
    ...series.map((s) => Math.max(s.peakKva || 0, s.avgKva || 0, s.avgKw || 0)),
    1,
  );
  const yMax = maxVal * 1.15;
  const yPos = (v) => padT + chartH - (Math.max(0, v) / yMax) * chartH;

  const slotW = series.length ? chartW / series.length : chartW;
  const colW = Math.max(5, Math.min(22, slotW * 0.62));
  const kwPts = series
    .map(
      (s, i) =>
        `${(padL + i * slotW + slotW / 2).toFixed(1)},${yPos(s.avgKw).toFixed(1)}`,
    )
    .join(" ");

  const hasAnyValues =
    (peakDemand && peakDemand > 0) || series.some((s) => s.peakKva > 0 || s.avgKva > 0);

  return (
    <div className="chart-body">
      <div className="chart-kpis">
        <span className="chart-kpi ok">
          Peak 15m Demand:{" "}
          <strong>{peakDemand != null ? `${fmt(peakDemand)} kVA` : "N/A"}</strong>
          {kd.source ? ` (${kd.source === "METER" ? "Meter" : "15m calc"})` : ""}
        </span>
        <span className="chart-kpi">
          Avg kVA: <strong>{fmt(kd.avgKva ?? 0)}</strong>
        </span>
        <span className="chart-kpi">
          Avg kW: <strong>{fmt(kd.avgKw ?? 0)}</strong>
        </span>
      </div>

      {!hasAnyValues || !series.length ? (
        <ChartEmpty
          title="Motor KVA Demand"
          message="No kVA demand samples recorded for this motor in the selected period."
        />
      ) : (
        <svg
          className="report-svg"
          viewBox={`0 0 ${W} ${H}`}
          role="img"
          aria-label={`kVA demand and active kW profile for ${machine.machineName}`}
        >
          {[0, 0.5, 1].map((frac) => {
            const val = yMax * frac;
            const y = yPos(val);
            return (
              <g key={frac}>
                <line x1={padL} x2={W - padR} y1={y} y2={y} stroke={COLOR.line} />
                <text
                  x={padL - 6}
                  y={y + 3}
                  textAnchor="end"
                  fontSize="9.5"
                  fill={COLOR.muted}
                >
                  {val.toFixed(0)}
                </text>
              </g>
            );
          })}

          {series.map((s, i) => {
            const x = padL + i * slotW + (slotW - colW) / 2;
            const peakY = yPos(s.peakKva);
            const avgY = yPos(s.avgKva);
            const base = padT + chartH;
            return (
              <g key={s.t ?? i}>
                {s.peakKva > 0 && (
                  <rect
                    x={x}
                    y={peakY}
                    width={colW}
                    height={Math.max(1, base - peakY)}
                    rx={2.5}
                    fill={COLOR.tealSoft}
                  >
                    <title>{`${s.label} · Peak: ${fmt(s.peakKva)} kVA · Avg: ${fmt(s.avgKva)} kVA · Avg kW: ${fmt(s.avgKw)} kW`}</title>
                  </rect>
                )}
                {s.avgKva > 0 && (
                  <rect
                    x={x}
                    y={avgY}
                    width={colW}
                    height={Math.max(1, base - avgY)}
                    rx={2.5}
                    fill={COLOR.teal}
                    opacity="0.82"
                  >
                    <title>{`${s.label} · Avg: ${fmt(s.avgKva)} kVA · Peak: ${fmt(s.peakKva)} kVA · Avg kW: ${fmt(s.avgKw)} kW`}</title>
                  </rect>
                )}
                {(i === 0 ||
                  i === series.length - 1 ||
                  i === Math.floor(series.length / 2)) && (
                  <text
                    x={x + colW / 2}
                    y={H - 7}
                    fontSize="9.5"
                    fill={COLOR.muted}
                    textAnchor="middle"
                  >
                    {s.label}
                  </text>
                )}
              </g>
            );
          })}

          {series.length >= 2 && (
            <polyline points={kwPts} fill="none" stroke={COLOR.ink} strokeWidth="2" />
          )}

          {peakDemand != null && peakDemand > 0 && (
            <g>
              <line
                x1={padL}
                x2={W - padR}
                y1={yPos(peakDemand)}
                y2={yPos(peakDemand)}
                stroke={COLOR.red}
                strokeWidth="1.5"
                strokeDasharray="5 3"
              />
              <text
                x={W - padR}
                y={Math.max(11, yPos(peakDemand) - 4)}
                textAnchor="end"
                fontSize="9.5"
                fontWeight="700"
                fill={COLOR.red}
              >
                {`Peak demand: ${fmt(peakDemand)} kVA`}
              </text>
            </g>
          )}
        </svg>
      )}

      <div className="chart-legend">
        <span>
          <i style={{ background: COLOR.tealSoft }} /> Peak kVA
        </span>
        <span>
          <i style={{ background: COLOR.teal }} /> Avg kVA
        </span>
        <span>
          <i style={{ background: COLOR.ink, height: 2 }} /> Active kW
        </span>
        <span>
          <i style={{ background: COLOR.red, height: 2 }} /> 15-min Peak Demand
        </span>
      </div>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/* 7. Machine Run Timeline (all machines, one line each, one shared time axis)  */
/* -------------------------------------------------------------------------- */
export function MachineTimelineChart({ timeline }) {
  const [view, setView] = useState("graph");
  const machines = timeline?.machines ?? [];
  if (!machines.length) {
    return (
      <ChartEmpty
        title="Machine Run Timeline"
        message="No machines available in this plant."
      />
    );
  }
  const hours = timeline.hours;
  const W = 900;
  const H = 270;
  const L = 36;
  const R = 10;
  const T = 12;
  const B = 28;
  const pw = W - L - R;
  const ph = H - T - B;
  const x = (i) => L + (i / (hours.length - 1)) * pw;
  const y = (v) => T + ph - (v / 100) * ph;
  const any = machines.some((m) => m.runPct.some((v) => v > 0));

  const toggle = (
    <div className="view-toggle" role="group" aria-label="Timeline view">
      {[
        ["graph", "Graph"],
        ["table", "Table"],
      ].map(([id, label]) => (
        <button
          key={id}
          type="button"
          className={view === id ? "on" : ""}
          aria-pressed={view === id}
          onClick={() => setView(id)}
        >
          {label}
        </button>
      ))}
    </div>
  );

  if (view === "table") {
    // One simple row per machine, in the order the machines started.
    const MIN_PCT = 10;
    const rows = machines
      .map((m, idx) => {
        const on = m.runPct.map((v, i) => (v >= MIN_PCT ? i : -1)).filter((i) => i >= 0);
        const hrs = m.runPct.reduce((a, v) => a + v, 0) / 100;
        return {
          id: m.machineId,
          name: m.machineName,
          color: timelineColor(idx),
          first: on.length ? on[0] : null,
          last: on.length ? on[on.length - 1] : null,
          hrs,
        };
      })
      .sort((a, b) => (a.first ?? 99) - (b.first ?? 99));
    const clock = (i) => hours[i % hours.length];
    const endClock = (i) => hours[(i + 1) % hours.length];
    const avg = timeline.days > 1;
    return (
      <div className="chart-body">
        {toggle}
        <p className="chart-note">
          Machines in the order they start.
          {avg
            ? ` Times are the usual pattern over ${timeline.days} production days.`
            : ""}
        </p>
        <div className="timeline-table-wrap">
          <table className="timeline-table">
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Machine</th>
                <th scope="col">Starts</th>
                <th scope="col">Stops</th>
                <th scope="col">{avg ? "Runs per day" : "Ran for"}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r, n) => (
                <tr key={r.id}>
                  <td>{r.first === null ? "–" : n + 1}</td>
                  <td className="name">
                    <i style={{ background: r.color }} />
                    {r.name}
                  </td>
                  {r.first === null ? (
                    <td colSpan={3} className="none">
                      Did not run
                    </td>
                  ) : (
                    <>
                      <td>{clock(r.first)}</td>
                      <td>{endClock(r.last)}</td>
                      <td>{r.hrs.toFixed(1)} hrs</td>
                    </>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  return (
    <div className="chart-body">
      {toggle}
      {timeline.days > 1 && (
        <p className="chart-note">Average over {timeline.days} production days</p>
      )}
      <svg
        className="report-svg"
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label="Share of each hour every machine was running, across the production day"
      >
        {[0, 25, 50, 75, 100].map((v) => (
          <g key={v}>
            <line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke={COLOR.line} />
            <text
              x={L - 6}
              y={y(v) + 3}
              textAnchor="end"
              fontSize="11"
              fill={COLOR.muted}
            >
              {v}%
            </text>
          </g>
        ))}
        {hours.map((h, i) =>
          i % 3 === 0 ? (
            <text
              key={h}
              x={x(i)}
              y={H - 10}
              textAnchor="middle"
              fontSize="11"
              fill={COLOR.muted}
            >
              {h}
            </text>
          ) : null,
        )}
        {machines.map((m, idx) => (
          <polyline
            key={m.machineId}
            fill="none"
            stroke={timelineColor(idx)}
            strokeWidth="2.2"
            strokeLinejoin="round"
            strokeLinecap="round"
            points={m.runPct.map((v, i) => `${x(i)},${y(v)}`).join(" ")}
          >
            <title>{m.machineName}</title>
          </polyline>
        ))}
      </svg>
      {!any && <p className="chart-note">No machine has run in this period yet.</p>}
      <div className="chart-legend">
        {machines.map((m, idx) => (
          <span key={m.machineId}>
            <i style={{ background: timelineColor(idx) }} /> {m.machineName}
          </span>
        ))}
      </div>
    </div>
  );
}
