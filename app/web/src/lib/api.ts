import { panelUrl } from "./bootstrap";
import type {
  AuthState,
  CoreOption,
  DeleteResult,
  Node,
  NodeEvent,
  NodeInstallRequest,
  NodeManualCreate,
  NodePreferences,
  NodeRetryRequest,
  NodeRetryResponse,
  NodeServerInfo,
  NodeTransferRequest,
  ManagerUser,
  Panel,
  PanelAddress,
  Preflight,
  SyncApplyResult,
  SyncPlan,
  SystemInfo,
  UpdateStatus,
} from "./types";

const TOKEN_KEY = "pg_token";

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}
export function setToken(t: string) {
  localStorage.setItem(TOKEN_KEY, t);
}
export function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = {};
  const token = getToken();
  if (token) headers["Authorization"] = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";

  // Every path here is written app-absolute (`/api/…`); panelUrl is what puts
  // it behind the secret prefix this panel happens to be served under.
  const res = await fetch(panelUrl(path), {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  if (res.status === 401) {
    clearToken();
    if (!path.includes("/auth/")) {
      window.dispatchEvent(new CustomEvent("pg-unauthorized"));
    }
  }

  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.detail) detail = typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail);
    } catch {
      /* ignore non-json */
    }
    throw new ApiError(res.status, detail);
  }

  if (res.status === 204) return undefined as T;
  const text = await res.text();
  return text ? (JSON.parse(text) as T) : (undefined as T);
}

interface Token {
  access_token: string;
  username: string;
}

export const api = {
  // auth
  authState: () => request<AuthState>("GET", "/api/auth/state"),
  /** Create the very first account. Refused once one exists. */
  setup: (username: string, password: string) =>
    request<Token>("POST", "/api/auth/setup", { username, password }),
  login: (username: string, password: string) =>
    request<Token>("POST", "/api/auth/login", { username, password }),
  me: () => request<{ user_id: number; username: string }>("GET", "/api/auth/me"),
  changePassword: (current_password: string, new_password: string) =>
    request<Token>("PUT", "/api/auth/password", { current_password, new_password }),
  changeUsername: (username: string, current_password: string) =>
    request<Token>("PUT", "/api/auth/username", { username, current_password }),

  // accounts
  listUsers: () => request<ManagerUser[]>("GET", "/api/users"),
  createUser: (username: string, password: string) =>
    request<ManagerUser>("POST", "/api/users", { username, password }),
  resetUserPassword: (id: number, new_password: string) =>
    request<ManagerUser>("PUT", `/api/users/${id}/password`, { new_password }),
  deleteUser: (id: number) =>
    request<{ deleted: boolean; username: string; panels_transferred: number }>(
      "DELETE",
      `/api/users/${id}`,
    ),

  // the installation itself
  systemInfo: () => request<SystemInfo>("GET", "/api/system/info"),
  getAddress: () => request<PanelAddress>("GET", "/api/system/address"),
  setAddress: (body: { bind_host: string; port: number; web_path: string }) =>
    request<PanelAddress>("PUT", "/api/system/address", body),
  restart: () => request<{ restarting: boolean; unit: string }>("POST", "/api/system/restart"),
  updateStatus: () => request<UpdateStatus>("GET", "/api/system/update"),
  checkForUpdate: () => request<UpdateStatus>("POST", "/api/system/update/check"),
  startUpdate: (version = "") => request<UpdateStatus>("POST", "/api/system/update", { version }),
  setUpdatePreferences: (enabled: boolean, interval_hours: number) =>
    request<UpdateStatus>("PUT", "/api/system/update-preferences", { enabled, interval_hours }),
  nodePreferences: () => request<NodePreferences>("GET", "/api/system/node-preferences"),
  setNodePreferences: (body: NodePreferences) =>
    request<NodePreferences>("PUT", "/api/system/node-preferences", body),

  // panels
  listPanels: () => request<Panel[]>("GET", "/api/panels"),
  getPanel: (id: number) => request<Panel>("GET", `/api/panels/${id}`),
  createPanel: (body: {
    name: string;
    base_url: string;
    admin_username: string;
    admin_password: string;
    verify_ssl: boolean;
  }) => request<Panel>("POST", "/api/panels", body),
  updatePanel: (id: number, body: Record<string, unknown>) =>
    request<Panel>("PUT", `/api/panels/${id}`, body),
  deletePanel: (id: number) => request<void>("DELETE", `/api/panels/${id}`),
  testPanel: (id: number) => request<Panel>("POST", `/api/panels/${id}/test`),
  listCores: (id: number) => request<CoreOption[]>("GET", `/api/panels/${id}/cores`),

  // nodes
  listNodes: (panelId: number) => request<Node[]>("GET", `/api/panels/${panelId}/nodes`),
  getNode: (panelId: number, nodeId: number) =>
    request<Node>("GET", `/api/panels/${panelId}/nodes/${nodeId}`),
  addNodeManual: (panelId: number, body: NodeManualCreate) =>
    request<Node>("POST", `/api/panels/${panelId}/nodes`, body),
  installNode: (panelId: number, body: NodeInstallRequest) =>
    request<Node>("POST", `/api/panels/${panelId}/nodes/install`, body),
  testSsh: (panelId: number, body: NodeInstallRequest) =>
    request<Preflight>("POST", `/api/panels/${panelId}/nodes/test-ssh`, body),
  /** Re-run a failed install. `mode: "auto"` lets the backend redo only what is missing. */
  retryNode: (panelId: number, nodeId: number, body: NodeRetryRequest) =>
    request<NodeRetryResponse>("POST", `/api/panels/${panelId}/nodes/${nodeId}/retry`, body),
  /** Stop the install/uninstall currently running for a node. */
  cancelNodeJob: (panelId: number, nodeId: number) =>
    request<Node>("POST", `/api/panels/${panelId}/nodes/${nodeId}/cancel`),
  /** Pass `afterId` to fetch only events newer than the ones already shown. */
  nodeEvents: (panelId: number, nodeId: number, afterId = 0) =>
    request<NodeEvent[]>(
      "GET",
      `/api/panels/${panelId}/nodes/${nodeId}/events${afterId ? `?after_id=${afterId}` : ""}`,
    ),
  deleteNode: (
    panelId: number,
    nodeId: number,
    body: {
      remove_from_panel: boolean;
      uninstall_from_server: boolean;
      remove_node_data: boolean;
      force?: boolean;
    },
  ) => request<DeleteResult>("DELETE", `/api/panels/${panelId}/nodes/${nodeId}`, body),

  // sync the manager's node list with the panel's
  syncPreview: (panelId: number) =>
    request<SyncPlan>("GET", `/api/panels/${panelId}/nodes/sync`),
  syncApply: (panelId: number, body: { add_panel_node_ids: number[]; remove_node_ids: number[] }) =>
    request<SyncApplyResult>("POST", `/api/panels/${panelId}/nodes/sync`, body),
  /** Move a node to another server under the same name, ports and core. */
  transferNode: (panelId: number, nodeId: number, body: NodeTransferRequest) =>
    request<Node>("POST", `/api/panels/${panelId}/nodes/${nodeId}/transfer`, body),
  /** Attach (or replace) the SSH credentials of the server a node runs on. */
  attachServer: (panelId: number, nodeId: number, body: NodeServerInfo) =>
    request<Node>("POST", `/api/panels/${panelId}/nodes/${nodeId}/server`, body),
};
