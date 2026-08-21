import { useState } from "react";
import { api, ApiError } from "../lib/api";
import { useToast } from "../lib/toast";
import { latestEventId, useNodeJob } from "../lib/useNodeJob";
import type { Node } from "../lib/types";
import { Modal } from "./Modal";
import { Terminal } from "./Terminal";

export function DeleteNodeModal({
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
  const [removeFromPanel, setRemoveFromPanel] = useState(true);
  const [uninstall, setUninstall] = useState(false);
  const [removeData, setRemoveData] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // uninstall-in-progress view
  const [phase, setPhase] = useState<"confirm" | "running">("confirm");
  const job = useNodeJob(panelId, "uninstall");
  const [cancelling, setCancelling] = useState(false);

  const startDelete = async (force: boolean) => {
    setError(null);
    setBusy(true);
    try {
      // Baseline the log so a retry doesn't inherit the previous failure.
      const baseline = uninstall ? await latestEventId(panelId, node.id) : 0;
      const res = await api.deleteNode(panelId, node.id, {
        remove_from_panel: removeFromPanel,
        uninstall_from_server: uninstall,
        remove_node_data: removeData,
        force,
      });
      if (res.uninstall_started) {
        setPhase("running");
        job.begin(node.id, baseline);
      } else {
        if (res.panel_error) {
          toast.push("err", `Removed here, but the panel refused: ${res.panel_error}`);
        } else {
          toast.push("ok", `Node ${node.name} removed`);
        }
        onDone();
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not delete node");
    } finally {
      setBusy(false);
    }
  };

  /** Uninstall failed — forget the node here regardless of the server state. */
  const removeAnyway = async () => {
    setError(null);
    setBusy(true);
    try {
      await api.deleteNode(panelId, node.id, {
        remove_from_panel: removeFromPanel,
        uninstall_from_server: false,
        remove_node_data: removeData,
        force: true,
      });
      toast.push("ok", `Node ${node.name} removed from the manager`);
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not remove node");
      setBusy(false);
    }
  };

  const retryUninstall = async () => {
    setError(null);
    setBusy(true);
    try {
      const baseline = await latestEventId(panelId, node.id);
      const res = await api.deleteNode(panelId, node.id, {
        remove_from_panel: false, // already handled on the first attempt
        uninstall_from_server: true,
        remove_node_data: removeData,
      });
      if (res.uninstall_started) job.begin(node.id, baseline);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not start the retry");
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

  if (phase === "running") {
    const running = job.state === "running";
    const failed = job.state === "fail" || job.state === "cancelled";
    return (
      <Modal
        title={`Uninstalling ${node.name}`}
        subtitle={running ? "Removing the node from the server over SSH…" : undefined}
        onClose={running ? onDone : onClose}
        wide
        footer={
          running ? (
            <>
              <button className="btn btn--ghost" onClick={onDone}>
                Run in background
              </button>
              <button className="btn btn--danger" onClick={cancel} disabled={cancelling}>
                {cancelling ? <span className="spinner" /> : "Cancel uninstall"}
              </button>
            </>
          ) : failed ? (
            <>
              <button className="btn btn--ghost" onClick={onDone}>
                Keep the node
              </button>
              <button className="btn btn--danger" onClick={removeAnyway} disabled={busy}>
                Remove from manager anyway
              </button>
              <button className="btn btn--primary" onClick={retryUninstall} disabled={busy}>
                {busy ? <span className="spinner" /> : "Retry uninstall"}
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
        {job.state === "ok" && <div className="alert alert--ok">Node uninstalled and removed everywhere.</div>}
        {job.state === "cancelled" && (
          <div className="alert alert--err">
            Uninstall cancelled. The node was kept here so you can retry or remove it anyway.
          </div>
        )}
        {job.state === "fail" && (
          <div className="alert alert--err">
            <div style={{ fontWeight: 600, marginBottom: 4 }}>Uninstall did not finish cleanly</div>
            {job.node?.status_message || "Check the log below, then retry or remove it from the manager anyway."}
          </div>
        )}
        <Terminal events={job.events} live={running} />
      </Modal>
    );
  }

  return (
    <Modal
      title={`Delete ${node.name}`}
      subtitle="Choose what to remove. Server uninstall uses the saved SSH credentials."
      onClose={onClose}
      footer={
        <>
          <button className="btn btn--ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="btn btn--danger" onClick={() => startDelete(false)} disabled={busy}>
            {busy ? <span className="spinner" /> : "Delete node"}
          </button>
        </>
      }
    >
      {error && <div className="alert alert--err">{error}</div>}

      <label className="check" style={{ marginBottom: 16 }}>
        <input type="checkbox" checked disabled />
        <span>
          <span className="t">Remove from the manager</span>
          <span className="s">Deletes this node from your manager. Always happens.</span>
        </span>
      </label>

      <label className="check" style={{ marginBottom: 16 }}>
        <input
          type="checkbox"
          checked={removeFromPanel}
          onChange={(e) => setRemoveFromPanel(e.target.checked)}
          disabled={node.panel_node_id == null}
        />
        <span>
          <span className="t">Remove from the PasarGuard panel</span>
          <span className="s">
            {node.panel_node_id == null
              ? "This node was never registered on the panel."
              : `Deletes node #${node.panel_node_id} from the panel via its API.`}
          </span>
        </span>
      </label>

      <label className="check" style={{ marginBottom: uninstall ? 12 : 0, opacity: node.has_server ? 1 : 0.55 }}>
        <input
          type="checkbox"
          checked={uninstall}
          onChange={(e) => setUninstall(e.target.checked)}
          disabled={!node.has_server}
        />
        <span>
          <span className="t">Uninstall from the server (SSH)</span>
          <span className="s">
            {node.has_server
              ? `Runs "pg-node uninstall --name ${node.server_node_name ?? ""}" on ${node.server_host} using saved SSH credentials.`
              : "No SSH credentials saved — only available for nodes installed by the wizard."}
          </span>
        </span>
      </label>

      {uninstall && (
        <label className="check" style={{ marginLeft: 26 }}>
          <input type="checkbox" checked={removeData} onChange={(e) => setRemoveData(e.target.checked)} />
          <span>
            <span className="t">Also remove node data files</span>
            <span className="s">
              Deletes /var/lib/{node.server_node_name ?? "<name>"} (certs and config) from the server.
            </span>
          </span>
        </label>
      )}

      {node.job_running && (
        <div className="alert alert--warn" style={{ marginTop: 16, marginBottom: 0 }}>
          An {node.job_kind} is running for this node right now. Cancel it first, or delete with
          <b> remove anyway</b> after it stops.
        </div>
      )}
    </Modal>
  );
}
