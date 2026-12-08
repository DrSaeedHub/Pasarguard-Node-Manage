import { useState } from "react";
import { NavLink, useLocation, useNavigate, useParams } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { usePanels } from "../lib/panels";
import { useTheme } from "../lib/theme";
import { useUpdate } from "../lib/update";
import {
  BrandMark,
  IconBack,
  IconCheck,
  IconChevron,
  IconLink,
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
 * >= 960px: a sidebar on the page ground carrying the resource tree — the
 * panel list IS the navigation, each entry with a status lamp and node count,
 * and the settings sections hang under Settings the same way. The content sits
 * on a raised, rounded panel beside it, with the fleet-status chips at its
 * top-right.
 *
 * < 960px: a native-app shell — a solid top bar that shows where you are, and
 * a bottom tab bar with three destinations.
 */

const REPO = "DrSaeedHub/Pasarguard-Node-Manage";

const SETTINGS_SECTIONS = [
  { id: "account", label: "Account" },
  { id: "accounts", label: "Accounts" },
  { id: "nodes", label: "Nodes" },
  { id: "address", label: "Address" },
  { id: "updates", label: "Updates" },
  { id: "system", label: "System" },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="shell">
      <Rail />
      <TopBar />
      <main className="shell__scroll">
        <MainBar />
        {children}
      </main>
      <TabBar />
    </div>
  );
}

/* ── desktop sidebar ────────────────────────────────────────────────────── */

function Rail() {
  const { panels } = usePanels();
  const { user, logout } = useAuth();
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [panelsOpen, setPanelsOpen] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(true);

  const goSection = (id: string) => {
    if (pathname !== "/settings") navigate("/settings");
    // Two frames so the settings document exists before we scroll to it.
    requestAnimationFrame(() =>
      requestAnimationFrame(() =>
        document.getElementById(`s-${id}`)?.scrollIntoView({ behavior: "smooth", block: "start" }),
      ),
    );
  };

  return (
    <aside className="rail">
      <div className="rail__brand">
        <BrandMark size={34} />
        <div style={{ minWidth: 0 }}>
          <div className="rail__wordmark">PasarGuard</div>
          <div className="rail__sub">Node manager</div>
        </div>
      </div>

      <nav className="rail__nav">
        <NavLink to="/" end className={({ isActive }) => `rail__item${isActive ? " on" : ""}`}>
          <IconPanels size={16} />
          <span className="n">Dashboard</span>
        </NavLink>

        <button className="rail__item" onClick={() => setPanelsOpen((o) => !o)}>
          <IconNode size={16} />
          <span className="n">Panels</span>
          <span className="rail__count">{panels?.length ?? ""}</span>
          <span className={`rail__chev${panelsOpen ? " open" : ""}`}>
            <IconChevron size={13} />
          </span>
        </button>
        {panelsOpen && (
          <div className="rail__tree">
            {panels?.map((p) => (
              <button
                key={p.id}
                className={`rail__leaf${pathname === `/panels/${p.id}` ? " on" : ""}`}
                data-state={panelState(p.status)}
                onClick={() => navigate(`/panels/${p.id}`)}
                title={`${p.name} — ${p.status}`}
              >
                <span className="rail__dot" />
                <span className="n">{p.name}</span>
                <span className="rail__count">{p.node_count}</span>
              </button>
            ))}
            {panels?.length === 0 && <div className="rail__leaf micro">no panels yet</div>}
            <NavLink
              to="/nodes"
              className={({ isActive }) => `rail__leaf${isActive ? " on" : ""}`}
            >
              <IconNode size={13} />
              <span className="n">All nodes</span>
            </NavLink>
          </div>
        )}

        <button className="rail__item" onClick={() => setSettingsOpen((o) => !o)}>
          <IconSettings size={16} />
          <span className="n">Settings</span>
          <span className={`rail__chev${settingsOpen ? " open" : ""}`}>
            <IconChevron size={13} />
          </span>
        </button>
        {settingsOpen && (
          <div className="rail__tree">
            {SETTINGS_SECTIONS.map((s) => (
              <button key={s.id} className="rail__leaf" onClick={() => goSection(s.id)}>
                <span className="n">{s.label}</span>
              </button>
            ))}
          </div>
        )}
      </nav>

      <div className="rail__foot">
        <div className="rail__user">
          <span className="n" title={user ?? ""}>
            {user}
          </span>
          <button className="icon-btn" onClick={logout} title="Sign out" aria-label="Sign out">
            <IconSignOut size={16} />
          </button>
        </div>
        <a
          className="rail__repo"
          href={`https://github.com/${REPO}`}
          target="_blank"
          rel="noreferrer"
        >
          <span className="truncate">{REPO}</span>
          <IconLink size={12} />
        </a>
      </div>
    </aside>
  );
}

/* ── the chips row at the top of the content panel ──────────────────────── */

function MainBar() {
  const { pathname } = useLocation();
  const live = pathname === "/nodes" || pathname.startsWith("/panels/");
  return (
    <div className="mainbar">
      <FleetChip />
      {live && (
        <span className="mchip mchip--live">
          <span className="mchip__dot" style={{ background: "var(--ok)" }} />
          Live
        </span>
      )}
      <ThemeToggle />
      <VersionPill />
    </div>
  );
}

/** "All N up" when every panel is connected; "K down" when not. */
function FleetChip() {
  const { panels } = usePanels();
  if (!panels || panels.length === 0) return null;
  const down = panels.filter((p) => p.status === "AuthFailed" || p.status === "Unreachable").length;
  if (down === 0) {
    return (
      <span className="mchip mchip--ok">
        <IconCheck size={13} />
        All {panels.length} up
      </span>
    );
  }
  return (
    <span className="mchip mchip--err">
      {down} panel{down === 1 ? "" : "s"} down
    </span>
  );
}

/* ── mobile chrome ──────────────────────────────────────────────────────── */

const TITLES: Record<string, string> = {
  "/": "Dashboard",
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

/** NavLink sets aria-current="page" itself when active. */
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
