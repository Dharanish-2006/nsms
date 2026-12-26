import { useState } from "react";
import { api } from "../../api";
import { ErrorPanel } from "../../components/PageState";
import { act, useLoad } from "./useLoad";
import { Notice, Table } from "./ui";

// Which district each mill is in. District and state owners only see mills placed here.
export default function AdminMills() {
  const { data, error, reload } = useLoad(() => api.admin.plants(), []);
  const [msg, setMsg] = useState("");
  const [q, setQ] = useState("");
  if (error) return <ErrorPanel message={error} onRetry={reload} />;
  const locations = data?.locations ?? {};
  const states = Object.keys(locations);

  const save = async (p, state, district) => {
    setMsg(
      (await act(() => api.admin.setPlantLocation(p.id, state, district), reload)) || "",
    );
  };
  const rows = (data?.plants ?? [])
    .filter((p) =>
      `${p.name} ${p.owner?.username ?? ""}`.toLowerCase().includes(q.toLowerCase()),
    )
    .map((p) => [
      <strong key="n">{p.name}</strong>,
      p.owner ? p.owner.fullName || p.owner.username : "—",
      <select
        key="d"
        aria-label={`District for ${p.name}`}
        value={p.district ? `${p.state}|${p.district}` : ""}
        onChange={(e) => {
          const [s, d] = e.target.value.split("|");
          save(p, s ?? "", d ?? "");
        }}
      >
        <option value="">Not set</option>
        {states.map((s) => (
          <optgroup key={s} label={s}>
            {locations[s].map((d) => (
              <option key={d} value={`${s}|${d}`}>
                {d}
              </option>
            ))}
          </optgroup>
        ))}
      </select>,
    ]);
  return (
    <>
      <h1>Mill locations</h1>
      <p className="adm-note">
        Pick the district of each mill. District and state owners see a mill only after
        this is set.
      </p>
      <div className="adm-toolbar">
        <input
          className="adm-search"
          type="search"
          placeholder="Search mill or owner"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      <section className="adm-card">
        <Table
          head={["Mill", "Owner", "District"]}
          rows={rows}
          empty={data ? "No mills yet." : "Loading…"}
        />
      </section>
      <Notice error={msg} />
    </>
  );
}
