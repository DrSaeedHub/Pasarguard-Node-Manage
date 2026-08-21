import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
// Fonts are bundled, not fetched: the panel runs on servers that may have no
// outbound access at all, and a webfont request that hangs would delay first
// paint on exactly the page an operator opens when something is wrong.
import "@fontsource-variable/inter";
import "@fontsource-variable/bricolage-grotesque";
import "@fontsource-variable/jetbrains-mono";
import App from "./App";
import { AuthProvider } from "./lib/auth";
import { routerBase } from "./lib/bootstrap";
import { ThemeProvider } from "./lib/theme";
import { ToastProvider } from "./lib/toast";
import "./styles.css";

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
