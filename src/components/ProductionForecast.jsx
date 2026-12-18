import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../api";
import {
  MAX_LOAD,
  MIN_LOAD,
  baselineKwh,
  clampLoad,
  forecastFor,
  scaleLoads,
  totals,
} from "../lib/forecast";
import { fmt } from "../lib/format";
import "../redesign/forecast.css";

const signed = (v, digits = 0) =>
  `${v > 0 ? "+" : v < 0 ? "−" : ""}${fmt(Math.abs(v), digits)}`;

function Bar({ m, load, capped, selected, onPick, onNudge }) {
  const trackRef = useRef(null);
  const dragging = useRef(false);
  const f = forecastFor(m, load);
  const dKwh = f.kwh - baselineKwh(m);
  const dPct = baselineKwh(m) > 0 ? (dKwh / baselineKwh(m)) * 100 : 0;
  const delta = load - m.avgLoadPct;
  const place = (e) => {
    const r = trackRef.current.getBoundingClientRect();
    onPick(m.machineId, clampLoad(Math.round(((e.clientX - r.left) / r.width) * 100)));
  };
  const onKey = (e) => {
    const step = {
      ArrowRight: 1,
      ArrowUp: 1,
      ArrowLeft: -1,
      ArrowDown: -1,
      PageUp: 10,
      PageDown: -10,
    }[e.key];
    if (step) onNudge(m.machineId, load, step);
    else if (e.key === "Home") onNudge(m.machineId, MIN_LOAD, 0);
    else if (e.key === "End") onNudge(m.machineId, MAX_LOAD, 0);
    else return;
    e.preventDefault();
  };
  return (
    <li className={`fc-row${selected ? " is-selected" : ""}`}>
      <div className="fc-name">
        <strong>{m.machineName}</strong>
        <span>{m.ratedHp} HP</span>
      </div>
      <div
        ref={trackRef}
        className="fc-track"
        role="slider"
        tabIndex={0}
        aria-label={`${m.machineName} target load`}
        aria-valuemin={MIN_LOAD}
        aria-valuemax={MAX_LOAD}
        aria-valuenow={Math.round(load)}
        aria-valuetext={`${Math.round(load)} percent load`}
        onKeyDown={onKey}
        onPointerDown={(e) => {
          dragging.current = true;
          e.currentTarget.setPointerCapture(e.pointerId);
          place(e);
        }}
        onPointerMove={(e) => dragging.current && place(e)}
        onPointerUp={() => (dragging.current = false)}
        onPointerCancel={() => (dragging.current = false)}
      >
        <span className="fc-fill" style={{ width: `${load}%` }} />
        <span
          className="fc-base"
          style={{ left: `${m.avgLoadPct}%` }}
          title="Last month's average"
        />
        <span className="fc-handle" style={{ left: `${load}%` }} />
      </div>
      <div className="fc-figures">
        <strong>{fmt(load, 0)}%</strong>
        <span className={delta > 0.5 ? "up" : delta < -0.5 ? "down" : ""}>
          {Math.abs(delta) < 0.5 ? "no change" : `${signed(delta)} pts`}
          {capped ? " · capped at 100%" : ""}
        </span>
      </div>
      <div className="fc-energy">
        <strong>{fmt(f.kwh, 0)} kWh</strong>
        <span className={dKwh > 0.5 ? "up" : dKwh < -0.5 ? "down" : ""}>
          {Math.abs(dKwh) < 0.5 ? "no change" : `${signed(dKwh)} kWh (${signed(dPct)}%)`}
        </span>
      </div>
    </li>
  );
}

export default function ProductionForecast({ plant }) {
  const [range, setRange] = useState("month");
  const [state, setState] = useState({ key: "", data: null, error: "" });
  const [picked, setPicked] = useState(null); // { key, id, target }
  const key = `${plant}:${range}`;
  const pick = picked?.key === key ? picked : null; // a new period has new starting loads

  useEffect(() => {
    if (!plant) return undefined;
    const controller = new AbortController();
    api.reports
      .forecast(plant, range, { signal: controller.signal })
      .then((data) => setState({ key, data, error: "" }))
      .catch((err) => {
        if (err.name !== "AbortError")
          setState({
            plant,
            data: null,
            error: err.message || "Could not load the forecast.",
          });
      });
    return () => controller.abort();
  }, [plant, range, key]);

  const choose = useCallback((id, target) => setPicked({ key, id, target }), [key]);
  const data = state.key === key ? state.data : null;
  const machines = data?.machines ?? [];
  const loads = scaleLoads(machines, pick?.id ?? null, pick?.target ?? 0);
  const nudge = (id, from, step) => choose(id, clampLoad(Math.round(from) + step));
  // Name the period the server really used, not just the one selected.
  const usedLast7 = data ? data.period.label === "Last 7 days" : range === "last7";
  const phrase = usedLast7 ? "the last 7 days" : (data?.period.label ?? "last month");
  const sum = machines.length ? totals(machines, loads) : null;
  const sumPct = sum && sum.before > 0 ? (sum.delta / sum.before) * 100 : 0;
  const sel = pick ? machines.find((m) => m.machineId === pick.id) : null;
  const selectedName = sel?.machineName ?? "";
  const selectedKwh = sel ? forecastFor(sel, loads[sel.machineId].loadPct).kwh : 0;
  const selectedDelta = sel ? selectedKwh - baselineKwh(sel) : 0;

  const body = () => {
    if (state.key !== key) return <p className="fc-note">Loading…</p>;
    if (state.error) return <p className="fc-note fc-error">{state.error}</p>;
    if (!machines.length)
      return (
        <>
          <p className="fc-note">
            There is no running data for {phrase} to forecast from. Try the other period,
            or check that each motor&apos;s HP is set in Settings.
          </p>
          <p className="fc-note">
            {data.lastRunAt
              ? `The latest running data we have is from ${new Date(data.lastRunAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}.`
              : "No running data has been recorded for these machines yet."}
          </p>
          {data.unavailable.length > 0 && (
            <p className="fc-note">
              Not included:{" "}
              {data.unavailable
                .map((u) => `${u.machineName} (${u.reason.toLowerCase()})`)
                .join(" ")}
            </p>
          )}
        </>
      );
    return (
      <>
        <ul className="fc-list">
          {machines.map((m) => (
            <Bar
              key={m.machineId}
              m={m}
              load={loads[m.machineId].loadPct}
              capped={loads[m.machineId].capped}
              selected={pick?.id === m.machineId}
              onPick={choose}
              onNudge={nudge}
            />
          ))}
        </ul>
        {pick && sel && (
          <p className="fc-effect" aria-live="polite">
            At {fmt(loads[pick.id].loadPct, 0)}% load, {selectedName} would use about{" "}
            <strong>{fmt(selectedKwh, 0)} kWh</strong> ({signed(selectedDelta)} kWh). The
            whole mill would use <strong>{fmt(sum.after, 0)} kWh</strong>, which is{" "}
            <strong className={sum.delta > 0.5 ? "up" : sum.delta < -0.5 ? "down" : ""}>
              {Math.abs(sum.delta) < 0.5
                ? "about the same"
                : `${signed(sum.delta)} kWh (${signed(sumPct, 1)}%)`}
            </strong>{" "}
            compared with {phrase}.
          </p>
        )}
        <div className="fc-summary" aria-live="polite">
          <div>
            <span>{data.period.label} energy</span>
            <strong>{fmt(sum.before, 0)} kWh</strong>
          </div>
          <div>
            <span>Forecast energy</span>
            <strong>{fmt(sum.after, 0)} kWh</strong>
          </div>
          <div>
            <span>Change</span>
            <strong className={sum.delta > 0.5 ? "up" : sum.delta < -0.5 ? "down" : ""}>
              {signed(sum.delta)} kWh
            </strong>
          </div>
          <button
            type="button"
            className="fc-reset"
            onClick={() => setPicked(null)}
            disabled={!pick}
          >
            Reset
          </button>
        </div>
        <p className="fc-note">
          The thin line on each bar is the average over {phrase}. Energy is estimated from
          the hours each machine ran in that time, at the new load.
        </p>
        {data.unavailable.length > 0 && (
          <p className="fc-note">
            Not included:{" "}
            {data.unavailable
              .map((u) => `${u.machineName} (${u.reason.toLowerCase()})`)
              .join(" ")}
          </p>
        )}
      </>
    );
  };

  return (
    <section className="fc-card" aria-labelledby="fc-title">
      <div className="chart-head">
        <div>
          <h3 id="fc-title">Production Forecast</h3>
          <p>
            Drag a machine&apos;s bar to a target load. The other machines scale by the
            same factor, based on the average load over {phrase}. This section has its own
            period switch; it does not follow the Today / Yesterday selector above.
          </p>
        </div>
        <div className="fc-switch" role="group" aria-label="Forecast based on">
          {[
            ["last7", "Last 7 days"],
            ["month", "Last month"],
          ].map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={range === id}
              className={range === id ? "on" : ""}
              onClick={() => setRange(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      {body()}
    </section>
  );
}
