type Kind = "ok" | "warn" | "err" | "idle";

const NODE_STATUS_KIND: Record<string, Kind> = {
  connected: "ok",
  connecting: "warn",
  error: "err",
  disabled: "idle",
  limited: "warn",
  unknown: "idle",
};

const PANEL_STATUS_KIND: Record<string, Kind> = {
  Connected: "ok",
  AuthFailed: "err",
  Unreachable: "err",
  Unknown: "idle",
};

function Pill({ kind, label }: { kind: Kind; label: string }) {
  return (
    <span className={`status status--${kind}`}>
      <span className="dot" />
      {label}
    </span>
  );
}

export function NodeStatus({ status }: { status: string }) {
  return <Pill kind={NODE_STATUS_KIND[status] ?? "idle"} label={status} />;
}

export function PanelStatus({ status }: { status: string }) {
  const label = status === "AuthFailed" ? "auth failed" : status.toLowerCase();
  return <Pill kind={PANEL_STATUS_KIND[status] ?? "idle"} label={label} />;
}

// Provision lifecycle (install/uninstall) — shown as a subtle tag, not a dot.
export function ProvisionTag({ status }: { status: string }) {
  if (!status || status === "Manual" || status === "Installed") return null;
  const busy = status === "Installing" || status === "Pending" || status === "Uninstalling";
  const bad = /Failed|Cancelled/.test(status);
  return (
    <span className={`status status--${bad ? "err" : "warn"}`} title="Provisioning state">
      {busy && <span className="spinner" style={{ width: 11, height: 11 }} />}
      {humanize(status)}
    </span>
  );
}

function humanize(s: string): string {
  return s.replace(/([a-z])([A-Z])/g, "$1 $2").toLowerCase();
}
