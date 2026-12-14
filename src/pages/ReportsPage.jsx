import { useState } from "react";
import { useData } from "../context/DataContext";
import { fmt, fmtRuntime, istDate, istDayKey } from "../lib/format";
import {
  hasEnergyMetrics,
  hasPowerQuality,
  periodOf,
  rangeValue,
  verdictOf,
} from "../lib/machine";
import { kwToHp, mechanicalOutput } from "../lib/motor";
import { downloadReportPdf } from "../lib/reportPdf";
import { hpText, machinePhoto } from "../redesign/photo";
import "../redesign/reports.css";
import "../redesign/extra.css";

const RANGES = [
  { id: "today", label: "Today" },
  { id: "yesterday", label: "Yesterday" },
  { id: "last7", label: "Last 7 days" },
  { id: "month", label: "This month" },
];

// "2 hrs 45 mins" -> value "2 hrs 45", unit "mins" (the design sets the unit smaller)
const splitRuntime = (sec) => {
  const t = fmtRuntime(sec);
  const i = t.lastIndexOf(" ");
  return [t.slice(0, i), t.slice(i + 1)];
};

const DAY = 86400000;
const fmtDay = (ms, withYear) =>
  new Date(ms).toLocaleDateString("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    ...(withYear ? { year: "numeric" } : {}),
  });
// Production days run 06:00 to 06:00, so the calendar date of a day is read from "now - 6 h".
function rangeSubline(range, now) {
  const day = now - 6 * 3600000;
  if (range === "today") return istDate(now);
  if (range === "yesterday") return fmtDay(day - DAY, true);
  if (range === "last7") return `${fmtDay(day - 6 * DAY)} – ${fmtDay(day, true)}`;
  return new Date(now).toLocaleDateString("en-GB", {
    timeZone: "Asia/Kolkata",
    month: "short",
    year: "numeric",
  });
}

function Metric({ icon, label, value, unit, note }) {
  return (
    <div className="paired-metric">
      <div className="metric-head">
        <span className="metric-icon">{icon}</span>
        {label}
      </div>
      <div className="metric-value">
        {value}
        {unit && <span className="metric-unit"> {unit}</span>}
      </div>
      {note && <span className={`verdict-chip ${note.tone}`}>{note.label}</span>}
    </div>
  );
}

export default function ReportsPage() {
  const { machines, plant, plants, setPlant, lastUpdate } = useData();
  const [range, setRange] = useState("today");
  const [picked, setPicked] = useState(null);
  const m = machines.find((x) => x.id === picked) ?? machines[0];
  const p = m ? periodOf(m, range) : null;
  const rangeLabel = RANGES.find((r) => r.id === range).label;
  const motor = m ? hasEnergyMetrics(m) : false;
  const hp = m?.ratedKw ? kwToHp(m.ratedKw) : 0;
  const hours = p ? p.runSec / 3600 : 0;
  const load =
    motor && hp && hours > 0 ? mechanicalOutput(p.energyKwh / hours, hp) : null;
  const [rt, rtUnit] = splitRuntime(p?.runSec ?? m?.todaySec ?? 0);
  const stdRange = p ? rangeValue(p) : null;
  const verdict = p ? verdictOf(p.standard) : null;
  const subline = rangeSubline(range, lastUpdate);
  const pf = range === "yesterday" || range === "last7" ? p?.avgPf : m?.avgPfRun;
  const download = () =>
    downloadReportPdf({
      machines,
      now: lastUpdate,
      period: range,
      filename: `${range}-report-${istDayKey(lastUpdate)}.pdf`,
    });

  return (
    <main className="app" id="main">
      <section className="page-head">
        <div>
          <h1>Reports</h1>
          <div className="reports-mill">{plant}</div>
        </div>
        <select
          className="x-plant-select"
          aria-label="Plant"
          value={plant}
          onChange={(e) => setPlant(e.target.value)}
        >
          {plants.map((n) => (
            <option key={n} value={n}>
              {n}
            </option>
          ))}
        </select>
      </section>

      <section className="report-toolbar" aria-label="Report options">
        <div className="toolbar-left">
          <div className="ranges" aria-label="Summary period">
            {RANGES.map((r) => (
              <button
                key={r.id}
                className={r.id === range ? "range x-selected" : "range"}
                type="button"
                aria-pressed={r.id === range}
                onClick={() => setRange(r.id)}
              >
                {r.label}
              </button>
            ))}
          </div>
        </div>
      </section>

      <div className="machine-selection-panel" aria-label="Choose a machine">
        <div className="machine-strip-wrap">
          <div className="x-machines" role="group" aria-label="Choose a machine">
            {machines.map((x) => (
              <div
                key={x.id}
                className={x.id === m?.id ? "machine x-active" : "machine"}
                role="button"
                tabIndex={0}
                aria-pressed={x.id === m?.id}
                onClick={() => setPicked(x.id)}
                onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && setPicked(x.id)}
              >
                <img
                  className="machine-photo"
                  src={machinePhoto(x)}
                  alt=""
                  loading="lazy"
                />
                <span>
                  <span className="x-machine-name">{x.name}</span>
                  {hasEnergyMetrics(x) && x.ratedKw > 0 && (
                    <span className="motor-hp">{hpText(kwToHp(x.ratedKw))}</span>
                  )}
                </span>
              </div>
            ))}
          </div>
          <span className="machine-scroll-cue" aria-hidden="true">
            Swipe →
          </span>
        </div>
      </div>

      {m && (
        <>
          <div className="section-title">
            <div>
              <h2>
                {rangeLabel} · {m.name}
              </h2>
              <p>Quick view of machine performance</p>
            </div>
            <span className="subline">{subline}</span>
          </div>
          <section className="report-grid" aria-label="Machine report summary">
            <article className="x-metric">
              <div className="metric-head">
                <span className="metric-icon">◷</span>Total runtime
              </div>
              <div className="metric-value">
                {rt} <span className="metric-unit">{rtUnit}</span>
              </div>
            </article>
            {motor && (
              <>
                <article
                  className="x-metric metric-pair"
                  aria-label="Total energy used and industrial standard"
                >
                  <Metric
                    icon="ϟ"
                    label="Total energy used"
                    value={p ? fmt(p.energyKwh) : "N/A"}
                    unit={p ? "kWh" : ""}
                  />
                  <Metric
                    icon="⚙"
                    label="Industrial standard"
                    value={stdRange ? stdRange.replace(" – ", "–") : "N/A"}
                    unit={stdRange ? "kWh" : ""}
                    note={verdict}
                  />
                </article>
                <article className="x-metric">
                  <div className="metric-head">
                    <span className="metric-icon">%</span>Average motor load
                  </div>
                  <div className="metric-value">
                    {load ? Math.round(load.loadPct) : "N/A"}{" "}
                    {load ? <span className="metric-unit">%</span> : null}
                  </div>
                </article>
                {hasPowerQuality(m) && (
                  <article className="x-metric">
                    <div className="metric-head">
                      <span className="metric-icon">↗</span>Average power factor
                    </div>
                    <div className="metric-value">
                      {pf ? fmt(pf) : "N/A"}{" "}
                      {pf ? <span className="metric-unit">PF</span> : null}
                    </div>
                  </article>
                )}
                <article className="x-metric">
                  <div className="metric-head">
                    <span className="metric-icon">▤</span>Average maximum kVA demand
                  </div>
                  <div className="metric-value">
                    {m.maxDemandKva != null ? fmt(m.maxDemandKva) : "N/A"}{" "}
                    {m.maxDemandKva != null ? (
                      <span className="metric-unit">kVA</span>
                    ) : null}
                  </div>
                </article>
              </>
            )}
          </section>
        </>
      )}
      <div className="download-end">
        <button className="x-download" id="download" type="button" onClick={download}>
          <span aria-hidden="true">↓</span> Download report
        </button>
      </div>
    </main>
  );
}
