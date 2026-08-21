import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { AddNodeModal } from "../components/AddNodeModal";
import { AttachServerModal } from "../components/AttachServerModal";
import { CredentialsModal } from "../components/Credentials";
import { DeleteNodeModal } from "../components/DeleteNodeModal";
import { InstallWizard } from "../components/InstallWizard";
import { Modal } from "../components/Modal";
import { RetryInstallModal } from "../components/RetryInstallModal";
import { SyncModal } from "../components/SyncModal";
import { NodeStatus, PanelStatus, ProvisionTag } from "../components/Status";
import { Terminal } from "../components/Terminal";
import { api } from "../lib/api";
import { useToast } from "../lib/toast";
import type { CoreOption, Node, NodeEvent, Panel } from "../lib/types";

export function PanelDetail() {
  const { panelId } = useParams();
  const pid = Number(panelId);
  const navigate = useNavigate();
  const toast = useToast();

  const [panel, setPanel] = useState<Panel | null>(null);
  const [nodes, setNodes] = useState<Node[] | null>(null);
  const [cores, setCores] = useState<CoreOption[]>([]);
  const [showAdd, setShowAdd] = useState(false);
  const [showWizard, setShowWizard] = useState(false);
  const [deleting, setDeleting] = useState<Node | null>(null);
  const [logNode, setLogNode] = useState<Node | null>(null);
  const [credNode, setCredNode] = useState<Node | null>(null);
  const [retryNode, setRetryNode] = useState<Node | null>(null);
  const [attachNode, setAttachNode] = useState<Node | null>(null);
  const [showSync, setShowSync] = useState(false);
  const [cancelling, setCancelling] = useState<number | null>(null);
  const [testing, setTesting] = useState(false);

  const loadNodes = useCallback(async () => {
    try {
      setNodes(await api.listNodes(pid));
    } catch {
      setNodes([]);
    }
  }, [pid]);

  useEffect(() => {
    (async () => {
      try {
        setPanel(await api.getPanel(pid));
      } catch {
        toast.push("err", "Panel not found");
        navigate("/");
        return;
      }
      loadNodes();
      try {
        setCores(await api.listCores(pid));
      } catch {
        /* cores optional */
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pid]);

  // Light polling so node status + provisioning stay fresh.
  useEffect(() => {
    const t = setInterval(loadNodes, 5000);
    return () => clearInterval(t);
  }, [loadNodes]);

  const testConnection = async () => {
    setTesting(true);
    try {
      const p = await api.testPanel(pid);
      setPanel(p);
      toast.push("ok", "Panel connection OK");
    } catch (e) {
      toast.push("err", e instanceof Error ? e.message : "Connection failed");
      try {
        setPanel(await api.getPanel(pid));
      } catch {
        /* ignore */
      }
    } finally {
      setTesting(false);
    }
  };

  // Stop an install/uninstall that is running for a node right now.
  const cancelJob = async (node: Node) => {
    setCancelling(node.id);
    try {
      await api.cancelNodeJob(pid, node.id);
      toast.push("ok", `Stopped the ${node.job_kind ?? "job"} for ${node.name}`);
    } catch (e) {
      toast.push("err", e instanceof Error ? e.message : "Could not cancel");
    } finally {
      setCancelling(null);
      loadNodes();
    }
  };

  const removePanel = async () => {
    if (!confirm("Remove this panel from the manager? Its nodes stay running; this only forgets them here.")) return;
    await api.deletePanel(pid);
    toast.push("ok", "Panel removed");
    navigate("/");
  };

  if (!panel) {
    return (
      <div className="center-load">
        <span className="spinner" /> Loading panel…
      </div>
    );
  }

  return (
    <div className="container">
      <div className="breadcrumb">
        <Link to="/">Panels</Link>
        <span>/</span>
        <span style={{ color: "var(--text)" }}>{panel.name}</span>
      </div>

      <div className="page-head">
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <h1>{panel.name}</h1>
            <PanelStatus status={panel.status} />
          </div>
          <p className="mono" style={{ fontSize: 13 }}>{panel.base_url}</p>
          {panel.status_message && panel.status !== "Connected" && (
            <div className="alert alert--err" style={{ marginTop: 12, marginBottom: 0 }}>
              {panel.status_message}
            </div>
          )}
        </div>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <button className="btn" onClick={testConnection} disabled={testing}>
            {testing ? <span className="spinner" /> : "Test connection"}
          </button>
          <button className="btn" onClick={() => setShowAdd(true)}>
            Connect node
          </button>
          <button className="btn btn--primary" onClick={() => setShowWizard(true)}>
            <Bolt /> Install node
          </button>
        </div>
      </div>

      <div className="section-head">
        <h2>
          Nodes <span className="count">{nodes ? nodes.length : ""}</span>
        </h2>
        <button className="btn btn--sm" onClick={() => setShowSync(true)}>
          <Sync /> Sync with panel
        </button>
      </div>

      {nodes === null ? (
        <div className="center-load">
          <span className="spinner" /> Loading nodes…
        </div>
      ) : nodes.length === 0 ? (
        <div className="empty">
          <h3>No nodes on this panel</h3>
          <p>
            Install a brand-new node with the SSH wizard, or connect a node you already set up by hand.
          </p>
          <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
            <button className="btn btn--primary" onClick={() => setShowWizard(true)}>
              <Bolt /> Install node
            </button>
            <button className="btn" onClick={() => setShowAdd(true)}>
              Connect existing node
            </button>
          </div>
        </div>
      ) : (
        <div className="node-list">
          {nodes.map((n) => (
            <div key={n.id} className="node-row">
              <div className="node-row__main">
                <div className="node-row__name">
                  {n.name}
                  <NodeStatus status={n.status} />
                  <ProvisionTag status={n.provision_status} />
                </div>
                <div className="node-row__addr">
                  <span>
                    <span className="k">addr</span> {n.address}
                  </span>
                  <span>
                    <span className="k">port</span> {n.port}
                  </span>
                  <span>
                    <span className="k">api</span> {n.api_port}
                  </span>
                  <span>
                    <span className="k">core</span> #{n.core_config_id}
                  </span>
                  {n.server_node_name && (
                    <span>
                      <span className="k">--name</span> {n.server_node_name}
                    </span>
                  )}
                  {n.node_version && (
                    <span>
                      <span className="k">node</span> {n.node_version}
                    </span>
                  )}
                  {n.server_host && (
                    <span>
                      <span className="k">ssh</span> {n.server_host}
                    </span>
                  )}
                </div>
                {n.status_message && n.status !== "connected" && (
                  <div className="node-row__addr" style={{ color: "var(--err)" }}>
                    {n.status_message}
                  </div>
                )}
                {n.can_retry && (
                  <div className="node-row__retry">
                    <span>
                      {n.provision_status === "InstallCancelled"
                        ? "Install was cancelled."
                        : n.provision_status === "Installed"
                          ? "Installed on the server but not registered on the panel."
                          : "Install did not finish."}
                    </span>
                    <button className="btn btn--sm btn--primary" onClick={() => setRetryNode(n)}>
                      Retry install
                    </button>
                  </div>
                )}
                {n.job_running && (
                  <div className="node-row__retry">
                    <span>
                      <span className="spinner" style={{ width: 11, height: 11, marginRight: 6 }} />
                      {n.job_kind === "uninstall" ? "Uninstalling" : "Installing"} in the background…
                    </span>
                    <button
                      className="btn btn--sm btn--danger"
                      disabled={cancelling === n.id}
                      onClick={() => cancelJob(n)}
                    >
                      {cancelling === n.id ? <span className="spinner" /> : "Cancel"}
                    </button>
                  </div>
                )}
              </div>
              <div className="node-row__side">
                <span className={`tag${n.connection_type === "grpc" ? " tag--accent" : ""}`}>{n.connection_type}</span>
                {!n.has_server && (
                  <button className="btn btn--sm btn--ghost" onClick={() => setAttachNode(n)}>
                    Add SSH
                  </button>
                )}
                <button className="btn btn--sm btn--ghost" onClick={() => setCredNode(n)}>
                  Keys
                </button>
                <button className="btn btn--sm btn--ghost" onClick={() => setLogNode(n)}>
                  Log
                </button>
                <button className="btn btn--sm btn--danger" onClick={() => setDeleting(n)}>
                  Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <div style={{ marginTop: 40, paddingTop: 18, borderTop: "1px solid var(--border-soft)" }}>
        <button className="btn btn--sm btn--ghost" style={{ color: "var(--text-faint)" }} onClick={removePanel}>
          Remove this panel from the manager
        </button>
      </div>

      {showAdd && (
        <AddNodeModal
          panelId={pid}
          cores={cores}
          onClose={() => setShowAdd(false)}
          onCreated={() => {
            setShowAdd(false);
            loadNodes();
          }}
        />
      )}
      {showWizard && (
        <InstallWizard
          panelId={pid}
          cores={cores}
          onClose={() => setShowWizard(false)}
          onDone={() => {
            setShowWizard(false);
            loadNodes();
          }}
        />
      )}
      {deleting && (
        <DeleteNodeModal
          panelId={pid}
          node={deleting}
          onClose={() => setDeleting(null)}
          onDone={() => {
            setDeleting(null);
            loadNodes();
          }}
        />
      )}
      {retryNode && (
        <RetryInstallModal
          panelId={pid}
          node={retryNode}
          onClose={() => setRetryNode(null)}
          onDone={() => {
            setRetryNode(null);
            loadNodes();
          }}
        />
      )}
      {attachNode && (
        <AttachServerModal
          panelId={pid}
          node={attachNode}
          onClose={() => setAttachNode(null)}
          onDone={() => {
            setAttachNode(null);
            loadNodes();
          }}
        />
      )}
      {showSync && (
        <SyncModal
          panelId={pid}
          onClose={() => setShowSync(false)}
          onApplied={() => {
            setShowSync(false);
            loadNodes();
          }}
        />
      )}
      {logNode && <NodeLog panelId={pid} node={logNode} onClose={() => setLogNode(null)} />}
      {credNode && <CredentialsModal node={credNode} onClose={() => setCredNode(null)} />}
    </div>
  );
}

function NodeLog({ panelId, node, onClose }: { panelId: number; node: Node; onClose: () => void }) {
  const [events, setEvents] = useState<NodeEvent[]>([]);
  useEffect(() => {
    api.nodeEvents(panelId, node.id).then(setEvents).catch(() => setEvents([]));
  }, [panelId, node.id]);
  return (
    <Modal title={`${node.name} — activity log`} onClose={onClose} wide>
      {events.length === 0 ? (
        <div className="empty" style={{ padding: 40 }}>
          <p style={{ marginBottom: 0 }}>No activity recorded for this node yet.</p>
        </div>
      ) : (
        <Terminal events={events} live={false} />
      )}
    </Modal>
  );
}

function Sync() {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" aria-hidden>
      <path
        d="M20 11a8 8 0 0 0-14.3-4.9M4 13a8 8 0 0 0 14.3 4.9"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
      <path d="M20 4v4h-4M4 20v-4h4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Bolt() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none">
      <path d="M13 2 4 14h6l-1 8 9-12h-6l1-8Z" fill="currentColor" />
    </svg>
  );
}
