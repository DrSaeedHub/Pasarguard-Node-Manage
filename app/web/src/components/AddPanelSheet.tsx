import { useState } from "react";
import { ApiError, api } from "../lib/api";
import { useToast } from "../lib/toast";
import type { Panel } from "../lib/types";
import { Sheet } from "../ui/Sheet";

export function AddPanelSheet({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (p: Panel) => void;
}) {
  const toast = useToast();
  const [name, setName] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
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
        base_url: baseUrl.trim(),
        admin_username: username.trim(),
        admin_password: password,
        verify_ssl: verifySsl,
      });
      toast.push("ok", `${panel.name} connected`);
      onCreated(panel);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not add the panel");
      setBusy(false);
    }
  };

  return (
    <Sheet
      title="Add a panel"
      subtitle="The manager signs in with these and keeps the session fresh for you."
      onClose={onClose}
      footer={
        <>
          <button className="btn btn--ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="btn btn--primary" form="add-panel" disabled={busy}>
            {busy && <span className="spin" />} Add panel
          </button>
        </>
      }
    >
      {error && <div className="alert alert--err">{error}</div>}
      <form id="add-panel" onSubmit={submit}>
        <div className="field">
          <label htmlFor="p-name">Name</label>
          <input
            id="p-name"
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Frankfurt edge"
            enterKeyHint="next"
            autoFocus
            required
          />
        </div>
        <div className="field">
          <label htmlFor="p-url">Panel address</label>
          <input
            id="p-url"
            className="input mono"
            value={baseUrl}
            onChange={(e) => setBaseUrl(e.target.value)}
            placeholder="http://203.0.113.10:8000"
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="next"
            required
          />
          <div className="hint">Include the scheme and port.</div>
        </div>
        <div className="field">
          <label htmlFor="p-user">Admin username</label>
          <input
            id="p-user"
            className="input mono"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoComplete="off"
            enterKeyHint="next"
            required
          />
        </div>
        <div className="field">
          <label htmlFor="p-pass">Admin password</label>
          <input
            id="p-pass"
            className="input"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="off"
            enterKeyHint="go"
            required
          />
        </div>
        <label className="checkrow">
          <input
            type="checkbox"
            checked={verifySsl}
            onChange={(e) => setVerifySsl(e.target.checked)}
          />
          <span>
            <span className="t">Verify the TLS certificate</span>
            <span className="s">
              Leave off for a panel on plain HTTP or a self-signed certificate, which is most of
              them.
            </span>
          </span>
        </label>
      </form>
    </Sheet>
  );
}
