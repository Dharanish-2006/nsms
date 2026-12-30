import { userMessage } from "../../api/client";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../../api";
import { MachineName } from "../../components/MachineName";
import { MotorRating } from "../../components/MotorRating";
import { ErrorPanel, PageLoader } from "../../components/PageState";
import { useLoad } from "./useLoad";
import { RawDataPanel } from "./RawDataPanel";
import { Pill, Table, when } from "./ui";

function PlantEditor({ gateway, onSaved }) {
  const [name, setName] = useState(gateway.plant);
  const [msg, setMsg] = useState(null);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      await api.admin.setGatewayPlant(gateway.id, name);
      setMsg({ ok: true, text: "Plant saved." });
      onSaved();
    } catch (err) {
      setMsg({ ok: false, text: userMessage(err) });
    } finally {
      setBusy(false);
    }
  };
  return (
    <section className="adm-card">
      <h2>Plant</h2>
      <p className="adm-note">
        The mill this gateway belongs to. Give two gateways of one owner the same plant
        name to show them as one mill, or different names to keep the mills separate (the
        owner then switches between them on the dashboard).
      </p>
      <div className="adm-field">
        <input
          aria-label="Plant name"
          value={name}
          maxLength={100}
          onChange={(e) => setName(e.target.value)}
        />
        <button
          className="adm-btn"
          type="button"
          onClick={save}
          disabled={busy || !name.trim() || name.trim() === gateway.plant}
        >
          Save plant
        </button>
      </div>
      {msg && (
        <p role="status" className={msg.ok ? "adm-ok" : "adm-error"}>
          {msg.text}
        </p>
      )}
    </section>
  );
}

export default function AdminGatewayDetail() {
  const { id } = useParams();
  const { data, error, reload } = useLoad(() => api.admin.gatewayMachines(id), [id]);
  if (error) return <ErrorPanel message={error} onRetry={reload} />;
  if (!data) return <PageLoader label="Loading…" />;
  const { gateway: g, machines } = data;
  const save = async (machineId, patch) => {
    await api.admin.updateMachine(machineId, patch);
    reload();
  };
  const saveRating = (machineId, ratedKw) => save(machineId, { ratedKw });
  return (
    <>
      <p className="adm-crumb">
        <Link to="/admin/gateways">← Gateways</Link>
      </p>
      <h1>{g.name}</h1>
      <div className="adm-meta">
        <span>Serial {g.serialNumber || "—"}</span>
        <Pill value={g.online ? "online" : "offline"} />
        <Pill value={g.connection ?? g.availability} />
        {g.assignedTo && (
          <span>Owner {g.assignedTo.fullName || g.assignedTo.username}</span>
        )}
      </div>
      <p className="adm-note">
        Each meter on this gateway is identified by its Meter ID (the Modbus address set
        on the meter). You and the plant owner can both rename a meter, set its type and
        change its motor HP. The meter readings themselves are in the raw data panel
        below.
      </p>
      <PlantEditor key={g.plant} gateway={g} onSaved={reload} />
      <section className="adm-card">
        <Table
          head={["Meter ID", "Name and type", "Motor", "Last data"]}
          rows={machines.map((m) => [
            m.meterId,
            <MachineName key="n" compact machine={m} onSave={save} />,
            <MotorRating key="h" machine={m} canEdit onSave={saveRating} />,
            when(m.lastSeenAt),
          ])}
          empty="No meters have reported yet. They appear here when the gateway first sends data."
        />
      </section>
      <RawDataPanel key={g.id} gatewayId={g.id} />
    </>
  );
}
