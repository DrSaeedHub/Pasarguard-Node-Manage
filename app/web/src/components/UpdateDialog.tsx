import { servedVersion } from "../lib/bootstrap";
import { useUpdate } from "../lib/update";
import { Modal } from "./Modal";

/**
 * Updating the panel, from the panel.
 *
 * The success screen is tied to the *version*, not to the stage. A finished run
 * outlives itself — a panel updated in March still reports it in June — so
 * "done, reload" is shown only while the build that served this page differs
 * from the build now answering, which is exactly what reloading fixes.
 */
export function UpdateDialog() {
  const { status, close, check, isChecking, start, isStarting, startError, applying, error } =
    useUpdate();

  const state = status?.state;
  const stage = state?.stage ?? "idle";
  const running = applying || stage === "running";
  const available = Boolean(status?.update_available);
  const current = status?.current_version ?? "";
  const latest = status?.latest.version ?? "";

  const pageIsStale = Boolean(servedVersion) && Boolean(current) && servedVersion !== current;
  const showDone = !running && stage === "succeeded" && (pageIsStale || (!servedVersion && !available));
  const showFailed = !running && stage === "failed" && !available;
  const showOffer = !running && !showDone && !showFailed;

  const title = running
    ? "Installing the update"
    : showDone
      ? "The panel was updated"
      : showFailed
        ? "The update did not finish"
        : available
          ? `Version ${latest} is available`
          : "The panel is up to date";

  return (
    <Modal
      title={title}
      subtitle={current ? `Running ${current}` : undefined}
      onClose={close}
      wide
      footer={
        <>
          <button className="btn btn--ghost" onClick={close}>
            Close
          </button>
          {showDone && (
            <button className="btn btn--primary" onClick={() => window.location.reload()}>
              Reload the page
            </button>
          )}
          {(showOffer || showFailed) && (
            <>
              <button className="btn btn--ghost" onClick={() => void check()} disabled={isChecking}>
                {isChecking ? <span className="spinner" /> : null} Check again
              </button>
              <button
                className="btn btn--primary"
                disabled={!status?.can_apply || isStarting || (!available && !showFailed)}
                onClick={() => void start(status?.latest.version ?? "")}
              >
                {isStarting ? <span className="spinner" /> : null}
                {showFailed ? "Try again" : available ? `Install ${latest}` : "Reinstall"}
              </button>
            </>
          )}
        </>
      }
    >
      {running && <ApplyingBody log={state?.log ?? []} target={state?.target_version ?? ""} />}
      {showDone && <DoneBody from={state?.from_version ?? ""} to={current} stale={pageIsStale} />}
      {showFailed && <FailedBody reason={state?.error ?? ""} log={state?.log ?? []} />}
      {showOffer && <OfferBody />}

      {!status && error && <div className="alert alert--err">{error}</div>}
      {startError && <div className="alert alert--err">{startError}</div>}

      {/* Where the answer came from, and when. A panel that cannot reach the
          release host says so here rather than looking up to date. */}
      <div className="kv kv--foot">
        <div className="k">source</div>
        <div className="v">{status?.source || "—"}</div>
        <div className="k">checked</div>
        <div className="v">
          {status?.checked_at ? new Date(status.checked_at).toLocaleString() : "never"}
        </div>
      </div>
      {status?.error && <p className="hint hint--err">{status.error}</p>}
    </Modal>
  );
}

function OfferBody() {
  const { status } = useUpdate();
  const available = Boolean(status?.update_available);
  const notes = status?.latest.notes ?? "";

  if (!status?.can_apply && status?.reason) {
    return (
      <>
        <p className="lede">
          {available
            ? `Version ${status.latest.version} has been published.`
            : "This panel is running the newest release it knows about."}
        </p>
        <div className="alert alert--warn">{status.reason}</div>
      </>
    );
  }

  return (
    <>
      <p className="lede">
        {available
          ? "Installing runs the same installer the one-line command runs, then restarts the service. Panels, nodes and settings are kept."
          : "Nothing newer has been published. You can still reinstall the current release if something looks wrong."}
      </p>
      {status?.note && <p className="hint">{status.note}</p>}
      {available && notes && (
        <div className="notes">
          <div className="notes__head">
            {status?.latest.name || status?.latest.version}
            {status?.latest.url && (
              <a href={status.latest.url} target="_blank" rel="noreferrer">
                release notes ↗
              </a>
            )}
          </div>
          <pre>{notes}</pre>
        </div>
      )}
    </>
  );
}

function ApplyingBody({ log, target }: { log: string[]; target: string }) {
  return (
    <>
      <p className="lede">
        <span className="spinner" /> Installing {target || "the latest release"}. The panel restarts
        part-way through, so this page will lose contact with it for a moment — that is the update
        working, not failing.
      </p>
      <LogTail lines={log} />
    </>
  );
}

function DoneBody({ from, to, stale }: { from: string; to: string; stale: boolean }) {
  return (
    <>
      <p className="lede">
        {from && to && from !== to ? `Updated from ${from} to ${to}.` : `The panel is running ${to}.`}
      </p>
      {stale && (
        <p className="hint">
          This page came from the previous version. Reload it to pick up the new interface.
        </p>
      )}
    </>
  );
}

function FailedBody({ reason, log }: { reason: string; log: string[] }) {
  return (
    <>
      <div className="alert alert--err">{reason || "The installer did not finish."}</div>
      <p className="hint">
        Nothing was removed: a failed install leaves the previous version in place. The installer's
        own output is below.
      </p>
      <LogTail lines={log} />
    </>
  );
}

function LogTail({ lines }: { lines: string[] }) {
  if (!lines.length) return null;
  return (
    <pre className="term term--tall">
      {lines.map((line, i) => (
        <div key={i}>{line}</div>
      ))}
    </pre>
  );
}
