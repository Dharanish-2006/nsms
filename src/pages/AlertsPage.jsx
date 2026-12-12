import { useMemo, useState } from "react";
import { useData } from "../context/DataContext";
import { istHm12, istMonthDay } from "../lib/format";
import { statusOf } from "../lib/status";
import { PARAMS, fmtParam } from "../lib/params";
import "../redesign/alerts.css";

export default function AlertsPage() {
  const { alerts, machines, lastUpdate } = useData();
  const [machineF, setMachineF] = useState("all");
  const [statusF, setStatusF] = useState("active");

  const filtered = useMemo(
    () =>
      alerts.filter(
        (a) =>
          (machineF === "all" || a.machineId === machineF) &&
          (statusF === "all" || a.status === statusF),
      ),
    [alerts, machineF, statusF],
  );
  const heading =
    statusF === "recovered"
      ? "Recovered alerts"
      : statusF === "all"
        ? "All alerts"
        : "Active alerts";

  return (
    <main id="main">
      <section className="head">
        <div>
          <h1>Alerts</h1>
        </div>
      </section>
      <section className="alert-filters" aria-label="Filter alerts">
        <div className="filter">
          <label htmlFor="machine-filter">Machine</label>
          <select
            id="machine-filter"
            value={machineF}
            onChange={(e) => setMachineF(e.target.value)}
          >
            <option value="all">All machines</option>
            {machines.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </div>
        <div className="filter">
          <label htmlFor="status-filter">Status</label>
          <select
            id="status-filter"
            value={statusF}
            onChange={(e) => setStatusF(e.target.value)}
          >
            <option value="active">Active</option>
            <option value="recovered">Recovered</option>
            <option value="all">All</option>
          </select>
        </div>
      </section>
      <section aria-labelledby="active-alerts-title">
        <div className="alerts-heading">
          <h2 id="active-alerts-title">{heading}</h2>
          <span className="alert-count">{filtered.length}</span>
        </div>
        <div className="x-alert-list">
          {filtered.length === 0 && (
            <article className="x-alert-item">
              <div className="alert-top">
                <div className="alert-title">
                  <h3>No alerts match these filters</h3>
                </div>
              </div>
              <dl className="alert-details">
                <div>
                  <dt>Status</dt>
                  <dd>All readings are within their limits.</dd>
                </div>
              </dl>
            </article>
          )}
          {filtered.map((a) => {
            const recovered = a.status === "recovered";
            const at = recovered ? (a.recoveredAt ?? a.since) : a.since;
            // No fresh data (gateway offline): the alert can't be confirmed, so say so instead of
            // presenting an old reading as live.
            const machine = machines.find((m) => m.id === a.machineId);
            const noData =
              !recovered && machine && lastUpdate
                ? statusOf(machine, lastUpdate) === "unknown"
                : false;
            const cls = recovered || noData ? "x-alert-item is-off" : "x-alert-item";
            const label = PARAMS[a.param]?.label ?? a.param;
            return (
              <article key={a.key} className={cls}>
                <div className="alert-top">
                  <div className="alert-title">
                    <h3>{label}</h3>
                    <span className="x-alert-time">
                      {istMonthDay(at)} · {istHm12(at)}
                    </span>
                  </div>
                </div>
                <dl className="alert-details">
                  <div>
                    <dt>Machine</dt>
                    <dd>{a.machineName}</dd>
                  </div>
                  <div>
                    <dt>Plant</dt>
                    <dd>{a.plant}</dd>
                  </div>
                  <div>
                    <dt>Reading</dt>
                    <dd>{fmtParam(a.param, a.reading)}</dd>
                  </div>
                  {noData && (
                    <div>
                      <dt>Status</dt>
                      <dd>
                        No data since {istHm12(machine.updatedAt)} - the last reading is
                        shown. This clears when data returns and the reading is back
                        within its limit.
                      </dd>
                    </div>
                  )}
                </dl>
              </article>
            );
          })}
        </div>
      </section>
    </main>
  );
}
