import { images, machineImage } from "../assets";
import { useEffect, useState } from "react";
import { api } from "../api";
import { Navigate, useNavigate, useParams } from "react-router-dom";
import { AutoReportPanel } from "../components/AutoReportPanel";
import { StatusBadge } from "../components/Icon";
import { useData } from "../context/DataContext";
import runtime_icon from "../assets/images/runtime-icon.svg";
import {
  downloadCsv,
  fmtDuration,
  fmtRuntime,
  istDay,
  istHour,
  istStamp,
  istStamp12,
} from "../lib/format";
import {
  PERIODS,
  hasEnergyMetrics,
  hasPowerQuality,
  periodOf,
  powerRangeText,
  rangeText,
  verdictOf,
} from "../lib/machine";
import { kwToHp } from "../lib/motor";
import { statusOf } from "../lib/status";

// Clock hours of the production day so far, from its start hour up to the current hour.
const hoursSoFar = (startHour, nowHour) => {
  const count = ((nowHour - startHour + 24) % 24) + 1;
  return Array.from({ length: count }, (_, i) => (startHour + i) % 24);
};
const Row = ({ k, v }) => (
  <div>
    <span>{k}</span>
    <strong>{v}</strong>
  </div>
);
const RANGES = [
  { hours: 720, label: "Last Month", short: "Last Month" },
  { hours: 168, label: "Last Week", short: "Last Week" },
  { hours: 24, label: "Last 24 hours", short: "Last 24 hrs" },
  { hours: 12, label: "Last 12 hours", short: "Last 12 hrs" },
];
export default function ProcessPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { machines, plant, lastUpdate } = useData();
  const [windowHrs, setWindowHrs] = useState(24);
  const [periodId, setPeriodId] = useState("today");
  const m = machines.find((x) => x.id === id);
  const [sum, setSum] = useState({ key: "", data: null });
  const sumKey = `${id}:${windowHrs}`;
  useEffect(() => {
    if (!id) return undefined;
    const controller = new AbortController();
    api.machines
      .summary(id, windowHrs, { signal: controller.signal })
      .then((data) => setSum({ key: sumKey, data }))
      .catch(() => setSum({ key: sumKey, data: null }));
    return () => controller.abort();
  }, [id, windowHrs, sumKey]);
  if (!m)
    return <Navigate to={machines[0] ? `/machines/${machines[0].id}` : "/"} replace />;
  const status = statusOf(m, lastUpdate);
  const on = status === "on";
  const pq = hasPowerQuality(m);
  const na = "N/A";
  const todayKwh = m.hourlyKwh.reduce((a, b) => a + b, 0);
  const hour = istHour(lastUpdate);
  const range = sum.key === sumKey ? sum.data : null;
  const rangeLabel = RANGES.find((r) => r.hours === windowHrs)?.short ?? "Last 24 hrs";
  const energyMetrics = hasEnergyMetrics(m);
  const period = periodOf(m, periodId);
  const periodLabel = PERIODS.find((x) => x.id === periodId)?.label ?? "Today";
  const verdict = period ? verdictOf(period.standard) : null;
  const run = m.lastRun;
  const download = () =>
    downloadCsv(`${m.id}-${istDay(lastUpdate).replace(" ", "-")}.csv`, [
      ["Machine", m.name],
      ["Plant", m.plant],
      ["Generated (IST)", istStamp(lastUpdate)],
      [],
      ["Measurement", "Value", "Unit"],
      ["Status", status.toUpperCase(), ""],
      ["Average current", on ? m.current.toFixed(2) : na, "A"],
      ...(pq
        ? [
            [
              "Power factor",
              status === "unknown" ? na : on && m.pf > 0 ? m.pf.toFixed(3) : "0",
              "",
            ],
          ]
        : []),
      ["Active power", on ? m.kw.toFixed(2) : na, "kW"],
      ["Reactive power", on ? m.kvar.toFixed(2) : na, "kVAR"],
      ["Apparent power", on ? m.kva.toFixed(2) : na, "kVA"],
      ["Total active energy", m.totalKwh.toFixed(1), "kWh"],
      ["Total apparent energy", m.totalKvah.toFixed(1), "kVAh"],
      ["Energy used (this run)", m.runKwh.toFixed(1), "kWh"],
      ["Total runtime", fmtDuration(m.totalRuntimeSec), ""],
      ...(period
        ? [
            [],
            [`Summary (${periodLabel})`, "Value", "Unit"],
            ["Running time (D:HH:MM)", fmtRuntime(period.runSec), ""],
            ["Energy used", period.energyKwh.toFixed(2), "kWh"],
            ...(energyMetrics
              ? [
                  ["Production output (load factor)", period.loadFactor.toFixed(1), "%"],
                  ["Industrial standard range", rangeText(period), ""],
                  ["Industrial standard result", verdict ? verdict.label : na, ""],
                  ["Peak demand", m.maxDemandKw ? m.maxDemandKw.toFixed(2) : na, "kW"],
                  ["Peak demand source", m.maxDemandSource ?? na, ""],
                ]
              : []),
          ]
        : []),
      [],
      ["Hour (IST)", "Energy (kWh)"],
      ...hoursSoFar(m.dayStartHour ?? 0, hour).map((h) => [
        `${String(h).padStart(2, "0")}:00`,
        (m.hourlyKwh[h] ?? 0).toFixed(2),
      ]),
    ]);
  return (
    <div className="content-page process-page">
      <aside className="machine-rail">
        <span>MACHINES · {plant.toUpperCase()}</span>
        {machines.map((x) => (
          <button
            key={x.id}
            className={x.id === m.id ? "selected" : ""}
            aria-current={x.id === m.id}
            onClick={() => navigate(`/machines/${x.id}`)}
          >
            <img src={machineImage(x.type, "rail")} alt="" />
            <strong>{x.name}</strong>
            <small>{statusOf(x, lastUpdate) === "on" ? "◎ ON" : "◷ OFF"}</small>
          </button>
        ))}
      </aside>
      <div className="process-content">
        <AutoReportPanel />
        <section className="machine-banner">
          <img src={images.machineBanner} alt="" />
          <div>
            <h1>{m.name}</h1>
            <p>
              {m.plant} · {m.ratedKw ? `${kwToHp(m.ratedKw)} HP` : "--"} · Updated{" "}
              {istStamp12(m.updatedAt)}
            </p>
            <Row k="Motor ON Time " v={m.runStart ? istStamp12(m.runStart) : na} />
            <Row
              k="Motor OFF Time "
              v={on ? "RUNNING" : m.lastStop ? istStamp12(m.lastStop) : na}
            />
          </div>
          <StatusBadge status={status} />
          <div className="banner-actions">
            <select
              className="select-button"
              aria-label="Time range"
              value={windowHrs}
              onChange={(e) => setWindowHrs(Number(e.target.value))}
            >
              {RANGES.map((r) => (
                <option key={r.hours} value={r.hours}>
                  {r.label}
                </option>
              ))}
            </select>
            <button className="primary-button download" onClick={download}>
              ↓ &nbsp; Download report
            </button>
          </div>
        </section>

        <div className="period-tabs" role="tablist" aria-label="Summary period">
          {PERIODS.map((x) => (
            <button
              key={x.id}
              role="tab"
              aria-selected={periodId === x.id}
              className={periodId === x.id ? "selected" : ""}
              onClick={() => setPeriodId(x.id)}
            >
              {x.label}
            </button>
          ))}
        </div>

        {period && (
          <section className="info-card calc-panel" aria-label={`Summary ${periodLabel}`}>
            <h2>Summary · {periodLabel}</h2>
            <div className="calc-grid">
              <div>
                <span>Running time (D:HH:MM)</span>
                <strong>{fmtRuntime(period.runSec)}</strong>
              </div>
              <div>
                <span>Energy used</span>
                <strong>{period.energyKwh.toFixed(2)} kWh</strong>
              </div>
              {energyMetrics && (
                <>
                  <div>
                    <span>Production Output</span>
                    <strong>{period.loadFactor.toFixed(1)} %</strong>
                  </div>
                  <div>
                    <span>Industrial Standard</span>
                    <strong>{rangeText(period)}</strong>
                    {powerRangeText(m) && <small>Motor input {powerRangeText(m)}</small>}
                    {verdict && (
                      <em className={`verdict ${verdict.tone}`}>{verdict.label}</em>
                    )}
                  </div>
                  <div>
                    <span>Peak demand</span>
                    <strong>
                      {m.maxDemandKw ? `${m.maxDemandKw.toFixed(2)} kW` : na}
                    </strong>
                    {m.maxDemandSource && <small>Source: {m.maxDemandSource}</small>}
                  </div>
                  {m.maxDemandKva != null && (
                    <div>
                      <span>Max demand (kVA)</span>
                      <strong>{m.maxDemandKva.toFixed(2)} kVA</strong>
                      <small>From the meter</small>
                    </div>
                  )}
                  <div>
                    <span>Instant load</span>
                    <strong>{on ? `${m.instantLoad.toFixed(1)} %` : "0 %"}</strong>
                  </div>
                </>
              )}
            </div>
          </section>
        )}

        {run && (
          <section className="info-card calc-panel" aria-label="Run details">
            <h2>{on ? "Current run" : "Last run"}</h2>
            <div className="calc-grid">
              <div>
                <span>Duration</span>
                <strong>{fmtRuntime(on ? m.runSec : run.durationSec)}</strong>
              </div>
              {energyMetrics && (
                <>
                  <div>
                    <span>Energy</span>
                    <strong>{(on ? m.runKwh : run.energyKwh).toFixed(3)} kWh</strong>
                  </div>
                  <div>
                    <span>Average PF</span>
                    <strong>
                      {(on ? m.avgPfRun : run.avgPf) != null
                        ? (on ? m.avgPfRun : run.avgPf).toFixed(2)
                        : na}
                    </strong>
                  </div>
                </>
              )}
              {m.readingCheck && (
                <div>
                  <span>Reading check</span>
                  <strong>{m.readingCheck === "OK" ? "OK" : "Check meter"}</strong>
                  <small>kVA ≈ √(kW² + kVAr²)</small>
                </div>
              )}
            </div>
          </section>
        )}

        <div className="analysis-grid">
          {pq && (
            <article className="info-card load-card">
              <div className="load-visual">
                <img src={images.loadGauge} alt="" />
                <div>
                  <span>Production Output</span>
                  <strong>
                    {on ? Math.round(m.loadFactor) : 0}
                    <small>%</small>
                  </strong>
                </div>
              </div>
              <div className="data-list compact">
                <Row
                  k={`Average Production Output (${rangeLabel})`}
                  v={range ? `${Math.round(range.avgLoadFactor)} %` : "…"}
                />
              </div>
            </article>
          )}

          {pq && (
            <article className="info-card load-card">
              <div className="load-visual">
                <img src={images.powerfactor} alt="" />
                <div>
                  <span>Power factor</span>
                  <strong>
                    {status === "unknown" ? na : on && m.pf > 0 ? m.pf.toFixed(2) : "0"}
                  </strong>
                </div>
              </div>
              <div className="data-list compact">
                <Row
                  k={`Average PF (${rangeLabel})`}
                  v={range ? (range.avgPf == null ? na : range.avgPf.toFixed(2)) : "…"}
                />
              </div>
            </article>
          )}
          <article className="info-card load-card">
            <div className="load-visual">
              <img src={runtime_icon} alt="" />
              <div>
                <span>{`Total Runtime (${rangeLabel})`}</span>
                <strong>{range ? fmtDuration(range.runSeconds) : "…"}</strong>
              </div>
            </div>
          </article>
          <article className="info-card load-card">
            <div className="load-visual">
              <span className="energy-icon">ϟ</span>

              <div>
                <strong style={{ fontSize: 17, padding: 0 }}>
                  Units Consumed
                  <br />
                  {range ? range.kwh.toFixed(1) : "…"} kWh
                </strong>
              </div>

              {energyMetrics && (
                <>
                  <hr
                    style={{
                      height: "70px",
                      border: "none",
                      borderLeft: "1px solid #dce3d8",
                      margin: "0 0px",
                    }}
                  />

                  <div>
                    <strong style={{ fontSize: 17 }}>
                      Industrial Standard
                      <br />
                      {rangeText(period)}
                    </strong>
                  </div>
                </>
              )}
            </div>
            <div className="data-list compact">
              <Row k="Energy usage today" v={`${todayKwh.toFixed(1)} kWh`} />
            </div>
          </article>
        </div>
      </div>
    </div>
  );
}
