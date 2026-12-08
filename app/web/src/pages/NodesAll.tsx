import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AttachServerSheet } from "../components/AttachServerSheet";
import { CredentialsSheet } from "../components/CredentialsSheet";
import { DeleteNodeSheet } from "../components/DeleteNodeSheet";
import { NodeActionsSheet } from "../components/NodeActionsSheet";
import { NodeLogSheet } from "../components/NodeLogSheet";
import { NodeRow } from "../components/NodeRow";
import { NodeTable } from "../components/NodeTable";
import { RetryInstallSheet } from "../components/RetryInstallSheet";
import { TransferNodeSheet } from "../components/TransferNodeSheet";
import { api } from "../lib/api";
import { usePanels } from "../lib/panels";
import { useToast } from "../lib/toast";
import type { Node, Panel } from "../lib/types";
import { IconChevron } from "../ui/Icon";
import { panelState } from "../ui/Status";

interface Group {
  panel: Panel;
  nodes: Node[];
  /** Still waiting on this panel. Each one resolves on its own. */
  pending: boolean;
}

/**
 * Every node you run, across every panel.
 *
 * This view exists for the phone: the thing you actually want when you pull the
 * panel out of your pocket is "is anything broken", not "which control server
 * would that be under". It groups by panel so the answer still carries context.
 */
export function NodesAll() {
  const { panels } = usePanels();
  const navigate = useNavigate();
  const toast = useToast();

  const [groups, setGroups] = useState<Group[] | null>(null);
  const [cancelling, setCancelling] = useState<number | null>(null);
  const [menu, setMenu] = useState<{ node: Node; panelId: number } | null>(null);
  const [keys, setKeys] = useState<Node | null>(null);
  const [log, setLog] = useState<{ node: Node; panelId: number } | null>(null);
  const [attach, setAttach] = useState<{ node: Node; panelId: number } | null>(null);
  const [del, setDel] = useState<{ node: Node; panelId: number } | null>(null);
  const [transfer, setTransfer] = useState<{ node: Node; panelId: number } | null>(null);
  const [retry, setRetry] = useState<{ node: Node; panelId: number } | null>(null);

  /**
   * Each panel resolves on its own.
   *
   * Listing a panel's nodes also asks that panel for live status, and a panel
   * that is unreachable takes the better part of a minute to give up. Awaiting
   * all of them together meant one dead panel hid every healthy node behind a
   * spinner — which is the exact moment this screen matters most.
   */
  const load = useCallback(() => {
    if (!panels) return;
    setGroups((cur) =>
      panels.map(
        (panel) =>
          cur?.find((g) => g.panel.id === panel.id) ?? { panel, nodes: [], pending: true },
      ),
    );
    for (const panel of panels) {
      void (async () => {
        try {
          const nodes = await api.listNodes(panel.id);
          setGroups((cur) =>
            cur ? cur.map((g) => (g.panel.id === panel.id ? { panel, nodes, pending: false } : g)) : cur,
          );
        } catch {
          setGroups((cur) =>
            cur
              ? cur.map((g) => (g.panel.id === panel.id ? { ...g, panel, pending: false } : g))
              : cur,
          );
        }
      })();
    }
  }, [panels]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const t = window.setInterval(load, 6000);
    return () => window.clearInterval(t);
  }, [load]);

  const cancelJob = async (panelId: number, node: Node) => {
    setCancelling(node.id);
    try {
      await api.cancelNodeJob(panelId, node.id);
      toast.push("ok", `Stopped the ${node.job_kind ?? "job"} for ${node.name}`);
    } catch (e) {
      toast.push("err", e instanceof Error ? e.message : "Could not cancel");
    } finally {
      setCancelling(null);
      void load();
    }
  };

  const all = groups?.flatMap((g) => g.nodes) ?? [];
  const up = all.filter((n) => n.status === "connected").length;
  const bad = all.filter((n) => n.status === "error").length;
  const waiting = groups?.some((g) => g.pending) ?? false;

  return (
    <div className="page">
      <div className="page__head">
        <div>
          <h1 className="page__title">All nodes</h1>
          <p className="page__sub">Every node across every panel you manage.</p>
        </div>
      </div>

      {groups === null || (all.length === 0 && waiting) ? (
        <div className="loading">
          <span className="spin" /> loading nodes
        </div>
      ) : all.length === 0 ? (
        <div className="empty">
          <div className="empty__t">no nodes yet</div>
          <p className="empty__s">
            Open a panel and install your first node — it shows up here the moment it exists.
          </p>
        </div>
      ) : (
        <>
          <div className="fleet">
            <div className="fleet__cell">
              <div className="fleet__n">{all.length}</div>
              <div className="micro">nodes</div>
            </div>
            <div className="fleet__cell">
              <div className="fleet__n" style={{ ["--n" as string]: "var(--ok)" }}>
                {up}
              </div>
              <div className="micro">connected</div>
            </div>
            <div className="fleet__cell">
              <div
                className="fleet__n"
                style={{ ["--n" as string]: bad ? "var(--err)" : "var(--text-faint)" }}
              >
                {bad}
              </div>
              <div className="micro">errored</div>
            </div>
          </div>

          {groups
            .filter((g) => g.nodes.length > 0 || g.pending)
            .map((g) => (
              <div className="group" key={g.panel.id}>
                <div className="group__h">
                  <button
                    className="group__n"
                    data-state={panelState(g.panel.status)}
                    onClick={() => navigate(`/panels/${g.panel.id}`)}
                  >
                    {g.panel.name}
                    <IconChevron size={13} />
                  </button>
                  <span className="micro">
                    {g.pending ? <span className="spin" style={{ width: 10, height: 10 }} /> : g.nodes.length}
                  </span>
                </div>
                <div className="only-desktop-b">
                  <NodeTable
                    nodes={g.nodes}
                    cancelling={cancelling}
                    onMenu={(node) => setMenu({ node, panelId: g.panel.id })}
                    onRetry={(node) => setRetry({ node, panelId: g.panel.id })}
                    onCancel={(node) => cancelJob(g.panel.id, node)}
                  />
                </div>
                <div className="rows only-mobile-b">
                  {g.nodes.map((n) => (
                    <NodeRow
                      key={n.id}
                      node={n}
                      cancelling={cancelling === n.id}
                      onMenu={(node) => setMenu({ node, panelId: g.panel.id })}
                      onRetry={(node) => setRetry({ node, panelId: g.panel.id })}
                      onCancel={(node) => cancelJob(g.panel.id, node)}
                    />
                  ))}
                </div>
              </div>
            ))}
        </>
      )}

      {menu && (
        <NodeActionsSheet
          node={menu.node}
          onClose={() => setMenu(null)}
          onKeys={() => setKeys(menu.node)}
          onLog={() => setLog(menu)}
          onAttach={() => setAttach(menu)}
          onTransfer={() => setTransfer(menu)}
          onDelete={() => setDel(menu)}
        />
      )}
      {keys && <CredentialsSheet node={keys} onClose={() => setKeys(null)} />}
      {log && (
        <NodeLogSheet panelId={log.panelId} node={log.node} onClose={() => setLog(null)} />
      )}
      {attach && (
        <AttachServerSheet
          panelId={attach.panelId}
          node={attach.node}
          onClose={() => setAttach(null)}
          onDone={() => {
            setAttach(null);
            void load();
          }}
        />
      )}
      {transfer && (
        <TransferNodeSheet
          panelId={transfer.panelId}
          node={transfer.node}
          onClose={() => {
            setTransfer(null);
            void load();
          }}
          onDone={() => {
            setTransfer(null);
            void load();
          }}
        />
      )}
      {del && (
        <DeleteNodeSheet
          panelId={del.panelId}
          node={del.node}
          onClose={() => setDel(null)}
          onDone={() => {
            setDel(null);
            void load();
          }}
        />
      )}
      {retry && (
        <RetryInstallSheet
          panelId={retry.panelId}
          node={retry.node}
          onClose={() => setRetry(null)}
          onDone={() => {
            setRetry(null);
            void load();
          }}
        />
      )}
    </div>
  );
}
