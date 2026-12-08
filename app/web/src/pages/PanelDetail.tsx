import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { AttachServerSheet } from "../components/AttachServerSheet";
import { ConnectNodeSheet } from "../components/ConnectNodeSheet";
import { CredentialsSheet } from "../components/CredentialsSheet";
import { DeleteNodeSheet } from "../components/DeleteNodeSheet";
import { InstallWizard } from "../components/InstallWizard";
import { NodeActionsSheet } from "../components/NodeActionsSheet";
import { NodeLogSheet } from "../components/NodeLogSheet";
import { NodeRow } from "../components/NodeRow";
import { NodeTable } from "../components/NodeTable";
import { RetryInstallSheet } from "../components/RetryInstallSheet";
import { SyncSheet } from "../components/SyncSheet";
import { TransferNodeSheet } from "../components/TransferNodeSheet";
import { api } from "../lib/api";
import { usePanels } from "../lib/panels";
import { useToast } from "../lib/toast";
import type { CoreOption, Node, Panel } from "../lib/types";
import { IconBolt, IconPlus, IconRefresh, IconSync, IconTrash } from "../ui/Icon";
import { PanelStatusPill, panelState } from "../ui/Status";

export function PanelDetail() {
  const { panelId } = useParams();
  const pid = Number(panelId);
  const navigate = useNavigate();
  const toast = useToast();
  const { put, drop, reload } = usePanels();

  const [panel, setPanel] = useState<Panel | null>(null);
  const [nodes, setNodes] = useState<Node[] | null>(null);
  const [cores, setCores] = useState<CoreOption[]>([]);
  const [testing, setTesting] = useState(false);
  const [cancelling, setCancelling] = useState<number | null>(null);

  const [connect, setConnect] = useState(false);
  const [wizard, setWizard] = useState(false);
  const [sync, setSync] = useState(false);
  const [menuNode, setMenuNode] = useState<Node | null>(null);
  const [keysNode, setKeysNode] = useState<Node | null>(null);
  const [logNode, setLogNode] = useState<Node | null>(null);
  const [attachNode, setAttachNode] = useState<Node | null>(null);
  const [deleteNode, setDeleteNode] = useState<Node | null>(null);
  const [transferNode, setTransferNode] = useState<Node | null>(null);
  const [retryNode, setRetryNode] = useState<Node | null>(null);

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
        const p = await api.getPanel(pid);
        setPanel(p);
        put(p);
      } catch {
        toast.push("err", "Panel not found");
        navigate("/");
        return;
      }
      void loadNodes();
      try {
        setCores(await api.listCores(pid));
      } catch {
        /* cores are optional */
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pid]);

  // Light polling so status and provisioning stay fresh without a socket.
  useEffect(() => {
    const t = window.setInterval(loadNodes, 5000);
    return () => window.clearInterval(t);
  }, [loadNodes]);

  const testConnection = async () => {
    setTesting(true);
    try {
      const p = await api.testPanel(pid);
      setPanel(p);
      put(p);
      toast.push("ok", "Panel reachable");
    } catch (e) {
      toast.push("err", e instanceof Error ? e.message : "Connection failed");
      try {
        const p = await api.getPanel(pid);
        setPanel(p);
        put(p);
      } catch {
        /* ignore */
      }
    } finally {
      setTesting(false);
    }
  };

  const cancelJob = async (node: Node) => {
    setCancelling(node.id);
    try {
      await api.cancelNodeJob(pid, node.id);
      toast.push("ok", `Stopped the ${node.job_kind ?? "job"} for ${node.name}`);
    } catch (e) {
      toast.push("err", e instanceof Error ? e.message : "Could not cancel");
    } finally {
      setCancelling(null);
      void loadNodes();
    }
  };

  const removePanel = async () => {
    if (
      !window.confirm(
        "Remove this panel from the manager? Its nodes keep running; this only forgets them here.",
      )
    )
      return;
    await api.deletePanel(pid);
    drop(pid);
    toast.push("ok", "Panel removed");
    navigate("/");
  };

  if (!panel) {
    return (
      <div className="loading">
        <span className="spin" /> loading panel
      </div>
    );
  }

  return (
    <div className="page">
      <div className="plate phead" data-state={panelState(panel.status)}>
        <span className="rail-signal" />
        <div className="phead__main">
          <div className="phead__title">
            <h1 className="page__title">{panel.name}</h1>
            <PanelStatusPill status={panel.status} />
          </div>
          <div className="phead__url mono">{panel.base_url}</div>
          {panel.status_message && panel.status !== "Connected" && (
            <div className="alert alert--err" style={{ margin: "var(--s3) 0 0" }}>
              {panel.status_message}
            </div>
          )}
        </div>
        <div className="phead__actions">
          <button className="btn btn--sm" onClick={testConnection} disabled={testing}>
            {testing ? <span className="spin" /> : <IconRefresh size={14} />} Test
          </button>
          <button className="btn btn--sm" onClick={() => setConnect(true)}>
            <IconPlus size={14} /> Connect
          </button>
          <button className="btn btn--sm btn--primary" onClick={() => setWizard(true)}>
            <IconBolt size={14} /> Install node
          </button>
        </div>
      </div>

      <div className="section">
        <div className="section__t">
          Nodes <span className="section__n">{nodes?.length ?? ""}</span>
        </div>
        <button className="btn btn--sm" onClick={() => setSync(true)}>
          <IconSync size={14} /> Sync
        </button>
      </div>

      {nodes === null ? (
        <div className="loading">
          <span className="spin" /> loading nodes
        </div>
      ) : nodes.length === 0 ? (
        <div className="empty">
          <div className="empty__t">no nodes on this panel</div>
          <p className="empty__s">
            Install a brand-new node over SSH, or connect one you already set up by hand.
          </p>
          <div style={{ display: "flex", gap: "var(--s2)", justifyContent: "center", flexWrap: "wrap" }}>
            <button className="btn btn--primary" onClick={() => setWizard(true)}>
              <IconBolt size={15} /> Install node
            </button>
            <button className="btn" onClick={() => setConnect(true)}>
              Connect existing
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="only-desktop-b">
            <NodeTable
              nodes={nodes}
              cancelling={cancelling}
              onMenu={setMenuNode}
              onRetry={setRetryNode}
              onCancel={cancelJob}
            />
          </div>
          <div className="rows only-mobile-b">
            {nodes.map((n) => (
              <NodeRow
                key={n.id}
                node={n}
                cancelling={cancelling === n.id}
                onMenu={setMenuNode}
                onRetry={setRetryNode}
                onCancel={cancelJob}
              />
            ))}
          </div>
        </>
      )}

      <div className="danger">
        <button className="btn btn--sm btn--ghost" onClick={removePanel}>
          <IconTrash size={14} /> Remove this panel from the manager
        </button>
      </div>

      {connect && (
        <ConnectNodeSheet
          panelId={pid}
          cores={cores}
          onClose={() => setConnect(false)}
          onCreated={() => {
            setConnect(false);
            void loadNodes();
            void reload();
          }}
        />
      )}
      {wizard && (
        <InstallWizard
          panelId={pid}
          cores={cores}
          onClose={() => setWizard(false)}
          onDone={() => {
            setWizard(false);
            void loadNodes();
            void reload();
          }}
        />
      )}
      {sync && (
        <SyncSheet
          panelId={pid}
          onClose={() => setSync(false)}
          onApplied={() => {
            setSync(false);
            void loadNodes();
            void reload();
          }}
        />
      )}
      {menuNode && (
        <NodeActionsSheet
          node={menuNode}
          onClose={() => setMenuNode(null)}
          onKeys={() => setKeysNode(menuNode)}
          onLog={() => setLogNode(menuNode)}
          onAttach={() => setAttachNode(menuNode)}
          onTransfer={() => setTransferNode(menuNode)}
          onDelete={() => setDeleteNode(menuNode)}
        />
      )}
      {keysNode && <CredentialsSheet node={keysNode} onClose={() => setKeysNode(null)} />}
      {logNode && (
        <NodeLogSheet panelId={pid} node={logNode} onClose={() => setLogNode(null)} />
      )}
      {attachNode && (
        <AttachServerSheet
          panelId={pid}
          node={attachNode}
          onClose={() => setAttachNode(null)}
          onDone={() => {
            setAttachNode(null);
            void loadNodes();
          }}
        />
      )}
      {transferNode && (
        <TransferNodeSheet
          panelId={pid}
          node={transferNode}
          onClose={() => {
            setTransferNode(null);
            void loadNodes();
          }}
          onDone={() => {
            setTransferNode(null);
            void loadNodes();
            void reload();
          }}
        />
      )}
      {deleteNode && (
        <DeleteNodeSheet
          panelId={pid}
          node={deleteNode}
          onClose={() => setDeleteNode(null)}
          onDone={() => {
            setDeleteNode(null);
            void loadNodes();
            void reload();
          }}
        />
      )}
      {retryNode && (
        <RetryInstallSheet
          panelId={pid}
          node={retryNode}
          onClose={() => setRetryNode(null)}
          onDone={() => {
            setRetryNode(null);
            void loadNodes();
          }}
        />
      )}
    </div>
  );
}
