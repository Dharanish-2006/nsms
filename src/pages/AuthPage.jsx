import { icons } from "../assets";
import { intro } from "../content/smartMilling";
import logo from "../assets/images/logo.png";
import { useState } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import { Field } from "../components/Field";
import { OtpVerify } from "../components/OtpVerify";
import { config } from "../config";
import { useAuth } from "../context/AuthContext";
import { useSeo } from "../lib/seo";
function CompanyPanel() {
  return (
    <section className="company-panel">
      <div className="auth-brand">
        <img className="auth-logo" src={logo} alt="RicemillMart.com" />
      </div>
      <div className="company-copy">
        <h1>{config.company.name}</h1>
        <h2 className="company-title">{intro.title}</h2>
        <p className="company-tagline">{intro.tagline}</p>
        <p>
          <Link to="/">Learn more about the Smart Milling System</Link>
        </p>
      </div>
    </section>
  );
}
const sessionTime = (ms) =>
  new Date(ms).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

function LoginForm() {
  const { login } = useAuth();
  const navigate = useNavigate();
  const from = useLocation().state?.from ?? "/";
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [limit, setLimit] = useState(null);
  const attempt = async (logoutSessionId) => {
    setBusy(true);
    const res = await login(username, password, logoutSessionId);
    setBusy(false);
    if (res && typeof res === "object") {
      setError("");
      return setLimit(res);
    }
    if (res) {
      setLimit(null);
      return setError(res);
    }
    navigate(from, { replace: true });
  };
  const submit = (e) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      return setError("Enter your username and password.");
    }
    return attempt();
  };
  if (limit) {
    return (
      <section className="auth-card session-limit" aria-labelledby="session-limit-title">
        <h2 id="session-limit-title">
          {(limit.limit ?? 1) === 1
            ? "Already signed in on another device"
            : `Already signed in on ${limit.limit} devices`}
        </h2>
        <p>
          {(limit.limit ?? 1) === 1
            ? "This login can be used on one device at a time. Log out there to continue here, or ask your administrator for another login."
            : `This account can be signed in on ${limit.limit} devices at once. Log out one of them to continue here.`}
        </p>
        <ul className="session-list">
          {limit.sessions.map((s) => (
            <li key={s.id}>
              <div>
                <strong>{s.device}</strong>
                <span>Signed in {sessionTime(s.createdAt)}</span>
                <span>Last active {sessionTime(s.lastUsedAt)}</span>
              </div>
              <button
                type="button"
                className="secondary-button"
                disabled={busy}
                onClick={() => attempt(s.id)}
              >
                Log out
              </button>
            </li>
          ))}
        </ul>
        {error && (
          <p className="session-error" role="alert">
            {error}
          </p>
        )}
        <button type="button" className="link-button" onClick={() => setLimit(null)}>
          Back to sign in
        </button>
      </section>
    );
  }
  return (
    <form className="auth-card" onSubmit={submit} noValidate>
      <h2>Sign in</h2>
      <p>Use your mill account to continue.</p>
      <Field
        label="Username"
        value={username}
        onChange={setUsername}
        autoComplete="username"
        placeholder={"your username"}
      />
      <Field
        label="Password"
        type="password"
        placeholder={"********"}
        icon={icons.fieldLock}
        value={password}
        onChange={setPassword}
        autoComplete="current-password"
        error={error}
      />
      <button className="primary-button" type="submit" disabled={busy}>
        {busy ? "Signing in…" : "Sign in"}
      </button>
      <p className="auth-switch">
        New here? <Link to="/register">Create an account</Link>
      </p>
      <p className="auth-switch">
        {config.packagesEnabled && (
          <>
            <Link to="/packages">Packages</Link> ·{" "}
          </>
        )}
        <Link to="/privacy">Privacy policy</Link>
      </p>
    </form>
  );
}
function fieldFor(message) {
  if (/password/i.test(message)) return "password";
  if (/email/i.test(message)) return "email";
  return "username";
}

function RegisterForm() {
  const { register } = useAuth();
  const [f, setF] = useState({
    fullName: "",
    username: "",
    email: "",
    password: "",
    confirm: "",
  });
  const [errors, setErrors] = useState({});
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [emailToken, setEmailToken] = useState(null);
  const set = (k) => (v) => setF((p) => ({ ...p, [k]: v }));
  const submit = async (e) => {
    e.preventDefault();
    const er = {};
    if (f.username.trim().length < 3) er.username = "At least 3 characters";
    if (!/^\S+@\S+\.\S+$/.test(f.email)) er.email = "Enter a valid email";
    if (!emailToken) er.email ||= "Verify your email with the OTP";
    if (f.password.length < 8) er.password = "Use at least 8 characters";
    if (f.confirm !== f.password) er.confirm = "Passwords do not match";
    setErrors(er);
    if (Object.keys(er).length) return;
    setBusy(true);
    const { confirm: _c, ...rest } = f;
    const err = await register({
      ...rest,
      fullName: f.username.trim(),
      role: "user",
      emailToken,
    });
    setBusy(false);
    if (err) return setErrors({ [fieldFor(err)]: err, form: err });
    setDone(true);
  };
  if (done)
    return (
      <div className="auth-card register">
        <h2>Request sent</h2>
        <p>
          Your account was created. An administrator needs to approve it before you can
          sign in.
        </p>
        <Link className="primary-button as-link" to="/login">
          Back to sign in
        </Link>
      </div>
    );
  return (
    <form className="auth-card register" onSubmit={submit} noValidate>
      <h2>Create account</h2>
      <p>Plant owners register here. An administrator approves new accounts.</p>
      <div className="form-grid">
        <Field
          label="Username"
          placeholder={"your name"}
          value={f.username}
          onChange={set("username")}
          error={errors.username}
          autoComplete="username"
        />
      </div>
      <OtpVerify
        channel="email"
        label="Email"

        icon={icons.fieldMail}
        value={f.email}
        onChange={set("email")}
        target={f.email.trim()}
        valid={/^\S+@\S+\.\S+$/.test(f.email.trim())}
        verified={Boolean(emailToken)}
        onVerified={setEmailToken}
        error={errors.email}
        autoComplete="email"
      />
      <Field
        label="Password"
        type="password"
        icon={icons.fieldLock}
        value={f.password}
        onChange={set("password")}
        error={errors.password}
        autoComplete="new-password"
      />
      <Field
        label="Confirm password"
        type="password"
        icon={icons.fieldLock}
        value={f.confirm}
        onChange={set("confirm")}
        error={errors.confirm}
        autoComplete="new-password"
      />
      {errors.form && (
        <small className="form-error" role="alert">
          {errors.form}
        </small>
      )}
      <button className="primary-button" type="submit" disabled={busy}>
        {busy ? "Creating…" : "Create account"}
      </button>
      <p className="auth-switch">
        Already registered? <Link to="/login">Back to sign in</Link>
      </p>
      <p className="auth-switch">
        By creating an account you agree to our <Link to="/privacy">privacy policy</Link>.
      </p>
    </form>
  );
}
export default function AuthPage({ mode }) {
  const { user, ready } = useAuth();
  useSeo({
    title: mode === "login" ? "Sign in | RicemillMart" : "Create account | RicemillMart",
    path: mode === "login" ? "/login" : "/register",
    index: false,
  });
  if (ready && user)
    return <Navigate to={user.role === "admin" ? "/admin" : "/"} replace />;
  return (
    <div className="auth-layout">
      <CompanyPanel />
      <div className="auth-form-wrap">
        {mode === "login" ? <LoginForm /> : <RegisterForm />}
      </div>
    </div>
  );
}
