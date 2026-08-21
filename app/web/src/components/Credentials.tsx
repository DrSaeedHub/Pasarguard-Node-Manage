import { useState } from "react";
import type { Node } from "../lib/types";
import { Modal } from "./Modal";

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      className="copy-btn"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        } catch {
          /* clipboard unavailable */
        }
      }}
    >
      {copied ? "copied" : "copy"}
    </button>
  );
}

function Cred({ label, value }: { label: string; value: string }) {
  return (
    <div className="cred">
      <div className="cred__label">
        {label}
        <CopyButton text={value} />
      </div>
      <div className="cred__value">{value}</div>
    </div>
  );
}

export function CredentialsModal({ node, onClose }: { node: Node; onClose: () => void }) {
  return (
    <Modal
      title={`${node.name} — credentials`}
      subtitle="Saved from the install. Use these to re-add the node on a panel if needed."
      onClose={onClose}
      wide
      footer={
        <button className="btn btn--primary" onClick={onClose}>
          Close
        </button>
      }
    >
      <div className="kv" style={{ marginBottom: 16 }}>
        <span className="k">server name</span>
        <span className="v">{node.server_node_name || "—"}</span>
        <span className="k">address</span>
        <span className="v">{node.address}</span>
        <span className="k">ports</span>
        <span className="v">
          {node.port} / {node.api_port} ({node.connection_type})
        </span>
        <span className="k">core config</span>
        <span className="v">#{node.core_config_id}</span>
        {node.server_host && (
          <>
            <span className="k">ssh host</span>
            <span className="v">{node.server_host}</span>
          </>
        )}
      </div>
      {node.api_key ? (
        <Cred label="API key" value={node.api_key} />
      ) : (
        <div className="alert alert--info">No API key stored yet (still installing or added without one).</div>
      )}
      {node.server_ca ? (
        <Cred label="Server certificate" value={node.server_ca} />
      ) : (
        <div className="alert alert--info" style={{ marginBottom: 0 }}>
          No certificate stored yet.
        </div>
      )}
    </Modal>
  );
}
