/**
 * What the panel serving this page told it about itself.
 *
 * One build is served from every installation, whatever secret path each one
 * ended up on, so the path cannot be baked in at build time. The backend
 * injects it into `index.html` as a `<base>` element and this object; under the
 * Vite dev server neither exists, and the defaults below are the right answer.
 */
interface PanelBootstrap {
  /** The URL prefix the panel is served under, always with a trailing slash. */
  base: string;
  /** The build the backend is running, used to notice a page left over from an update. */
  version: string;
}

declare global {
  interface Window {
    __PGM__?: Partial<PanelBootstrap>;
  }
}

const injected = window.__PGM__ ?? {};

/** `/` or `/secret-path/`. */
export const basePath: string = normalise(injected.base ?? "/");

/** `` or `/secret-path` — what react-router wants as its basename. */
export const routerBase: string = basePath === "/" ? "" : basePath.replace(/\/$/, "");

/**
 * The version of the backend that served this page.
 *
 * Empty under the dev server. It is compared against the version the API
 * reports so an update can tell "finished" from "this tab is now stale".
 */
export const servedVersion: string = injected.version ?? "";

function normalise(value: string): string {
  if (!value || value === "/") return "/";
  const withLeading = value.startsWith("/") ? value : `/${value}`;
  return withLeading.endsWith("/") ? withLeading : `${withLeading}/`;
}

/** Turn an app-absolute path such as `/api/health` into one the panel answers. */
export function panelUrl(path: string): string {
  return `${basePath}${path.replace(/^\//, "")}`;
}
