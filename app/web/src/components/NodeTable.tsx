import type { Node } from "../lib/types";
import { IconMore } from "../ui/Icon";
import { NodeStatus, ProvisionTag } from "../ui/Status";

/**
 * The desktop node list: a real table.
 *
 * Columns ordered by importance, machine values in mono so digits align down
 * the column, and a quiet header. Notes that need attention — an error
 * message, a failed install — live under the name rather than in their own
 * column, so the table never grows wider than its data.
 */
export function NodeTable({
  nodes,
  onMenu,
  onRetry,
  onCancel,
  cancelling,
  panelName,
}: {
  nodes: Node[];
  onMenu: (n: Node) => void;
  onRetry: (n: Node) => void;
  onCancel: (n: Node) => void;
  cancelling?: number | null;
  panelName?: (n: Node) => string | undefined;
}) {
  return (
    <div className="card tcard">
      <div className="tscroll">
        <table className="dtable">
          <thead>
            <tr>
              <th style={{ width: 130 }}>Status</th>
              <th>Name</th>
              <th>Address</th>
              <th>Ports</th>
              <th>Conn</th>
              <th>Version</th>
              <th>SSH</th>
              <th className="tact" style={{ width: 130 }} aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {nodes.map((n) => {
              const failed = n.status_message && n.status !== "connected";
              return (
                <tr key={n.id}>
                  <td>
                    <div style={{ display: "flex", flexDirection: "column", gap: 4, alignItems: "flex-start" }}>
                      <NodeStatus status={n.status} />
                      <ProvisionTag status={n.provision_status} />
                    </div>
                  </td>
                  <td>
                    <span className="tname">{n.name}</span>
                    {panelName?.(n) && <span className="tsub">{panelName(n)}</span>}
                    {failed && (
                      <span className="tsub tsub--err" title={n.status_message ?? ""}>
                        {n.status_message}
                      </span>
                    )}
                    {n.can_retry && !n.job_running && !failed && (
                      <span className="tsub">install did not finish</span>
                    )}
                  </td>
                  <td className="tmono">{n.address}</td>
                  <td className="tmono">
                    {n.port} / {n.api_port}
                  </td>
                  <td>
                    <span className={`chip${n.connection_type === "grpc" ? " chip--brand" : ""}`}>
                      {n.connection_type}
                    </span>
                  </td>
                  <td className="tmono">{n.node_version || "—"}</td>
                  <td className="tmono">{n.server_host || "—"}</td>
                  <td className="tact">
                    {n.job_running ? (
                      <button
                        className="btn btn--sm btn--danger"
                        disabled={cancelling === n.id}
                        onClick={() => onCancel(n)}
                      >
                        {cancelling === n.id ? <span className="spin" /> : "Cancel"}
                      </button>
                    ) : n.can_retry ? (
                      <button className="btn btn--sm btn--primary" onClick={() => onRetry(n)}>
                        Retry
                      </button>
                    ) : null}{" "}
                    <button
                      className="btn btn--sm btn--icon btn--ghost"
                      onClick={() => onMenu(n)}
                      aria-label={`Actions for ${n.name}`}
                      title="Actions"
                    >
                      <IconMore size={16} />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
