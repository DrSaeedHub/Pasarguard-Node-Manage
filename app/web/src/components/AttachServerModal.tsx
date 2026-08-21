import { useState } from "react";
import { ApiError, api } from "../lib/api";
import { useToast } from "../lib/toast";
import type { Node } from "../lib/types";
import { Modal } from "./Modal";

/**
 * Give a node the SSH details of the server it runs on.
 *
 * A node the manager didn't install -- one added by hand, or synced in from the
 * panel -- has no way to reach its server, so the manager can't uninstall or
 * reinstall it. Attaching those credentials here is what unlocks that.
 */
export function AttachServerModal({
  panelId,
  node,
  onClose,
  onDone,
}: {
  panelId: number;
  node: Node;
  onClose: () => void;
  onDone: () => void;
}) {
  const toast = useToast();
  const [host, setHost] = useState(node.server_host || node.address || "");
  const [sshPort, setSshPort] = useState("22");
  const [username, setUsername] = useState("root");
  const [authType, setAuthType] = useState<"password" | "key">("password");
  const [password, setPassword] = useState("");
  const [privateKey, setPrivateKey] = useState("");
  const [keyPassphrase, setKeyPassphrase] = useState("");
  const [serverName, setServerName] = useState(node.server_node_name || "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api.attachServer(panelId, node.id, {
        host: host.trim(),
        ssh_port: Number(sshPort),
        ssh_username: username.trim() || "root",
        auth_type: authType,
        password: authType === "password" ? password : undefined,
        private_key: authType === "key" ? privateKey : undefined,
        key_passphrase: keyPassphrase || undefined,
        server_name: serverName.trim() || undefined,
      });
      toast.push("ok", `SSH details saved for ${node.name}`);
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The SSH details could not be saved");
      setBusy(false);
    }
  };

  return (
    <Modal
      title={`Add SSH to ${node.name}`}
      subtitle="So the manager can uninstall or reinstall this node on its server."
      onClose={onClose}
      footer={
        <>
          <button className="btn btn--ghost" onClick={onClose}>
            Cancel
          </button>
          <button className="btn btn--primary" onClick={submit} disabled={busy}>
            {busy ? <span className="spinner" /> : null} Save SSH details
          </button>
        </>
      }
    >
      {error && <div className="alert alert--err">{error}</div>}
      <form onSubmit={submit}>
        <div className="row2">
          <div className="field">
            <label htmlFor="as-host">Server host / IP</label>
            <input
              id="as-host"
              className="input mono"
              value={host}
              onChange={(e) => setHost(e.target.value)}
              placeholder="203.0.113.10"
              required
              autoFocus
            />
          </div>
          <div className="field">
            <label htmlFor="as-port">SSH port</label>
            <input
              id="as-port"
              className="input mono"
              type="number"
              min={1}
              max={65535}
              value={sshPort}
              onChange={(e) => setSshPort(e.target.value)}
              required
            />
          </div>
        </div>

        <div className="field">
          <label htmlFor="as-user">SSH username</label>
          <input
            id="as-user"
            className="input mono"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="root"
          />
        </div>

        <div className="field">
          <label>Authentication</label>
          <div className="seg">
            <button type="button" className={authType === "password" ? "on" : ""} onClick={() => setAuthType("password")}>
              Password
            </button>
            <button type="button" className={authType === "key" ? "on" : ""} onClick={() => setAuthType("key")}>
              Private key
            </button>
          </div>
        </div>

        {authType === "password" ? (
          <div className="field">
            <label htmlFor="as-pass">Password</label>
            <input
              id="as-pass"
              className="input"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="off"
              required
            />
          </div>
        ) : (
          <>
            <div className="field">
              <label htmlFor="as-key">Private key</label>
              <textarea
                id="as-key"
                className="textarea mono"
                rows={5}
                value={privateKey}
                onChange={(e) => setPrivateKey(e.target.value)}
                placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
                required
              />
            </div>
            <div className="field">
              <label htmlFor="as-kpass">Key passphrase (optional)</label>
              <input
                id="as-kpass"
                className="input"
                type="password"
                value={keyPassphrase}
                onChange={(e) => setKeyPassphrase(e.target.value)}
                autoComplete="off"
              />
            </div>
          </>
        )}

        <div className="field">
          <label htmlFor="as-name">Install name (optional)</label>
          <input
            id="as-name"
            className="input mono"
            value={serverName}
            onChange={(e) => setServerName(e.target.value)}
            placeholder="derived from the node name"
          />
          <div className="hint">
            The name the node was installed under on the server. An uninstall uses it to find
            the node; leave it blank to derive it from the node's name.
          </div>
        </div>
      </form>
    </Modal>
  );
}
