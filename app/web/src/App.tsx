import { Navigate, NavLink, Route, Routes, useNavigate } from "react-router-dom";
import { Brand } from "./components/Brand";
import { UpdateDialog } from "./components/UpdateDialog";
import { useAuth } from "./lib/auth";
import { useTheme } from "./lib/theme";
import { UpdateProvider, useUpdate } from "./lib/update";
import { AuthPage } from "./pages/Auth";
import { Dashboard } from "./pages/Dashboard";
import { PanelDetail } from "./pages/PanelDetail";
import { Settings } from "./pages/Settings";

function AppBar() {
  const { user, logout } = useAuth();
  const { status, open } = useUpdate();
  const navigate = useNavigate();
  const available = Boolean(status?.update_available);
  const running = status?.state.stage === "running";

  return (
    <header className="appbar">
      <div className="appbar__left">
        <a href="/" onClick={(e) => { e.preventDefault(); navigate("/"); }}>
          <Brand />
        </a>
        <nav className="appbar__nav">
          <NavLink to="/" end className={({ isActive }) => (isActive ? "on" : "")}>
            Panels
          </NavLink>
          <NavLink to="/settings" className={({ isActive }) => (isActive ? "on" : "")}>
            Settings
          </NavLink>
        </nav>
      </div>
      <div className="appbar__user">
        {/* The version is a button, because the only thing anyone wants to do
            with a version number is find out whether it is the current one. */}
        <button
          className={`version-pill${available ? " version-pill--new" : ""}`}
          onClick={open}
          title={
            running
              ? "An update is running"
              : available
                ? `Version ${status?.latest.version} is available`
                : "Check for updates"
          }
        >
          {running && <span className="spinner" />}
          <span className="mono">{status?.current_version || "—"}</span>
          {available && <span className="version-pill__dot" />}
        </button>
        <ThemeToggle />
        <span className="who">
          signed in as <b>{user}</b>
        </span>
        <button className="btn btn--sm btn--ghost" onClick={logout}>
          Sign out
        </button>
      </div>
    </header>
  );
}

function ThemeToggle() {
  const { resolved, toggle } = useTheme();
  const dark = resolved === "dark";
  return (
    <button
      className="theme-toggle"
      onClick={toggle}
      title={dark ? "Switch to light" : "Switch to dark"}
      aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
    >
      {dark ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <circle cx="12" cy="12" r="4.2" />
          <path d="M12 2v2.5M12 19.5V22M2 12h2.5M19.5 12H22M4.9 4.9l1.8 1.8M17.3 17.3l1.8 1.8M19.1 4.9l-1.8 1.8M6.7 17.3l-1.8 1.8" />
        </svg>
      ) : (
        <svg viewBox="0 0 24 24" fill="currentColor">
          <path d="M12.5 3a7.5 7.5 0 1 0 8.5 9.7A6 6 0 0 1 12.5 3Z" />
        </svg>
      )}
    </button>
  );
}

function SignedIn() {
  const { isOpen } = useUpdate();
  return (
    <>
      <AppBar />
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/panels/:panelId" element={<PanelDetail />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      {isOpen && <UpdateDialog />}
    </>
  );
}

export default function App() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="center-load">
        <span className="spinner" /> Loading…
      </div>
    );
  }

  if (!user) return <AuthPage />;

  // Mounted inside the signed-in tree on purpose: the update endpoints need a
  // session, and polling them from the login screen would be a stream of 401s.
  return (
    <UpdateProvider>
      <SignedIn />
    </UpdateProvider>
  );
}
