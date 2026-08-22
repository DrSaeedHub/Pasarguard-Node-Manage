import { useEffect, useState } from "react";
import { api } from "../lib/api";
import type { Node, NodeEvent } from "../lib/types";
import { Sheet } from "../ui/Sheet";
import { Terminal } from "./Terminal";

export function NodeLogSheet({
  panelId,
  node,
  onClose,
}: {
  panelId: number;
  node: Node;
  onClose: () => void;
}) {
  const [events, setEvents] = useState<NodeEvent[] | null>(null);

  useEffect(() => {
    api
      .nodeEvents(panelId, node.id)
      .then(setEvents)
      .catch(() => setEvents([]));
  }, [panelId, node.id]);

  return (
    <Sheet
      title="Activity"
      subtitle={`Everything ${node.name} has done.`}
      onClose={onClose}
      wide
      footer={
        <button className="btn btn--primary" onClick={onClose}>
          Close
        </button>
      }
    >
      {events === null ? (
        <div className="loading">
          <span className="spin" /> loading
        </div>
      ) : events.length === 0 ? (
        <div className="empty">
          <div className="empty__t">nothing recorded</div>
          <p className="empty__s" style={{ marginBottom: 0 }}>
            This node has no activity yet — it was added by hand, or synced in from the panel.
          </p>
        </div>
      ) : (
        <Terminal events={events} live={false} label={`${node.name}.log`} />
      )}
    </Sheet>
  );
}
