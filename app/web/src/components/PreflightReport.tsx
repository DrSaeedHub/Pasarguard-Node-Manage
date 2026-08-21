import type { Preflight } from "../lib/types";

/**
 * What the pre-install server check found.
 *
 * The point is to surface the handful of things that actually make installs
 * fail — no root/sudo, the install name already taken, the chosen ports busy —
 * while the user can still fix them, instead of after a failed install.
 */
export function PreflightReport({
  result,
  onEnableForce,
  forceEnabled,
}: {
  result: Preflight;
  /** Offered when the name clash can be resolved by reinstalling over it. */
  onEnableForce?: () => void;
  forceEnabled?: boolean;
}) {
  if (!result.ok) {
    return (
      <div className="alert alert--err">
        <div style={{ fontWeight: 600, marginBottom: 4 }}>Could not connect</div>
        {result.error || "Connection failed"}
      </div>
    );
  }

  const blocking = !result.can_sudo;

  return (
    <div className={`alert ${blocking ? "alert--err" : result.warnings.length ? "alert--warn" : "alert--ok"}`}>
      <div style={{ fontWeight: 600, marginBottom: 6 }}>
        {blocking ? "Connected, but the install would fail" : "Server looks ready"}
      </div>

      <div className="preflight-checks">
        <Check ok={result.can_sudo} label={result.is_root ? "root access" : "passwordless sudo"} />
        <Check ok={!result.name_in_use} label={result.name_in_use ? "install name taken" : "install name free"} />
        <Check
          ok={result.busy_ports.length === 0}
          label={result.busy_ports.length ? `ports busy: ${result.busy_ports.join(", ")}` : "ports free"}
        />
        <Check ok={result.has_docker} label={result.has_docker ? "docker installed" : "docker will be installed"} soft />
      </div>

      {result.os_name && (
        <div className="hint" style={{ marginTop: 6 }}>
          {result.username ? `${result.username} @ ` : ""}
          <span className="mono">{result.os_name}</span>
          {result.has_cli && " · pg-node CLI already present"}
        </div>
      )}

      {result.warnings.length > 0 && (
        <ul style={{ margin: "10px 0 0", paddingLeft: 18 }}>
          {result.warnings.map((w, i) => (
            <li key={i} style={{ marginBottom: 4 }}>
              {w}
            </li>
          ))}
        </ul>
      )}

      {onEnableForce && (
        <button className="btn btn--sm" style={{ marginTop: 10 }} onClick={onEnableForce}>
          Reinstall over the existing node
        </button>
      )}
      {result.name_in_use && forceEnabled && (
        <div className="hint" style={{ marginTop: 8 }}>
          The existing node will be replaced when you install.
        </div>
      )}
    </div>
  );
}

function Check({ ok, label, soft }: { ok: boolean; label: string; soft?: boolean }) {
  return (
    <span className={`preflight-check ${ok ? "ok" : soft ? "soft" : "bad"}`}>
      <span aria-hidden>{ok ? "✓" : soft ? "•" : "✕"}</span>
      {label}
    </span>
  );
}
