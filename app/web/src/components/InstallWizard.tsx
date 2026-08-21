import { useState } from "react";
import { api, ApiError } from "../lib/api";
import type { CoreOption, NodeInstallRequest, Preflight } from "../lib/types";
import { useNodeJob } from "../lib/useNodeJob";
import { slugify } from "../lib/util";
import { FriendlyProgress } from "./FriendlyProgress";
import { Modal } from "./Modal";
import { PreflightReport } from "./PreflightReport";

interface Props {
  panelId: number;
  cores: CoreOption[];
  onClose: () => void;
  onDone: () => void;
}

export function InstallWizard({ panelId, cores, onClose, onDone }: Props) {
  const [step, setStep] = useState(0); // 0 node, 1 ssh, 2 running

  // node config
  const [name, setName] = useState("");
  const [serverName, setServerName] = useState("");
  const [serverNameTouched, setServerNameTouched] = useState(false);
  const [address, setAddress] = useState("");
  const [servicePort, setServicePort] = useState(62051);
  const [apiPort, setApiPort] = useState(62052);
  const [connType, setConnType] = useState<"grpc" | "rest">("grpc");
  const [smartPorts, setSmartPorts] = useState(true);
  const [forceReinstall, setForceReinstall] = useState(false);
  const [coreId, setCoreId] = useState<number>(cores[0]?.id ?? 1);

  // ssh config
  const [host, setHost] = useState("");
  const [sshPort, setSshPort] = useState(22);
  const [sshUser, setSshUser] = useState("root");
  const [authType, setAuthType] = useState<"password" | "key">("password");
  const [password, setPassword] = useState("");
  const [privateKey, setPrivateKey] = useState("");
  const [passphrase, setPassphrase] = useState("");

  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [preflight, setPreflight] = useState<Preflight | null>(null);

  // running
  const job = useNodeJob(panelId, "install");
  const [cancelling, setCancelling] = useState(false);
  const [retrying, setRetrying] = useState(false);

  // keep the server slug in sync with the name until the user edits it directly
  const effectiveServerName = serverNameTouched ? serverName : slugify(name);

  const buildRequest = (): NodeInstallRequest => ({
    name: name.trim(),
    server_name: effectiveServerName,
    address: address.trim() || undefined,
    service_port: servicePort,
    api_port: apiPort,
    connection_type: connType,
    smart_port_selection: smartPorts,
    core_config_id: coreId,
    usage_coefficient: 1,
    keep_alive: 3600,
    data_limit: 0,
    force_reinstall: forceReinstall,
    ssh: {
      host: host.trim(),
      ssh_port: sshPort,
      ssh_username: sshUser.trim(),
      auth_type: authType,
      password: authType === "password" ? password : undefined,
      private_key: authType === "key" ? privateKey : undefined,
      key_passphrase: authType === "key" ? passphrase || undefined : undefined,
    },
  });

  const testSsh = async () => {
    setError(null);
    setPreflight(null);
    setChecking(true);
    try {
      setPreflight(await api.testSsh(panelId, buildRequest()));
    } catch (err) {
      setPreflight({
        ok: false,
        error: err instanceof ApiError ? err.message : "Connection failed",
        username: null,
        is_root: false,
        can_sudo: false,
        has_docker: false,
        has_cli: false,
        name_in_use: false,
        busy_ports: [],
        os_name: null,
        warnings: [],
      });
    } finally {
      setChecking(false);
    }
  };

  const startInstall = async () => {
    setError(null);
    setBusy(true);
    try {
      const node = await api.installNode(panelId, buildRequest());
      setStep(2);
      job.begin(node.id);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not start install");
    } finally {
      setBusy(false);
    }
  };

  const retry = async (withForce: boolean) => {
    const nodeId = job.node?.id;
    if (nodeId === undefined) return;
    setError(null);
    setRetrying(true);
    try {
      // Baseline = the newest event we already have, so the log and the verdict
      // describe this attempt and not the one that just failed.
      const baseline = job.events.length ? job.events[job.events.length - 1].id : 0;
      const res = await api.retryNode(panelId, nodeId, {
        mode: "auto",
        smart_port_selection: smartPorts,
        force_reinstall: withForce,
      });
      job.begin(res.node.id, baseline);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not start the retry");
    } finally {
      setRetrying(false);
    }
  };

  const cancel = async () => {
    setCancelling(true);
    try {
      await job.cancel();
    } finally {
      setCancelling(false);
    }
  };

  const canStep0 = name.trim() && effectiveServerName && servicePort > 0 && apiPort > 0;
  const canStep1 =
    host.trim() && sshUser.trim() && (authType === "password" ? password : privateKey.trim());

  // ----- running view -----
  if (step === 2) {
    const running = job.state === "running";
    const failed = job.state === "fail" || job.state === "cancelled";
    const alreadyInstalled = /already installed/i.test(job.node?.status_message ?? "");

    return (
      <Modal
        title={`Installing ${name}`}
        subtitle={
          running
            ? "Setting up the node over SSH — this can take a few minutes. You can close this and it keeps going."
            : undefined
        }
        onClose={running ? onDone : onClose}
        wide
        footer={
          running ? (
            <>
              <button className="btn btn--ghost" onClick={onDone}>
                Run in background
              </button>
              <button className="btn btn--danger" onClick={cancel} disabled={cancelling}>
                {cancelling ? <span className="spinner" /> : "Cancel install"}
              </button>
            </>
          ) : failed ? (
            <>
              <button className="btn btn--ghost" onClick={onDone}>
                Close
              </button>
              {alreadyInstalled && (
                <button className="btn" disabled={retrying} onClick={() => retry(true)}>
                  Reinstall over it
                </button>
              )}
              <button className="btn btn--primary" disabled={retrying} onClick={() => retry(forceReinstall)}>
                {retrying ? <span className="spinner" /> : "Retry install"}
              </button>
            </>
          ) : (
            <button className="btn btn--primary" onClick={onDone}>
              Done
            </button>
          )
        }
      >
        {error && <div className="alert alert--err">{error}</div>}
        {job.state === "ok" && (
          <div className="alert alert--ok">Node installed and connected to the panel.</div>
        )}
        {job.state === "cancelled" && (
          <div className="alert alert--err">
            Install cancelled. Anything the installer already wrote on the server was left in place —
            retry with <b>Reinstall over it</b> if the node name is now taken.
          </div>
        )}
        {job.state === "fail" && (
          <div className="alert alert--err">
            <div style={{ fontWeight: 600, marginBottom: 4 }}>Install failed</div>
            {job.node?.status_message || "Open the raw log below for details."}
          </div>
        )}
        <FriendlyProgress events={job.events} provision={job.node?.provision_status ?? "Pending"} live={running} />
      </Modal>
    );
  }

  // ----- input steps -----
  return (
    <Modal
      title="Install a node"
      subtitle="We SSH into your server, install PasarGuard node, then connect it to this panel."
      onClose={onClose}
      wide
      footer={
        step === 0 ? (
          <>
            <button className="btn btn--ghost" onClick={onClose}>
              Cancel
            </button>
            <button className="btn btn--primary" disabled={!canStep0} onClick={() => { setError(null); setStep(1); }}>
              Next: server access
            </button>
          </>
        ) : (
          <>
            <button className="btn btn--ghost" onClick={() => { setStep(0); setPreflight(null); }}>
              Back
            </button>
            <button className="btn" disabled={!canStep1 || checking || busy} onClick={testSsh}>
              {checking ? <span className="spinner" /> : "Check server"}
            </button>
            <button className="btn btn--primary" disabled={!canStep1 || busy || checking} onClick={startInstall}>
              {busy ? <span className="spinner" /> : "Install node"}
            </button>
          </>
        )
      }
    >
      <div className="steps">
        <div className={`step ${step >= 0 ? "on" : ""}`} />
        <div className={`step ${step >= 1 ? "on" : ""}`} />
      </div>

      {error && <div className="alert alert--err">{error}</div>}

      {step === 0 && (
        <>
          <div className="step-label">Step 1 / 2 — Node</div>
          <div className="field">
            <label>Node name</label>
            <input
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Hetzner-DE-1"
            />
          </div>
          <div className="field">
            <label>Server install name</label>
            <input
              className="input mono"
              value={effectiveServerName}
              onChange={(e) => {
                setServerNameTouched(true);
                setServerName(slugify(e.target.value));
              }}
              placeholder="hetzner-de-1"
            />
            <div className="hint">
              Used as <span className="mono">pg-node install --name {effectiveServerName || "…"}</span> on the server
              (container, paths, uninstall). Lowercase letters, numbers and hyphens.
            </div>
          </div>
          <div className="field">
            <label>Address the panel will connect to</label>
            <input className="input mono" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="defaults to the SSH host" />
            <div className="hint">Leave blank to use the SSH host. Set a domain here if the node is behind one.</div>
          </div>
          <div className="row2">
            <div className="field">
              <label>Service port</label>
              <input className="input mono" type="number" value={servicePort} onChange={(e) => setServicePort(+e.target.value)} />
            </div>
            <div className="field">
              <label>API port</label>
              <input className="input mono" type="number" value={apiPort} onChange={(e) => setApiPort(+e.target.value)} />
            </div>
          </div>
          <label className="check" style={{ marginBottom: 12 }}>
            <input type="checkbox" checked={smartPorts} onChange={(e) => setSmartPorts(e.target.checked)} />
            <span>
              <span className="t">Smart port selection</span>
              <span className="s">If a port is already in use on the server, jump +10 and retry (e.g. 62051 → 62061).</span>
            </span>
          </label>
          <label className="check" style={{ marginBottom: 16 }}>
            <input type="checkbox" checked={forceReinstall} onChange={(e) => setForceReinstall(e.target.checked)} />
            <span>
              <span className="t">Reinstall over an existing node</span>
              <span className="s">
                If this install name already exists on the server, replace it instead of stopping. Leave off unless
                you are re-running a failed install.
              </span>
            </span>
          </label>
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
          <div className="alert alert--info" style={{ marginBottom: 0 }}>
            The node's API key is generated on the server and saved here automatically — you can view it later.
          </div>
        </>
      )}

      {step === 1 && (
        <>
          <div className="step-label">Step 2 / 2 — Server access (SSH)</div>
          <div className="row2">
            <div className="field">
              <label>SSH host / IP</label>
              <input className="input mono" value={host} onChange={(e) => setHost(e.target.value)} placeholder="203.0.113.10" />
            </div>
            <div className="field">
              <label>SSH port</label>
              <input className="input mono" type="number" value={sshPort} onChange={(e) => setSshPort(+e.target.value)} />
            </div>
          </div>
          <div className="field">
            <label>SSH user</label>
            <input className="input mono" value={sshUser} onChange={(e) => setSshUser(e.target.value)} placeholder="root" />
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
              <label>SSH password</label>
              <input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" />
            </div>
          ) : (
            <>
              <div className="field">
                <label>Private key</label>
                <textarea className="textarea" value={privateKey} onChange={(e) => setPrivateKey(e.target.value)} placeholder={"-----BEGIN OPENSSH PRIVATE KEY-----\n..."} />
              </div>
              <div className="field">
                <label>Key passphrase (optional)</label>
                <input className="input" type="password" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} autoComplete="new-password" />
              </div>
            </>
          )}

          {preflight && (
            <PreflightReport
              result={preflight}
              onEnableForce={
                preflight.name_in_use && !forceReinstall ? () => setForceReinstall(true) : undefined
              }
              forceEnabled={forceReinstall}
            />
          )}

          <div className="alert alert--info" style={{ marginBottom: 0 }}>
            Connect as <b>root</b> (or a passwordless-sudo user). The installer adds the pg-node CLI and Docker
            automatically if they're missing.
          </div>
        </>
      )}
    </Modal>
  );
}
