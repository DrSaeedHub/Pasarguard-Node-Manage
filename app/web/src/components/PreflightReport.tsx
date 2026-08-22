import type { Preflight } from "../lib/types";

/**
 * What the pre-install check found.
 *
 * The point is to surface the handful of things that actually make installs
 * fail — no root or sudo, the install name already taken, the chosen ports busy
 * — while the operator can still fix them, rather than after a failed install.
 */
export function PreflightReport({
  result,
  onEnableForce,
  forceEnabled,
}: {
  result: Preflight;
  onEnableForce?: () => void;
  forceEnabled?: boolean;
}) {
  if (!result.ok) {
    return (
      <div className="alert alert--err">
        <div>
          <div className="alert__t">Could not connect</div>
          {result.error || "Connection failed"}
        </div>
      </div>
    );
  }

  const blocking = !result.can_sudo;

  return (
    <div className={`alert ${blocking ? "alert--err" : result.warnings.length ? "alert--warn" : "alert--ok"}`}>
      <div style={{ minWidth: 0 }}>
        <div className="alert__t">
          {blocking ? "Connected, but the install would fail" : "Server looks ready"}
        </div>

        <div className="pf">
          <Check ok={result.can_sudo} label={result.is_root ? "root access" : "passwordless sudo"} />
          <Check
            ok={!result.name_in_use}
            label={result.name_in_use ? "install name taken" : "install name free"}
          />
          <Check
            ok={result.busy_ports.length === 0}
            label={
              result.busy_ports.length ? `ports busy: ${result.busy_ports.join(", ")}` : "ports free"
            }
          />
          <Check
            ok={result.has_docker}
            soft
            label={result.has_docker ? "docker installed" : "docker will be installed"}
          />
        </div>

        {result.os_name && (
          <div className="hint">
            {result.username ? `${result.username} @ ` : ""}
            <span className="mono">{result.os_name}</span>
            {result.has_cli && " · pg-node CLI already present"}
          </div>
        )}

        {result.warnings.length > 0 && (
          <ul style={{ margin: "var(--s2) 0 0", paddingInlineStart: 18, fontSize: 12.5 }}>
            {result.warnings.map((w, i) => (
              <li key={i} style={{ marginBottom: 3 }}>
                {w}
              </li>
            ))}
          </ul>
        )}

        {onEnableForce && (
          <button className="btn btn--sm" style={{ marginTop: "var(--s2)" }} onClick={onEnableForce}>
            Reinstall over the existing node
          </button>
        )}
        {result.name_in_use && forceEnabled && (
          <div className="hint">The existing node will be replaced when you install.</div>
        )}
      </div>
    </div>
  );
}

function Check({ ok, label, soft }: { ok: boolean; label: string; soft?: boolean }) {
  return (
    <span className={`pf__i pf__i--${ok ? "ok" : soft ? "soft" : "bad"}`}>
      <i aria-hidden="true">{ok ? "✓" : soft ? "·" : "×"}</i>
      {label}
    </span>
  );
}
