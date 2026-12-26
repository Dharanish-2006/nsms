import { useState } from "react";
import { api } from "../../api";
import { act, useLoad } from "./useLoad";
import { Notice, Pill, when } from "./ui";

const EMPTY = { fullName: "", email: "" };

// Extra logins for one mill owner. Each sub-account signs in on its own (one device at a time)
// and works on the owner's mills. The count is what the owner has bought.
export default function SubAccountsDialog({ owner, onClose }) {
  const { data, error, reload } = useLoad(
    () => api.admin.subAccounts(owner.id),
    [owner.id],
  );
  const [limit, setLimit] = useState(null);
  const [form, setForm] = useState(EMPTY);
  const [creds, setCreds] = useState(null); // shown once, right after creating or resetting
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async (fn) => {
    setBusy(true);
    let result = null;
    const err = await act(async () => {
      result = await fn();
    }, reload);
    setBusy(false);
    setMsg(err);
    return err ? null : (result ?? true);
  };
  const copyCreds = async () => {
    const text = `Username: ${creds.username}
Password: ${creds.password}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  const shownLimit = limit ?? data?.limit ?? 0;
  const used = data?.accounts.length ?? 0;
  const set = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  return (
    <div className="adm-backdrop" role="presentation" onClick={onClose}>
      <div
        className="adm-dialog adm-sub-dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Sub-accounts"
        onClick={(e) => e.stopPropagation()}
      >
        <h2>Sub-accounts</h2>
        <p>
          {owner.fullName || owner.username} (@{owner.username}). Every login can be used
          on one device at a time. A sub-account works on this owner&apos;s mills and
          counts against the number they have bought.
        </p>
        {error && <Notice error={error} />}

        <div className="adm-sub-limit">
          <label className="adm-field">
            Sub-accounts bought
            <input
              type="number"
              min={used}
              max={50}
              value={shownLimit}
              onChange={(e) => setLimit(Number(e.target.value))}
            />
          </label>
          <button
            type="button"
            className="adm-btn"
            disabled={busy || shownLimit === data?.limit}
            onClick={() => run(() => api.admin.setSubAccountLimit(owner.id, shownLimit))}
          >
            Save count
          </button>
          <span className="adm-note">
            {used} of {data?.limit ?? 0} used
          </span>
        </div>

        {used > 0 && (
          <ul className="adm-sub-list">
            {data.accounts.map((a) => (
              <li key={a.id}>
                <div>
                  <strong>{a.fullName || a.username}</strong>
                  <small>
                    @{a.username}
                    {a.email ? ` · ${a.email}` : ""} · created {when(a.createdAt)}
                  </small>
                  <span>
                    <Pill
                      value={a.active ? "active" : "disconnected"}
                      label={a.active ? "enabled" : "disabled"}
                    />{" "}
                    {a.signedIn && <Pill value="online" label="signed in" />}
                  </span>
                </div>
                <div className="adm-actions inline">
                  <button
                    type="button"
                    className="adm-btn"
                    disabled={busy}
                    onClick={() =>
                      run(() => api.admin.updateSubAccount(a.id, { active: !a.active }))
                    }
                  >
                    {a.active ? "Disable" : "Enable"}
                  </button>
                  <button
                    type="button"
                    className="adm-btn"
                    disabled={busy}
                    onClick={async () => {
                      if (
                        !window.confirm(
                          `Make a new password for ${a.username}? The old one stops working.`,
                        )
                      )
                        return;
                      const r = await run(() =>
                        api.admin.updateSubAccount(a.id, { generatePassword: true }),
                      );
                      if (r?.password) {
                        setCreds({ username: a.username, password: r.password });
                        setCopied(false);
                      }
                    }}
                  >
                    New password
                  </button>
                  <button
                    type="button"
                    className="adm-btn danger"
                    disabled={busy}
                    onClick={() =>
                      window.confirm(`Remove ${a.username}? This cannot be undone.`) &&
                      run(() => api.admin.removeSubAccount(a.id))
                    }
                  >
                    Remove
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {creds && (
          <div className="adm-creds" role="status">
            <strong>Login for the owner. Shown only now.</strong>
            <code>Username: {creds.username}</code>
            <code>Password: {creds.password}</code>
            <button type="button" className="adm-btn" onClick={copyCreds}>
              {copied ? "Copied" : "Copy"}
            </button>
          </div>
        )}
        <form
          className="adm-sub-form"
          onSubmit={async (e) => {
            e.preventDefault();
            const r = await run(() => api.admin.createSubAccount(owner.id, form));
            if (r?.password) {
              setCreds({ username: r.username, password: r.password });
              setCopied(false);
              setForm(EMPTY);
            }
          }}
        >
          <h3>Add a sub-account</h3>
          {used >= (data?.limit ?? 0) && (
            <p className="adm-note">
              No places left. Raise the count above after the owner buys more.
            </p>
          )}
          <p className="adm-note">The username and password are made for you.</p>
          <label className="adm-field">
            Name (optional)
            <input value={form.fullName} onChange={set("fullName")} />
          </label>
          <label className="adm-field">
            Email (optional)
            <input type="email" value={form.email} onChange={set("email")} />
          </label>
          <button
            className="adm-btn primary"
            disabled={busy || used >= (data?.limit ?? 0)}
          >
            Create sub-account
          </button>
        </form>
        <Notice error={msg} />
        <div className="adm-actions">
          <button type="button" className="adm-btn" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
