import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../api";
import { ErrorPanel, PageLoader } from "../components/PageState";
import { useAuth } from "../context/AuthContext";
import { useData } from "../context/DataContext";
import { istHm12, istMonthDay } from "../lib/format";
import { areaLabel } from "../lib/roles";
import "../redesign/mills.css";

const REFRESH_MS = 30000;

// District and state owners start here: pick a mill, then see only that mill.
export default function MillsPage() {
  const { user } = useAuth();
  const { setPlant } = useData();
  const navigate = useNavigate();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [district, setDistrict] = useState("all");
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let off = false;
    api.plants
      .mills()
      .then((r) => !off && (setRows(r), setError("")))
      .catch((e) => !off && setError(e?.message || "Could not load the mills."));
    const id = window.setTimeout(() => setTick((n) => n + 1), REFRESH_MS);
    return () => {
      off = true;
      window.clearTimeout(id);
    };
  }, [tick]);

  const districts = useMemo(
    () => [...new Set((rows ?? []).map((r) => r.district))].filter(Boolean).sort(),
    [rows],
  );
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return (rows ?? []).filter(
      (r) =>
        (district === "all" || r.district === district) &&
        (!t || `${r.name} ${r.district} ${r.owner}`.toLowerCase().includes(t)),
    );
  }, [rows, q, district]);

  if (error && !rows)
    return <ErrorPanel message={error} onRetry={() => setTick((n) => n + 1)} />;
  if (!rows) return <PageLoader label="Loading mills…" />;

  const open = (name) => {
    setPlant(name);
    navigate("/");
  };
  const when = (ms) => (!ms ? "No data yet" : `${istMonthDay(ms)}, ${istHm12(ms)}`);

  return (
    <main id="main" className="mills-page">
      <section className="mills-head">
        <div>
          <h1>Mills</h1>
          <p>
            {areaLabel(user)} · {rows.length} {rows.length === 1 ? "mill" : "mills"}
          </p>
        </div>
        <div className="mills-tools">
          <input
            type="search"
            aria-label="Search mills"
            placeholder="Search mill, district or owner"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
          {user?.role === "state_owner" && districts.length > 1 && (
            <select
              aria-label="District"
              value={district}
              onChange={(e) => setDistrict(e.target.value)}
            >
              <option value="all">All districts</option>
              {districts.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          )}
        </div>
      </section>
      {shown.length === 0 ? (
        <p className="mills-empty">
          {rows.length === 0
            ? "No mills in your area yet. A mill appears once the administrator sets its district."
            : "No mills match your search."}
        </p>
      ) : (
        <ul className="mills-list">
          {shown.map((r) => (
            <li key={r.name}>
              <button type="button" onClick={() => open(r.name)}>
                <span className="mill-name">{r.name}</span>
                <span className="mill-sub">
                  {r.district}
                  {r.owner ? ` · ${r.owner}` : ""}
                </span>
                <span className="mill-stats">
                  <span className={r.running > 0 ? "mill-pill on" : "mill-pill"}>
                    {r.running} of {r.machines} running
                  </span>
                  {r.alerts > 0 && (
                    <span className="mill-pill alert">
                      {r.alerts} {r.alerts === 1 ? "alert" : "alerts"}
                    </span>
                  )}
                </span>
                <span className="mill-time">Last data: {when(r.lastDataMs)}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
