import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import {
  HighEnergyMotorsChart,
  IdleRuntimeChart,
  MotorKvaDemandChart,
  MotorLoadInsightChart,
  MotorLoadOverviewChart,
  RepeatedProblemsChart,
} from "../components/ReportCharts";
import MachineTimeline from "../components/MachineTimeline";
import ProductionForecast from "../components/ProductionForecast";
import { useAuth } from "../context/AuthContext";
import { useData } from "../context/DataContext";
import { isViewer } from "../lib/roles";
import { fmt, fmtRuntime, istDate, istDayKey } from "../lib/format";
import { hasEnergyMetrics, hasPowerQuality, periodOf } from "../lib/machine";
import { OPTIMAL_MIN_PCT, OVERLOAD_PCT, kwToHp, mechanicalOutput } from "../lib/motor";
import { downloadReportPdf } from "../lib/reportPdf";
import { periodSummary } from "../lib/summary";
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

function overallCards(sum, rangeLabel) {
  const per = rangeLabel.toLowerCase();
  return [
    { label: "Total units", value: `${fmt(sum.kwh)} kWh`, note: `Used, ${per}` },
    {
      label: "Avg power factor",
      value: sum.avgPf == null ? "N/A" : fmt(sum.avgPf),
      note: "While running",
    },
    {
      label: "Avg run time",
      value: fmtRuntime(sum.avgRunSec),
      note: `Per machine, ${per}`,
    },
    {
      label: "Avg kVA",
      value: sum.avgKva == null ? "N/A" : `${fmt(sum.avgKva)} kVA`,
      note: "While running",
    },
    {
      label: "Idle time",
      value: sum.avgIdleSec == null ? "N/A" : fmtRuntime(sum.avgIdleSec),
      note:
        sum.avgIdleSec == null
          ? "Set motor HP in Settings"
          : "Up to 10% load, per machine",
    },
  ];
}

export default function ReportsPage() {
  const { machines, plant, plants, setPlant, lastUpdate } = useData();
  const viewer = isViewer(useAuth().user);
  const [range, setRange] = useState("today");
  const [picked, setPicked] = useState(null);
  const [timelineData, setTimelineData] = useState(null);
  const m = machines.find((x) => x.id === picked) ?? machines[0];
  const [analyticsState, setAnalyticsState] = useState({
    key: "",
    data: null,
    error: "",
  });
  const analyticsKey = `${plant}:${range}:${m?.id ?? ""}`;
  useEffect(() => {
    if (!plant) return undefined;
    const controller = new AbortController();
    api.reports
      .analytics(plant, range, m?.id, { signal: controller.signal })
      .then((data) => {
        setAnalyticsState({
          key: analyticsKey,
          data,
          error: "",
        });
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        setAnalyticsState((prev) => ({
          ...prev,
          error: err.message || "Could not load report charts.",
        }));
      });
    return () => controller.abort();
  }, [plant, range, m?.id, analyticsKey]);
  const analytics =
    analyticsState.key === analyticsKey || analyticsState.data?.range === range
      ? analyticsState.data
      : null;

  const p = m ? periodOf(m, range) : null;
  const rangeLabel = RANGES.find((r) => r.id === range).label;
  const motor = m ? hasEnergyMetrics(m) : false;
  const hp = m?.ratedKw ? kwToHp(m.ratedKw) : 0;
  const hours = p ? p.runSec / 3600 : 0;
  const load =
    motor && hp && hours > 0 ? mechanicalOutput(p.energyKwh / hours, hp) : null;
  const [rt, rtUnit] = splitRuntime(p?.runSec ?? m?.todaySec ?? 0);
  const subline = rangeSubline(range, lastUpdate);
  // Power factor and peak kVA are for the chosen period: the report data has them per period.
  // Until it loads, only today's figures can be shown from the live machine data.
  const row = analytics?.machines?.find((x) => x.machineId === m?.id);
  const livePf = range === "yesterday" || range === "last7" ? p?.avgPf : m?.avgPfRun;
  const pf = row ? row.avgPf : range === "today" ? livePf : null;
  const summaryKva = row ? row.peakDemandKva : range === "today" ? m?.maxDemandKva : null;
  const noHp = motor && !hp;
  const setHp = { tone: "idle", label: "Set motor HP in Settings" };
  const download = () =>
    downloadReportPdf({
      machines,
      analytics,
      timeline: timelineData,
      plant,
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
        {viewer ? (
          <Link
            className="x-plant-select x-back-mills"
            to="/mills"
            onClick={() => setPlant("")}
          >
            ← All mills
          </Link>
        ) : (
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
        )}
      </section>

      {analytics && (
        <>
          <div className="section-title">
            <div>
              <h2>All machines</h2>
              <p>
                Overall performance · {rangeLabel} · {plant}
              </p>
            </div>
            <span className="subline">{subline}</span>
          </div>

          <section
            className="overall-cards"
            aria-label={`Overall performance, ${rangeLabel}`}
          >
            {overallCards(periodSummary(analytics.machines), rangeLabel).map((c) => (
              <article className="overall-card" key={c.label}>
                <span>{c.label}</span>
                <strong>{c.value}</strong>
                <small>{c.note}</small>
              </article>
            ))}
          </section>
        </>
      )}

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
            <article className="x-metric">
              <div className="metric-head">
                <span className="metric-icon">⏻</span>Switched ON / OFF
              </div>
              <div className="metric-value">
                {row ? (
                  <>
                    {row.switchOns ?? 0} <span className="metric-unit">ON</span>
                    {" · "}
                    {row.switchOffs ?? 0} <span className="metric-unit">OFF</span>
                  </>
                ) : (
                  "N/A"
                )}
              </div>
            </article>
            {motor && (
              <>
                <article className="x-metric">
                  <div className="metric-head">
                    <span className="metric-icon">ϟ</span>Total energy used
                  </div>
                  <div className="metric-value">
                    {p ? fmt(p.energyKwh) : "N/A"}
                    {p && <span className="metric-unit"> kWh</span>}
                  </div>
                </article>
                <article className="x-metric">
                  <div className="metric-head">
                    <span className="metric-icon">%</span>Average motor load
                  </div>
                  <div className="metric-value">
                    {load ? Math.round(load.loadPct) : "N/A"}{" "}
                    {load ? <span className="metric-unit">%</span> : null}
                  </div>
                  {noHp && (
                    <span className={`verdict-chip ${setHp.tone}`}>{setHp.label}</span>
                  )}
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
                    <span className="metric-icon">▤</span>Peak kVA demand
                  </div>
                  <div className="metric-value">
                    {summaryKva != null ? fmt(summaryKva) : "N/A"}{" "}
                    {summaryKva != null ? <span className="metric-unit">kVA</span> : null}
                  </div>
                </article>
              </>
            )}
          </section>
        </>
      )}

      {!analytics && !analyticsState.error && (
        <div className="analytics-status" role="status">
          Loading charts…
        </div>
      )}

      {analyticsState.error && !analytics && (
        <div className="analytics-status error" role="alert">
          {analyticsState.error}
        </div>
      )}

      {analytics && (
        <>
          <div className="section-title">
            <div>
              <h2>{rangeLabel} · Plant pictorial insights</h2>
              <p>
                Energy ranking, load balance, idle runtime, and power factor issues across{" "}
                {plant}
              </p>
            </div>
            <span className="subline">{subline}</span>
          </div>

          <section className="analytics-grid" aria-label="Plant-wide pictorial reports">
            <article className="chart-card chart-card-wide">
              <div className="chart-head">
                <div>
                  <h3>Machine Run Timeline</h3>
                  <p>
                    When each machine ran across the 24 hour production day (06:00 to
                    06:00). Tap or hover a block for start, stop and duration.
                  </p>
                </div>
              </div>
              <MachineTimeline
                plant={plant}
                range={range}
                machines={machines}
                onData={setTimelineData}
              />
            </article>

            <article className="chart-card">
              <div className="chart-head">
                <div>
                  <h3>High Energy Consuming Motors</h3>
                  <p>Ranked electricity consumption by machine</p>
                </div>
              </div>
              <HighEnergyMotorsChart
                machines={analytics.machines}
                totals={analytics.totals}
              />
            </article>

            <article className="chart-card">
              <div className="chart-head">
                <div>
                  <h3>Motor Load Overview</h3>
                  <p>
                    Average &amp; peak motor load % against the {OPTIMAL_MIN_PCT}–
                    {OVERLOAD_PCT}% optimal band
                  </p>
                </div>
              </div>
              <MotorLoadOverviewChart machines={analytics.machines} />
            </article>

            <article className="chart-card">
              <div className="chart-head">
                <div>
                  <h3>Suspected Idle Runtime</h3>
                  <p>
                    Motor ON hours running at or below 10% load vs. productive loaded
                    hours
                  </p>
                </div>
              </div>
              <IdleRuntimeChart machines={analytics.machines} totals={analytics.totals} />
            </article>

            <article className="chart-card">
              <div className="chart-head">
                <div>
                  <h3>Repeated Problems</h3>
                  <p>Alerts raised per motor, by type, and when they happened</p>
                </div>
              </div>
              <RepeatedProblemsChart
                machines={analytics.machines}
                timeline={analytics.problemTimeline}
                totals={analytics.totals}
              />
            </article>
          </section>

          {analytics.selectedMachine && (
            <>
              <div className="section-title">
                <div>
                  <h2>
                    {rangeLabel} · {analytics.selectedMachine.machineName} deep dive
                  </h2>
                  <p>
                    Load-band time breakdown, efficiency sizing, and apparent kVA demand
                    profile
                  </p>
                </div>
                <span className="subline">{subline}</span>
              </div>

              <section
                className="analytics-grid"
                aria-label="Selected machine pictorial insights"
              >
                <article className="chart-card">
                  <div className="chart-head">
                    <div>
                      <h3>Motor Load Insight</h3>
                      <p>
                        Time spent across idle, underload, optimal, and overload bands
                      </p>
                    </div>
                  </div>
                  <MotorLoadInsightChart machine={analytics.selectedMachine} />
                </article>

                <article className="chart-card">
                  <div className="chart-head">
                    <div>
                      <h3>Motor KVA Demand</h3>
                      <p>
                        Apparent power (kVA) vs. active power (kW) and 15-min peak demand
                      </p>
                    </div>
                  </div>
                  <MotorKvaDemandChart machine={analytics.selectedMachine} />
                </article>
              </section>
            </>
          )}
        </>
      )}

      <ProductionForecast plant={plant} />

      <div className="download-end">
        <button className="x-download" id="download" type="button" onClick={download}>
          <span aria-hidden="true">↓</span> Download report
        </button>
      </div>
    </main>
  );
}
