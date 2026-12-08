import { useEffect, useState } from "react";
import { ApiError, api } from "../lib/api";
import { useToast } from "../lib/toast";
import type { Node, NodePreferences, NodeTransferRequest, Preflight } from "../lib/types";
import { latestEventId, useNodeJob } from "../lib/useNodeJob";
import { slugify } from "../lib/util";
import { Sheet } from "../ui/Sheet";
import { PreflightReport } from "./PreflightReport";
import { Terminal } from "./Terminal";

type PanelAction = NodeTransferRequest["panel_action"];

/**
 * Move a node to another server, keeping it the same node.
 *
 * The only thing asked for is how to reach the new server. The install name,
 * ports, protocol, core and the rest are the node's own and are carried over;
 * the two real decisions are what the panel should do with the node it already
 * has, and whether the old server should be cleaned up.
 */
export function TransferNodeSheet({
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
  const job = useNodeJob(panelId, "transfer");

  const [host, setHost] = useState("");
  const [sshPort, setSshPort] = useState("22");
  const [username, setUsername] = useState("root");
  const [authType, setAuthType] = useState<"password" | "key">("password");
  const [password, setPassword] = useState("");
  const [privateKey, setPrivateKey] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [address, setAddress] = useState("");

  const [panelAction, setPanelAction] = useState<PanelAction>("replace");
  const [uninstallOld, setUninstallOld] = useState(false);
  const [removeOldData, setRemoveOldData] = useState(true);
  const [keepApiKey, setKeepApiKey] = useState(true);
  const [force, setForce] = useState(false);

  const [prefs, setPrefs] = useState<NodePreferences | null>(null);
  const [preflight, setPreflight] = useState<Preflight | null>(null);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [phase, setPhase] = useState<"form" | "running">("form");

  useEffect(() => {
    api
      .nodePreferences()
      .then(setPrefs)
      .catch(() => setPrefs({ transfer_rename_prefix: "DELETE_", transfer_rename_suffix: "" }));
  }, []);

  const installName = node.server_node_name || slugify(node.name);
  const keptName = prefs
    ? `${prefs.transfer_rename_prefix}${node.name}${prefs.transfer_rename_suffix}`
    : `DELETE_${node.name}`;
  const registered = node.panel_node_id != null;
  const canSubmit =
    host.trim() !== "" && (authType === "password" ? password !== "" : privateKey.trim() !== "");

  const ssh = () => ({
    host: host.trim(),
    ssh_port: Number(sshPort) || 22,
    ssh_username: username.trim() || "root",
    auth_type: authType,
    password: authType === "password" ? password : undefined,
    private_key: authType === "key" ? privateKey : undefined,
    key_passphrase: passphrase || undefined,
  });

  const check = async () => {
    setError(null);
    setPreflight(null);
    setChecking(true);
    try {
      setPreflight(
        await api.testSsh(panelId, {
          name: node.name,
          server_name: installName,
          service_port: node.port,
          api_port: node.api_port,
          connection_type: node.connection_type === "rest" ? "rest" : "grpc",
          smart_port_selection: true,
          core_config_id: node.core_config_id,
          usage_coefficient: node.usage_coefficient,
          keep_alive: node.keep_alive,
          data_limit: node.data_limit,
          ssh: ssh(),
        }),
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not check the server");
    } finally {
      setChecking(false);
    }
  };

  const start = async (withForce = force) => {
    setError(null);
    setBusy(true);
    try {
      const baseline = job.events.length
        ? job.events[job.events.length - 1].id
        : await latestEventId(panelId, node.id);
      await api.transferNode(panelId, node.id, {
        ssh: ssh(),
        address: address.trim() || undefined,
        panel_action: panelAction,
        uninstall_old: uninstallOld,
        remove_old_data: removeOldData,
        keep_api_key: keepApiKey,
        smart_port_selection: true,
        force_reinstall: withForce,
      });
      setPhase("running");
      job.begin(node.id, baseline);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not start the transfer");
    } finally {
      setBusy(false);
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

  useEffect(() => {
    if (job.state === "ok") toast.push("ok", `${node.name} moved to ${host.trim()}`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [job.state]);

  /* ── running ─────────────────────────────────────────────────────────── */
  if (phase === "running") {
    const running = job.state === "running";
    const failed = job.state === "fail" || job.state === "cancelled";
    const last = job.events[job.events.length - 1];
    return (
      <Sheet
        title={`Moving ${node.name}`}
        subtitle={running ? `To ${host.trim()} over SSH. The old server keeps serving until the switch.` : undefined}
        onClose={running ? onDone : failed ? onClose : onDone}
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
              <button className="btn btn--ghost" onClick={onClose}>
                Close
              </button>
              <button className="btn" disabled={busy} onClick={() => setPhase("form")}>
                Change settings
              </button>
              <button className="btn" disabled={busy} onClick={() => start(true)}>
                Retry, reinstall over it
              </button>
              <button className="btn btn--primary" disabled={busy} onClick={() => start()}>
                {busy && <span className="spin" />} Retry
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
          <div className={`alert ${last?.is_success === false ? "alert--warn" : "alert--ok"}`}>
            <div style={{ minWidth: 0 }}>
              <div className="alert__t">Transfer complete</div>
              {last?.message}
            </div>
          </div>
        )}
        {failed && (
          <div className="alert alert--err">
            <div style={{ minWidth: 0 }}>
              <div className="alert__t">
                {job.state === "cancelled" ? "Transfer cancelled" : "Transfer failed"}
              </div>
              {(last?.message ?? "Check the log below.").split("\n--- last installer output ---")[0]}
            </div>
          </div>
        )}
        <Terminal events={job.events} live={running} label={`${installName}.transfer`} />
      </Sheet>
    );
  }

  /* ── form ────────────────────────────────────────────────────────────── */
  return (
    <Sheet
      title={`Transfer ${node.name}`}
      subtitle="Install this exact node on another server, then point the panel at it."
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn btn--ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="btn" onClick={check} disabled={!canSubmit || checking || busy}>
            {checking && <span className="spin" />} Check server
          </button>
          <button
            className="btn btn--primary"
            onClick={() => start()}
            disabled={!canSubmit || busy || checking || node.job_running}
          >
            {busy && <span className="spin" />} Transfer
          </button>
        </>
      }
    >
      {error && <div className="alert alert--err">{error}</div>}
      {node.job_running && (
        <div className="alert alert--warn">
          An {node.job_kind} is running for this node right now. Wait for it to finish first.
        </div>
      )}

      <div className="kv" style={{ marginBottom: "var(--s4)" }}>
        <span className="k">stays the same</span>
        <span className="v">
          name {node.name} · install name {installName} · ports {node.port}/{node.api_port} ·{" "}
          {node.connection_type} · core #{node.core_config_id}
        </span>
        <span className="k">moves from</span>
        <span className="v">{node.server_host || node.address}</span>
      </div>

      <div className="row2">
        <div className="field">
          <label htmlFor="t-host">New server IP / host</label>
          <input
            id="t-host"
            className="input mono"
            value={host}
            onChange={(e) => setHost(e.target.value)}
            placeholder="203.0.113.20"
            inputMode="url"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            autoFocus
            required
          />
        </div>
        <div className="field">
          <label htmlFor="t-port">SSH port</label>
          <input
            id="t-port"
            className="input mono"
            value={sshPort}
            onChange={(e) => setSshPort(e.target.value)}
            inputMode="numeric"
            pattern="\d*"
          />
        </div>
      </div>

      <div className="row2">
        <div className="field">
          <label htmlFor="t-user">SSH user</label>
          <input
            id="t-user"
            className="input mono"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="root"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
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
      </div>

      {authType === "password" ? (
        <div className="field">
          <label htmlFor="t-pass">Password</label>
          <input
            id="t-pass"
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
            <label htmlFor="t-key">Private key</label>
            <textarea
              id="t-key"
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
            <label htmlFor="t-kp">Key passphrase</label>
            <input
              id="t-kp"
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
        <label htmlFor="t-addr">Address on the panel</label>
        <input
          id="t-addr"
          className="input mono"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          placeholder={host.trim() || "same as the new server"}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
        />
        <div className="hint">Leave empty to use the new server's IP. Use a domain if the node has one.</div>
      </div>

      {preflight && (
        <PreflightReport
          result={preflight}
          onEnableForce={preflight.name_in_use && !force ? () => setForce(true) : undefined}
          forceEnabled={force}
        />
      )}

      <div className="field" style={{ marginTop: "var(--s4)" }}>
        <label>The node on the panel</label>
      </div>
      {!registered && (
        <div className="alert alert--info">
          This node is not registered on the panel yet; it will be registered with the new address.
        </div>
      )}
      <ActionRow
        value="replace"
        current={panelAction}
        onPick={setPanelAction}
        disabled={!registered}
        title="Replace it (edit in place)"
        sub={`Panel node #${node.panel_node_id ?? "—"} keeps its id and usage history; only its address, certificate and key change.`}
      />
      <ActionRow
        value="delete"
        current={panelAction}
        onPick={setPanelAction}
        disabled={!registered}
        title="Delete it and create a new one"
        sub={`A fresh node named "${node.name}" with the same settings is created, and the old one is deleted.`}
      />
      <ActionRow
        value="rename"
        current={panelAction}
        onPick={setPanelAction}
        disabled={!registered}
        title="Rename and disable it, then create a new one"
        sub={`The old one becomes "${keptName}" (disabled; a number is added if that name is taken) and a new "${node.name}" is created. The prefix and suffix are in Settings → Nodes.`}
      />

      <div className="field" style={{ marginTop: "var(--s4)" }}>
        <label>The old server</label>
      </div>
      <label className="checkrow">
        <input
          type="checkbox"
          checked={uninstallOld}
          onChange={(e) => setUninstallOld(e.target.checked)}
          disabled={!node.has_server}
        />
        <span>
          <span className="t">Uninstall it from the old server</span>
          <span className="s">
            {node.has_server
              ? `After the panel has switched over, runs pg-node uninstall on ${node.server_host}. Otherwise it is left running there.`
              : "No SSH access is saved for the old server — add it from the node's menu to enable this."}
          </span>
        </span>
      </label>
      {uninstallOld && (
        <label className="checkrow" style={{ marginInlineStart: "var(--s6)" }}>
          <input
            type="checkbox"
            checked={removeOldData}
            onChange={(e) => setRemoveOldData(e.target.checked)}
          />
          <span>
            <span className="t">Also delete its data files</span>
            <span className="s">Removes /var/lib/{installName} on the old server.</span>
          </span>
        </label>
      )}

      <div className="field" style={{ marginTop: "var(--s4)" }}>
        <label>Options</label>
      </div>
      <label className="checkrow">
        <input type="checkbox" checked={keepApiKey} onChange={(e) => setKeepApiKey(e.target.checked)} />
        <span>
          <span className="t">Keep the same API key</span>
          <span className="s">Off: the new server generates a new one. The certificate is always new.</span>
        </span>
      </label>
      <label className="checkrow">
        <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} />
        <span>
          <span className="t">Reinstall over an existing "{installName}" on the new server</span>
          <span className="s">Needed if an earlier attempt already installed it there.</span>
        </span>
      </label>
    </Sheet>
  );
}

function ActionRow({
  value,
  current,
  onPick,
  disabled,
  title,
  sub,
}: {
  value: PanelAction;
  current: PanelAction;
  onPick: (v: PanelAction) => void;
  disabled?: boolean;
  title: string;
  sub: string;
}) {
  return (
    <label className="checkrow">
      <input
        type="radio"
        name="panel-action"
        checked={!disabled && current === value}
        onChange={() => onPick(value)}
        disabled={disabled}
      />
      <span>
        <span className="t">{title}</span>
        <span className="s">{sub}</span>
      </span>
    </label>
  );
}
