import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { AddPanelSheet } from "../components/AddPanelSheet";
import { usePanels } from "../lib/panels";
import { IconChevron, IconPlus } from "../ui/Icon";
import { PanelStatusPill, panelState } from "../ui/Status";

/**
 * The fleet at a glance: stat cards up top, then the panels — a table on
 * desktop, cards on mobile.
 */
export function Dashboard() {
  const navigate = useNavigate();
  const { panels, reload, put } = usePanels();
  const [adding, setAdding] = useState(false);

  const nodes = panels?.reduce((n, p) => n + p.node_count, 0) ?? 0;
  const linked = panels?.filter((p) => p.status === "Connected").length ?? 0;
  const broken =
    panels?.filter((p) => p.status === "AuthFailed" || p.status === "Unreachable").length ?? 0;

  return (
    <div className="page">
      <div className="page__head">
        <div>
          <h1 className="page__title">Dashboard</h1>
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
                style={{ ["--n" as string]: broken ? "var(--err)" : "var(--ok)" }}
              >
                {broken || linked}
              </div>
              <div className="micro">{broken ? "unreachable" : "connected"}</div>
            </div>
          </div>

          <div className="section">
            <div className="section__t">
              Panels <span className="section__n">{panels.length}</span>
            </div>
          </div>

          {/* desktop: a table */}
          <div className="only-desktop-b">
            <div className="card tcard">
              <div className="tscroll">
                <table className="dtable">
                  <thead>
                    <tr>
                      <th style={{ width: 140 }}>Status</th>
                      <th>Name</th>
                      <th>Address</th>
                      <th>Admin</th>
                      <th style={{ width: 90 }}>Nodes</th>
                      <th className="tact" style={{ width: 60 }} aria-label="Open" />
                    </tr>
                  </thead>
                  <tbody>
                    {panels.map((p) => (
                      <tr
                        key={p.id}
                        className="clickable"
                        onClick={() => navigate(`/panels/${p.id}`)}
                      >
                        <td>
                          <PanelStatusPill status={p.status} />
                        </td>
                        <td>
                          <span className="tname">{p.name}</span>
                          {p.status_message && p.status !== "Connected" && (
                            <span className="tsub tsub--err" title={p.status_message}>
                              {p.status_message}
                            </span>
                          )}
                        </td>
                        <td className="tmono">{p.base_url}</td>
                        <td className="tmono">{p.admin_username}</td>
                        <td className="tmono">{p.node_count}</td>
                        <td className="tact">
                          <span className="pcard__go">
                            <IconChevron size={15} />
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {/* mobile: cards */}
          <div className="grid only-mobile-b">
            {panels.map((p) => (
              <button
                key={p.id}
                className="card pcard"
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
