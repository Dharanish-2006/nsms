import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { useData } from "../context/DataContext";
import { isViewer } from "../lib/roles";
import { fmt, fmtRuntime, istDayKey, istTime } from "../lib/format";
import { hasPowerQuality } from "../lib/machine";
import { OVERLOAD_PCT, kwToHp, mechanicalOutput } from "../lib/motor";
import { statusOf } from "../lib/status";
import { allMachinesSummary } from "../lib/summary";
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
const svgProps = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round",
  strokeLinejoin: "round",
};
const calendarIcon = (
  <svg {...svgProps}>
    <rect x="3.5" y="5" width="17" height="15" rx="2.5" />
    <path d="M3.5 10h17M8 3v4M16 3v4" />
  </svg>
);
const syncIcon = (
  <svg {...svgProps}>
    <path d="M20 11a8 8 0 0 0-14-4.5L4 9M4 4v5h5M4 13a8 8 0 0 0 14 4.5L20 15M20 20v-5h-5" />
  </svg>
);
const gearIcon = (
  <svg {...svgProps}>
    <circle cx="12" cy="12" r="3" />
    <circle cx="12" cy="12" r="6.3" />
    <path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M18.4 5.6l-1.8 1.8M7.4 16.6l-1.8 1.8" />
  </svg>
);
const playIcon = (
  <svg {...svgProps}>
    <path d="M8 5.5v13l11-6.5z" />
  </svg>
);
const powerIcon = (
  <svg {...svgProps}>
    <path d="M12 3v8M6.8 6.8a7.5 7.5 0 1 0 10.4 0" />
  </svg>
);
const pad = (n) => String(n).padStart(2, "0");
const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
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
  const viewer = isViewer(useAuth().user);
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
                : viewer
                  ? "Motor HP not set"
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
  const viewer = isViewer(useAuth().user);
  const { machines, plant, plants, setPlant, lastUpdate } = useData();
  const now = lastUpdate;
  const startHour = machines[0]?.dayStartHour ?? 6;
  const [y, mo, d] = istDayKey(now - startHour * 3600000).split("-");
  const running = machines.filter((m) => statusOf(m, now) === "on").length;
  const startLabel = `${startHour % 12 || 12}:00 ${startHour < 12 ? "AM" : "PM"}`;
  const sum = allMachinesSummary(machines);
  const isToday = !now || istDayKey(now) === `${y}-${mo}-${d}`;
  const periodText = `${isToday ? "Today, " : ""}${Number(d)} ${MONTHS[Number(mo) - 1]} ${y}`;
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
        {viewer && (
          <Link
            className="x-plant-select x-back-mills"
            to="/mills"
            onClick={() => setPlant("")}
          >
            ← All mills
          </Link>
        )}
        {!viewer && plants.length > 1 && (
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
      <section className="x-status-bar" aria-label="Reporting period and sync">
        <div className="x-status-item">
          <span className="x-status-icon" aria-hidden="true">
            {calendarIcon}
          </span>
          <div>
            <span className="x-status-label">Reporting Period</span>
            <strong className="x-status-main">{periodText}</strong>
            <span className="x-status-sub">From {startLabel} onwards</span>
          </div>
        </div>
        <div className="x-status-item">
          <span className="x-status-icon" aria-hidden="true">
            {syncIcon}
          </span>
          <div>
            <span className="x-status-label">Last Synchronized</span>
            <strong className="x-status-main">
              {lastUpdate ? `${istTime(lastUpdate)} IST` : "Waiting for data…"}
            </strong>
            <span className="x-status-sub" title="Data refreshes automatically">
              Auto-refresh every 30 seconds
            </span>
          </div>
        </div>
      </section>

      <section aria-labelledby="all-machines-title">
        <div className="section-heading x-machine-heading">
          <h2 id="all-machines-title">Overall Performance</h2>
        </div>
        <div className="x-summary-cards">
          <article className="x-summary-card">
            <span>Total units</span>
            <strong>{fmt(sum.kwh)} kWh</strong>
            <small>Used today</small>
          </article>
          <article className="x-summary-card">
            <span>Avg power factor</span>
            <strong>{sum.avgPf == null ? "N/A" : fmt(sum.avgPf)}</strong>
            <small>While running</small>
          </article>
          <article className="x-summary-card">
            <span>Avg run time</span>
            <strong>{fmtRuntime(sum.avgRunSec)}</strong>
            <small>Per machine today</small>
          </article>
          <article className="x-summary-card">
            <span>Avg kVA</span>
            <strong>{sum.avgKva == null ? "N/A" : `${fmt(sum.avgKva)} kVA`}</strong>
            <small>While running</small>
          </article>
          <article className="x-summary-card">
            <span>Idle time</span>
            <strong>{sum.avgIdleSec == null ? "N/A" : fmtRuntime(sum.avgIdleSec)}</strong>
            <small>
              {sum.avgIdleSec == null
                ? "Set motor HP in Settings"
                : "Up to 10% load, per machine"}
            </small>
          </article>
        </div>
      </section>

      <section aria-labelledby="machines-title">
        <div className="section-heading x-machine-heading">
          <div>
            <h2 id="machines-title">Individual Machine Overview </h2>
          </div>
        </div>
        <div className="x-count-tiles" aria-label="Machine status summary">
          <article className="x-count-tile total">
            <span className="x-count-icon" aria-hidden="true">
              {gearIcon}
            </span>
            <div>
              <span>Total Machines</span>
              <strong>{pad(machines.length)}</strong>
            </div>
          </article>
          <article className="x-count-tile running">
            <span className="x-count-icon" aria-hidden="true">
              {playIcon}
            </span>
            <div>
              <span>Running</span>
              <strong>{pad(running)}</strong>
            </div>
          </article>
          <article className="x-count-tile off">
            <span className="x-count-icon" aria-hidden="true">
              {powerIcon}
            </span>
            <div>
              <span>Off</span>
              <strong>{pad(machines.length - running)}</strong>
            </div>
          </article>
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
