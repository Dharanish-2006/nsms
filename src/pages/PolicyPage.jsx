import { useEffect } from "react";
import { Link } from "react-router-dom";
import { config } from "../config";
import "./policy.css";

const UPDATED = "19 December 2026";

function Contact() {
  const { email, phone } = config.company;
  const how = [email, phone].filter(Boolean).join(" or ");
  return how ? (
    <>
      Contact us at <strong>{how}</strong>
    </>
  ) : (
    <>
      Use the contact form on our <Link to="/">home page</Link>
    </>
  );
}

function Privacy() {
  return (
    <>
      <h1>Privacy policy</h1>
      <p className="updated">Last updated {UPDATED}</p>
      <p>
        {config.company.name} (ricemillmart.com) is a service that shows rice mill owners
        how their machines are running: power use, running time, alerts and reports. This
        page explains what we collect and why.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li>
          <strong>Your account:</strong> name, email address, mobile number, username and
          password (the password is stored only in scrambled form). Email and mobile are
          checked with a one-time code.
        </li>
        <li>
          <strong>Your mill data:</strong> your plant and machine names and ratings, and
          the readings sent by the meters on your mill: power, voltage, current, power
          factor, energy and running time.
        </li>
        <li>
          <strong>Your alert settings:</strong> the limits you set, the phone numbers you
          add for alerts, and the history of alerts raised.
        </li>
        <li>
          <strong>Notification device:</strong> a code that lets your phone or browser
          receive push notifications, with the device name.
        </li>
        <li>
          <strong>Enquiries:</strong> the name, mobile number and message you send through
          the contact form on our website.
        </li>
        <li>
          <strong>Orders:</strong> when you order a package on our website, your name,
          mobile number, email, delivery address, pincode, optional GSTIN and notes. The
          payment itself is taken by Razorpay on its own secure page. We never see your
          card or UPI details, only whether the payment succeeded. Orders are kept for as
          long as we need them for invoicing and legal records.
        </li>
        <li>
          <strong>Security information:</strong> your network address, kept briefly to
          limit repeated failed sign-ins.
        </li>
      </ul>
      <p>
        We do not collect your location, contacts, photos, files or advertising ID, and
        the app has no advertising.
      </p>

      <h2>How we use it</h2>
      <p>
        To run your account, show your dashboard, alerts and reports, send the alerts and
        the monthly report you receive, send verification codes, answer enquiries and keep
        the service secure. We do not sell your data.
      </p>

      <h2>Who else handles it</h2>
      <ul>
        <li>
          <strong>Amazon Web Services</strong> hosts the service and carries the meter
          readings.
        </li>
        <li>
          <strong>Google Firebase Cloud Messaging</strong> (and the browser makers&apos;
          push services) deliver push notifications. They receive the notification text
          and the device code.
        </li>
        <li>
          <strong>Our email provider</strong> delivers verification codes and monthly
          reports.
        </li>
      </ul>
      <p>
        They process data only to provide these services to us. Your mill data is visible
        only to your account and to {config.company.name} administrators who support the
        service.
      </p>

      <h2>How long we keep it</h2>
      <ul>
        <li>
          Detailed readings: about 7 days. Hourly and daily report figures: kept for your
          reports.
        </li>
        <li>Alert history: 400 days.</li>
        <li>Account and settings: until you delete your account.</li>
      </ul>

      <h2>Your choices</h2>
      <p>
        You can change your details and alert settings in the app at any time. You can
        delete your account in the app under <strong>Settings → Delete account</strong>,
        or follow the steps on the <Link to="/delete-account">account deletion page</Link>
        .
      </p>

      <h2>Security</h2>
      <p>
        Everything travels over encrypted connections (HTTPS). Passwords are stored
        scrambled. Each owner can see only their own mill.
      </p>

      <h2>Children</h2>
      <p>The service is for mill owners and staff aged 18 and over.</p>

      <h2>Changes and contact</h2>
      <p>
        If we change this policy we will update the date above. Questions: <Contact />.
      </p>
    </>
  );
}

function Delete() {
  return (
    <>
      <h1>Delete your account</h1>
      <p className="updated">{config.company.name} · ricemillmart.com</p>

      <h2>In the app or website</h2>
      <ol>
        <li>Sign in to your account.</li>
        <li>
          Open <strong>Settings</strong> and scroll to <strong>Delete account</strong>.
        </li>
        <li>
          Choose <strong>Delete my account…</strong>, enter your password and confirm.
        </li>
      </ol>
      <p>The deletion happens immediately and cannot be undone.</p>

      <h2>If you cannot sign in</h2>
      <p>
        <Contact />. Write from the email address or mobile number on the account and ask
        us to delete it. We delete the account within 30 days.
      </p>

      <h2>What is deleted</h2>
      <ul>
        <li>Your account: name, email, mobile number, username and password.</li>
        <li>Your alert settings, alert phone numbers and alert history.</li>
        <li>Your notification devices and every sign-in.</li>
        <li>
          Your link to the mill&apos;s gateway, so your reports are no longer reachable.
        </li>
      </ul>

      <h2>What may stay</h2>
      <ul>
        <li>
          Meter readings stored for the gateway itself stay with the mill&apos;s
          equipment, no longer linked to you, and are removed on the schedule in the{" "}
          <Link to="/privacy">privacy policy</Link>. Ask us if you want them erased
          sooner.
        </li>
        <li>
          Messages sent through our website contact form are not tied to an account. Ask
          us to delete yours.
        </li>
        <li>
          Package orders and their invoices may be kept as long as the law requires for
          accounting records.
        </li>
      </ul>
    </>
  );
}

export default function PolicyPage({ page }) {
  useEffect(() => {
    const before = document.title;
    document.title =
      (page === "privacy" ? "Privacy policy" : "Delete account") +
      " · " +
      config.company.name;
    return () => {
      document.title = before;
    };
  }, [page]);
  return (
    <div className="policy">
      <header>
        <Link to="/" className="brand">
          {config.company.name}
        </Link>
        <nav>
          <Link to="/privacy">Privacy policy</Link>
          <Link to="/delete-account">Delete account</Link>
        </nav>
      </header>
      <main id="main">{page === "privacy" ? <Privacy /> : <Delete />}</main>
    </div>
  );
}
