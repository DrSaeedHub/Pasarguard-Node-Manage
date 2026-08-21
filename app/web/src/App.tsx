import { Navigate, NavLink, Route, Routes, useNavigate } from "react-router-dom";
import { Brand } from "./components/Brand";
import { UpdateDialog } from "./components/UpdateDialog";
import { useAuth } from "./lib/auth";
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
