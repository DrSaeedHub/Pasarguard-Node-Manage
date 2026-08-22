import { useState } from "react";
import { ApiError, api } from "../lib/api";
import { useToast } from "../lib/toast";
import type { CoreOption, Node } from "../lib/types";
import { Sheet } from "../ui/Sheet";

/** Register a node that is already installed, using its certificate and key. */
export function ConnectNodeSheet({
  panelId,
  cores,
  onClose,
  onCreated,
}: {
  panelId: number;
  cores: CoreOption[];
  onClose: () => void;
  onCreated: (n: Node) => void;
}) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [port, setPort] = useState("62051");
  const [apiPort, setApiPort] = useState("62052");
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
        port: Number(port),
        api_port: Number(apiPort),
        connection_type: connType,
        server_ca: serverCa.trim(),
        api_key: apiKey.trim(),
        core_config_id: coreId,
        usage_coefficient: 1,
        keep_alive: 3600,
        data_limit: 0,
      });
      toast.push("ok", `${node.name} connected`);
      onCreated(node);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not connect the node");
      setBusy(false);
    }
  };

  return (
    <Sheet
      title="Connect an existing node"
      subtitle="Already installed? Register it here with its certificate and API key."
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn btn--ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="btn btn--primary" form="connect-node" disabled={busy}>
            {busy && <span className="spin" />} Connect
          </button>
        </>
      }
    >
      {error && <div className="alert alert--err">{error}</div>}
      <form id="connect-node" onSubmit={submit}>
        <div className="field">
          <label htmlFor="c-name">Node name</label>
          <input
            id="c-name"
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="fra-node-1"
            autoFocus
            enterKeyHint="next"
            required
          />
        </div>
        <div className="field">
          <label htmlFor="c-addr">Address</label>
          <input
            id="c-addr"
            className="input mono"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
            placeholder="203.0.113.10"
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="next"
            required
          />
        </div>
        <div className="row2">
          <div className="field">
            <label htmlFor="c-port">Service port</label>
            <input
              id="c-port"
              className="input mono"
              value={port}
              onChange={(e) => setPort(e.target.value)}
              inputMode="numeric"
              pattern="\d*"
              enterKeyHint="next"
            />
          </div>
          <div className="field">
            <label htmlFor="c-api">API port</label>
            <input
              id="c-api"
              className="input mono"
              value={apiPort}
              onChange={(e) => setApiPort(e.target.value)}
              inputMode="numeric"
              pattern="\d*"
              enterKeyHint="next"
            />
          </div>
        </div>
        <div className="row2">
          <div className="field">
            <label>Connection</label>
            <div className="seg">
              <button
                type="button"
                className={connType === "grpc" ? "on" : ""}
                onClick={() => setConnType("grpc")}
              >
                gRPC
              </button>
              <button
                type="button"
                className={connType === "rest" ? "on" : ""}
                onClick={() => setConnType("rest")}
              >
                REST
              </button>
            </div>
          </div>
          <div className="field">
            <label htmlFor="c-core">Core config</label>
            {cores.length > 0 ? (
              <select
                id="c-core"
                className="select"
                value={coreId}
                onChange={(e) => setCoreId(+e.target.value)}
              >
                {cores.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} (#{c.id})
                  </option>
                ))}
              </select>
            ) : (
              <input
                id="c-core"
                className="input mono"
                value={coreId}
                onChange={(e) => setCoreId(+e.target.value)}
                inputMode="numeric"
              />
            )}
          </div>
        </div>
        <div className="field">
          <label htmlFor="c-key">API key</label>
          <input
            id="c-key"
            className="input mono"
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder="deaaaa1b-184b-4a1e-8fca-b71d0d2e425f"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
          />
        </div>
        <div className="field">
          <label htmlFor="c-ca">Server certificate</label>
          <textarea
            id="c-ca"
            className="textarea mono"
            value={serverCa}
            onChange={(e) => setServerCa(e.target.value)}
            placeholder={"-----BEGIN CERTIFICATE-----\n…"}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
          />
          <div className="hint">
            From <span className="mono">/var/lib/pg-node/certs/ssl_cert.pem</span> on the node's
            server.
          </div>
        </div>
      </form>
    </Sheet>
  );
}
