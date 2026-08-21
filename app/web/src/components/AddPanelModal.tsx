import { useState } from "react";
import { api, ApiError } from "../lib/api";
import { useToast } from "../lib/toast";
import type { Panel } from "../lib/types";
import { Modal } from "./Modal";

export function AddPanelModal({ onClose, onCreated }: { onClose: () => void; onCreated: (p: Panel) => void }) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [adminUsername, setAdminUsername] = useState("");
  const [adminPassword, setAdminPassword] = useState("");
  const [verifySsl, setVerifySsl] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const panel = await api.createPanel({
        name: name.trim(),
        base_url: baseUrl.trim().replace(/\/$/, ""),
        admin_username: adminUsername.trim(),
        admin_password: adminPassword,
        verify_ssl: verifySsl,
      });
      if (panel.status === "Connected") toast.push("ok", `Connected to ${panel.name}`);
      else toast.push("info", `Saved ${panel.name} — ${panel.status_message ?? "could not verify yet"}`);
      onCreated(panel);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not add panel");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      title="Add a PasarGuard panel"
      subtitle="We sign in once, store the token, and refresh it automatically when it expires."
      onClose={onClose}
      footer={
        <>
          <button className="btn btn--ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="btn btn--primary" form="add-panel" disabled={busy}>
            {busy ? <span className="spinner" /> : "Add panel"}
          </button>
        </>
      }
    >
      {error && <div className="alert alert--err">{error}</div>}
      <form id="add-panel" onSubmit={submit}>
        <div className="field">
          <label htmlFor="pn">Display name</label>
          <input id="pn" className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Hetzner production" required />
        </div>
        <div className="field">
          <label htmlFor="pu">Panel URL</label>
          <input
            id="pu"
            className="input mono"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="http://203.0.113.10:8001"
            required
          />
          <div className="hint">Include the scheme and port, e.g. http://203.0.113.10:8001</div>
        </div>
        <div className="row2">
          <div className="field">
            <label htmlFor="au">Admin username</label>
            <input id="au" className="input" value={adminUsername} onChange={(e) => setAdminUsername(e.target.value)} placeholder="Admin" autoComplete="off" required />
          </div>
          <div className="field">
            <label htmlFor="ap">Admin password</label>
            <input id="ap" className="input" type="password" value={adminPassword} onChange={(e) => setAdminPassword(e.target.value)} autoComplete="new-password" required />
          </div>
        </div>
        <label className="check">
          <input type="checkbox" checked={verifySsl} onChange={(e) => setVerifySsl(e.target.checked)} />
          <span>
            <span className="t">Verify TLS certificate</span>
            <span className="s">Leave off for http panels or self-signed certificates (most setups).</span>
          </span>
        </label>
      </form>
    </Modal>
  );
}
