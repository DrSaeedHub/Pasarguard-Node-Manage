import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { AuthProvider } from "./lib/auth";
import { routerBase } from "./lib/bootstrap";
import { ToastProvider } from "./lib/toast";
import "./styles.css";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {/* The panel may be served under a secret prefix chosen at install time, so
        the router is told where the application starts. Empty at the root. */}
    <BrowserRouter basename={routerBase}>
      <ToastProvider>
        <AuthProvider>
          <App />
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>,
);
