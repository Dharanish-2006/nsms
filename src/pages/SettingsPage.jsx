import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { useAuth } from "../context/AuthContext";
import { useData } from "../context/DataContext";
import { fmtPhone } from "../lib/format";
import { disablePush, enablePush, pushState, pushSupport } from "../lib/push";
import { hpToKw, kwToHp, parseHp } from "../lib/motor";
import { PARAMS, fmtParam } from "../lib/params";
import { machinePhoto } from "../redesign/photo";
import "../redesign/settings.css";
import "../redesign/extra.css";

const clean = (s) => s.replace(/\s|-/g, "").replace(/^\+?91/, "");
const TYPES = [
  ["sheller", "Sheller"],
  ["whitener", "Whitener"],
  ["sortex", "Sortex"],
];

function PlantNamePanel() {
  const { plants, plant, renamePlant } = useData();
  const [target, setTarget] = useState(plant);
  const [name, setName] = useState(plant);
  const [msg, setMsg] = useState(null); // { ok, text }
  const [busy, setBusy] = useState(false);
  const pick = (p) => {
    setTarget(p);
    setName(p);
    setMsg(null);
  };
  const save = async () => {
    const next = name.trim().replace(/\s+/g, " ");
    if (!next) return setMsg({ ok: false, text: "Enter a plant name." });
    if (next === target)
      return setMsg({ ok: true, text: "That is already the plant name." });
    setBusy(true);
    try {
      const saved = await renamePlant(target, next);
      setTarget(saved);
      setName(saved);
      setMsg({ ok: true, text: "Plant name saved." });
    } catch (err) {
      setMsg({ ok: false, text: err.message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="x-panel plant-name-panel">
      <h2>Plant name</h2>
      <p className="panel-desc">
        {plants.length > 1
          ? "Choose a plant, then set its name."
          : "Set your plant's name."}
      </p>
      <div className="plant-name-form">
        {plants.length > 1 && (
          <>
            <label htmlFor="plant-name-plant">Plant</label>
            <select
              id="plant-name-plant"
              value={target}
              onChange={(e) => pick(e.target.value)}
            >
              {plants.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </>
        )}
        <label htmlFor="plant-name">Plant name</label>
        <input
          id="plant-name"
          type="text"
          maxLength={100}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && save()}
        />
        <button className="primary-btn" type="button" onClick={save} disabled={busy}>
          Save name
        </button>
        {msg && (
          <small className={msg.ok ? "form-note ok" : "form-note"} role="status">
            {msg.text}
          </small>
        )}
      </div>
    </section>
  );
}

function PasswordPanel() {
  const { changePassword } = useAuth();
  const [cur, setCur] = useState("");
  const [next, setNext] = useState("");
  const [conf, setConf] = useState("");
  const [errors, setErrors] = useState({});
  const [ok, setOk] = useState(false);
  const submit = async () => {
    setOk(false);
    const er = {};
    if (!cur) er.cur = "Enter your current password";
    if (next.length < 8) er.next = "Use at least 8 characters";
    if (conf !== next) er.conf = "Passwords do not match";
    setErrors(er);
    if (Object.keys(er).length) return;
    const err = await changePassword(cur, next);
    if (err) return setErrors({ cur: err });
    setCur("");
    setNext("");
    setConf("");
    setOk(true);
  };
  const field = (id, label, value, set, key, auto) => (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="password"
        autoComplete={auto}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
      {errors[key] && <small className="form-note">{errors[key]}</small>}
    </div>
  );
  return (
    <section className="x-panel">
      <h2>Change password</h2>
      <p className="panel-desc">
        Use at least 8 characters. You stay signed in on this device.
      </p>
      <form onSubmit={(e) => e.preventDefault()}>
        <div className="field-grid">
          {field("current", "Current password", cur, setCur, "cur", "current-password")}
          {field("new-password", "New password", next, setNext, "next", "new-password")}
          {field(
            "confirm",
            "Confirm new password",
            conf,
            setConf,
            "conf",
            "new-password",
          )}
        </div>
        <button type="button" className="primary-btn" onClick={submit}>
          Update password
        </button>
        {ok && (
          <small className="form-note ok" role="status">
            Password updated.
          </small>
        )}
      </form>
    </section>
  );
}

function MachineRow({ m }) {
  const { saveMachineName, saveMotorRating } = useData();
  const hp = m.ratedKw ? kwToHp(m.ratedKw) : null;
  const [mode, setMode] = useState(null); // "name" | "hp"
  const [text, setText] = useState("");
  const [pending, setPending] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const close = () => {
    setMode(null);
    setPending(null);
    setError("");
  };
  const run = async (fn) => {
    setBusy(true);
    setError("");
    try {
      await fn();
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const saveName = async (e) => {
    e.preventDefault();
    const name = text.trim();
    if (!name) return setError("Enter a machine name.");
    if (name === m.name) return close();
    if (await run(() => saveMachineName(m.id, { name }))) close();
  };
  const saveHp = (e) => {
    e.preventDefault();
    const v = parseHp(text);
    if (v === null) return setError("Enter HP above 0, with at most one decimal.");
    if (v === hp) return close();
    setError("");
    setPending(v);
  };
  return (
    <div className="machine-row">
      <img src={machinePhoto(m)} alt="" loading="lazy" />
      <div className="machine-settings">
        <div className="machine-main">
          {mode === "name" ? (
            <form className="inline-form" onSubmit={saveName}>
              <input
                autoFocus
                aria-label={`New name for ${m.name}`}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => e.key === "Escape" && close()}
              />
              <button type="submit" className="text-btn primary" disabled={busy}>
                Save
              </button>
              <button type="button" className="text-btn" onClick={close}>
                Cancel
              </button>
            </form>
          ) : (
            <>
              <div className="x-machine-name">
                <strong>{m.name}</strong>
              </div>
              <button
                type="button"
                className="text-btn"
                aria-label={`Rename ${m.name}`}
                onClick={() => {
                  setText(m.name);
                  setError("");
                  setMode("name");
                }}
              >
                Rename
              </button>
              <select
                aria-label={`Machine type for ${m.name}`}
                value={m.type}
                disabled={busy}
                onChange={(e) =>
                  run(() => saveMachineName(m.id, { type: e.target.value }))
                }
              >
                {TYPES.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </>
          )}
        </div>
        <div className="machine-hp">
          {m.type === "sortex" ? (
            <span>Not applicable</span>
          ) : mode === "hp" && pending !== null ? (
            <div
              className="inline-form"
              role="alertdialog"
              aria-label="Confirm HP change"
            >
              <span>
                Change from {hp ?? "--"} HP to <b>{pending} HP</b>?
              </span>
              <button
                type="button"
                className="text-btn primary"
                disabled={busy}
                onClick={async () => {
                  if (await run(() => saveMotorRating(m.id, hpToKw(pending)))) close();
                }}
              >
                Confirm
              </button>
              <button type="button" className="text-btn" onClick={() => setPending(null)}>
                Back
              </button>
            </div>
          ) : mode === "hp" ? (
            <form className="inline-form" onSubmit={saveHp}>
              <input
                autoFocus
                inputMode="decimal"
                aria-label={`Motor HP for ${m.name}`}
                value={text}
                onChange={(e) => setText(e.target.value)}
                onKeyDown={(e) => e.key === "Escape" && close()}
              />
              <span>HP</span>
              <button type="submit" className="text-btn primary">
                Save
              </button>
              <button type="button" className="text-btn" onClick={close}>
                Cancel
              </button>
            </form>
          ) : (
            <>
              <span>{hp === null ? "-- HP" : `${hp} HP`}</span>
              <button
                type="button"
                className="text-btn"
                aria-label={`Change motor HP for ${m.name}`}
                onClick={() => {
                  setText(hp === null ? "" : String(hp));
                  setError("");
                  setMode("hp");
                }}
              >
                Edit
              </button>
            </>
          )}
        </div>
        {error && (
          <small className="form-note" role="alert">
            {error}
          </small>
        )}
      </div>
    </div>
  );
}

function MachinesPanel() {
  const { machines, plant } = useData();
  return (
    <section className="x-panel machines-panel">
      <h2>Machines</h2>
      <p className="panel-desc">Rename a machine, set its type and motor HP. · {plant}</p>
      <div className="x-machine-list">
        {machines.map((m) => (
          <MachineRow key={m.id} m={m} />
        ))}
      </div>
    </section>
  );
}

function PushPanel() {
  const [config, setConfig] = useState(null);
  const [state, setState] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null); // { ok, text }

  const load = useCallback(async () => {
    try {
      const [c, st] = await Promise.all([api.push.config(), pushState()]);
      return [c, st];
    } catch {
      return [
        { enabled: false },
        { support: pushSupport(), permission: "default", subscribed: false },
      ];
    }
  }, []);
  const apply = ([c, st]) => {
    setConfig(c);
    setState(st);
  };
  const refresh = async () => apply(await load());
  useEffect(() => {
    let live = true;
    load().then((r) => live && apply(r));
    return () => {
      live = false;
    };
  }, [load]);

  const run = async (fn, okText) => {
    setBusy(true);
    setMsg(null);
    try {
      await fn();
      setMsg(okText ? { ok: true, text: okText } : null);
    } catch (err) {
      setMsg({ ok: false, text: err.message || "Something went wrong." });
    }
    setBusy(false);
    refresh();
  };
  // In the Android app the test is delayed so the app can be closed first: Android shows
  // no pop-up while the app is open.
  const native = state?.support === "native";
  const test = () =>
    run(
      async () => {
        const r = await api.push.test(native ? { delay: 10 } : undefined);
        if (!r.sent)
          throw new Error(
            "Nothing was sent. Turn notifications on for this phone first.",
          );
      },
      native
        ? "Test scheduled. Press the Home button now; it arrives in about 10 seconds."
        : "Test sent. It should arrive in a few seconds.",
    );

  let body;
  if (!config || !state) {
    body = <p className="panel-desc">Checking…</p>;
  } else if (state.support === "needs-install") {
    body = (
      <p className="panel-desc">
        On iPhone, first tap Share, then Add to Home Screen, and open RicemillMart from
        the new icon. Then come back here to turn notifications on.
      </p>
    );
  } else if (state.support === "unsupported") {
    body = <p className="panel-desc">This browser cannot show notifications.</p>;
  } else if (!config.enabled) {
    body = (
      <p className="panel-desc">
        Phone notifications are not switched on for this site yet.
      </p>
    );
  } else if (state.permission === "denied") {
    body = (
      <p className="panel-desc">
        Notifications are blocked. Allow them for this site in your browser settings, then
        come back.
      </p>
    );
  } else {
    body = (
      <>
        <p className="panel-desc">
          {state.subscribed
            ? "This phone gets an alert as soon as a machine goes past a limit, even when the app is closed."
            : "Get an alert on this phone as soon as a machine goes past a limit, even when the app is closed."}
        </p>
        <div className="push-actions">
          {state.subscribed ? (
            <>
              <button
                className="secondary-btn"
                type="button"
                disabled={busy}
                onClick={test}
              >
                Send a test
              </button>
              <button
                className="secondary-btn"
                type="button"
                disabled={busy}
                onClick={() => run(disablePush, "Notifications are off for this phone.")}
              >
                Turn off
              </button>
            </>
          ) : (
            <button
              className="primary-btn"
              type="button"
              disabled={busy}
              onClick={() =>
                run(() => enablePush(config), "Notifications are on for this phone.")
              }
            >
              Turn on for this phone
            </button>
          )}
        </div>
      </>
    );
  }
  return (
    <section className="x-panel push-panel">
      <h2>Phone notifications</h2>
      {body}
      {msg && (
        <p className={msg.ok ? "push-ok" : "push-err"} role="status">
          {msg.text}
        </p>
      )}
    </section>
  );
}

function PhonePanel() {
  const { phones, savePhone, removePhone } = useData();
  const [editId, setEditId] = useState(null);
  const [editVal, setEditVal] = useState("");
  const [confirmId, setConfirmId] = useState(null);
  const [newVal, setNewVal] = useState("");
  const [error, setError] = useState("");
  const valid = (v) => /^\d{10}$/.test(clean(v));
  const confirming = phones.find((p) => p.id === confirmId);
  const run = async (fn) => {
    try {
      await fn();
      setError("");
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    }
  };
  const add = async () => {
    if (!valid(newVal)) return setError("Enter a valid 10-digit number");
    if (phones.some((p) => p.digits === clean(newVal)))
      return setError("That number is already added");
    const saved = await run(() =>
      savePhone({
        digits: clean(newVal),
        label: phones.length ? "Alert contact" : "Primary contact",
      }),
    );
    if (saved) setNewVal("");
  };
  return (
    <section className="x-panel">
      <h2>Alert phone numbers</h2>
      <p className="panel-desc">These numbers receive alert messages.</p>
      {phones.map((p) => (
        <div className="phone-line" key={p.id}>
          <span className="x-phone-icon" aria-hidden="true">
            <svg
              viewBox="0 0 24 24"
              width="16"
              height="16"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1 1 .4 1.9.7 2.8a2 2 0 0 1-.5 2.1L8 9.9a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.8.7a2 2 0 0 1 1.7 2z" />
            </svg>
          </span>
          {editId === p.id ? (
            <div className="inline-form">
              <input
                autoFocus
                aria-label="Phone number"
                value={editVal}
                onChange={(e) => setEditVal(e.target.value)}
              />
              <button
                type="button"
                className="text-btn primary"
                onClick={async () => {
                  if (!valid(editVal)) return setError("Enter a valid 10-digit number");
                  if (await run(() => savePhone({ ...p, digits: clean(editVal) })))
                    setEditId(null);
                }}
              >
                Save
              </button>
              <button type="button" className="text-btn" onClick={() => setEditId(null)}>
                Cancel
              </button>
            </div>
          ) : (
            <>
              <div className="phone-copy">
                <strong>{fmtPhone(p.digits)}</strong>
                <span>{p.label}</span>
              </div>
              <button
                type="button"
                className="text-btn"
                onClick={() => {
                  setEditId(p.id);
                  setEditVal(p.digits);
                  setError("");
                }}
              >
                Edit
              </button>
              <button
                type="button"
                className="text-btn"
                onClick={() => setConfirmId(p.id)}
              >
                Remove
              </button>
            </>
          )}
        </div>
      ))}
      {confirming && (
        <div className="settings-confirm">
          <strong>Remove {fmtPhone(confirming.digits)}?</strong>
          <span>This number will stop receiving alerts.</span>
          <button type="button" className="text-btn" onClick={() => setConfirmId(null)}>
            Keep
          </button>
          <button
            type="button"
            className="text-btn"
            onClick={async () => {
              await run(() => removePhone(confirming.id));
              setConfirmId(null);
            }}
          >
            Yes, remove
          </button>
        </div>
      )}
      <div className="phone-entry">
        <label className="x-sr-only" htmlFor="phone">
          New phone number
        </label>
        <input
          id="phone"
          type="tel"
          inputMode="tel"
          placeholder="New phone number"
          value={newVal}
          onChange={(e) => setNewVal(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
        />
        <button className="secondary-btn" type="button" onClick={add}>
          ＋ Add number
        </button>
      </div>
      {error && (
        <small className="form-note" role="alert">
          {error}
        </small>
      )}
    </section>
  );
}

const parseLimit = (s) => (s.trim() === "" ? NaN : Number(s));

function ThresholdPanel() {
  const { thresholds, saveThreshold, removeThreshold, machines } = useData();
  const blank = { param: "powerFactor", machineId: "all", limit: "" };
  const [form, setForm] = useState(blank);
  const [editId, setEditId] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const nameOf = (id) =>
    id === "all" ? "All machines" : (machines.find((m) => m.id === id)?.name ?? id);
  const submit = async () => {
    const limit = parseLimit(form.limit);
    if (!Number.isFinite(limit) || limit <= 0) return setError("Enter a limit above 0.");
    setBusy(true);
    try {
      await saveThreshold({
        id: editId ?? undefined,
        param: form.param,
        machineId: form.machineId,
        limit,
      });
      setEditId(null);
      setForm(blank);
      setError("");
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };
  const remove = async (id) => {
    if (!window.confirm("Delete this threshold?")) return;
    try {
      await removeThreshold(id);
      setError("");
    } catch (err) {
      setError(err.message);
    }
  };
  const edit = (t) => {
    setEditId(t.id);
    setError("");
    setForm({
      param: t.param,
      machineId: t.machineId,
      limit: String(t.limit),
    });
  };
  return (
    <section className="x-panel threshold-panel">
      <h2>{editId ? "Edit threshold" : "Add threshold"}</h2>
      <p className="panel-desc">Choose an alert and set when it should turn on.</p>
      <form className="x-threshold-form" onSubmit={(e) => e.preventDefault()}>
        <label>
          Alert type
          <select
            aria-label="Alert type"
            value={form.param}
            onChange={(e) => setForm({ ...form, param: e.target.value })}
          >
            {Object.keys(PARAMS).map((p) => (
              <option key={p} value={p}>
                {PARAMS[p].label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Apply to
          <select
            aria-label="Machines"
            value={form.machineId}
            onChange={(e) => setForm({ ...form, machineId: e.target.value })}
          >
            <option value="all">All machines</option>
            {machines.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          {PARAMS[form.param].dir === "above" ? "Alert when above" : "Alert when below"}
          <input
            type="text"
            inputMode="decimal"
            placeholder={PARAMS[form.param].hint}
            aria-label="Limit"
            value={form.limit}
            onChange={(e) => setForm({ ...form, limit: e.target.value })}
          />
        </label>
        <button className="primary-btn" type="button" onClick={submit} disabled={busy}>
          {editId ? "Save changes" : "Add threshold"}
        </button>
        {editId && (
          <button
            className="secondary-btn"
            type="button"
            onClick={() => {
              setEditId(null);
              setForm(blank);
              setError("");
            }}
          >
            Cancel
          </button>
        )}
      </form>
      {error && (
        <small className="form-note" role="alert">
          {error}
        </small>
      )}
      <div className="saved-thresholds">
        <h3>Saved thresholds</h3>
        {thresholds.length === 0 && (
          <p className="panel-desc">No thresholds saved yet.</p>
        )}
        {thresholds.map((t) => (
          <article className="threshold-rule" key={t.id}>
            <div>
              <strong>
                {PARAMS[t.param].label} · {nameOf(t.machineId)}
              </strong>
              <span>
                {PARAMS[t.param].dir === "above" ? "Above" : "Below"}{" "}
                {fmtParam(t.param, t.limit)}
              </span>
            </div>
            <div className="rule-actions">
              <button type="button" className="text-btn" onClick={() => edit(t)}>
                Edit
              </button>
              <button type="button" className="text-btn" onClick={() => remove(t.id)}>
                Delete
              </button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}

function DeleteAccountPanel() {
  const { deleteAccount } = useAuth();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (!password) return setError("Enter your password to confirm.");
    setBusy(true);
    const err = await deleteAccount(password);
    setBusy(false);
    if (err) setError(err);
  };
  return (
    <section className="x-panel delete-card">
      <h2>Delete account</h2>
      <p className="panel-desc">
        Permanently deletes your account, alert settings, alert history, phone numbers and
        notification devices. This cannot be undone. See the{" "}
        <Link to="/delete-account">deletion details</Link> and our{" "}
        <Link to="/privacy">privacy policy</Link>.
      </p>
      {!open ? (
        <button className="danger-btn" type="button" onClick={() => setOpen(true)}>
          Delete my account…
        </button>
      ) : (
        <div className="field">
          <label htmlFor="del-pass">Enter your password to confirm</label>
          <input
            id="del-pass"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value);
              setError("");
            }}
          />
          {error && (
            <small className="form-note" role="alert">
              {error}
            </small>
          )}
          <div className="delete-actions">
            <button className="danger-btn" type="button" disabled={busy} onClick={submit}>
              {busy ? "Deleting…" : "Delete permanently"}
            </button>
            <button
              className="secondary-btn"
              type="button"
              onClick={() => {
                setOpen(false);
                setPassword("");
                setError("");
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

export default function SettingsPage() {
  const { logout } = useAuth();
  return (
    <main className="x-settings-page" id="main">
      <section className="head">
        <div>
          <h1>Settings</h1>
          <div className="intro">Manage your mill, machines and alert thresholds.</div>
        </div>
      </section>
      <div className="settings-grid">
        <div className="stack">
          <PlantNamePanel />
          <PasswordPanel />
          <MachinesPanel />
        </div>
        <div className="stack">
          <PushPanel />
          <PhonePanel />
          <ThresholdPanel />
          <section className="x-panel logout-card">
            <h2>Log out</h2>
            <p>End your session on this device. You will be asked to confirm.</p>
            <button
              className="secondary-btn"
              type="button"
              onClick={() => window.confirm("Log out of this device?") && logout()}
            >
              Log out
            </button>
          </section>
          <DeleteAccountPanel />
        </div>
      </div>
    </main>
  );
}
