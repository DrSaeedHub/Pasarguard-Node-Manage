/**
 * Machine state, rendered.
 *
 * Colour reinforces; it never carries. Every pill has a text label and a glyph
 * whose *silhouette* differs — a filled disc is present, a hollow ring is
 * absent, a triangle is the only angular shape — so the states survive
 * protanopia, deuteranopia and a black-and-white screenshot.
 *
 * Only genuinely transient states animate, and the animation is keyed on the
 * status string rather than the poll response, so a 2s refresh that returns the
 * same value does not restart it and make the dot stutter.
 */

export type Kind = "ok" | "warn" | "err" | "busy" | "idle";

const NODE_KIND: Record<string, Kind> = {
  connected: "ok",
  connecting: "busy",
  error: "err",
  disabled: "idle",
  limited: "warn",
  unknown: "idle",
};

const PANEL_KIND: Record<string, Kind> = {
  Connected: "ok",
  AuthFailed: "err",
  Unreachable: "err",
  Unknown: "idle",
};

/** The data-state value that drives the signal rail. */
export function nodeState(status: string): string {
  const k = NODE_KIND[status] ?? "idle";
  return k === "ok" ? "connected" : k === "err" ? "error" : k === "busy" ? "busy" : "disabled";
}

export function panelState(status: string): string {
  const k = PANEL_KIND[status] ?? "idle";
  return k === "ok" ? "connected" : k === "err" ? "error" : "disabled";
}

export function Pill({ kind, label }: { kind: Kind; label: string }) {
  const live = kind === "busy";
  return (
    <span className={`pill pill--${kind}${live ? " pill--live" : ""}`}>
      {/* A healthy state gets a check, everything else a dot — the label always
          carries the word, so colour never stands alone. */}
      {kind === "ok" ? (
        <span className="pill__i" aria-hidden="true">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="9" strokeWidth="2" />
            <path d="m8.5 12.5 2.5 2.5 4.5-5" />
          </svg>
        </span>
      ) : (
        <span className="pill__g" aria-hidden="true" />
      )}
      {label}
    </span>
  );
}

export function NodeStatus({ status }: { status: string }) {
  return <Pill kind={NODE_KIND[status] ?? "idle"} label={status} />;
}

export function PanelStatusPill({ status }: { status: string }) {
  const label = status === "AuthFailed" ? "auth failed" : status.toLowerCase();
  return <Pill kind={PANEL_KIND[status] ?? "idle"} label={label} />;
}

/**
 * The provisioning lifecycle, which is a different vocabulary from liveness —
 * shown only while it is saying something the status pill does not.
 */
export function ProvisionTag({ status }: { status: string }) {
  if (!status || status === "Manual" || status === "Installed") return null;
  const busy = /Installing|Pending|Uninstalling|Transferring/.test(status);
  const bad = /Failed|Cancelled/.test(status);
  const label = status.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
  return <Pill kind={bad ? "err" : busy ? "busy" : "warn"} label={label} />;
}
