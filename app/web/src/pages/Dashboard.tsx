import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { AddPanelSheet } from "../components/AddPanelSheet";
import { usePanels } from "../lib/panels";
import { IconChevron, IconPlus } from "../ui/Icon";
import { PanelStatusPill, panelState } from "../ui/Status";

/**
 * The fleet, and the panels in it.
 *
 * The strip at the top is the one big-number moment on this screen: three
 * figures in 34px tabular mono, so the state of everything you run is readable
 * from across the room. Everything below it is quiet.
 */
export function Dashboard() {
  const navigate = useNavigate();
  const { panels, reload, put } = usePanels();
  const [adding, setAdding] = useState(false);

  const nodes = panels?.reduce((n, p) => n + p.node_count, 0) ?? 0;
  const linked = panels?.filter((p) => p.status === "Connected").length ?? 0;
  const broken = panels?.filter((p) => p.status === "AuthFailed" || p.status === "Unreachable").length ?? 0;

  return (
    <div className="page">
      <div className="page__head">
        <div>
          <h1 className="page__title">Panels</h1>
          <p className="page__sub">
            Every PasarGuard panel you manage, and the nodes connected to each.
          </p>
        </div>
        <div className="page__actions">
          <button className="btn btn--primary" onClick={() => setAdding(true)}>
            <IconPlus size={15} /> Add panel
          </button>
        </div>
      </div>

      {panels === null ? (
        <div className="loading">
          <span className="spin" /> loading panels
        </div>
      ) : panels.length === 0 ? (
        <div className="empty">
          <div className="empty__t">no panels yet</div>
          <p className="empty__s">
            Add your first PasarGuard panel — the manager signs in, keeps the session fresh, and
            gives you one place to install and watch nodes.
          </p>
          <button className="btn btn--primary" onClick={() => setAdding(true)}>
            <IconPlus size={15} /> Add your first panel
          </button>
        </div>
      ) : (
        <>
          <div className="fleet">
            <div className="fleet__cell">
              <div className="fleet__n">{panels.length}</div>
              <div className="micro">panels</div>
            </div>
            <div className="fleet__cell">
              <div className="fleet__n">{nodes}</div>
              <div className="micro">nodes</div>
            </div>
            <div className="fleet__cell">
              <div
                className="fleet__n"
                style={{ ["--n" as string]: broken ? "var(--err-9)" : "var(--ok-9)" }}
              >
                {broken || linked}
              </div>
              <div className="micro">{broken ? "unreachable" : "connected"}</div>
            </div>
          </div>

          <div className="grid stagger">
            {panels.map((p) => (
              <button
                key={p.id}
                className="plate pcard"
                data-state={panelState(p.status)}
                onClick={() => navigate(`/panels/${p.id}`)}
              >
                <span className="rail-signal" />
                <div className="pcard__top">
                  <div style={{ minWidth: 0 }}>
                    <div className="pcard__name">{p.name}</div>
                    <div className="pcard__url">{p.base_url}</div>
                  </div>
                  <PanelStatusPill status={p.status} />
                </div>
                <div className="pcard__foot">
                  <div className="stat">
                    <span className="stat__n">{p.node_count}</span>
                    <span className="micro">{p.node_count === 1 ? "node" : "nodes"}</span>
                  </div>
                  <span className="pcard__go">
                    <IconChevron size={16} />
                  </span>
                </div>
              </button>
            ))}
          </div>
        </>
      )}

      {adding && (
        <AddPanelSheet
          onClose={() => setAdding(false)}
          onCreated={(p) => {
            setAdding(false);
            put(p);
            void reload();
            navigate(`/panels/${p.id}`);
          }}
        />
      )}
    </div>
  );
}
