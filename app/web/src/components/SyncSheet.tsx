import { useEffect, useState } from "react";
import { ApiError, api } from "../lib/api";
import { useToast } from "../lib/toast";
import type { SyncPlan } from "../lib/types";
import { Sheet } from "../ui/Sheet";

/**
 * Reconcile the manager's node list with the panel's.
 *
 * The panel is the source of truth: what it has and we don't is offered to be
 * added; what we still list and it has dropped is offered to be removed.
 * Nothing happens until the operator ticks the changes and applies — and
 * removing only forgets our record, it never touches the panel or the server.
 */
export function SyncSheet({
  panelId,
  onClose,
  onApplied,
}: {
  panelId: number;
  onClose: () => void;
  onApplied: () => void;
}) {
  const toast = useToast();
  const [plan, setPlan] = useState<SyncPlan | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [add, setAdd] = useState<Set<number>>(new Set());
  const [rm, setRm] = useState<Set<number>>(new Set());
  const [applying, setApplying] = useState(false);

  const load = async () => {
    setError(null);
    setPlan(null);
    try {
      const p = await api.syncPreview(panelId);
      setPlan(p);
      // Everything proposed starts ticked, so "apply" without touching anything
      // does the obvious full sync; unticking is how you hold one back.
      setAdd(new Set(p.to_add.map((c) => c.panel_node_id)));
      setRm(new Set(p.to_remove.map((c) => c.node_id)));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not compare with the panel");
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panelId]);

  const toggle = (set: Set<number>, id: number, put: (s: Set<number>) => void) => {
    const next = new Set(set);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    put(next);
  };

  const total = add.size + rm.size;
  const nothing = plan !== null && plan.to_add.length === 0 && plan.to_remove.length === 0;

  const apply = async () => {
    setApplying(true);
    try {
      const res = await api.syncApply(panelId, {
        add_panel_node_ids: [...add],
        remove_node_ids: [...rm],
      });
      const bits: string[] = [];
      if (res.added) bits.push(`${res.added} added`);
      if (res.removed) bits.push(`${res.removed} removed`);
      if (res.skipped) bits.push(`${res.skipped} skipped`);
      toast.push("ok", bits.length ? bits.join(" · ") : "Nothing to change");
      onApplied();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The sync could not be applied");
      setApplying(false);
    }
  };

  return (
    <Sheet
      title="Sync with the panel"
      subtitle="The panel is the source of truth. Review, then apply."
      onClose={onClose}
      wide
      footer={
        nothing ? (
          <button className="btn btn--primary" onClick={onClose}>
            Close
          </button>
        ) : (
          <>
            <button className="btn btn--ghost" onClick={onClose}>
              Cancel
            </button>
            <button className="btn" onClick={() => void load()} disabled={applying || !plan}>
              Re-check
            </button>
            <button
              className="btn btn--primary"
              onClick={() => void apply()}
              disabled={applying || total === 0 || !plan}
            >
              {applying && <span className="spin" />} Apply{total > 0 ? ` (${total})` : ""}
            </button>
          </>
        )
      }
    >
      {error && <div className="alert alert--err">{error}</div>}

      {plan === null && !error && (
        <div className="loading">
          <span className="spin" /> comparing with the panel
        </div>
      )}

      {nothing && (
        <div className="empty">
          <div className="empty__t">everything is in sync</div>
          <p className="empty__s" style={{ marginBottom: 0 }}>
            The manager and the panel agree on {plan?.in_sync ?? 0} node
            {plan?.in_sync === 1 ? "" : "s"}.
          </p>
        </div>
      )}

      {plan && !nothing && (
        <div className={`sync${plan.to_add.length && plan.to_remove.length ? " sync--both" : ""}`}>
          {plan.to_add.length > 0 && (
            <section>
              <div className="sync__h">
                <span className="sync__badge sync__badge--add">+ add here</span>
                <span className="micro">on the panel, not here</span>
              </div>
              {plan.to_add.map((c) => (
                <label key={c.panel_node_id} className="sync__row">
                  <input
                    type="checkbox"
                    checked={add.has(c.panel_node_id)}
                    onChange={() => toggle(add, c.panel_node_id, setAdd)}
                  />
                  <span style={{ minWidth: 0 }}>
                    <span className="sync__n">{c.name}</span>
                    <span className="sync__m">
                      {c.address}:{c.port} · {c.connection_type} · {c.status}
                    </span>
                    <span className="sync__x">
                      Comes in without SSH — you can add it from the node's menu afterwards.
                    </span>
                  </span>
                </label>
              ))}
            </section>
          )}

          {plan.to_add.length > 0 && plan.to_remove.length > 0 && (
            <div className="sync__rule only-desktop" />
          )}

          {plan.to_remove.length > 0 && (
            <section>
              <div className="sync__h">
                <span className="sync__badge sync__badge--rm">− remove here</span>
                <span className="micro">gone from the panel</span>
              </div>
              {plan.to_remove.map((c) => (
                <label key={c.node_id} className="sync__row">
                  <input
                    type="checkbox"
                    checked={rm.has(c.node_id)}
                    onChange={() => toggle(rm, c.node_id, setRm)}
                  />
                  <span style={{ minWidth: 0 }}>
                    <span className="sync__n">{c.name}</span>
                    <span className="sync__m">{c.address}</span>
                    <span className="sync__x">
                      Forgets the record here only. The panel already dropped it, and its server
                      keeps running.
                    </span>
                  </span>
                </label>
              ))}
            </section>
          )}
        </div>
      )}

      {plan && plan.in_sync > 0 && !nothing && (
        <p className="hint">
          {plan.in_sync} node{plan.in_sync === 1 ? "" : "s"} already match and are left alone.
        </p>
      )}
    </Sheet>
  );
}
