import { Navigate, Route, Routes } from "react-router-dom";
import { AppShell } from "./components/AppShell";
import { UpdateDialog } from "./components/UpdateDialog";
import { useAuth } from "./lib/auth";
import { PanelsProvider } from "./lib/panels";
import { UpdateProvider, useUpdate } from "./lib/update";
import { AuthPage } from "./pages/Auth";
import { Dashboard } from "./pages/Dashboard";
import { NodesAll } from "./pages/NodesAll";
import { PanelDetail } from "./pages/PanelDetail";
import { Settings } from "./pages/Settings";

function SignedIn() {
  const { isOpen } = useUpdate();
  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/nodes" element={<NodesAll />} />
        <Route path="/panels/:panelId" element={<PanelDetail />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/settings/:section" element={<Settings />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      {isOpen && <UpdateDialog />}
    </AppShell>
  );
}

export default function App() {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="loading">
        <span className="spin" /> loading
      </div>
    );
  }

  if (!user) return <AuthPage />;

  // Both providers live inside the signed-in tree: the update endpoints need a
  // session, and polling them from the login screen would be a stream of 401s.
  return (
    <UpdateProvider>
      <PanelsProvider>
        <SignedIn />
      </PanelsProvider>
    </UpdateProvider>
  );
}
