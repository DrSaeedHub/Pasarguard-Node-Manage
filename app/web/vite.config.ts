import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Ports come from the backend .env (passed through by run.py). When you run
// `npm run dev` directly they fall back to the defaults below.
const FRONTEND_PORT = Number(process.env.FRONTEND_PORT ?? 5173);
const BACKEND_PORT = Number(process.env.BACKEND_PORT ?? 8000);

// Dev server proxies /api to the FastAPI backend so the SPA can use relative
// URLs and avoid CORS during development.
export default defineConfig({
  plugins: [react()],
  // Relative asset URLs, so one build works under any secret path. The backend
  // injects `<base href="/that-path/">` into index.html, and every `./assets/…`
  // in the build resolves against it from any depth of route. An absolute base
  // baked in here would have to be chosen at build time, which is exactly the
  // thing the installer decides.
  base: "./",
  server: {
    port: FRONTEND_PORT,
    proxy: {
      "/api": {
        target: `http://localhost:${BACKEND_PORT}`,
        changeOrigin: true,
      },
    },
  },
});
