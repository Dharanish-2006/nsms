import { useData } from "../context/DataContext";
import { fmt, fmtRuntime, istDayKey, istTime } from "../lib/format";
import { hasPowerQuality } from "../lib/machine";
import { OVERLOAD_PCT, kwToHp, mechanicalOutput } from "../lib/motor";
import { statusOf } from "../lib/status";
import { hpText, machinePhoto } from "../redesign/photo";
import "../redesign/dashboard.css";

const clock = (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
  >
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5" />
  </svg>
);
const loadClass = (pct) =>
  pct > OVERLOAD_PCT
    ? "output-over"
    : pct >= 75
      ? "output-high"
      : pct >= 50
        ? "output-medium"
        : "output-low";
// machine card
function MachineCard({ m, now }) {
  const status = statusOf(m, now);
  const on = status === "on";
  const pq = hasPowerQuality(m);
  const ratedHp = m.ratedKw > 0 ? kwToHp(m.ratedKw) : null;
  const output = ratedHp ? mechanicalOutput(on ? m.kw : 0, ratedHp) : null;
  const pct = output ? Math.max(0, output.loadPct) : 0;
  const label = on ? "Running" : status === "unknown" ? "No data" : "Off";
  return (
    <article className="x-machine-card" data-status={on ? "running" : "off"}>
      <div className="machine-top">
        <span className="machine-photo-wrap">
          <img
            className="machine-photo"
            src={machinePhoto(m)}
            alt={`${m.name} machine`}
            loading="lazy"
          />
        </span>
        <div className="machine-title">
          <div className="machine-title-line">
            <h3>{m.name}</h3>
          </div>
        </div>
        <span className={on ? "status x-running" : "status"}>
          {clock}
          {label}
        </span>
      </div>
      <div className="machine-primary">
        <div className="primary-reading">
          <span className="reading-label">Runtime</span>
          <strong className="reading-value">{fmtRuntime(m.todaySec)}</strong>
        </div>
        {pq && (
          <>
            <div className="primary-reading">
              <span className="reading-label">Power factor</span>
              <strong className="reading-value">
                {status === "unknown" ? "N/A" : on && m.pf > 0 ? fmt(m.pf) : "0.0"}
              </strong>
            </div>
            <div className="primary-reading">
              <span className="reading-label">Instant kW</span>
              <strong className="reading-value">
                {status === "unknown" ? "N/A" : `${fmt(on ? m.kw : 0)} kW`}
              </strong>
            </div>
          </>
        )}
      </div>
      {pq && (
        <div className="x-motor-output">
          <div className="motor-output-heading">
            <span>Motor Capacity / Load</span>
            <strong>
              {output
                ? `${hpText(ratedHp)} / ${hpText(output.outputHp)} · ${Math.round(pct)}%`
                : "Set motor HP in Settings"}
            </strong>
          </div>
          <div
            className={`motor-progress ${loadClass(pct)}`}
            role="progressbar"
            aria-label={`Motor loading ${Math.round(pct)}%`}
            aria-valuemin="0"
            aria-valuemax="100"
            aria-valuenow={Math.round(pct)}
          >
            <span style={{ width: `${Math.min(100, pct)}%` }} />
          </div>
        </div>
      )}
    </article>
  );
}

export default function DashboardPage() {
  const { machines, plant, plants, setPlant, lastUpdate } = useData();
  const now = lastUpdate;
  const startHour = machines[0]?.dayStartHour ?? 6;
  const [y, mo, d] = istDayKey(now - startHour * 3600000).split("-");
  const running = machines.filter((m) => statusOf(m, now) === "on").length;
  const startLabel = `${startHour % 12 || 12} ${startHour < 12 ? "AM" : "PM"}`;
  return (
    <main className="main" id="main">
      <div className="x-page-heading">
        <div className="page-title">
          <h1>Dashboard</h1>
          <span className="dashboard-live" aria-label="Live data">
            <i />
            LIVE
          </span>
          <span className="plant-name">{plant}</span>
        </div>
        {plants.length > 1 && (
          <>
            <label className="x-sr-only" htmlFor="plant-select">
              Select plant
            </label>
            <select
              className="x-plant-select"
              id="plant-select"
              value={plant}
              onChange={(e) => setPlant(e.target.value)}
            >
              {plants.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </>
        )}
      </div>
      <div className="period-row">
        <div className="shift-status-row">
          <span className="period">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7v5l3 2" />
            </svg>
            Report Since {startLabel} | {d}.{mo}.{y}
          </span>
          <span className="period-note last-updated-inline">
            {lastUpdate
              ? `Last updated ${istTime(lastUpdate)} IST · Data updates every 30 seconds`
              : "Waiting for data…"}
          </span>
        </div>
      </div>

      <section aria-labelledby="machines-title">
        <div className="section-heading x-machine-heading">
          <div>
            <h2 id="machines-title">Machines</h2>
            <div className="machine-count-row">
              <p>
                {machines.length} machine{machines.length === 1 ? "" : "s"}
              </p>
              <section className="summary-grid" aria-label="Machine status summary">
                <article className="summary-card good">
                  <span className="summary-label">Running</span>
                  <strong className="summary-value">{running}</strong>
                </article>
                <article className="summary-card x-off">
                  <span className="summary-label">Off</span>
                  <strong className="summary-value">{machines.length - running}</strong>
                </article>
              </section>
            </div>
          </div>
        </div>
        <div className="machine-grid" id="machine-grid">
          {machines.map((m) => (
            <MachineCard key={m.id} m={m} now={now} />
          ))}
        </div>
      </section>
    </main>
  );
}
