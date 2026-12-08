"""Pydantic request/response models for the manager API."""
from __future__ import annotations

from datetime import datetime
from typing import Literal, Optional

from pydantic import BaseModel, Field


# --- auth ------------------------------------------------------------------

class SignupRequest(BaseModel):
    username: str = Field(min_length=3, max_length=64)
    password: str = Field(min_length=6, max_length=128)


class LoginRequest(BaseModel):
    username: str
    password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    username: str


class MeResponse(BaseModel):
    user_id: int
    username: str


class SetupRequest(BaseModel):
    """The very first account. Accepted only while there are none."""
    username: str = Field(min_length=3, max_length=64)
    password: str = Field(min_length=6, max_length=128)


class AuthStateResponse(BaseModel):
    """What the login screen needs before anybody has typed anything.

    ``needs_setup`` is what turns the login form into a create-the-first-account
    form. It is public on purpose: it says nothing an unauthenticated visitor
    could not learn by trying to log in, and without it a fresh install has no
    way to offer the one form that would work.
    """
    needs_setup: bool
    version: str


class PasswordChangeRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=6, max_length=128)


class UsernameChangeRequest(BaseModel):
    username: str = Field(min_length=3, max_length=64)
    current_password: str = Field(min_length=1, max_length=128)


class UserCreateRequest(BaseModel):
    username: str = Field(min_length=3, max_length=64)
    password: str = Field(min_length=6, max_length=128)


class UserPasswordResetRequest(BaseModel):
    new_password: str = Field(min_length=6, max_length=128)


class UserResponse(BaseModel):
    id: int
    username: str
    created_at: datetime
    #: True for the account making the request, which the UI uses to refuse to
    #: offer somebody the button that deletes themselves.
    is_self: bool = False


# --- system ----------------------------------------------------------------

class AddressResponse(BaseModel):
    """Where the panel serves, and whether that is where it is serving now."""
    bind_host: str
    port: int
    web_path: str
    url_path: str
    #: True once a change has been stored that the running process predates.
    restart_required: bool = False
    env_file: str


class AddressRequest(BaseModel):
    bind_host: str = Field(min_length=1, max_length=64)
    port: int = Field(ge=1, le=65535)
    #: Letters, digits, dot, underscore, tilde and hyphen. Empty serves the
    #: panel at the root, which is a choice rather than a missing value.
    web_path: str = Field(default="", max_length=128, pattern=r"^[A-Za-z0-9._~-]*$")


class UpdatePreferencesRequest(BaseModel):
    enabled: bool
    interval_hours: int = Field(ge=1, le=168)


class UpdateStartRequest(BaseModel):
    #: A release tag, or empty for whatever the release host is serving as latest.
    version: str = Field(default="", max_length=64)


class ReleaseInfo(BaseModel):
    version: str = ""
    name: str = ""
    url: str = ""
    published_at: str = ""
    notes: str = ""


class UpdateStateInfo(BaseModel):
    stage: Literal["idle", "running", "succeeded", "failed"] = "idle"
    target_version: str = ""
    from_version: str = ""
    started_at: str = ""
    finished_at: str = ""
    error: str = ""
    unit: str = ""
    started_by: str = ""
    log: list[str] = Field(default_factory=list)


class UpdateStatusResponse(BaseModel):
    current_version: str
    latest: ReleaseInfo = Field(default_factory=ReleaseInfo)
    update_available: bool = False
    checked_at: str = ""
    checking: bool = False
    error: str = ""
    note: str = ""
    source: str = ""
    enabled: bool = True
    state: UpdateStateInfo = Field(default_factory=UpdateStateInfo)
    #: Whether the button does anything here, and why it does not. A development
    #: panel, a container without systemd and an install whose CLI was removed
    #: are all real, and each deserves the reason rather than a button that
    #: fails when pressed.
    can_apply: bool = False
    reason: str = ""


class ServiceInfo(BaseModel):
    managed: bool = False
    unit: str = ""
    active: str = ""
    sub: str = ""
    since: str = ""


class SystemInfoResponse(BaseModel):
    version: str
    python_version: str
    platform: str
    app_root: str
    data_dir: str
    env_file: str
    #: Whether that environment file actually exists. False on a dev checkout,
    #: where there is no installer to have written one.
    env_file_present: bool = False
    database: str
    installed: bool
    service: ServiceInfo = Field(default_factory=ServiceInfo)
    address: AddressResponse
    update_check_enabled: bool = True
    update_check_interval_hours: int = 6
    release_source: str = ""


# --- panels ----------------------------------------------------------------

class PanelCreate(BaseModel):
    name: str = Field(min_length=1, max_length=128)
    base_url: str = Field(min_length=1, max_length=512)
    admin_username: str = Field(min_length=1, max_length=128)
    admin_password: str = Field(min_length=1, max_length=256)
    verify_ssl: bool = False


class PanelUpdate(BaseModel):
    name: Optional[str] = Field(default=None, max_length=128)
    base_url: Optional[str] = Field(default=None, max_length=512)
    admin_username: Optional[str] = Field(default=None, max_length=128)
    admin_password: Optional[str] = Field(default=None, max_length=256)
    verify_ssl: Optional[bool] = None


class PanelResponse(BaseModel):
    id: int
    name: str
    base_url: str
    admin_username: str
    verify_ssl: bool
    status: str
    status_message: Optional[str] = None
    last_checked: Optional[datetime] = None
    node_count: int = 0
    created_at: datetime


class CoreOption(BaseModel):
    id: int
    name: str
    type: Optional[str] = None


# --- nodes -----------------------------------------------------------------

class NodeManualCreate(BaseModel):
    """Register an already-installed node on a panel (the 'Add Node' form)."""
    name: str = Field(min_length=1, max_length=128)
    address: str = Field(min_length=1, max_length=256)
    port: int = 62050
    api_port: int = 62051
    connection_type: Literal["grpc", "rest"] = "grpc"
    server_ca: str
    api_key: str
    core_config_id: int = 1
    usage_coefficient: float = 1.0
    keep_alive: int = 3600
    data_limit: int = 0


class SshInfo(BaseModel):
    host: str = Field(min_length=1, max_length=256)
    ssh_port: int = 22
    ssh_username: str = "root"
    auth_type: Literal["password", "key"] = "password"
    password: Optional[str] = None
    private_key: Optional[str] = None
    key_passphrase: Optional[str] = None


class NodeInstallRequest(BaseModel):
    """Wizard: SSH into a server, install the node, then register it."""
    name: str = Field(min_length=1, max_length=128)
    # The slug passed to `pg-node install --name <…>`. Derived from name if omitted.
    server_name: Optional[str] = Field(default=None, max_length=128)
    # The address the panel will use to reach the node. Defaults to the SSH host.
    address: Optional[str] = Field(default=None, max_length=256)
    service_port: int = 62051
    api_port: int = 62052
    connection_type: Literal["grpc", "rest"] = "grpc"
    # If a chosen port is already in use, bump it by +10 and retry.
    smart_port_selection: bool = True
    core_config_id: int = 1
    usage_coefficient: float = 1.0
    keep_alive: int = 3600
    data_limit: int = 0
    # Provide your own node API key (UUID) or leave blank to auto-generate on the server.
    api_key: Optional[str] = None
    # Answer "yes" if the server already has a node with this install name.
    force_reinstall: bool = False
    ssh: SshInfo


class NodeRetryRequest(BaseModel):
    """Re-run a failed install.

    ``mode`` picks what to redo: ``auto`` (recommended) lets the server decide —
    if the node is already installed and only the panel registration failed it
    just retries that, otherwise it runs the whole install again.
    """
    mode: Literal["auto", "install", "register"] = "auto"
    smart_port_selection: bool = True
    force_reinstall: bool = False


class NodeRetryResponse(BaseModel):
    started: bool
    mode: Literal["install", "register"]
    node: "NodeResponse"


class PreflightResponse(BaseModel):
    """Result of the pre-install server check (the wizard's "Test connection")."""
    ok: bool
    error: Optional[str] = None
    username: Optional[str] = None
    is_root: bool = False
    can_sudo: bool = False
    has_docker: bool = False
    has_cli: bool = False
    name_in_use: bool = False
    busy_ports: list[int] = Field(default_factory=list)
    os_name: Optional[str] = None
    warnings: list[str] = Field(default_factory=list)


class NodeResponse(BaseModel):
    id: int
    panel_id: int
    panel_node_id: Optional[int] = None
    name: str
    server_node_name: Optional[str] = None
    address: str
    port: int
    api_port: int
    connection_type: str
    core_config_id: int
    usage_coefficient: float
    keep_alive: int
    data_limit: int
    status: str
    provision_status: str
    status_message: Optional[str] = None
    # True while an install/uninstall task is actually running in this process.
    job_running: bool = False
    job_kind: Optional[str] = None
    # True when the UI should offer a "retry install" action.
    can_retry: bool = False
    has_server: bool = False
    server_host: Optional[str] = None
    # Saved credentials so the user can view/copy them later.
    api_key: Optional[str] = None
    server_ca: Optional[str] = None
    xray_version: Optional[str] = None
    node_version: Optional[str] = None
    uplink: Optional[int] = None
    downlink: Optional[int] = None
    created_at: datetime


class NodeDeleteRequest(BaseModel):
    remove_from_panel: bool = True
    uninstall_from_server: bool = False
    remove_node_data: bool = True
    # Remove the node here even if the panel refuses the delete (or the node is
    # mid-job). Used by the "remove anyway" escape hatch after a failed uninstall.
    force: bool = False


class NodeTransferRequest(BaseModel):
    """Move a node to another server, keeping it the same node.

    Only the new server's SSH access is required: the install name, ports,
    protocol, core and the rest are taken from the node as it is now.
    """
    ssh: SshInfo
    #: The address the panel will reach the node at. Defaults to the SSH host.
    address: Optional[str] = Field(default=None, max_length=256)
    #: What becomes of the node on the panel:
    #: ``replace`` edits it in place (same id, same usage history);
    #: ``delete`` creates a new panel node and deletes the old one;
    #: ``rename`` renames the old one with the configured prefix/suffix,
    #: disables it, and creates a new one under the original name.
    panel_action: Literal["replace", "delete", "rename"] = "replace"
    #: Run ``pg-node uninstall`` on the old server once the panel has switched.
    uninstall_old: bool = False
    remove_old_data: bool = True
    #: Install the new copy with the node's current API key.
    keep_api_key: bool = True
    smart_port_selection: bool = True
    #: Answer "yes" if the new server already has a node with this install name.
    force_reinstall: bool = False


class NodePreferences(BaseModel):
    """How the manager names the old panel node a transfer keeps."""
    transfer_rename_prefix: str = Field(default="DELETE_", max_length=64)
    transfer_rename_suffix: str = Field(default="", max_length=64)


class NodeEventResponse(BaseModel):
    id: int
    type: str
    message: Optional[str] = None
    is_success: Optional[bool] = None
    created_at: datetime


# --- node <-> panel sync ---------------------------------------------------

class SyncAddCandidate(BaseModel):
    """A node the panel has that the manager does not; offered to be added."""
    panel_node_id: int
    name: str
    address: str
    port: int
    api_port: int
    connection_type: str
    status: str


class SyncRemoveCandidate(BaseModel):
    """A node the manager has that the panel no longer does; offered to be removed."""
    node_id: int
    panel_node_id: Optional[int] = None
    name: str
    address: str
    has_server: bool


class SyncPlanResponse(BaseModel):
    to_add: list[SyncAddCandidate] = Field(default_factory=list)
    to_remove: list[SyncRemoveCandidate] = Field(default_factory=list)
    in_sync: int = 0


class SyncApplyRequest(BaseModel):
    """Exactly what the operator confirmed: panel ids to add, node ids to remove."""
    add_panel_node_ids: list[int] = Field(default_factory=list)
    remove_node_ids: list[int] = Field(default_factory=list)


class SyncApplyResult(BaseModel):
    added: int
    removed: int
    #: Ids that were no longer valid when apply ran (the panel changed since the
    #: preview), so were left alone rather than acted on blindly.
    skipped: int


# --- attaching SSH to an existing node -------------------------------------

class NodeServerRequest(BaseModel):
    """SSH details for a node that has none yet.

    A manually-added or synced-in node carries no way to reach the server it
    runs on. Attaching that here is what later lets the manager uninstall it
    from the server, or reinstall it. ``server_name`` is the install slug the
    node was created under, needed for an uninstall to find it.
    """
    host: str = Field(min_length=1, max_length=256)
    ssh_port: int = Field(default=22, ge=1, le=65535)
    ssh_username: str = Field(default="root", max_length=128)
    auth_type: Literal["password", "key"] = "password"
    password: Optional[str] = None
    private_key: Optional[str] = None
    key_passphrase: Optional[str] = None
    server_name: Optional[str] = Field(default=None, max_length=128)


NodeRetryResponse.model_rebuild()
