import { Link } from "react-router-dom";
import { AutoReportPanel } from "../components/AutoReportPanel";
import { StatusBadge } from "../components/Icon";
import { useData } from "../context/DataContext";
import { fmt, fmtRuntime, istDate, istDayKey } from "../lib/format";
import {
  hasEnergyMetrics,
  hasPowerQuality,
  periodOf,
  rangeText,
  verdictOf,
} from "../lib/machine";
import { kwToHp } from "../lib/motor";
import { downloadReportPdf } from "../lib/reportPdf";
import { statusOf } from "../lib/status";

export default function ReportsPage() {
  const { machines, alerts, plant, lastUpdate } = useData();
  const rows = machines.map((m) => {
    const kwh = m.hourlyKwh.reduce((a, b) => a + b, 0);
    return {
      m,
      kwh,
      avgPf: hasPowerQuality(m) ? m.avgPfRun : null,
      pq: hasPowerQuality(m),
      today: periodOf(m, "today"),
      active: alerts.filter((a) => a.machineId === m.id && a.status === "active").length,
    };
  });
  const total = rows.reduce((s, r) => s + r.kwh, 0);
  const downloadPdf = (period = "today") =>
    downloadReportPdf({
      plant,
      machines,
      now: lastUpdate,
      period,
      filename: `${period === "month" ? "monthly" : "daily"}-report-${istDayKey(lastUpdate)}.pdf`,
    });
  return (
    <div className="content-page standard-page">
      <div className="page-heading">
        <div>
          <h1>Reports</h1>
          <p>
            Daily summary for {plant} · {istDate(lastUpdate)}
          </p>
        </div>
        <div className="button-row">
          <button className="primary-button" onClick={() => downloadPdf("today")}>
            ↓ &nbsp; Daily PDF
          </button>
          <button className="primary-button" onClick={() => downloadPdf("month")}>
            ↓ &nbsp; Monthly PDF
          </button>
        </div>
      </div>

      <div className="reports-layout">
        <AutoReportPanel />
        <section className="panel report-panel">
          <div className="threshold-scroll">
            <div className="report-table">
              <div className="table-head">
                <span>MACHINE</span>
                <span>MOTOR</span>
                <span>STATUS</span>
                <span>RUNTIME TODAY</span>
                <span>ENERGY TODAY</span>
                <span>AVG PF (RUN)</span>
                <span>INDUSTRIAL STANDARD</span>
                <span>ALERTS</span>
              </div>
              {rows.map(({ m, kwh, avgPf, pq, active, today }) => (
                <div className="table-row" key={m.id}>
                  <span>
                    <Link to={`/machines/${m.id}`}>{m.name}</Link>
                  </span>
                  <span>{m.ratedKw ? `${kwToHp(m.ratedKw)} HP` : "--"}</span>
                  <span>
                    <StatusBadge status={statusOf(m, lastUpdate)} />
                  </span>
                  <span>{m.todaySec > 0 ? fmtRuntime(m.todaySec) : "--"}</span>
                  <span>{kwh > 0 ? `${fmt(kwh, 1)} kWh` : "--"}</span>
                  <span>{pq ? (avgPf ? fmt(avgPf, 3) : "N/A") : "--"}</span>
                  <span className="standard-cell">
                    {hasEnergyMetrics(m) ? (
                      <>
                        <strong>{rangeText(today)}</strong>
                        {today && <small>Actual {today.energyKwh.toFixed(2)} kWh</small>}
                        {verdictOf(today?.standard) && (
                          <em className={`verdict ${verdictOf(today.standard).tone}`}>
                            {verdictOf(today.standard).label}
                          </em>
                        )}
                      </>
                    ) : (
                      "--"
                    )}
                  </span>
                  <span>{active ? `${active} active` : "None"}</span>
                </div>
              ))}
              <div className="table-row total-row">
                <span>Plant total</span>
                <span />
                <span />
                <span />
                <span>{fmt(total, 1)} kWh</span>
                <span />
                <span />
                <span />
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
