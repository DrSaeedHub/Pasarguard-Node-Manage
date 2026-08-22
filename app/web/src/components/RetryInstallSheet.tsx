import { useEffect, useRef, useState } from "react";
import { ApiError, api } from "../lib/api";
import type { Node } from "../lib/types";
import { latestEventId, useNodeJob } from "../lib/useNodeJob";
import { Sheet } from "../ui/Sheet";
import { Terminal } from "./Terminal";
import { Timeline } from "./Timeline";

/**
 * Re-run a failed install from the node list.
 *
 * The backend picks the cheapest thing that can work: a node whose server side
 * finished but whose panel registration failed is only re-registered, so a
 * retry does not fight with the install already sitting on the server.
 */
export function RetryInstallSheet({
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
  const nameTaken = /already installed/i.test(node.status_message ?? "");
  const [force] = useState(nameTaken);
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

  // Kick the first attempt off as the sheet opens (StrictMode-safe).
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
    <Sheet
      title={`Retrying ${node.name}`}
      subtitle={
        mode === "register"
          ? "Already installed on the server — only re-registering it on the panel."
          : running
            ? "Re-running the install over SSH."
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
              {cancelling && <span className="spin" />} Cancel
            </button>
          </>
        ) : failed ? (
          <>
            <button className="btn btn--ghost" onClick={onDone}>
              Close
            </button>
            <button className="btn" disabled={busy} onClick={() => start(true)}>
              Reinstall over it
            </button>
            <button className="btn btn--primary" disabled={busy} onClick={() => start(force)}>
              {busy && <span className="spin" />} Retry again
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
      {job.state === "ok" && <div className="alert alert--ok">Node installed and connected.</div>}
      {job.state === "fail" && (
        <div className="alert alert--err">
          <div style={{ minWidth: 0 }}>
            <div className="alert__t">Retry failed</div>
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
