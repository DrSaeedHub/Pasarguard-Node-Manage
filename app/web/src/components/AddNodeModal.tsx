import { useState } from "react";
import { api, ApiError } from "../lib/api";
import { useToast } from "../lib/toast";
import type { CoreOption, Node } from "../lib/types";
import { Modal } from "./Modal";

interface Props {
  panelId: number;
  cores: CoreOption[];
  onClose: () => void;
  onCreated: (n: Node) => void;
}

export function AddNodeModal({ panelId, cores, onClose, onCreated }: Props) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [port, setPort] = useState(62051);
  const [apiPort, setApiPort] = useState(62052);
  const [connType, setConnType] = useState<"grpc" | "rest">("grpc");
  const [coreId, setCoreId] = useState<number>(cores[0]?.id ?? 1);
  const [apiKey, setApiKey] = useState("");
  const [serverCa, setServerCa] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const node = await api.addNodeManual(panelId, {
        name: name.trim(),
        address: address.trim(),
        port,
        api_port: apiPort,
        connection_type: connType,
        server_ca: serverCa.trim(),
        api_key: apiKey.trim(),
        core_config_id: coreId,
        usage_coefficient: 1,
        keep_alive: 3600,
        data_limit: 0,
      });
      toast.push("ok", `Node ${node.name} connected to the panel`);
      onCreated(node);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not add node");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Connect an existing node"
      subtitle="Already installed the node? Register it on this panel with its certificate and API key."
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn btn--ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="btn btn--primary" form="add-node" disabled={busy}>
            {busy ? <span className="spinner" /> : "Connect node"}
          </button>
        </>
      }
    >
      {error && <div className="alert alert--err">{error}</div>}
      <form id="add-node" onSubmit={submit}>
        <div className="field">
          <label>Node name</label>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Hetzner-DE-1" required />
        </div>
        <div className="field">
          <label>Address</label>
          <input className="input mono" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="203.0.113.10" required />
        </div>
        <div className="row2">
          <div className="field">
            <label>Service port</label>
            <input className="input mono" type="number" value={port} onChange={(e) => setPort(+e.target.value)} />
          </div>
          <div className="field">
            <label>API port</label>
            <input className="input mono" type="number" value={apiPort} onChange={(e) => setApiPort(+e.target.value)} />
          </div>
        </div>
        <div className="row2">
          <div className="field">
            <label>Connection</label>
            <div className="seg">
              <button type="button" className={connType === "grpc" ? "on" : ""} onClick={() => setConnType("grpc")}>
                gRPC
              </button>
              <button type="button" className={connType === "rest" ? "on" : ""} onClick={() => setConnType("rest")}>
                REST
              </button>
            </div>
          </div>
          <div className="field">
            <label>Core config</label>
            {cores.length > 0 ? (
              <select className="select" value={coreId} onChange={(e) => setCoreId(+e.target.value)}>
                {cores.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} (#{c.id})
                  </option>
                ))}
              </select>
            ) : (
              <input className="input mono" type="number" value={coreId} onChange={(e) => setCoreId(+e.target.value)} />
            )}
          </div>
        </div>
        <div className="field">
          <label>API key (UUID)</label>
          <input className="input mono" value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder="deaaaa1b-184b-4a1e-8fca-b71d0d2e425f" required />
        </div>
        <div className="field">
          <label>Server certificate</label>
          <textarea
            className="textarea"
            value={serverCa}
            onChange={(e) => setServerCa(e.target.value)}
            placeholder={"-----BEGIN CERTIFICATE-----\n...\n-----END CERTIFICATE-----"}
            required
          />
          <div className="hint">From /var/lib/pg-node/certs/ssl_cert.pem on the node server.</div>
        </div>
      </form>
    </Modal>
  );
}
