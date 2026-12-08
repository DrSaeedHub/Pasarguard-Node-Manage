"""Lookup-table definitions and their seed rows.

Following the house style: every categorical dimension is its own table with
**fixed integer ids spaced by 10**, seeded idempotently on every startup with
``ON CONFLICT DO NOTHING`` (see :func:`app.db.seed_lookups`). Code references
these ids by the constants defined here, so the numbers are a stable contract —
never renumber or reuse them.
"""
from __future__ import annotations


# --- PanelStatusType -------------------------------------------------------
class PanelStatus:
    UNKNOWN = 10
    CONNECTED = 20
    AUTH_FAILED = 30
    UNREACHABLE = 40


PANEL_STATUS_SEED = [
    (PanelStatus.UNKNOWN, "Unknown", "Status has not been checked yet"),
    (PanelStatus.CONNECTED, "Connected", "Authenticated and reachable"),
    (PanelStatus.AUTH_FAILED, "AuthFailed", "Credentials were rejected by the panel"),
    (PanelStatus.UNREACHABLE, "Unreachable", "Panel could not be reached"),
]


# --- ConnectionType (Title matches the PasarGuard API value) ---------------
class ConnectionType:
    GRPC = 10
    REST = 20


CONNECTION_TYPE_SEED = [
    (ConnectionType.GRPC, "grpc", "gRPC transport (recommended)"),
    (ConnectionType.REST, "rest", "REST transport"),
]

CONNECTION_TYPE_BY_VALUE = {"grpc": ConnectionType.GRPC, "rest": ConnectionType.REST}
CONNECTION_TYPE_VALUE = {v: k for k, v in CONNECTION_TYPE_BY_VALUE.items()}


# --- NodeStatusType (Title matches the PasarGuard API value) ---------------
class NodeStatus:
    UNKNOWN = 10
    CONNECTING = 20
    CONNECTED = 30
    ERROR = 40
    DISABLED = 50
    LIMITED = 60


NODE_STATUS_SEED = [
    (NodeStatus.UNKNOWN, "unknown", "Status not yet known"),
    (NodeStatus.CONNECTING, "connecting", "Node is connecting"),
    (NodeStatus.CONNECTED, "connected", "Node is connected"),
    (NodeStatus.ERROR, "error", "Node reported an error"),
    (NodeStatus.DISABLED, "disabled", "Node is disabled"),
    (NodeStatus.LIMITED, "limited", "Node hit its data limit"),
]

NODE_STATUS_BY_VALUE = {t: i for i, t, _ in NODE_STATUS_SEED}


# --- SshAuthType -----------------------------------------------------------
class SshAuthType:
    PASSWORD = 10
    PRIVATE_KEY = 20


SSH_AUTH_TYPE_SEED = [
    (SshAuthType.PASSWORD, "Password", "Authenticate over SSH with a password"),
    (SshAuthType.PRIVATE_KEY, "PrivateKey", "Authenticate over SSH with a private key"),
]


# --- NodeProvisionStatusType ----------------------------------------------
class ProvisionStatus:
    MANUAL = 10            # added by hand, not installed by us
    PENDING = 20          # queued for install
    INSTALLING = 30
    INSTALLED = 40
    INSTALL_FAILED = 50
    UNINSTALLING = 60
    UNINSTALLED = 70
    UNINSTALL_FAILED = 80
    INSTALL_CANCELLED = 90
    UNINSTALL_CANCELLED = 100
    TRANSFERRING = 110     # being moved to another server



PROVISION_STATUS_SEED = [
    (ProvisionStatus.MANUAL, "Manual", "Registered manually; not installed by the manager"),
    (ProvisionStatus.PENDING, "Pending", "Install queued"),
    (ProvisionStatus.INSTALLING, "Installing", "Install in progress over SSH"),
    (ProvisionStatus.INSTALLED, "Installed", "Installed on the server and registered"),
    (ProvisionStatus.INSTALL_FAILED, "InstallFailed", "Install failed"),
    (ProvisionStatus.UNINSTALLING, "Uninstalling", "Uninstall in progress over SSH"),
    (ProvisionStatus.UNINSTALLED, "Uninstalled", "Uninstalled from the server"),
    (ProvisionStatus.UNINSTALL_FAILED, "UninstallFailed", "Uninstall failed"),
    (ProvisionStatus.INSTALL_CANCELLED, "InstallCancelled", "Install was cancelled before finishing"),
    (ProvisionStatus.UNINSTALL_CANCELLED, "UninstallCancelled", "Uninstall was cancelled before finishing"),
    (ProvisionStatus.TRANSFERRING, "Transferring", "Being moved to another server over SSH"),
]

# Provision states a node can be retried from (nothing is running right now).
RETRYABLE_PROVISION_STATUSES = {
    ProvisionStatus.PENDING,
    ProvisionStatus.INSTALL_FAILED,
    ProvisionStatus.INSTALL_CANCELLED,
    ProvisionStatus.INSTALLED,
    ProvisionStatus.MANUAL,
}

# Provision states that mean "a background job should be running for this node".
BUSY_PROVISION_STATUSES = {
    ProvisionStatus.INSTALLING,
    ProvisionStatus.UNINSTALLING,
    ProvisionStatus.TRANSFERRING,
}


# --- NodeEventType (append-only audit log) --------------------------------
class NodeEventType:
    INSTALL_STARTED = 10
    INSTALL_PROGRESS = 20
    INSTALL_COMPLETED = 30
    INSTALL_FAILED = 40
    NODE_REGISTERED = 50
    PANEL_REGISTER_FAILED = 60
    NODE_DELETED = 70
    UNINSTALL_STARTED = 80
    UNINSTALL_PROGRESS = 90
    UNINSTALL_COMPLETED = 100
    UNINSTALL_FAILED = 110
    INSTALL_CANCELLED = 120
    INSTALL_RETRY = 130
    UNINSTALL_CANCELLED = 140
    NODE_FORCE_REMOVED = 150
    TRANSFER_STARTED = 160
    TRANSFER_PROGRESS = 170
    TRANSFER_COMPLETED = 180
    TRANSFER_FAILED = 190
    TRANSFER_CANCELLED = 200


NODE_EVENT_TYPE_SEED = [
    (NodeEventType.INSTALL_STARTED, "InstallStarted", "Node install started"),
    (NodeEventType.INSTALL_PROGRESS, "InstallProgress", "Install progress output"),
    (NodeEventType.INSTALL_COMPLETED, "InstallCompleted", "Node install completed"),
    (NodeEventType.INSTALL_FAILED, "InstallFailed", "Node install failed"),
    (NodeEventType.NODE_REGISTERED, "NodeRegistered", "Node registered on the PasarGuard panel"),
    (NodeEventType.PANEL_REGISTER_FAILED, "PanelRegisterFailed", "Failed to register node on the panel"),
    (NodeEventType.NODE_DELETED, "NodeDeleted", "Node deleted from the panel"),
    (NodeEventType.UNINSTALL_STARTED, "UninstallStarted", "Node uninstall started"),
    (NodeEventType.UNINSTALL_PROGRESS, "UninstallProgress", "Uninstall progress output"),
    (NodeEventType.UNINSTALL_COMPLETED, "UninstallCompleted", "Node uninstall completed"),
    (NodeEventType.UNINSTALL_FAILED, "UninstallFailed", "Node uninstall failed"),
    (NodeEventType.INSTALL_CANCELLED, "InstallCancelled", "Node install was cancelled"),
    (NodeEventType.INSTALL_RETRY, "InstallRetry", "A retry of the install was requested"),
    (NodeEventType.UNINSTALL_CANCELLED, "UninstallCancelled", "Node uninstall was cancelled"),
    (NodeEventType.NODE_FORCE_REMOVED, "NodeForceRemoved", "Node removed from the manager without a clean uninstall"),
    (NodeEventType.TRANSFER_STARTED, "TransferStarted", "Moving the node to another server started"),
    (NodeEventType.TRANSFER_PROGRESS, "TransferProgress", "Transfer progress output"),
    (NodeEventType.TRANSFER_COMPLETED, "TransferCompleted", "Node moved to another server"),
    (NodeEventType.TRANSFER_FAILED, "TransferFailed", "Moving the node to another server failed"),
    (NodeEventType.TRANSFER_CANCELLED, "TransferCancelled", "Moving the node to another server was cancelled"),
]


# (table name, [(id, title, description), ...]) — consumed by seed_lookups()
ALL_LOOKUPS = [
    ("PanelStatusType", PANEL_STATUS_SEED),
    ("ConnectionType", CONNECTION_TYPE_SEED),
    ("NodeStatusType", NODE_STATUS_SEED),
    ("SshAuthType", SSH_AUTH_TYPE_SEED),
    ("NodeProvisionStatusType", PROVISION_STATUS_SEED),
    ("NodeEventType", NODE_EVENT_TYPE_SEED),
]
