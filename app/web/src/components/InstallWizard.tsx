import { useState } from "react";
import { ApiError, api } from "../lib/api";
import type { CoreOption, NodeInstallRequest, Preflight } from "../lib/types";
import { useNodeJob } from "../lib/useNodeJob";
import { slugify } from "../lib/util";
import { Sheet } from "../ui/Sheet";
import { PreflightReport } from "./PreflightReport";
import { Terminal } from "./Terminal";
import { Timeline } from "./Timeline";

/**
 * Build a node on a server, over SSH, while you watch.
 *
 * Two input steps then a live run. The run is a split on desktop — the phase
 * timeline on the left, the terminal on the right — and on mobile the timeline
 * collapses to a single progress line so the log gets the screen.
 */
export function InstallWizard({
  panelId,
  cores,
  onClose,
  onDone,
}: {
  panelId: number;
  cores: CoreOption[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [step, setStep] = useState(0); // 0 node · 1 ssh · 2 running

  const [name, setName] = useState("");
  const [serverName, setServerName] = useState("");
  const [serverNameTouched, setServerNameTouched] = useState(false);
  const [address, setAddress] = useState("");
  const [servicePort, setServicePort] = useState("62051");
  const [apiPort, setApiPort] = useState("62052");
  const [connType, setConnType] = useState<"grpc" | "rest">("grpc");
  const [smartPorts, setSmartPorts] = useState(true);
  const [forceReinstall, setForceReinstall] = useState(false);
  const [coreId, setCoreId] = useState<number>(cores[0]?.id ?? 1);

  const [host, setHost] = useState("");
  const [sshPort, setSshPort] = useState("22");
  const [sshUser, setSshUser] = useState("root");
  const [authType, setAuthType] = useState<"password" | "key">("password");
  const [password, setPassword] = useState("");
  const [privateKey, setPrivateKey] = useState("");
  const [passphrase, setPassphrase] = useState("");

  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [checking, setChecking] = useState(false);
  const [preflight, setPreflight] = useState<Preflight | null>(null);

  const job = useNodeJob(panelId, "install");
  const [cancelling, setCancelling] = useState(false);
  const [retrying, setRetrying] = useState(false);

  const effectiveServerName = serverNameTouched ? serverName : slugify(name);

  const buildRequest = (): NodeInstallRequest => ({
    name: name.trim(),
    server_name: effectiveServerName,
    address: address.trim() || undefined,
    service_port: Number(servicePort),
    api_port: Number(apiPort),
    connection_type: connType,
    smart_port_selection: smartPorts,
    core_config_id: coreId,
    usage_coefficient: 1,
    keep_alive: 3600,
    data_limit: 0,
    force_reinstall: forceReinstall,
    ssh: {
      host: host.trim(),
      ssh_port: Number(sshPort),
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
      setError(err instanceof ApiError ? err.message : "Could not start the install");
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

  const canStep0 = name.trim() && effectiveServerName && servicePort && apiPort;
  const canStep1 =
    host.trim() && sshUser.trim() && (authType === "password" ? password : privateKey.trim());

  /* ── the live run ─────────────────────────────────────────────────────── */
  if (step === 2) {
    const running = job.state === "running";
    const failed = job.state === "fail" || job.state === "cancelled";
    const alreadyInstalled = /already installed/i.test(job.node?.status_message ?? "");

    return (
      <Sheet
        title={`Installing ${name}`}
        subtitle={
          running ? "This keeps going if you close it — the install runs on the server." : undefined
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
                {cancelling && <span className="spin" />} Cancel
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
              <button
                className="btn btn--primary"
                disabled={retrying}
                onClick={() => retry(forceReinstall)}
              >
                {retrying && <span className="spin" />} Retry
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
            Install cancelled. Anything already written on the server was left in place — retry with{" "}
            <b>Reinstall over it</b> if the name is now taken.
          </div>
        )}
        {job.state === "fail" && (
          <div className="alert alert--err">
            <div style={{ minWidth: 0 }}>
              <div className="alert__t">Install failed</div>
              {job.node?.status_message || "The log below has the detail."}
            </div>
          </div>
        )}

        <div className="wiz wiz--run">
          <div className="wiz__flow">
            <Timeline
              events={job.events}
              provision={job.node?.provision_status ?? "Pending"}
              live={running}
            />
          </div>
          <div className="wiz__term only-desktop">
            <Terminal events={job.events} live={running} />
          </div>
        </div>
      </Sheet>
    );
  }

  /* ── the two input steps ──────────────────────────────────────────────── */
  return (
    <Sheet
      title="Install a node"
      subtitle="The manager SSHes in, installs PasarGuard node, and registers it here."
      onClose={onClose}
      wide
      footer={
        step === 0 ? (
          <>
            <button className="btn btn--ghost" onClick={onClose}>
              Cancel
            </button>
            <button
              className="btn btn--primary"
              disabled={!canStep0}
              onClick={() => {
                setError(null);
                setStep(1);
              }}
            >
              Next
            </button>
          </>
        ) : (
          <>
            <button
              className="btn btn--ghost"
              onClick={() => {
                setStep(0);
                setPreflight(null);
              }}
            >
              Back
            </button>
            <button className="btn" disabled={!canStep1 || checking || busy} onClick={testSsh}>
              {checking && <span className="spin" />} Check server
            </button>
            <button
              className="btn btn--primary"
              disabled={!canStep1 || busy || checking}
              onClick={startInstall}
            >
              {busy && <span className="spin" />} Install
            </button>
          </>
        )
      }
    >
      <div className="steps">
        <span className="steps__n">
          step {step + 1} / 2 — {step === 0 ? "node" : "server access"}
        </span>
        <span className="steps__bar">
          <i style={{ width: step === 0 ? "50%" : "100%" }} />
        </span>
      </div>

      {error && <div className="alert alert--err">{error}</div>}

      {step === 0 && (
        <>
          <div className="field">
            <label htmlFor="w-name">Node name</label>
            <input
              id="w-name"
              className="input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="fra-node-1"
              autoFocus
              enterKeyHint="next"
            />
          </div>
          <div className="field">
            <label htmlFor="w-slug">Install name</label>
            <input
              id="w-slug"
              className="input mono"
              value={effectiveServerName}
              onChange={(e) => {
                setServerNameTouched(true);
                setServerName(slugify(e.target.value));
              }}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />
            <div className="hint">
              Used on the server for paths, the container and the uninstall. Lowercase, digits and
              hyphens.
            </div>
          </div>
          <div className="field">
            <label htmlFor="w-addr">Address the panel connects to</label>
            <input
              id="w-addr"
              className="input mono"
              value={address}
              onChange={(e) => setAddress(e.target.value)}
              placeholder="defaults to the SSH host"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
            />
          </div>
          <div className="row2">
            <div className="field">
              <label htmlFor="w-sp">Service port</label>
              <input
                id="w-sp"
                className="input mono"
                value={servicePort}
                onChange={(e) => setServicePort(e.target.value)}
                inputMode="numeric"
                pattern="\d*"
              />
            </div>
            <div className="field">
              <label htmlFor="w-ap">API port</label>
              <input
                id="w-ap"
                className="input mono"
                value={apiPort}
                onChange={(e) => setApiPort(e.target.value)}
                inputMode="numeric"
                pattern="\d*"
              />
            </div>
          </div>
          <label className="checkrow">
            <input
              type="checkbox"
              checked={smartPorts}
              onChange={(e) => setSmartPorts(e.target.checked)}
            />
            <span>
              <span className="t">Smart port selection</span>
              <span className="s">
                If a port is taken on the server, jump +10 and retry (62051 → 62061).
              </span>
            </span>
          </label>
          <label className="checkrow">
            <input
              type="checkbox"
              checked={forceReinstall}
              onChange={(e) => setForceReinstall(e.target.checked)}
            />
            <span>
              <span className="t">Reinstall over an existing node</span>
              <span className="s">
                Replace an install of the same name instead of stopping. Leave off unless you are
                re-running a failed install.
              </span>
            </span>
          </label>
          <div className="row2" style={{ marginTop: "var(--s3)" }}>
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
              <label htmlFor="w-core">Core config</label>
              {cores.length > 0 ? (
                <select
                  id="w-core"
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
                  id="w-core"
                  className="input mono"
                  value={coreId}
                  onChange={(e) => setCoreId(+e.target.value)}
                  inputMode="numeric"
                />
              )}
            </div>
          </div>
          <div className="alert" style={{ marginBottom: 0 }}>
            The node's API key is generated on the server and saved here automatically.
          </div>
        </>
      )}

      {step === 1 && (
        <>
          <div className="row2">
            <div className="field">
              <label htmlFor="w-host">SSH host</label>
              <input
                id="w-host"
                className="input mono"
                value={host}
                onChange={(e) => setHost(e.target.value)}
                placeholder="203.0.113.10"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                autoFocus
              />
            </div>
            <div className="field">
              <label htmlFor="w-sshp">SSH port</label>
              <input
                id="w-sshp"
                className="input mono"
                value={sshPort}
                onChange={(e) => setSshPort(e.target.value)}
                inputMode="numeric"
                pattern="\d*"
              />
            </div>
          </div>
          <div className="field">
            <label htmlFor="w-user">SSH user</label>
            <input
              id="w-user"
              className="input mono"
              value={sshUser}
              onChange={(e) => setSshUser(e.target.value)}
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
              <label htmlFor="w-pass">SSH password</label>
              <input
                id="w-pass"
                className="input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="off"
              />
            </div>
          ) : (
            <>
              <div className="field">
                <label htmlFor="w-key">Private key</label>
                <textarea
                  id="w-key"
                  className="textarea mono"
                  value={privateKey}
                  onChange={(e) => setPrivateKey(e.target.value)}
                  placeholder={"-----BEGIN OPENSSH PRIVATE KEY-----\n…"}
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                />
              </div>
              <div className="field">
                <label htmlFor="w-kp">Key passphrase</label>
                <input
                  id="w-kp"
                  className="input"
                  type="password"
                  value={passphrase}
                  onChange={(e) => setPassphrase(e.target.value)}
                  autoComplete="off"
                />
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

          <div className="alert" style={{ marginBottom: 0 }}>
            Connect as root, or a user with passwordless sudo. Docker and the pg-node CLI are
            installed automatically if missing.
          </div>
        </>
      )}
    </Sheet>
  );
}
