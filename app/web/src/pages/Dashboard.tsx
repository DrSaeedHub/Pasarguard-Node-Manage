import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AddPanelModal } from "../components/AddPanelModal";
import { PanelStatus } from "../components/Status";
import { api } from "../lib/api";
import { useToast } from "../lib/toast";
import type { Panel } from "../lib/types";

export function Dashboard() {
  const navigate = useNavigate();
  const toast = useToast();
  const [panels, setPanels] = useState<Panel[] | null>(null);
  const [adding, setAdding] = useState(false);

  const load = async () => {
    try {
      setPanels(await api.listPanels());
    } catch {
      toast.push("err", "Could not load panels");
      setPanels([]);
    }
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="container">
      <div className="page-head">
        <div>
          <div className="eyebrow">Control plane</div>
          <h1>Panels</h1>
          <p>Every PasarGuard panel you manage, with one place to add and connect nodes.</p>
        </div>
        <button className="btn btn--primary" onClick={() => setAdding(true)}>
          <Plus /> Add panel
        </button>
      </div>

      {panels === null ? (
        <div className="center-load">
          <span className="spinner" /> Loading panels…
        </div>
      ) : panels.length === 0 ? (
        <div className="empty">
          <h3>No panels yet</h3>
          <p>Add your first PasarGuard panel to start connecting and installing nodes.</p>
          <button className="btn btn--primary" onClick={() => setAdding(true)}>
            <Plus /> Add your first panel
          </button>
        </div>
      ) : (
        <div className="grid">
          {panels.map((p) => (
            <div key={p.id} className="card panel-card" onClick={() => navigate(`/panels/${p.id}`)}>
              <div className="panel-card__top">
                <div style={{ minWidth: 0 }}>
                  <div className="panel-card__name">{p.name}</div>
                  <div className="panel-card__url">{p.base_url}</div>
                </div>
                <PanelStatus status={p.status} />
              </div>
              <div className="panel-card__meta">
                <div>
                  <div className="metric__num">{p.node_count}</div>
                  <div className="metric__label">Nodes</div>
                </div>
                <div>
                  <div className="metric__num mono" style={{ fontSize: 15, paddingTop: 6 }}>
                    {p.admin_username}
                  </div>
                  <div className="metric__label">Admin</div>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {adding && (
        <AddPanelModal
          onClose={() => setAdding(false)}
          onCreated={(p) => {
            setAdding(false);
            setPanels((cur) => [p, ...(cur ?? [])]);
            navigate(`/panels/${p.id}`);
          }}
        />
      )}
    </div>
  );
}

function Plus() {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none">
      <path d="M12 5v14M5 12h14" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
    </svg>
  );
}
