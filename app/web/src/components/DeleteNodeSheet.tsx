import { useState } from "react";
import { ApiError, api } from "../lib/api";
import { useToast } from "../lib/toast";
import type { Node } from "../lib/types";
import { latestEventId, useNodeJob } from "../lib/useNodeJob";
import { Sheet } from "../ui/Sheet";
import { Terminal } from "./Terminal";

/**
 * Deleting a node is three separate decisions, so it asks three questions:
 * forget it here, remove it from the panel, and tear it off the server. Only
 * the first is mandatory.
 */
export function DeleteNodeSheet({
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
  const [phase, setPhase] = useState<"confirm" | "running">("confirm");
  const job = useNodeJob(panelId, "uninstall");
  const [cancelling, setCancelling] = useState(false);

  const startDelete = async (force: boolean) => {
    setError(null);
    setBusy(true);
    try {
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
        if (res.panel_error) toast.push("err", `Removed here, but the panel refused: ${res.panel_error}`);
        else toast.push("ok", `${node.name} removed`);
        onDone();
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not delete the node");
    } finally {
      setBusy(false);
    }
  };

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
      toast.push("ok", `${node.name} removed from the manager`);
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not remove the node");
      setBusy(false);
    }
  };

  const retryUninstall = async () => {
    setError(null);
    setBusy(true);
    try {
      const baseline = await latestEventId(panelId, node.id);
      const res = await api.deleteNode(panelId, node.id, {
        remove_from_panel: false, // handled on the first attempt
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
      <Sheet
        title={`Uninstalling ${node.name}`}
        subtitle={running ? "Removing it from the server over SSH." : undefined}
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
                Keep it
              </button>
              <button className="btn btn--danger" onClick={removeAnyway} disabled={busy}>
                Remove anyway
              </button>
              <button className="btn btn--primary" onClick={retryUninstall} disabled={busy}>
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
        {job.state === "ok" && <div className="alert alert--ok">Node uninstalled and removed.</div>}
        {job.state === "cancelled" && (
          <div className="alert alert--err">
            Uninstall cancelled. The node was kept here so you can retry or remove it anyway.
          </div>
        )}
        {job.state === "fail" && (
          <div className="alert alert--err">
            <div style={{ minWidth: 0 }}>
              <div className="alert__t">Uninstall did not finish cleanly</div>
              {job.node?.status_message || "Check the log, then retry or remove it anyway."}
            </div>
          </div>
        )}
        <Terminal events={job.events} live={running} label={`${node.name}.uninstall`} />
      </Sheet>
    );
  }

  return (
    <Sheet
      title={`Delete ${node.name}`}
      subtitle="Choose what to remove. The server uninstall uses the saved SSH credentials."
      onClose={onClose}
      footer={
        <>
          <button className="btn btn--ghost" onClick={onClose} disabled={busy}>
            Cancel
          </button>
          <button className="btn btn--danger" onClick={() => startDelete(false)} disabled={busy}>
            {busy && <span className="spin" />} Delete
          </button>
        </>
      }
    >
      {error && <div className="alert alert--err">{error}</div>}

      <label className="checkrow">
        <input type="checkbox" checked disabled />
        <span>
          <span className="t">Remove from the manager</span>
          <span className="s">Always happens.</span>
        </span>
      </label>

      <label className="checkrow">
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
              : `Deletes node #${node.panel_node_id} from the panel.`}
          </span>
        </span>
      </label>

      <label className="checkrow">
        <input
          type="checkbox"
          checked={uninstall}
          onChange={(e) => setUninstall(e.target.checked)}
          disabled={!node.has_server}
        />
        <span>
          <span className="t">Uninstall from the server</span>
          <span className="s">
            {node.has_server
              ? `Runs pg-node uninstall on ${node.server_host} over SSH.`
              : "No SSH credentials saved — add them from the node's menu first."}
          </span>
        </span>
      </label>

      {uninstall && (
        <label className="checkrow" style={{ marginInlineStart: "var(--s6)" }}>
          <input
            type="checkbox"
            checked={removeData}
            onChange={(e) => setRemoveData(e.target.checked)}
          />
          <span>
            <span className="t">Also delete its data files</span>
            <span className="s">
              Removes /var/lib/{node.server_node_name ?? "<name>"} — certificates and config.
            </span>
          </span>
        </label>
      )}

      {node.job_running && (
        <div className="alert alert--warn" style={{ marginTop: "var(--s3)", marginBottom: 0 }}>
          An {node.job_kind} is running for this node right now. Cancel it first, or delete with
          "remove anyway" once it stops.
        </div>
      )}
    </Sheet>
  );
}
