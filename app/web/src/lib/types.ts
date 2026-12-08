export interface Panel {
  id: number;
  name: string;
  base_url: string;
  admin_username: string;
  verify_ssl: boolean;
  status: string;
  status_message: string | null;
  last_checked: string | null;
  node_count: number;
  created_at: string;
}

export interface CoreOption {
  id: number;
  name: string;
  type: string | null;
}

export interface Node {
  id: number;
  panel_id: number;
  panel_node_id: number | null;
  name: string;
  server_node_name: string | null;
  address: string;
  port: number;
  api_port: number;
  connection_type: string;
  core_config_id: number;
  usage_coefficient: number;
  keep_alive: number;
  data_limit: number;
  status: string;
  provision_status: string;
  status_message: string | null;
  /** An install/uninstall task is running for this node right now. */
  job_running: boolean;
  job_kind: "install" | "uninstall" | "transfer" | null;
  /** The manager can re-run the install for this node. */
  can_retry: boolean;
  has_server: boolean;
  server_host: string | null;
  api_key: string | null;
  server_ca: string | null;
  xray_version: string | null;
  node_version: string | null;
  uplink: number | null;
  downlink: number | null;
  created_at: string;
}

export interface NodeEvent {
  id: number;
  type: string;
  message: string | null;
  is_success: boolean | null;
  created_at: string;
}

export interface SshInfo {
  host: string;
  ssh_port: number;
  ssh_username: string;
  auth_type: "password" | "key";
  password?: string;
  private_key?: string;
  key_passphrase?: string;
}

export interface NodeInstallRequest {
  name: string;
  server_name?: string;
  address?: string;
  service_port: number;
  api_port: number;
  connection_type: "grpc" | "rest";
  smart_port_selection: boolean;
  core_config_id: number;
  usage_coefficient: number;
  keep_alive: number;
  data_limit: number;
  api_key?: string;
  /** Answer "yes" when the server already has a node with this install name. */
  force_reinstall?: boolean;
  ssh: SshInfo;
}

export interface NodeRetryRequest {
  mode: "auto" | "install" | "register";
  smart_port_selection: boolean;
  force_reinstall: boolean;
}

export interface NodeRetryResponse {
  started: boolean;
  mode: "install" | "register";
  node: Node;
}

/** What the wizard's "Test connection" learns about the server up front. */
export interface Preflight {
  ok: boolean;
  error: string | null;
  username: string | null;
  is_root: boolean;
  can_sudo: boolean;
  has_docker: boolean;
  has_cli: boolean;
  name_in_use: boolean;
  busy_ports: number[];
  os_name: string | null;
  warnings: string[];
}

export interface NodeManualCreate {
  name: string;
  address: string;
  port: number;
  api_port: number;
  connection_type: "grpc" | "rest";
  server_ca: string;
  api_key: string;
  core_config_id: number;
  usage_coefficient: number;
  keep_alive: number;
  data_limit: number;
}

export interface DeleteResult {
  removed_from_panel: boolean;
  uninstall_started: boolean;
  deleted: boolean;
  panel_error: string | null;
}

/* --- node <-> panel sync -------------------------------------------------- */

export interface SyncAddCandidate {
  panel_node_id: number;
  name: string;
  address: string;
  port: number;
  api_port: number;
  connection_type: string;
  status: string;
}

export interface SyncRemoveCandidate {
  node_id: number;
  panel_node_id: number | null;
  name: string;
  address: string;
  /** True if the manager has SSH credentials for this node's server. */
  has_server: boolean;
}

export interface SyncPlan {
  to_add: SyncAddCandidate[];
  to_remove: SyncRemoveCandidate[];
  in_sync: number;
}

export interface SyncApplyResult {
  added: number;
  removed: number;
  skipped: number;
}

/** SSH details to attach to a node that has none. */
export interface NodeServerInfo {
  host: string;
  ssh_port: number;
  ssh_username: string;
  auth_type: "password" | "key";
  password?: string;
  private_key?: string;
  key_passphrase?: string;
  server_name?: string;
}

/* --- accounts ------------------------------------------------------------ */

export interface AuthState {
  /** No account exists yet, so the sign-in screen offers to create the first. */
  needs_setup: boolean;
  version: string;
}

export interface ManagerUser {
  id: number;
  username: string;
  created_at: string;
  /** The account making the request, which cannot delete itself. */
  is_self: boolean;
}

/* --- the installation itself --------------------------------------------- */

export interface PanelAddress {
  bind_host: string;
  port: number;
  /** The secret prefix, without slashes. Empty means the panel is at the root. */
  web_path: string;
  url_path: string;
  /** A change has been saved that the running process predates. */
  restart_required: boolean;
  env_file: string;
}

export interface ServiceInfo {
  managed: boolean;
  unit: string;
  active: string;
  sub: string;
  since: string;
}

export interface SystemInfo {
  version: string;
  python_version: string;
  platform: string;
  app_root: string;
  data_dir: string;
  env_file: string;
  /** Whether that env file actually exists (false on a dev checkout). */
  env_file_present: boolean;
  database: string;
  installed: boolean;
  service: ServiceInfo;
  address: PanelAddress;
  update_check_enabled: boolean;
  update_check_interval_hours: number;
  release_source: string;
}

export interface ReleaseInfo {
  version: string;
  name: string;
  url: string;
  published_at: string;
  notes: string;
}

export type UpdateStage = "idle" | "running" | "succeeded" | "failed";

export interface UpdateState {
  stage: UpdateStage;
  target_version: string;
  from_version: string;
  started_at: string;
  finished_at: string;
  error: string;
  unit: string;
  started_by: string;
  log: string[];
}

export interface UpdateStatus {
  current_version: string;
  latest: ReleaseInfo;
  update_available: boolean;
  checked_at: string;
  checking: boolean;
  /** The release host could not be asked. Not a fault on an air-gapped server. */
  error: string;
  /** A "no" that is not "up to date" — a build that came from no release. */
  note: string;
  source: string;
  enabled: boolean;
  state: UpdateState;
  /** False when this installation cannot update itself; `reason` says why. */
  can_apply: boolean;
  reason: string;
}

/** Move a node to another server, keeping it the same node. */
export interface NodeTransferRequest {
  ssh: SshInfo;
  /** The address the panel reaches the node at; defaults to the SSH host. */
  address?: string;
  /**
   * What becomes of the node on the panel: edit it in place, replace it with a
   * new one, or keep the old one renamed and disabled next to the new one.
   */
  panel_action: "replace" | "delete" | "rename";
  uninstall_old: boolean;
  remove_old_data: boolean;
  keep_api_key: boolean;
  smart_port_selection: boolean;
  force_reinstall: boolean;
}

/** How a transferred node's old panel copy is renamed: `<prefix><name><suffix>`. */
export interface NodePreferences {
  transfer_rename_prefix: string;
  transfer_rename_suffix: string;
}
