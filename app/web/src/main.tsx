import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { AuthProvider } from "./lib/auth";
import { routerBase } from "./lib/bootstrap";
import { ThemeProvider } from "./lib/theme";
import { ToastProvider } from "./lib/toast";
// Fonts are declared in styles/tokens.css against vendored woff2 files — no
// network at runtime, because this panel runs on air-gapped servers.
import "./styles.css";

// Suppress transitions until after first paint, so the theme resolving does not
// smear colour across the whole page on load.
document.documentElement.classList.add("preload");
requestAnimationFrame(() =>
  requestAnimationFrame(() => document.documentElement.classList.remove("preload")),
);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {/* The panel may be served under a secret prefix chosen at install time, so
        the router is told where the application starts. Empty at the root. */}
    <BrowserRouter basename={routerBase}>
      <ThemeProvider>
        <ToastProvider>
          <AuthProvider>
            <App />
          </AuthProvider>
        </ToastProvider>
      </ThemeProvider>
    </BrowserRouter>
  </StrictMode>,
);
