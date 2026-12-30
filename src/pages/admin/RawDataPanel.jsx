import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../../api";
import { userMessage } from "../../api/client";
import { Pill } from "./ui";

const POLL_MS = 3000;
const KEEP = 50;

const clock = (ms) =>
  new Date(ms).toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour12: true,
  });

function RawItem({ item, open }) {
  const [copied, setCopied] = useState(false);
  const text = JSON.stringify(item.payload, null, 2);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  };
  return (
    <details className="adm-raw-item" open={open}>
      <summary>
        <strong>{clock(item.receivedAt)}</strong>
        <Pill value="muted" label={item.source === "iot" ? "AWS IoT" : "HTTP"} />
        <span>{item.accepted} accepted</span>
        {item.rejected > 0 && (
          <Pill value="rejected" label={`${item.rejected} rejected`} />
        )}
      </summary>
      <button type="button" className="adm-btn" onClick={copy}>
        {copied ? "Copied" : "Copy JSON"}
      </button>
      <pre>{text}</pre>
    </details>
  );
}

export function RawDataPanel({ gatewayId }) {
  const [items, setItems] = useState([]);
  const [live, setLive] = useState(true);
  const [error, setError] = useState(null);
  const [loaded, setLoaded] = useState(false);
  const lastId = useRef(0);

  const fetchNew = useCallback(async () => {
    try {
      const res = await api.admin.gatewayRaw(gatewayId, lastId.current);
      setError(null);
      setLoaded(true);
      if (res.items.length) {
        lastId.current = Math.max(lastId.current, res.items[0].id);
        setItems((prev) => [...res.items, ...prev].slice(0, KEEP));
      }
    } catch (err) {
      setError(userMessage(err));
    }
  }, [gatewayId]);

  useEffect(() => {
    const first = setTimeout(fetchNew, 0);
    const timer = live
      ? setInterval(() => {
          if (!document.hidden) fetchNew();
        }, POLL_MS)
      : null;
    return () => {
      clearTimeout(first);
      if (timer) clearInterval(timer);
    };
  }, [live, fetchNew]);

  const copyAll = async () => {
    try {
      await navigator.clipboard.writeText(
        JSON.stringify(
          items.map((i) => i.payload),
          null,
          2,
        ),
      );
    } catch {
      setError("Copy is not available in this browser. Select the text and copy it.");
    }
  };

  return (
    <section className="adm-card">
      <div className="adm-raw-head">
        <h2>Raw data from Node-RED</h2>
        <div className="adm-raw-actions">
          <span className={`adm-live ${live ? "on" : ""}`}>
            {live ? "Live" : "Paused"}
          </span>
          <button type="button" className="adm-btn" onClick={() => setLive((v) => !v)}>
            {live ? "Pause" : "Resume"}
          </button>
          <button
            type="button"
            className="adm-btn"
            onClick={copyAll}
            disabled={!items.length}
          >
            Copy all
          </button>
        </div>
      </div>
      <p className="adm-note">
        The exact JSON this gateway sent, newest first. The latest {KEEP} are kept and new
        ones appear every few seconds while Live is on.
      </p>
      {error && (
        <p role="alert" className="adm-error">
          {error}
        </p>
      )}
      {loaded && !items.length && !error && (
        <p className="adm-note">
          Nothing received yet. Data appears here as soon as the gateway sends it.
        </p>
      )}
      {items.map((item, i) => (
        <RawItem key={item.id} item={item} open={i === 0} />
      ))}
    </section>
  );
}
