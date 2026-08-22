import { useState } from "react";
import type { Node } from "../lib/types";
import { Sheet } from "../ui/Sheet";
import { IconCopy } from "../ui/Icon";

/**
 * The node's saved secrets.
 *
 * Secrets render redacted and are revealed deliberately — someone screen-
 * sharing their panel should not broadcast an API key by opening a sheet.
 * Copy works while hidden, and confirms with an inline label swap rather than a
 * toast: you can see the button you just pressed.
 */
function Copy({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      className="btn btn--sm btn--ghost"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          window.setTimeout(() => setDone(false), 1200);
        } catch {
          /* clipboard unavailable over plain http */
        }
      }}
    >
      {done ? "copied" : <IconCopy size={14} />}
      {done ? "" : "copy"}
    </button>
  );
}

function Secret({ label, value }: { label: string; value: string }) {
  const [shown, setShown] = useState(false);
  return (
    <div className="cred">
      <div className="cred__top">
        <span className="micro">{label}</span>
        <div style={{ display: "flex", gap: 4 }}>
          <button className="btn btn--sm btn--ghost" onClick={() => setShown((s) => !s)}>
            {shown ? "hide" : "reveal"}
          </button>
          <Copy text={value} />
        </div>
      </div>
      <div className="cred__v mono" data-hidden={!shown}>
        {value}
      </div>
    </div>
  );
}

export function CredentialsSheet({ node, onClose }: { node: Node; onClose: () => void }) {
  return (
    <Sheet
      title="Credentials"
      subtitle={`Saved for ${node.name}. Use these to re-add it on a panel by hand.`}
      onClose={onClose}
      wide
      footer={
        <button className="btn btn--primary" onClick={onClose}>
          Close
        </button>
      }
    >
      <div className="kv" style={{ marginBottom: "var(--s4)" }}>
        <span className="k">install name</span>
        <span className="v">{node.server_node_name || "—"}</span>
        <span className="k">address</span>
        <span className="v">{node.address}</span>
        <span className="k">ports</span>
        <span className="v">
          {node.port} / {node.api_port} · {node.connection_type}
        </span>
        <span className="k">core</span>
        <span className="v">#{node.core_config_id}</span>
        {node.server_host && (
          <>
            <span className="k">ssh</span>
            <span className="v">{node.server_host}</span>
          </>
        )}
      </div>

      {node.api_key ? (
        <Secret label="api key" value={node.api_key} />
      ) : (
        <div className="alert">No API key stored yet.</div>
      )}
      {node.server_ca ? (
        <Secret label="server certificate" value={node.server_ca} />
      ) : (
        <div className="alert" style={{ marginBottom: 0 }}>
          No certificate stored yet.
        </div>
      )}
    </Sheet>
  );
}
