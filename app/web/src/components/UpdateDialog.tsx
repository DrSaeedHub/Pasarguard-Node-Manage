import { servedVersion } from "../lib/bootstrap";
import { useUpdate } from "../lib/update";
import { Sheet } from "../ui/Sheet";
import { IconDownload, IconLink } from "../ui/Icon";

/**
 * Updating the panel, from the panel.
 *
 * The awkward part is the middle: applying an update restarts the panel, so the
 * page watching it loses the server it is watching. That is not an error and is
 * deliberately not shown as one — the poll simply fails while the panel is
 * down, and the panel coming back with a finished run is what ends the wait.
 *
 * The success screen is tied to the *version*, not the stage: a finished run
 * outlives itself, so "done, reload" shows only while the build that served
 * this page differs from the build now answering.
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

  const stale = Boolean(servedVersion) && Boolean(current) && servedVersion !== current;
  const done = !running && stage === "succeeded" && (stale || (!servedVersion && !available));
  const failed = !running && stage === "failed" && !available;
  const offer = !running && !done && !failed;

  const title = running
    ? "Installing"
    : done
      ? "Updated"
      : failed
        ? "Update failed"
        : available
          ? `Version ${latest} available`
          : "Up to date";

  return (
    <Sheet
      title={title}
      subtitle={current ? `running ${current}` : undefined}
      onClose={close}
      wide
      footer={
        <>
          <button className="btn btn--ghost" onClick={close}>
            Close
          </button>
          {done && (
            <button className="btn btn--primary" onClick={() => window.location.reload()}>
              Reload
            </button>
          )}
          {(offer || failed) && (
            <>
              <button className="btn" onClick={() => void check()} disabled={isChecking}>
                {isChecking && <span className="spin" />} Check again
              </button>
              <button
                className="btn btn--primary"
                disabled={!status?.can_apply || isStarting || (!available && !failed)}
                onClick={() => void start(status?.latest.version ?? "")}
              >
                {isStarting ? <span className="spin" /> : <IconDownload size={14} />}
                {failed ? "Try again" : available ? `Install ${latest}` : "Reinstall"}
              </button>
            </>
          )}
        </>
      }
    >
      {running && (
        <>
          <div className="alert alert--info">
            <div style={{ minWidth: 0 }}>
              Installing {state?.target_version || "the latest release"}. The panel restarts
              part-way through, so this page loses contact for a moment — that is the update
              working, not failing.
            </div>
          </div>
          <LogTail lines={state?.log ?? []} />
        </>
      )}

      {done && (
        <div className="alert alert--ok">
          <div style={{ minWidth: 0 }}>
            {state?.from_version && state.from_version !== current
              ? `Updated from ${state.from_version} to ${current}.`
              : `Running ${current}.`}
            {stale && " Reload to pick up the new interface."}
          </div>
        </div>
      )}

      {failed && (
        <>
          <div className="alert alert--err">
            <div style={{ minWidth: 0 }}>
              <div className="alert__t">The installer did not finish</div>
              {state?.error || "Nothing was removed — the previous version is still in place."}
            </div>
          </div>
          <LogTail lines={state?.log ?? []} />
        </>
      )}

      {offer && (
        <>
          <p className="lede" style={{ color: "var(--text-muted)", fontSize: "var(--t-small)" }}>
            {available
              ? "Installing runs the same installer the one-line command runs, then restarts. Panels, nodes and settings are kept."
              : "Nothing newer has been published. You can still reinstall the current release."}
          </p>
          {status?.note && <p className="hint">{status.note}</p>}
          {status && !status.can_apply && status.reason && (
            <div className="alert alert--warn">{status.reason}</div>
          )}
          {available && status?.latest.notes && (
            <div className="notes">
              <div className="notes__h">
                <span>{status.latest.name || status.latest.version}</span>
                {status.latest.url && (
                  <a href={status.latest.url} target="_blank" rel="noreferrer">
                    <IconLink size={12} /> notes
                  </a>
                )}
              </div>
              <pre>{status.latest.notes}</pre>
            </div>
          )}
        </>
      )}

      {!status && error && <div className="alert alert--err">{error}</div>}
      {startError && <div className="alert alert--err">{startError}</div>}

      <div className="kv" style={{ marginTop: "var(--s4)" }}>
        <span className="k">source</span>
        <span className="v">{status?.source || "—"}</span>
        <span className="k">checked</span>
        <span className="v">
          {status?.checked_at ? new Date(status.checked_at).toLocaleString() : "never"}
        </span>
      </div>
      {status?.error && <p className="hint hint--err">{status.error}</p>}
    </Sheet>
  );
}

function LogTail({ lines }: { lines: string[] }) {
  if (!lines.length) return null;
  return (
    <div className="term term--tall" style={{ marginTop: "var(--s3)" }}>
      <div className="term__head">
        <span className="mono">update.log</span>
        <span className="mono">{lines.length} lines</span>
      </div>
      <div className="term__body">
        {lines.map((l, i) => (
          <div className="term__ln" key={i}>
            <span className="term__g">·</span>
            <span>{l}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
