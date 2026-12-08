import type { Node } from "../lib/types";
import { IconMore } from "../ui/Icon";
import { NodeStatus, ProvisionTag, nodeState } from "../ui/Status";

/**
 * One node, as an entity row.
 *
 * A node has ~20 facts attached to it, but they are not comparable columns —
 * they are facts about one machine — so this is a row, not a table cell grid.
 * The facts live in the spec strip: one monospace line, hairline pipes between
 * fields, micro-labels above tabular values.
 *
 * The row carries at most one inline control (whatever the node needs *now*);
 * everything else collapses into the ⋯ sheet, so nothing is hover-only.
 */
export function NodeRow({
  node,
  onMenu,
  onRetry,
  onCancel,
  cancelling,
  panelName,
}: {
  node: Node;
  onMenu: (n: Node) => void;
  onRetry: (n: Node) => void;
  onCancel: (n: Node) => void;
  cancelling?: boolean;
  /** Shown in the aggregate view, where rows come from several panels. */
  panelName?: string;
}) {
  const n = node;
  const failed = n.status_message && n.status !== "connected";

  return (
    <div className="row" data-state={nodeState(n.status)}>
      <span className="rail-signal" />

      <div className="row__main">
        <div className="row__title">
          <span className="row__name">{n.name}</span>
          <NodeStatus status={n.status} />
          <ProvisionTag status={n.provision_status} />
          {panelName && <span className="chip">{panelName}</span>}
        </div>

        <div className="spec">
          <span>
            <b>addr</b>
            <span className="v">{n.address}</span>
          </span>
          <span>
            <b>port</b>
            <span className="v">{n.port}</span>
          </span>
          <span>
            <b>api</b>
            <span className="v">{n.api_port}</span>
          </span>
          <span>
            <b>conn</b>
            <span className="v">{n.connection_type}</span>
          </span>
          {n.node_version && (
            <span>
              <b>ver</b>
              <span className="v">{n.node_version}</span>
            </span>
          )}
          {n.server_host && (
            <span>
              <b>ssh</b>
              <span className="v">{n.server_host}</span>
            </span>
          )}
        </div>

        {failed && <div className="row__note row__note--err">{n.status_message}</div>}

        {n.can_retry && !n.job_running && (
          <div className="row__note">
            <span>
              {n.provision_status === "InstallCancelled"
                ? "Install was cancelled."
                : n.provision_status === "Installed"
                  ? "Installed on the server but not registered on the panel."
                  : "Install did not finish."}
            </span>
            <button className="btn btn--sm btn--primary" onClick={() => onRetry(n)}>
              Retry
            </button>
          </div>
        )}

        {n.job_running && (
          <div className="row__note">
            <span className="spin" style={{ width: 12, height: 12 }} />
            <span>
              {n.job_kind === "uninstall"
                ? "Uninstalling"
                : n.job_kind === "transfer"
                  ? "Moving to another server"
                  : "Installing"}{" "}
              in the background
            </span>
            <button
              className="btn btn--sm btn--danger"
              disabled={cancelling}
              onClick={() => onCancel(n)}
            >
              {cancelling ? <span className="spin" /> : "Cancel"}
            </button>
          </div>
        )}
      </div>

      <div className="row__side">
        <button
          className="btn btn--sm btn--icon btn--ghost"
          onClick={() => onMenu(n)}
          aria-label={`Actions for ${n.name}`}
          title="Actions"
        >
          <IconMore size={16} />
        </button>
      </div>
    </div>
  );
}
