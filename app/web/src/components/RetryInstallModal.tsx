import { useEffect, useRef, useState } from "react";
import { api, ApiError } from "../lib/api";
import type { Node } from "../lib/types";
import { latestEventId, useNodeJob } from "../lib/useNodeJob";
import { FriendlyProgress } from "./FriendlyProgress";
import { Modal } from "./Modal";

/**
 * Re-run a failed install from the node list, streaming the same live progress
 * the wizard shows.
 *
 * The backend picks the cheapest thing that can work: a node whose server side
 * finished but whose panel registration failed is only re-registered, so a
 * retry does not fight with the install already sitting on the server.
 */
export function RetryInstallModal({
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
  const job = useNodeJob(panelId, "install");
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"install" | "register" | null>(null);
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  // The node's own message tells us whether the name is already taken.
  const nameTaken = /already installed/i.test(node.status_message ?? "");
  const [force, setForce] = useState(nameTaken);
  const started = useRef(false);

  const start = async (withForce: boolean) => {
    setError(null);
    setBusy(true);
    try {
      const baseline = job.events.length
        ? job.events[job.events.length - 1].id
        : await latestEventId(panelId, node.id);
      const res = await api.retryNode(panelId, node.id, {
        mode: "auto",
        smart_port_selection: true,
        force_reinstall: withForce,
      });
      setMode(res.mode);
      job.begin(node.id, baseline);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not start the retry");
    } finally {
      setBusy(false);
    }
  };

  // Kick the first attempt off as soon as the modal opens (StrictMode-safe).
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void start(nameTaken);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const cancel = async () => {
    setCancelling(true);
    try {
      await job.cancel();
    } finally {
      setCancelling(false);
    }
  };

  const running = job.state === "running";
  const failed = job.state === "fail" || job.state === "cancelled";

  return (
    <Modal
      title={`Retrying ${node.name}`}
      subtitle={
        running
          ? mode === "register"
            ? "The server is already set up — re-registering it on the panel."
            : "Running the install again over SSH. You can close this and it keeps going."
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
              {cancelling ? <span className="spinner" /> : "Cancel"}
            </button>
          </>
        ) : failed ? (
          <>
            <button className="btn btn--ghost" onClick={onDone}>
              Close
            </button>
            <button className="btn btn--primary" disabled={busy} onClick={() => start(force)}>
              {busy ? <span className="spinner" /> : "Try again"}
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
      {job.state === "ok" && <div className="alert alert--ok">Node installed and connected to the panel.</div>}
      {job.state === "cancelled" && <div className="alert alert--err">Retry cancelled.</div>}
      {job.state === "fail" && (
        <div className="alert alert--err">
          <div style={{ fontWeight: 600, marginBottom: 4 }}>Still failing</div>
          {job.node?.status_message || "Open the raw log below for details."}
        </div>
      )}

      {failed && (
        <label className="check" style={{ marginBottom: 16 }}>
          <input type="checkbox" checked={force} onChange={(e) => setForce(e.target.checked)} />
          <span>
            <span className="t">Reinstall over the existing node</span>
            <span className="s">
              Use this when the server says the install name is already taken — the previous attempt
              usually leaves one behind.
            </span>
          </span>
        </label>
      )}

      <FriendlyProgress
        events={job.events}
        provision={job.node?.provision_status ?? node.provision_status}
        live={running}
      />
    </Modal>
  );
}
