import { NavLink, useLocation, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { usePanels } from "../lib/panels";
import { useTheme } from "../lib/theme";
import { useUpdate } from "../lib/update";
import {
  BrandMark,
  IconBack,
  IconMoon,
  IconNode,
  IconPanels,
  IconSettings,
  IconSignOut,
  IconSun,
} from "../ui/Icon";
import { panelState } from "../ui/Status";

/**
 * Two shells, one component.
 *
 * >= 960px: a 240px navigation rail whose middle section IS the panel list —
 * each entry carries its own signal rail and node count. A top nav bar with
 * links and a call to action is the shape every generated dashboard wears;
 * this one is the tool's own.
 *
 * < 960px: a sticky top bar that shows where you are (with a back affordance on
 * pushed routes) and a bottom tab bar with three destinations. The middle tab,
 * Nodes, is a mobile-first aggregate of every node across every panel — the
 * thing you actually want when you open this on a phone.
 */

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="shell">
      <Rail />
      <TopBar />
      <main className="shell__scroll">{children}</main>
      <TabBar />
    </div>
  );
}

/* ── desktop rail ───────────────────────────────────────────────────────── */

function Rail() {
  const { panels } = usePanels();
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();

  return (
    <aside className="rail">
      <div className="rail__brand">
        <BrandMark size={30} />
        <div style={{ minWidth: 0 }}>
          <div className="rail__wordmark">PasarGuard</div>
          <div className="micro">control plane</div>
        </div>
      </div>

      <nav className="rail__nav">
        <div className="rail__label">
          <span className="micro">Panels</span>
          <span className="rail__count">{panels?.length ?? ""}</span>
        </div>

        {panels?.map((p) => (
          <button
            key={p.id}
            className={`rail__item${pathname === `/panels/${p.id}` ? " on" : ""}`}
            data-state={panelState(p.status)}
            onClick={() => navigate(`/panels/${p.id}`)}
            title={`${p.name} — ${p.status}`}
          >
            <span className="rail-signal" />
            <span className="n">{p.name}</span>
            <span className="rail__count">{p.node_count}</span>
          </button>
        ))}

        {panels?.length === 0 && (
          <div className="rail__empty micro">no panels yet</div>
        )}

        <div className="rail__label" style={{ marginTop: "var(--s4)" }}>
          <span className="micro">Fleet</span>
        </div>
        <NavLink to="/nodes" className={({ isActive }) => `rail__item${isActive ? " on" : ""}`}>
          <IconNode size={15} />
          <span className="n">All nodes</span>
        </NavLink>
      </nav>

      <div className="rail__foot">
        <NavLink to="/settings" className={({ isActive }) => `rail__item${isActive ? " on" : ""}`}>
          <IconSettings size={15} />
          <span className="n">Settings</span>
        </NavLink>
        <div className="rail__user">
          <span className="n truncate" title={user ?? ""}>
            {user}
          </span>
          <ThemeToggle />
          <button className="icon-btn" onClick={logout} title="Sign out" aria-label="Sign out">
            <IconSignOut size={16} />
          </button>
        </div>
        <VersionPill />
      </div>
    </aside>
  );
}

/* ── mobile chrome ──────────────────────────────────────────────────────── */

const TITLES: Record<string, string> = {
  "/": "Panels",
  "/nodes": "All nodes",
  "/settings": "Settings",
};

function TopBar() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { panels } = usePanels();
  const { panelId } = useParams();

  const isPushed = pathname.startsWith("/panels/") || pathname.split("/").length > 2;
  let title = TITLES[pathname] ?? "";
  if (pathname.startsWith("/panels/")) {
    const id = Number(panelId ?? pathname.split("/")[2]);
    title = panels?.find((p) => p.id === id)?.name ?? "Panel";
  } else if (pathname.startsWith("/settings/")) {
    title = pathname.split("/")[2] ?? "Settings";
  }

  return (
    <header className="topbar">
      {isPushed ? (
        <button className="topbar__back" onClick={() => navigate(-1)} aria-label="Back">
          <IconBack size={20} />
        </button>
      ) : (
        <BrandMark size={26} />
      )}
      <span className="topbar__title">{title}</span>
      <ThemeToggle />
      <VersionPill compact />
    </header>
  );
}

function TabBar() {
  return (
    <nav className="tabbar" aria-label="Primary">
      <Tab to="/" label="Panels">
        <IconPanels />
      </Tab>
      <Tab to="/nodes" label="Nodes">
        <IconNode />
      </Tab>
      <Tab to="/settings" label="Settings">
        <IconSettings />
      </Tab>
    </nav>
  );
}

/** NavLink sets aria-current="page" itself when active, which is what the
 *  tab-bar CSS keys the accent bar off. */
function Tab({ to, label, children }: { to: string; label: string; children: React.ReactNode }) {
  return (
    <NavLink to={to} end={to === "/"} className="tab">
      {children}
      <span>{label}</span>
    </NavLink>
  );
}

/* ── shared chrome ──────────────────────────────────────────────────────── */

export function ThemeToggle() {
  const { resolved, toggle } = useTheme();
  const dark = resolved === "dark";
  return (
    <button
      className="icon-btn"
      onClick={toggle}
      title={dark ? "Switch to light" : "Switch to dark"}
      aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
    >
      {dark ? <IconSun size={17} /> : <IconMoon size={17} />}
    </button>
  );
}

/** The version is a button, because the only thing anyone wants to do with a
 *  version number is find out whether it is the current one. */
export function VersionPill({ compact }: { compact?: boolean }) {
  const { status, open } = useUpdate();
  const available = Boolean(status?.update_available);
  const running = status?.state.stage === "running";
  const v = status?.current_version ?? "";

  return (
    <button
      className={`verpill${available ? " verpill--new" : ""}`}
      onClick={open}
      title={
        running
          ? "An update is running"
          : available
            ? `Version ${status?.latest.version} is available`
            : "Check for updates"
      }
    >
      {running && <span className="spin" style={{ width: 11, height: 11 }} />}
      <span className="truncate">{compact ? v.replace(/^v/, "") : v || "—"}</span>
      {available && <span className="verpill__dot" />}
    </button>
  );
}
