import { useState } from "react";
import { api } from "../../api";
import { ErrorPanel } from "../../components/PageState";
import { act, useLoad } from "./useLoad";
import { Notice, Pill, Table, when } from "./ui";

const EMPTY = {
  role: "district_owner",
  username: "",
  fullName: "",
  email: "",
  password: "",
  state: "",
  district: "",
};

const roleName = (r) => (r === "state_owner" ? "State owner" : "District owner");

// District and state owners can look at every mill in their area but change nothing.
export default function AdminAreaOwners() {
  const { data, error, reload } = useLoad(() => api.admin.viewers(), []);
  const [form, setForm] = useState(EMPTY);
  const [resetting, setResetting] = useState(null);
  const [newPass, setNewPass] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);
  if (error) return <ErrorPanel message={error} onRetry={reload} />;
  const locations = data?.locations ?? {};
  const states = Object.keys(locations);
  const state = form.state || states[0] || "";
  const districts = locations[state] ?? [];
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const run = async (fn) => {
    setBusy(true);
    const err = await act(fn, reload);
    setBusy(false);
    setMsg(err);
    return !err;
  };

  const rows = (data?.accounts ?? []).map((a) => [
    <>
      <strong>{a.fullName || a.username}</strong>
      <br />
      <small>@{a.username}</small>
    </>,
    roleName(a.role),
    a.role === "state_owner" ? a.state : `${a.district}, ${a.state}`,
    <>
      <Pill
        value={a.active ? "active" : "disconnected"}
        label={a.active ? "enabled" : "disabled"}
      />{" "}
      {a.signedIn && <Pill value="online" label="signed in" />}
    </>,
    when(a.createdAt),
    resetting === a.id ? (
      <div className="adm-sub-reset" key="r">
        <input
          type="text"
          autoComplete="off"
          placeholder="New password"
          value={newPass}
          onChange={(e) => setNewPass(e.target.value)}
        />
        <button
          type="button"
          className="adm-btn primary"
          disabled={busy || !newPass}
          onClick={async () => {
            if (await run(() => api.admin.updateViewer(a.id, { password: newPass }))) {
              setResetting(null);
              setNewPass("");
            }
          }}
        >
          Set
        </button>
      </div>
    ) : (
      <div className="adm-actions inline" key="a">
        <button
          type="button"
          className="adm-btn"
          disabled={busy}
          onClick={() => run(() => api.admin.updateViewer(a.id, { active: !a.active }))}
        >
          {a.active ? "Disable" : "Enable"}
        </button>
        <button type="button" className="adm-btn" onClick={() => setResetting(a.id)}>
          Reset password
        </button>
        <button
          type="button"
          className="adm-btn danger"
          disabled={busy}
          onClick={() =>
            window.confirm(`Remove ${a.username}? This cannot be undone.`) &&
            run(() => api.admin.removeViewer(a.id))
          }
        >
          Remove
        </button>
      </div>
    ),
  ]);

  return (
    <>
      <h1>District &amp; state owners</h1>
      <p className="adm-note">
        They sign in with their own login (one device at a time) and can look at every
        mill in their district or state: dashboards, reports and alerts. They cannot
        change anything. A mill appears for them once it has a district under Mill
        locations.
      </p>
      <section className="adm-card">
        <Table
          head={["Person", "Level", "Covers", "Status", "Created", "Actions"]}
          rows={rows}
          empty={data ? "No district or state owners yet." : "Loading…"}
        />
      </section>
      <section className="adm-card">
        <form
          className="adm-form"
          onSubmit={async (e) => {
            e.preventDefault();
            const body = {
              ...form,
              state,
              district:
                form.role === "district_owner" ? form.district || districts[0] : "",
            };
            if (await run(() => api.admin.createViewer(body))) setForm(EMPTY);
          }}
        >
          <h2>Add an owner</h2>
          <label className="adm-field">
            Level
            <select value={form.role} onChange={set("role")}>
              <option value="district_owner">District owner</option>
              <option value="state_owner">State owner</option>
            </select>
          </label>
          <label className="adm-field">
            State
            <select
              value={state}
              onChange={(e) => setForm({ ...form, state: e.target.value, district: "" })}
            >
              {states.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
          {form.role === "district_owner" && (
            <label className="adm-field">
              District
              <select
                value={form.district || districts[0] || ""}
                onChange={set("district")}
              >
                {districts.map((d) => (
                  <option key={d}>{d}</option>
                ))}
              </select>
            </label>
          )}
          <label className="adm-field">
            Username
            <input
              value={form.username}
              onChange={set("username")}
              required
              minLength={3}
            />
          </label>
          <label className="adm-field">
            Name (optional)
            <input value={form.fullName} onChange={set("fullName")} />
          </label>
          <label className="adm-field">
            Email (optional)
            <input type="email" value={form.email} onChange={set("email")} />
          </label>
          <label className="adm-field">
            Password
            <input
              type="text"
              autoComplete="off"
              value={form.password}
              onChange={set("password")}
              required
            />
          </label>
          <button className="adm-btn primary" disabled={busy || !states.length}>
            Create
          </button>
          <Notice error={msg} />
        </form>
      </section>
    </>
  );
}
