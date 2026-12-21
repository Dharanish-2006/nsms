import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../api";
import { config } from "../config";
import { isNative } from "../lib/push";
import logo from "../assets/images/logo.png";
import shellerImg from "../assets/machines/sheller.webp";
import whitenerImg from "../assets/machines/whitener.webp";
import sortexImg from "../assets/machines/color-sortex.webp";
import "./packages.css";

const WEBSITE = "https://ricemillmart.com";
const inr = (n) => `₹${Number(n).toLocaleString("en-IN")}`;

// Photos exist for some machines only; the rest get a neutral tile with their initials.
const PHOTOS = [
  [/sheller/i, shellerImg],
  [/whitener/i, whitenerImg],
  [/sortex/i, sortexImg],
];
const photoFor = (name) => PHOTOS.find(([re]) => re.test(name))?.[1] ?? null;

function Machine({ name }) {
  const src = photoFor(name);
  return (
    <li>
      {src ? (
        <img src={src} alt="" width="44" height="44" loading="lazy" />
      ) : (
        <span className="pk-tile" aria-hidden="true">
          {name
            .split(" ")
            .map((w) => w[0])
            .slice(0, 2)
            .join("")}
        </span>
      )}
      <span>{name}</span>
    </li>
  );
}

let checkoutScript;
function loadCheckout() {
  if (window.Razorpay) return Promise.resolve();
  checkoutScript ??= new Promise((resolve, reject) => {
    const el = document.createElement("script");
    el.src = "https://checkout.razorpay.com/v1/checkout.js";
    el.onload = resolve;
    el.onerror = () => {
      checkoutScript = undefined;
      reject(new Error("Could not load the payment window. Check your internet."));
    };
    document.head.appendChild(el);
  });
  return checkoutScript;
}

const EMPTY = {
  name: "",
  mobile: "",
  email: "",
  address: "",
  pincode: "",
  gstin: "",
  notes: "",
  website: "",
};

function OrderForm({ pkg, onDone }) {
  const [f, setF] = useState(EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pending, setPending] = useState(null); // an order waiting for payment
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));

  async function pay(order) {
    await loadCheckout();
    return new Promise((resolve) => {
      const rz = new window.Razorpay({
        key: order.keyId,
        subscription_id: order.subscriptionId,
        name: config.company.name,
        description: `${pkg.name}: ${inr(order.setupInr)} now, then ${inr(order.monthlyInr)} a month`,
        prefill: { name: f.name, email: f.email, contact: f.mobile },
        theme: { color: "#1e6b3c" },
        handler: async (res) => {
          try {
            await api.packages.verify(order.orderId, {
              paymentId: res.razorpay_payment_id,
              subscriptionId: res.razorpay_subscription_id,
              signature: res.razorpay_signature,
            });
            resolve("paid");
          } catch (e) {
            setError(
              (e.message || "We could not confirm the payment.") +
                " If money was taken, contact us and quote this order.",
            );
            resolve("failed");
          }
        },
        modal: { ondismiss: () => resolve("dismissed") },
      });
      rz.open();
    });
  }

  async function run(order) {
    setBusy(true);
    setError("");
    try {
      const result = await pay(order);
      if (result === "paid") onDone("paid");
      else if (result === "dismissed") {
        setPending(order);
        setError(
          "The payment was not completed. Your order is saved; you can try again.",
        );
      }
    } catch (e) {
      setPending(order);
      setError(e.message || "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  async function submit(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const order = await api.packages.order({ ...f, package: pkg.code });
      if (order.payOnline) {
        setBusy(false);
        await run(order);
      } else onDone("requested");
    } catch (err) {
      setError(err.message || "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="pk-form" onSubmit={submit} noValidate>
      <h2>Order {pkg.name}</h2>
      <p className="pk-price-line">
        {inr(pkg.setupInr)} once, then {inr(pkg.monthlyInr)} every month. You approve the
        monthly payment when you pay; the first monthly charge is 30 days later.
      </p>
      <div className="pk-grid">
        <label>
          Your name
          <input value={f.name} onChange={set("name")} autoComplete="name" required />
        </label>
        <label>
          Mobile number
          <input
            value={f.mobile}
            onChange={set("mobile")}
            inputMode="tel"
            autoComplete="tel"
            required
          />
        </label>
        <label>
          Email
          <input
            type="email"
            value={f.email}
            onChange={set("email")}
            autoComplete="email"
            required
          />
        </label>
        <label>
          Pincode
          <input
            value={f.pincode}
            onChange={set("pincode")}
            inputMode="numeric"
            maxLength={6}
            autoComplete="postal-code"
            required
          />
        </label>
        <label className="wide">
          Delivery address
          <textarea
            value={f.address}
            onChange={set("address")}
            rows={3}
            autoComplete="street-address"
            required
          />
        </label>
        <label>
          GSTIN (optional)
          <input value={f.gstin} onChange={set("gstin")} maxLength={15} />
        </label>
        <label>
          Notes (optional)
          <input value={f.notes} onChange={set("notes")} maxLength={1000} />
        </label>
        <input
          className="pk-trap"
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
          value={f.website}
          onChange={set("website")}
        />
      </div>
      {error && (
        <p className="pk-error" role="alert">
          {error}
        </p>
      )}
      <div className="pk-actions">
        {pending ? (
          <button
            type="button"
            className="pk-btn"
            disabled={busy}
            onClick={() => run(pending)}
          >
            {busy ? "Opening payment…" : "Try payment again"}
          </button>
        ) : (
          <button type="submit" className="pk-btn" disabled={busy}>
            {busy ? "Please wait…" : "Continue to payment"}
          </button>
        )}
      </div>
      <p className="pk-small">
        Payments are handled by Razorpay. We never see your card or UPI details. See our{" "}
        <Link to="/privacy">privacy policy</Link>.
      </p>
    </form>
  );
}

export default function PackagesPage() {
  const [params] = useSearchParams();
  const [data, setData] = useState(null);
  const [failed, setFailed] = useState("");
  const [selected, setSelected] = useState(params.get("package") || "");
  const [done, setDone] = useState("");
  const formRef = useRef(null);
  const native = isNative();

  useEffect(() => {
    const before = document.title;
    document.title = `Packages · ${config.company.name}`;
    api.packages
      .list()
      .then(setData)
      .catch((e) => setFailed(e.message || "Could not load the packages."));
    return () => {
      document.title = before;
    };
  }, []);

  const pkg = data?.packages.find((p) => p.code === selected);
  useEffect(() => {
    if (pkg && !native)
      formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [pkg, native]);

  const { email, phone } = config.company;
  return (
    <div className="pk">
      <header>
        <Link to="/" aria-label="Home">
          <img src={logo} alt="RicemillMart.com" width="120" height="59" />
        </Link>
        <nav>
          <Link to="/login">Sign in</Link>
        </nav>
      </header>
      <main id="main">
        <h1>Packages</h1>
        <p className="pk-lead">
          Everything you need to watch your mill&apos;s power, load and running time from
          your phone. Choose the package that matches your machines.
        </p>
        {failed && (
          <p className="pk-error" role="alert">
            {failed}
          </p>
        )}
        {!data && !failed && <p className="pk-small">Loading…</p>}
        <div className="pk-cards">
          {data?.packages.map((p) => (
            <article key={p.code} className="pk-card">
              <h2>{p.name}</h2>
              <p className="pk-summary">{p.summary}</p>
              <p className="pk-price">
                <strong>{inr(p.setupInr)}</strong> once
                <span>
                  then <strong>{inr(p.monthlyInr)}</strong> every month
                </span>
              </p>
              <h3>{p.machines.length} machines</h3>
              <ol className="pk-machines">
                {p.machines.map((m) => (
                  <Machine key={m} name={m} />
                ))}
              </ol>
              {native ? (
                <a
                  className="pk-btn"
                  href={`${WEBSITE}/packages?package=${p.code}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Order on our website
                </a>
              ) : (
                <button
                  className="pk-btn"
                  onClick={() => {
                    setDone("");
                    setSelected(p.code);
                  }}
                >
                  Order {p.name}
                </button>
              )}
            </article>
          ))}
        </div>

        {!native && (
          <section ref={formRef} className="pk-order" aria-live="polite">
            {done === "paid" ? (
              <div className="pk-done">
                <h2>Thank you, your order is placed</h2>
                <p>
                  Your payment is confirmed and the monthly payment is set up. We will
                  contact you on your mobile number to arrange delivery and set-up.
                </p>
              </div>
            ) : done === "requested" ? (
              <div className="pk-done">
                <h2>We have your order request</h2>
                <p>
                  Online payment is not open right now, so nothing has been charged. We
                  will contact you on your mobile number to complete the order.
                </p>
              </div>
            ) : pkg ? (
              <OrderForm key={pkg.code} pkg={pkg} onDone={setDone} />
            ) : (
              data && (
                <p className="pk-small">Choose a package above to place your order.</p>
              )
            )}
          </section>
        )}

        <p className="pk-small pk-help">
          Questions?{" "}
          {email || phone ? (
            <>
              Contact us at <strong>{[email, phone].filter(Boolean).join(" or ")}</strong>
              .
            </>
          ) : (
            <>
              Use the contact form on our <Link to="/">home page</Link>.
            </>
          )}
        </p>
      </main>
    </div>
  );
}
