import { useEffect, useState } from "react";
import { ApiError, api } from "../lib/api";
import { useToast } from "../lib/toast";
import type { SyncPlan } from "../lib/types";
import { Modal } from "./Modal";

/**
 * Reconcile the manager's node list with the panel's, with a confirmation step.
 *
 * The panel is the source of truth. A node it has that the manager doesn't is
 * offered to be **added** here; a node the manager still lists that the panel
 * has dropped is offered to be **removed** here. Nothing happens until the
 * operator ticks the changes they want and presses apply -- and removing only
 * forgets the manager's record, it never touches the panel or the server.
 */
export function SyncModal({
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
  const [addSel, setAddSel] = useState<Set<number>>(new Set());
  const [removeSel, setRemoveSel] = useState<Set<number>>(new Set());
  const [applying, setApplying] = useState(false);

  const load = async () => {
    setError(null);
    setPlan(null);
    try {
      const p = await api.syncPreview(panelId);
      setPlan(p);
      // Default to selecting every proposed change, so "apply" without touching
      // anything does the obvious full sync; unticking is how you hold one back.
      setAddSel(new Set(p.to_add.map((c) => c.panel_node_id)));
      setRemoveSel(new Set(p.to_remove.map((c) => c.node_id)));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "Could not compare with the panel");
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [panelId]);

  const toggle = (set: Set<number>, id: number, setter: (s: Set<number>) => void) => {
    const next = new Set(set);
    next.has(id) ? next.delete(id) : next.add(id);
    setter(next);
  };

  const total = addSel.size + removeSel.size;

  const apply = async () => {
    setApplying(true);
    try {
      const res = await api.syncApply(panelId, {
        add_panel_node_ids: [...addSel],
        remove_node_ids: [...removeSel],
      });
      const bits = [];
      if (res.added) bits.push(`${res.added} added`);
      if (res.removed) bits.push(`${res.removed} removed`);
      if (res.skipped) bits.push(`${res.skipped} skipped`);
      toast.push("ok", bits.length ? `Synced: ${bits.join(", ")}` : "Nothing to change");
      onApplied();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "The sync could not be applied");
      setApplying(false);
    }
  };

  const nothingToDo = plan !== null && plan.to_add.length === 0 && plan.to_remove.length === 0;

  return (
    <Modal
      title="Sync nodes with the panel"
      subtitle="The panel is the source of truth. Review the differences, then apply."
      onClose={onClose}
      wide
      footer={
        <>
          <button className="btn btn--ghost" onClick={onClose}>
            Close
          </button>
          {!nothingToDo && (
            <>
              <button className="btn btn--ghost" onClick={() => void load()} disabled={applying || !plan}>
                Re-check
              </button>
              <button
                className="btn btn--primary"
                onClick={() => void apply()}
                disabled={applying || total === 0 || !plan}
              >
                {applying ? <span className="spinner" /> : null} Apply {total > 0 ? `(${total})` : ""}
              </button>
            </>
          )}
        </>
      }
    >
      {error && <div className="alert alert--err">{error}</div>}

      {plan === null && !error && (
        <div className="center-load">
          <span className="spinner" /> Comparing with the panel…
        </div>
      )}

      {nothingToDo && (
        <div className="empty" style={{ padding: 32 }}>
          <h3>Everything is in sync</h3>
          <p style={{ marginBottom: 0 }}>
            The manager and the panel agree on {plan?.in_sync ?? 0} node
            {plan?.in_sync === 1 ? "" : "s"}. There is nothing to add or remove.
          </p>
        </div>
      )}

      {plan && !nothingToDo && (
        <div className="sync">
          {plan.to_add.length > 0 && (
            <section className="sync__group">
              <div className="sync__head">
                <span className="sync__badge sync__badge--add">＋ Add to the manager</span>
                <span className="sync__note">On the panel, not here yet</span>
              </div>
              {plan.to_add.map((c) => (
                <label key={c.panel_node_id} className="sync__row">
                  <input
                    type="checkbox"
                    checked={addSel.has(c.panel_node_id)}
                    onChange={() => toggle(addSel, c.panel_node_id, setAddSel)}
                  />
                  <div>
                    <div className="sync__name">{c.name}</div>
                    <div className="sync__meta mono">
                      {c.address}:{c.port} · {c.connection_type} · {c.status}
                    </div>
                    <div className="sync__hint">
                      Comes in without SSH — you can add it from the node afterwards.
                    </div>
                  </div>
                </label>
              ))}
            </section>
          )}

          {plan.to_remove.length > 0 && (
            <section className="sync__group">
              <div className="sync__head">
                <span className="sync__badge sync__badge--remove">− Remove from the manager</span>
                <span className="sync__note">Here, but gone from the panel</span>
              </div>
              {plan.to_remove.map((c) => (
                <label key={c.node_id} className="sync__row">
                  <input
                    type="checkbox"
                    checked={removeSel.has(c.node_id)}
                    onChange={() => toggle(removeSel, c.node_id, setRemoveSel)}
                  />
                  <div>
                    <div className="sync__name">{c.name}</div>
                    <div className="sync__meta mono">{c.address}</div>
                    <div className="sync__hint">
                      Forgets the record here only. The panel already dropped it, and its
                      server{c.has_server ? "" : " (none attached)"} keeps running.
                    </div>
                  </div>
                </label>
              ))}
            </section>
          )}

          {plan.in_sync > 0 && (
            <p className="hint" style={{ marginTop: 4 }}>
              {plan.in_sync} node{plan.in_sync === 1 ? "" : "s"} already match and are left alone.
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}
