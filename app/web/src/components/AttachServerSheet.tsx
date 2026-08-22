import { useState } from "react";
import { ApiError, api } from "../lib/api";
import { useToast } from "../lib/toast";
import type { Node } from "../lib/types";
import { Sheet } from "../ui/Sheet";

/**
 * Give a node the SSH details of the server it runs on.
 *
 * A node the manager did not install — added by hand, or synced in from the
 * panel — has no way to reach its server, so it cannot be uninstalled or
 * reinstalled. This is what unlocks that.
 */
export function AttachServerSheet({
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
  const [passphrase, setPassphrase] = useState("");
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
        key_passphrase: passphrase || undefined,
        server_name: serverName.trim() || undefined,
      });
      toast.push("ok", `SSH saved for ${node.name}`);
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not save the SSH details");
      setBusy(false);
    }
  };

  return (
    <Sheet
      title="Add SSH access"
      subtitle={`So the manager can uninstall or reinstall ${node.name} on its server.`}
      onClose={onClose}
      footer={
        <>
          <button className="btn btn--ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="btn btn--primary" form="attach" disabled={busy}>
            {busy && <span className="spin" />} Save
          </button>
        </>
      }
    >
      {error && <div className="alert alert--err">{error}</div>}
      <form id="attach" onSubmit={submit}>
        <div className="row2">
          <div className="field">
            <label htmlFor="a-host">Host</label>
            <input
              id="a-host"
              className="input mono"
              value={host}
              onChange={(e) => setHost(e.target.value)}
              placeholder="203.0.113.10"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              autoFocus
              required
            />
          </div>
          <div className="field">
            <label htmlFor="a-port">SSH port</label>
            <input
              id="a-port"
              className="input mono"
              value={sshPort}
              onChange={(e) => setSshPort(e.target.value)}
              inputMode="numeric"
              pattern="\d*"
            />
          </div>
        </div>
        <div className="field">
          <label htmlFor="a-user">SSH user</label>
          <input
            id="a-user"
            className="input mono"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="root"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoComplete="username"
          />
        </div>
        <div className="field">
          <label>Authentication</label>
          <div className="seg">
            <button
              type="button"
              className={authType === "password" ? "on" : ""}
              onClick={() => setAuthType("password")}
            >
              Password
            </button>
            <button
              type="button"
              className={authType === "key" ? "on" : ""}
              onClick={() => setAuthType("key")}
            >
              Key
            </button>
          </div>
        </div>
        {authType === "password" ? (
          <div className="field">
            <label htmlFor="a-pass">Password</label>
            <input
              id="a-pass"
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
              <label htmlFor="a-key">Private key</label>
              <textarea
                id="a-key"
                className="textarea mono"
                value={privateKey}
                onChange={(e) => setPrivateKey(e.target.value)}
                placeholder={"-----BEGIN OPENSSH PRIVATE KEY-----\n…"}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                required
              />
            </div>
            <div className="field">
              <label htmlFor="a-kp">Key passphrase</label>
              <input
                id="a-kp"
                className="input"
                type="password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                autoComplete="off"
              />
            </div>
          </>
        )}
        <div className="field">
          <label htmlFor="a-slug">Install name</label>
          <input
            id="a-slug"
            className="input mono"
            value={serverName}
            onChange={(e) => setServerName(e.target.value)}
            placeholder="derived from the node name"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
          />
          <div className="hint">
            What the node was installed as on the server. An uninstall uses it to find the node.
          </div>
        </div>
      </form>
    </Sheet>
  );
}
