import type { Node } from "../lib/types";
import { Sheet } from "../ui/Sheet";
import { IconKey, IconLink, IconTerminal, IconTransfer, IconTrash } from "../ui/Icon";

/**
 * Everything you can do to one node.
 *
 * A sheet rather than a hover menu: on a phone there is no hover, and on a
 * desktop a menu that only appears on hover hides the destructive action until
 * you are already on top of it. Destructive sits last and is the only coloured
 * row.
 */
export function NodeActionsSheet({
  node,
  onClose,
  onKeys,
  onLog,
  onAttach,
  onTransfer,
  onDelete,
}: {
  node: Node;
  onClose: () => void;
  onKeys: () => void;
  onLog: () => void;
  onAttach: () => void;
  onTransfer: () => void;
  onDelete: () => void;
}) {
  const go = (fn: () => void) => () => {
    onClose();
    fn();
  };

  return (
    <Sheet title={node.name} subtitle={`${node.address} · ${node.connection_type}`} onClose={onClose}>
      <div className="actions">
        <button className="actions__i" onClick={go(onKeys)}>
          <IconKey size={17} />
          <span>
            <span className="actions__t">Credentials</span>
            <span className="actions__s">API key and server certificate</span>
          </span>
        </button>

        <button className="actions__i" onClick={go(onLog)}>
          <IconTerminal size={17} />
          <span>
            <span className="actions__t">Activity log</span>
            <span className="actions__s">Everything this node has done</span>
          </span>
        </button>

        {!node.has_server && (
          <button className="actions__i" onClick={go(onAttach)}>
            <IconLink size={17} />
            <span>
              <span className="actions__t">Add SSH access</span>
              <span className="actions__s">So the manager can uninstall or reinstall it</span>
            </span>
          </button>
        )}

        <button className="actions__i" onClick={go(onTransfer)} disabled={node.job_running}>
          <IconTransfer size={17} />
          <span>
            <span className="actions__t">Transfer node</span>
            <span className="actions__s">
              {node.job_running
                ? `Wait for the running ${node.job_kind} to finish`
                : "Move it to another server — same name, ports and core"}
            </span>
          </span>
        </button>

        <button className="actions__i actions__i--danger" onClick={go(onDelete)}>
          <IconTrash size={17} />
          <span>
            <span className="actions__t">Delete node</span>
            <span className="actions__s">From the manager, the panel, and optionally the server</span>
          </span>
        </button>
      </div>
    </Sheet>
  );
}
