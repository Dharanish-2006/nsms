import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import {
  buildCells,
  cellTip,
  clock,
  dayLabel,
  daysForRange,
  productionDay,
} from "../lib/timeline";

const STATE_TEXT = {
  run: "Running",
  partial: "Partial running",
  stop: "Stopped",
  future: "Not reached yet",
};

/**
 * One row per machine across a 24 hour production day (06:00 to 06:00).
 * Green: ran the whole hour. Yellow: ran part of it. Grey: stopped.
 * For today it follows the live machine state, so a running machine's bar keeps growing.
 */
export default function MachineTimeline({ plant, range, machines, onData }) {
  const startHour = machines[0]?.dayStartHour ?? 6;
  const [now, setNow] = useState(() => Date.now());
  const days = useMemo(
    () => daysForRange(range, now, startHour),
    [range, now, startHour],
  );
  const [pick, setPick] = useState(null);
  const day = days.includes(pick) ? pick : days[0];
  const isToday = day === productionDay(now, startHour);

  const [state, setState] = useState({ key: "", data: null, error: "" });
  const [reload, setReload] = useState(0);
  const key = `${plant}:${day}`;

  useEffect(() => {
    if (!plant || !day) return undefined;
    const controller = new AbortController();
    api.reports
      .timeline(plant, isToday ? undefined : day, { signal: controller.signal })
      .then((data) => setState({ key, data, error: "" }))
      .catch((err) => {
        if (controller.signal.aborted) return;
        setState((prev) => ({
          ...prev,
          error: err.message || "Could not load the timeline.",
        }));
      });
    return () => controller.abort();
    // `now` is deliberately not a dependency: the clock tick must not refetch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plant, day, reload]);

  const data = state.key === key ? state.data : null;
  useEffect(() => {
    onData?.(data);
  }, [data, onData]);

  // Keep the clock moving so a machine that is running right now keeps extending its bar.
  useEffect(() => {
    if (!isToday) return undefined;
    const id = setInterval(() => setNow(Date.now()), 30000);
    return () => clearInterval(id);
  }, [isToday]);

  // Live: when any machine switches on or off (the same live feed the dashboard uses), reload.
  const live = machines.map((m) => `${m.id}:${m.on ? 1 : 0}`).join(",");
  const seen = useRef(live);
  useEffect(() => {
    if (seen.current === live) return undefined;
    seen.current = live;
    if (!isToday) return undefined;
    const t = setTimeout(() => {
      setNow(Date.now());
      setReload((n) => n + 1);
    }, 1500);
    return () => clearTimeout(t);
  }, [live, isToday]);

  const [tip, setTip] = useState(null);
  // A tap anywhere else closes the tip (phones have no mouse-leave).
  useEffect(() => {
    if (!tip) return undefined;
    const close = (e) => {
      if (!e.target.closest?.(".mtl-cell")) setTip(null);
    };
    document.addEventListener("pointerdown", close);
    return () => document.removeEventListener("pointerdown", close);
  }, [tip]);
  const rows = useMemo(
    () =>
      data
        ? data.machines.map((row) => ({
            row,
            cells: buildCells(row, data, isToday ? now : data.endMs),
          }))
        : [],
    [data, now, isToday],
  );

  return (
    <div className="mtl">
      <div className="mtl-bar">
        <p className="chart-note">
          {data
            ? `${dayLabel(day, now, startHour)} · ${clock(data.startMs)} to ${clock(data.startMs)} next day`
            : "Loading timeline…"}
        </p>
        {days.length > 1 && (
          <label className="mtl-pick">
            <span>Date</span>
            <input
              type="date"
              value={day}
              min={days[days.length - 1]}
              max={days[0]}
              onChange={(e) => {
                const v = e.target.value;
                if (days.includes(v)) setPick(v);
              }}
            />
          </label>
        )}
      </div>

      {state.error && !data && <p className="chart-note">{state.error}</p>}
      {data && !rows.length && (
        <p className="chart-note">No machines available in this plant.</p>
      )}

      {data && rows.length > 0 && (
        <div className="mtl-grid" onMouseLeave={() => setTip(null)}>
          <div className="mtl-axis" aria-hidden="true">
            {data.hours.map((h, i) =>
              i % 3 === 0 ? (
                <span
                  key={h}
                  className={i % 6 === 0 ? "mtl-tick" : "mtl-tick mtl-tick-minor"}
                  style={{ left: `${(i / 24) * 100}%` }}
                >
                  {h}
                </span>
              ) : null,
            )}
            <span className="mtl-tick mtl-tick-end" style={{ left: "100%" }}>
              {data.hours[0]}
            </span>
          </div>
          {rows.map(({ row, cells }, mi) => (
            <div className="mtl-row" key={row.machineId}>
              <span className="mtl-name" title={row.machineName}>
                {row.machineName}
              </span>
              <div
                className="mtl-track"
                role="list"
                aria-label={`${row.machineName} across the day`}
              >
                {cells.map((c) => {
                  const t = cellTip(row.machineName, c, data.exact);
                  const open = tip && tip.mi === mi && tip.ci === c.index;
                  return (
                    <button
                      type="button"
                      role="listitem"
                      key={c.index}
                      className={`mtl-cell mtl-${c.state}`}
                      aria-label={`${t.title}. ${STATE_TEXT[c.state]}. ${t.lines.join(". ")}`}
                      onMouseEnter={() => setTip({ mi, ci: c.index })}
                      onFocus={() => setTip({ mi, ci: c.index })}
                      onBlur={() => setTip(null)}
                      onClick={() => setTip({ mi, ci: c.index })}
                    >
                      {open && (
                        <span
                          className={`mtl-tip ${c.index < 6 ? "mtl-tip-left" : c.index > 17 ? "mtl-tip-right" : ""} ${mi === 0 ? "mtl-tip-below" : ""}`}
                          role="tooltip"
                        >
                          <strong>{t.title}</strong>
                          <em>{STATE_TEXT[c.state]}</em>
                          {t.lines.map((l) => (
                            <span key={l}>{l}</span>
                          ))}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      <div className="chart-legend mtl-legend">
        <span>
          <i className="mtl-run" /> Running
        </span>
        <span>
          <i className="mtl-partial" /> Partial running
        </span>
        <span>
          <i className="mtl-stop" /> Stopped
        </span>
      </div>
      {data && !data.exact && (
        <p className="chart-note">
          Start and stop times are kept for 7 days. This day only has the minutes run in
          each hour.
        </p>
      )}
    </div>
  );
}
