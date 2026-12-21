import { useState } from "react";
import { api } from "../../api";
import { ErrorPanel } from "../../components/PageState";
import { act, useLoad } from "./useLoad";
import { Notice, Pill, Table, when } from "./ui";

const TABS = [
  ["paid", "Paid"],
  ["awaiting_payment", "Awaiting payment"],
  ["requested", "Requested"],
  ["fulfilled", "Fulfilled"],
  ["", "All"],
];
const LABEL = {
  requested: "Requested",
  awaiting_payment: "Awaiting payment",
  paid: "Paid",
  fulfilled: "Fulfilled",
  cancelled: "Cancelled",
};
const inr = (n) => `₹${Number(n).toLocaleString("en-IN")}`;

export default function AdminOrders() {
  const [status, setStatus] = useState("paid");
  const { data, error, loading, reload } = useLoad(
    () => api.admin.orders({ status }),
    [status],
  );
  if (error) return <ErrorPanel message={error} onRetry={reload} />;
  const set = (id, next) => act(() => api.admin.setOrderStatus(id, next), reload);
  const rows = (data ?? []).map((o) => [
    <>
      <strong>{o.package}</strong>
      <br />
      <small>
        {inr(o.setupInr)} + {inr(o.monthlyInr)}/month
      </small>
    </>,
    <>
      <strong>{o.name}</strong>
      <br />
      <a href={`tel:${o.mobile}`}>{o.mobile}</a>
      <br />
      <a href={`mailto:${o.email}`}>{o.email}</a>
    </>,
    <span key="a" style={{ whiteSpace: "pre-wrap" }}>
      {o.address}
      {o.gstin ? `\nGSTIN ${o.gstin}` : ""}
      {o.notes ? `\n${o.notes}` : ""}
    </span>,
    <>
      {when(o.createdAt)}
      {o.paidAt ? (
        <>
          <br />
          <small>Paid {when(o.paidAt)}</small>
        </>
      ) : null}
    </>,
    <Pill key="s" value={o.status} label={LABEL[o.status]} />,
    <div className="adm-actions inline" key="b">
      {o.status !== "fulfilled" && o.status !== "cancelled" && (
        <button className="adm-btn primary" onClick={() => set(o.id, "fulfilled")}>
          Mark fulfilled
        </button>
      )}
      {o.status !== "cancelled" && o.status !== "fulfilled" && (
        <button className="adm-btn" onClick={() => set(o.id, "cancelled")}>
          Cancel
        </button>
      )}
    </div>,
  ]);
  return (
    <>
      <h1>Orders</h1>
      <p className="adm-lead">
        Package orders from the website. Payment and the monthly mandate are in your
        Razorpay dashboard.
      </p>
      <div className="adm-toolbar">
        <div className="adm-tabs" role="tablist">
          {TABS.map(([value, label]) => (
            <button
              key={label}
              role="tab"
              aria-selected={status === value}
              className={status === value ? "on" : ""}
              onClick={() => setStatus(value)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <section className="adm-card">
        {loading && !data ? (
          <p className="adm-empty">Loading…</p>
        ) : (
          <Table
            head={["Package", "Customer", "Address", "Ordered", "Status", ""]}
            rows={rows}
            empty="No orders here."
          />
        )}
      </section>
      <Notice />
    </>
  );
}
