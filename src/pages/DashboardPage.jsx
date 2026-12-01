import { icons, images, machineImage } from "../assets";
import { useEffect, useState } from "react";
import { api } from "../api";
import { useNavigate } from "react-router-dom";
import { kwToHp } from "../lib/motor";
import { statusOf } from "../lib/status";
import { ConsumptionBars } from "../components/Charts";
import { AssetIcon, StatusBadge } from "../components/Icon";
import { useData } from "../context/DataContext";
import { fmt, fmtRuntime } from "../lib/format";
import {
  hasEnergyMetrics,
  hasPowerQuality,
  periodOf,
  plantPeriod,
  powerRangeText,
  rangeText,
  rangeValue,
  verdictOf,
} from "../lib/machine";
import loadfactor_img from "../assets/images/load-gauge.svg";
const hh = (h) => `${String(h).padStart(2, "0")}:00`;
const shiftLabel = (h) => `${hh(h)} to ${hh(h)} next day`;
const todayKwh = (m) => m.hourlyKwh.reduce((a, b) => a + b, 0);
const RANGES = [
  { id: "day", label: "Today" },
  { id: "week", label: "This week" },
  { id: "month", label: "This month" },
];
const actualKwh = (m) => Math.max(m.todayRunKwh ?? m.runKwh ?? 0, 0);
function MachineCard({ m, now, onOpen }) {
  const status = statusOf(m, now);
  const on = status === "on";
  const pq = hasPowerQuality(m);
  const today = periodOf(m, "today");
  const verdict = today ? verdictOf(today.standard) : null;
  return (
    <button
      className="machine-card"
      aria-label={`Open ${m.name} process analysis`}
      onClick={onOpen}
    >
      <div className="machine-heading">
        <div className="machine-art">
          <img src={machineImage(m.type, "card")} alt="" />
          <span className={on ? "machine-dot on" : "machine-dot"} />
        </div>
        <div>
          <h3>
            {m.name}
            {hasEnergyMetrics(m) && m.ratedKw > 0 && (
              <span className="hp-tag">{kwToHp(m.ratedKw)} HP</span>
            )}
          </h3>
          <StatusBadge status={status} />
        </div>
      </div>

      <div className={pq ? "machine-stats" : "machine-stats no-pq"}>
        <div className="machine-stat">
          <span>Status</span>
          <StatusBadge status={status} />
        </div>
        <div className="machine-stat">
          <span className="stat-title">
            <b className="line-icon clock" />
            Runtime
          </span>
          <strong>{m.todaySec > 0 ? fmtRuntime(m.todaySec) : "--"}</strong>
        </div>
        {pq && (
          <>
            <div className="machine-stat">
              <span className="stat-title">
                <b className="line-icon gauge" />
                Power Factor
              </span>
              <strong>
                {status === "unknown" ? "N/A" : on && m.pf > 0 ? fmt(m.pf) : "0"}
              </strong>
            </div>
            <div className="machine-stat">
              <span className="stat-title">
                <img src={loadfactor_img} height={25} width={20} />
                Production Output
              </span>
              <strong>
                {Math.round(today ? today.loadFactor : on ? m.loadFactor : 0)} %
              </strong>
              <div className="load-track">
                <i
                  style={{
                    width: `${Math.min(today ? today.loadFactor : on ? m.loadFactor : 0, 100)}%`,
                  }}
                />
              </div>
            </div>
          </>
        )}
        {hasEnergyMetrics(m) && (
          <div className="machine-stat">
            <span className="stat-title">
              <b className="bolt">ϟ</b>Power Consuming
            </span>
            <strong>{status === "unknown" ? "-- kW" : `${fmt(on ? m.kw : 0)} kW`}</strong>
            {m.totalKwh > 0 && (
              <small className="usage-note">Total {fmt(m.totalKwh, 1)} kWh</small>
            )}
          </div>
        )}
        {hasEnergyMetrics(m) && (
          <>
            <div className="machine-stat standard-stat">
              <span className="stat-title">
                <b className="bolt">ϟ</b>
                INDUSTRIAL STANDARD
              </span>
              <strong>
                {today && rangeValue(today) ? rangeText(today) : "Set motor HP"}
              </strong>
              {today && rangeValue(today) && (
                <small className="usage-note">
                  <span>Actual {today.energyKwh.toFixed(2)} kWh</span>
                  {powerRangeText(m) && <span>Motor {powerRangeText(m)}</span>}
                </small>
              )}
              {verdict && <em className={`verdict ${verdict.tone}`}>{verdict.label}</em>}
            </div>
          </>
        )}
      </div>
    </button>
  );
}
export default function DashboardPage() {
  const { machines, plant, plants, setPlant, lastUpdate } = useData();
  const navigate = useNavigate();
  const [menu, setMenu] = useState(false);
  const dayStart = machines[0]?.dayStartHour ?? 0;
  const total = machines.reduce((s, m) => s + todayKwh(m), 0);
  const actualTotal = machines.reduce((s, m) => s + actualKwh(m), 0);
  const [range, setRange] = useState("day");
  // Totals for the longer ranges come from the API; "day" is summed from the
  // live machine readings above so it always matches the cards below.
  const [past, setPast] = useState({ key: "", totals: null });
  const pastKey = `${plant}:${range}`;
  useEffect(() => {
    if (range === "day") return undefined;
    const controller = new AbortController();
    api.machines
      .usage(plant, range, { signal: controller.signal })
      .then((totals) => setPast({ key: pastKey, totals }))
      .catch(() => setPast({ key: pastKey, totals: null }));
    return () => controller.abort();
  }, [plant, range, pastKey]);
  const loading = range !== "day" && past.key !== pastKey;
  const shown =
    range === "day"
      ? { consumedKwh: total, actualKwh: actualTotal }
      : past.key === pastKey
        ? past.totals
        : null;
  const plantStd = plantPeriod(machines, range === "day" ? "today" : range);
  const plantVerdict = plantStd ? verdictOf(plantStd.standard) : null;
  const value = (v) =>
    loading ? "…" : v === undefined ? "--" : Math.round(v).toLocaleString("en-IN");
  return (
    <>
      <section className="hero">
        <div className="hero-copy">
          <div>
            <h1>Dashboard</h1>
            <p>
              Today at a glance for the selected plant.
              {dayStart > 0 && ` Production day: ${shiftLabel(dayStart)}.`}
            </p>
          </div>
          <div className="hero-select">
            <span id="plant-label">SELECT PLANT</span>
            <button
              className="plant-select"
              aria-labelledby="plant-label"
              aria-haspopup="listbox"
              aria-expanded={menu}
              onClick={() => setMenu(!menu)}
            >
              <AssetIcon src={icons.plantSelect} />
              <strong>{plant}</strong>
              <AssetIcon src={icons.chevronLg} size={20} />
            </button>
            {menu && (
              <div className="plant-menu" role="listbox">
                {plants.map((p) => (
                  <button
                    key={p}
                    role="option"
                    aria-selected={p === plant}
                    onClick={() => {
                      setPlant(p);
                      setMenu(false);
                    }}
                  >
                    {p} {p === plant && <span>Selected</span>}
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
        <img className="mill-art" src={images.heroMill} alt="Rice mill illustration" />
      </section>

      <fieldset className="range-radios">
        <legend className="sr-only">Time range</legend>
        {RANGES.map((r) => (
          <label key={r.id} className={range === r.id ? "selected" : ""}>
            <input
              type="radio"
              name="usage-range"
              value={r.id}
              checked={range === r.id}
              onChange={() => setRange(r.id)}
            />
            {r.label}
          </label>
        ))}
      </fieldset>

      <section className="usage-panel" aria-label="Plant metrics" aria-busy={loading}>
        <article>
          <h2>POWER CONSUMED</h2>
          <div className="energy-value">
            <span className="energy-icon">ϟ</span>
            <strong>{value(shown?.consumedKwh)}</strong>
            <span>kWh</span>
            <ConsumptionBars />
          </div>
        </article>
        <article>
          <h2>Industrial Standard</h2>
          <div className="energy-value">
            <span className="energy-icon">ϟ</span>
            <strong>
              {loading
                ? "…"
                : plantStd && rangeValue(plantStd)
                  ? rangeValue(plantStd)
                  : "--"}
            </strong>
            <span>kWh</span>
          </div>
          {plantStd && !loading && (
            <p className="usage-note">
              {rangeValue(plantStd) && <>Actual {plantStd.energyKwh.toFixed(2)} kWh</>}
              {plantVerdict && (
                <em className={`verdict ${plantVerdict.tone}`}>{plantVerdict.label}</em>
              )}
            </p>
          )}
        </article>
      </section>

      <section className="machines">
        <div className="machines-header">
          <div>
            <h2>Machine overview</h2>
            <p>
              {plant} · {machines.length} machines · Select a machine to open Process
              Analysis
            </p>
          </div>
          <div className="live-note">
            <span className="live-badge">
              <i aria-hidden="true" /> LIVE
            </span>
            <p>
              Status, power factor and power consuming update live. N/A = no valid
              reading. 0 = machine is OFF.
            </p>
          </div>
        </div>
        <div className="machine-list">
          {machines.map((m) => (
            <MachineCard
              key={m.id}
              m={m}
              now={lastUpdate}
              onOpen={() => navigate(`/machines/${m.id}`)}
            />
          ))}
        </div>
      </section>
    </>
  );
}
