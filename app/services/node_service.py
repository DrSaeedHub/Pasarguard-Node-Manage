"""Business logic for node registration, install jobs and deletion."""
from __future__ import annotations

import asyncio
import logging
import re
from typing import Any, Optional

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..db import SessionLocal
from ..lookups import (
    BUSY_PROVISION_STATUSES,
    CONNECTION_TYPE_BY_VALUE,
    CONNECTION_TYPE_VALUE,
    NODE_STATUS_BY_VALUE,
    NodeEventType,
    NodeStatus,
    ProvisionStatus,
)
from ..models import Node, NodeEvent, Panel, Server
from ..pasarguard_client import PanelAPIError, PanelClient
from ..security import decrypt_secret, encrypt_secret
from .ssh_service import SshTarget, install_node, uninstall_node

logger = logging.getLogger(__name__)


def slugify_node_name(name: str) -> str:
    """Turn a display name into a safe `pg-node --name` slug.

    Lowercase, non-alphanumerics to hyphens, collapse and trim hyphens.
    e.g. "Hetzner DE 1" -> "hetzner-de-1".
    """
    slug = re.sub(r"[^a-zA-Z0-9]+", "-", name.strip().lower()).strip("-")
    slug = re.sub(r"-{2,}", "-", slug)
    return slug or "pg-node"


async def log_event(
    db: AsyncSession,
    *,
    node_id: Optional[int],
    panel_id: Optional[int],
    type_id: int,
    message: Optional[str] = None,
    is_success: Optional[bool] = None,
    commit: bool = True,
) -> None:
    db.add(NodeEvent(
        NodeID=node_id, PanelID=panel_id, NodeEventTypeID=type_id,
        Message=(message or "")[:4000] or None, IsSuccess=is_success,
    ))
    if commit:
        await db.commit()


def node_status_id(api_status: Optional[str]) -> int:
    return NODE_STATUS_BY_VALUE.get((api_status or "").lower(), NodeStatus.UNKNOWN)


def build_node_payload(node: Node) -> dict[str, Any]:
    """Build the /api/node request body from a Node row."""
    return {
        "name": node.Name,
        "address": node.Address,
        "port": node.Port,
        "api_port": node.ApiPort,
        "usage_coefficient": float(node.UsageCoefficient or 1),
        "connection_type": CONNECTION_TYPE_VALUE.get(node.ConnectionTypeID, "grpc"),
        "server_ca": node.ServerCa or "",
        "keep_alive": node.KeepAlive,
        "api_key": decrypt_secret(node.ApiKeyEncrypted) or "",
        "core_config_id": node.CoreConfigID,
        "data_limit": node.DataLimit,
        "data_limit_reset_strategy": "no_reset",
        "reset_time": -1,
        "default_timeout": 10,
        "internal_timeout": 15,
        "proxy_url": None,
    }


async def register_node_on_panel(client: PanelClient, node: Node) -> dict[str, Any]:
    """POST the node to the panel and copy the returned id/status onto the row."""
    payload = build_node_payload(node)
    created = await client.request("POST", "/api/node", json=payload)
    node.PanelNodeID = created.get("id")
    node.NodeStatusTypeID = node_status_id(created.get("status"))
    node.StatusMessage = created.get("message")
    return created


# ---------------------------------------------------------------------------
# Shared job helpers
# ---------------------------------------------------------------------------

def _ssh_target(server: Server) -> SshTarget:
    return SshTarget(
        host=server.Host, port=server.SshPort, username=server.SshUsername,
        password=decrypt_secret(server.SshPasswordEncrypted),
        private_key=decrypt_secret(server.SshPrivateKeyEncrypted),
        key_passphrase=decrypt_secret(server.SshKeyPassphraseEncrypted),
    )


def _progress_sink(db: AsyncSession, node_id: int, panel_id: Optional[int], type_id: int):
    """Return ``(on_progress, flush)`` that batch installer output into events.

    Manager lines flush immediately so the wizard feels live; raw installer
    output batches in small groups to keep the event table from exploding.
    """
    buffer: list[str] = []

    async def flush() -> None:
        if buffer:
            chunk, buffer[:] = "\n".join(buffer), []
            await log_event(db, node_id=node_id, panel_id=panel_id, type_id=type_id, message=chunk)

    async def on_progress(line: str) -> None:
        if not line.strip():
            return
        buffer.append(line)
        if line.startswith("[manager]") or len(buffer) >= 3:
            await flush()

    return on_progress, flush


async def _record_outcome(
    node_id: int,
    *,
    provision_status: int,
    status_message: str,
    event_type: int,
    event_message: str,
    is_success: Optional[bool] = False,
) -> None:
    """Write a terminal job state using a **fresh** session.

    Used from cancellation and crash handlers, where the job's own session may
    be mid-operation and unusable.
    """
    try:
        async with SessionLocal() as db:
            node = await db.get(Node, node_id)
            if node is None:
                return
            node.NodeProvisionStatusTypeID = provision_status
            node.StatusMessage = status_message
            await log_event(db, node_id=node_id, panel_id=node.PanelID, type_id=event_type,
                            message=event_message, is_success=is_success)
    except Exception:  # noqa: BLE001 - never let bookkeeping mask the original failure
        logger.exception("Could not record job outcome for node %s", node_id)


def plan_retry(node: Node) -> str:
    """Decide what a retry for this node should actually do.

    ``"register"`` when the server side already finished (we hold its
    certificate and API key) and only the panel registration is missing —
    re-running the installer there would just trip over the existing node.
    Otherwise ``"install"``: run the whole SSH install again.
    """
    if node.ServerID is None:
        return "register"
    if node.ServerCa and node.ApiKeyEncrypted and node.PanelNodeID is None:
        return "register"
    return "install"


async def ensure_registered_on_panel(client: PanelClient, node: Node) -> tuple[dict[str, Any], bool]:
    """Register the node on the panel unless it is already there.

    Returns ``(node_data, created)``. Prevents a retry from creating a second
    copy of a node that registered successfully the first time.
    """
    if node.PanelNodeID is not None:
        try:
            existing = await client.request("GET", f"/api/node/{node.PanelNodeID}")
            node.NodeStatusTypeID = node_status_id(existing.get("status"))
            return existing, False
        except PanelAPIError as exc:
            if exc.status_code != 404:
                raise
            node.PanelNodeID = None  # it is gone on the panel; register afresh
    created = await register_node_on_panel(client, node)
    return created, True


# ---------------------------------------------------------------------------
# Install
# ---------------------------------------------------------------------------

async def run_install_job(
    node_id: int,
    smart_ports: bool = True,
    force_reinstall: bool = False,
    register_only: bool = False,
) -> None:
    """Background job: SSH install the node, then register it on the panel.

    Wraps the real work so that a cancellation or an unexpected crash still
    leaves the node in a clear, retryable state instead of "Installing" forever.
    """
    try:
        await _install_job(node_id, smart_ports, force_reinstall, register_only)
    except asyncio.CancelledError:
        await _record_outcome(
            node_id,
            provision_status=ProvisionStatus.INSTALL_CANCELLED,
            status_message="Install cancelled",
            event_type=NodeEventType.INSTALL_CANCELLED,
            event_message=(
                "Install cancelled from the manager. Anything already written on the server "
                "was left in place - retry with reinstall enabled to start over."
            ),
        )
        raise
    except Exception as exc:  # noqa: BLE001 - a crashed job must not strand the node
        logger.exception("Install job for node %s crashed", node_id)
        await _record_outcome(
            node_id,
            provision_status=ProvisionStatus.INSTALL_FAILED,
            status_message=f"Install job crashed: {exc}",
            event_type=NodeEventType.INSTALL_FAILED,
            event_message=f"Install job crashed unexpectedly: {exc!r}",
        )


async def _install_job(
    node_id: int, smart_ports: bool, force_reinstall: bool, register_only: bool
) -> None:
    async with SessionLocal() as db:
        node = await db.get(Node, node_id)
        if node is None:
            return
        panel = await db.get(Panel, node.PanelID)
        server = await db.get(Server, node.ServerID) if node.ServerID else None
        if panel is None or (server is None and not register_only):
            node.NodeProvisionStatusTypeID = ProvisionStatus.INSTALL_FAILED
            node.StatusMessage = "Missing panel or server record"
            await log_event(db, node_id=node_id, panel_id=node.PanelID,
                            type_id=NodeEventType.INSTALL_FAILED,
                            message="Missing panel or server record", is_success=False)
            return

        node.NodeProvisionStatusTypeID = ProvisionStatus.INSTALLING
        node.StatusMessage = None
        started = (
            "Registering the node on the panel (the server side is already done)"
            if register_only else f"Installing node on {server.Host}"
        )
        await log_event(db, node_id=node_id, panel_id=node.PanelID,
                        type_id=NodeEventType.INSTALL_STARTED, message=started)

        if not register_only:
            on_progress, flush = _progress_sink(
                db, node_id, node.PanelID, NodeEventType.INSTALL_PROGRESS
            )
            server_name = node.ServerNodeName or slugify_node_name(node.Name)
            result = await install_node(
                _ssh_target(server),
                name=server_name,
                address=node.Address,
                service_port=node.Port,
                api_port=node.ApiPort,
                use_rest=(CONNECTION_TYPE_VALUE.get(node.ConnectionTypeID) == "rest"),
                api_key=decrypt_secret(node.ApiKeyEncrypted) or "",
                smart_ports=smart_ports,
                force_reinstall=force_reinstall,
                on_progress=on_progress,
            )
            await flush()

            if not result.ok:
                node.NodeProvisionStatusTypeID = ProvisionStatus.INSTALL_FAILED
                node.StatusMessage = result.error
                tail = (result.log or "")[-1500:]
                await log_event(db, node_id=node_id, panel_id=node.PanelID,
                                type_id=NodeEventType.INSTALL_FAILED,
                                message=f"{result.error}\n--- last installer output ---\n{tail}",
                                is_success=False)
                return

            # Apply the authoritative values read back from the server.
            node.ServerCa = result.server_ca
            node.ApiKeyEncrypted = encrypt_secret(result.api_key)
            if result.service_port:
                node.Port = result.service_port
            if result.api_port:
                node.ApiPort = result.api_port
            if result.connection_type:
                node.ConnectionTypeID = CONNECTION_TYPE_BY_VALUE.get(
                    result.connection_type, node.ConnectionTypeID
                )
            ports_note = f"ports {node.Port}/{node.ApiPort}, key {result.api_key}"
            await log_event(db, node_id=node_id, panel_id=node.PanelID,
                            type_id=NodeEventType.INSTALL_COMPLETED,
                            message=f"Server install complete ({ports_note}); registering on panel",
                            is_success=True)
        elif not node.ServerCa:
            node.NodeProvisionStatusTypeID = ProvisionStatus.INSTALL_FAILED
            node.StatusMessage = "No certificate saved for this node - run a full install instead"
            await log_event(db, node_id=node_id, panel_id=node.PanelID,
                            type_id=NodeEventType.INSTALL_FAILED,
                            message="Register-only retry needs a saved certificate; run a full install.",
                            is_success=False)
            return

        # Register on the panel (idempotent - never duplicates an existing node).
        try:
            client = PanelClient(panel, db)
            created, is_new = await ensure_registered_on_panel(client, node)
            node.NodeProvisionStatusTypeID = ProvisionStatus.INSTALLED
            node.StatusMessage = None
            await log_event(
                db, node_id=node_id, panel_id=node.PanelID,
                type_id=NodeEventType.NODE_REGISTERED,
                message=(
                    f"Registered on panel as node #{created.get('id')}" if is_new
                    else f"Already registered on panel as node #{created.get('id')}"
                ),
                is_success=True,
            )
        except Exception as exc:  # noqa: BLE001 - surface any panel error as a failed step
            node.NodeProvisionStatusTypeID = ProvisionStatus.INSTALL_FAILED
            node.StatusMessage = f"Installed on server but panel registration failed: {exc}"
            await log_event(db, node_id=node_id, panel_id=node.PanelID,
                            type_id=NodeEventType.PANEL_REGISTER_FAILED,
                            message=(
                                f"{exc}\n[manager] The server side is done - retrying will only "
                                "redo the panel registration."
                            ),
                            is_success=False)
            return
        finally:
            await db.commit()


# ---------------------------------------------------------------------------
# Uninstall
# ---------------------------------------------------------------------------

async def run_uninstall_job(node_id: int, remove_node_data: bool = True) -> None:
    """Background job: uninstall the node on its server, then soft-delete it."""
    try:
        await _uninstall_job(node_id, remove_node_data)
    except asyncio.CancelledError:
        await _record_outcome(
            node_id,
            provision_status=ProvisionStatus.UNINSTALL_CANCELLED,
            status_message="Uninstall cancelled",
            event_type=NodeEventType.UNINSTALL_CANCELLED,
            event_message=(
                "Uninstall cancelled from the manager. The node was kept here so you can "
                "retry or remove it anyway."
            ),
        )
        raise
    except Exception as exc:  # noqa: BLE001
        logger.exception("Uninstall job for node %s crashed", node_id)
        await _record_outcome(
            node_id,
            provision_status=ProvisionStatus.UNINSTALL_FAILED,
            status_message=f"Uninstall job crashed: {exc}",
            event_type=NodeEventType.UNINSTALL_FAILED,
            event_message=f"Uninstall job crashed unexpectedly: {exc!r}",
        )


async def _uninstall_job(node_id: int, remove_node_data: bool) -> None:
    async with SessionLocal() as db:
        node = await db.get(Node, node_id)
        if node is None:
            return
        server = await db.get(Server, node.ServerID) if node.ServerID else None
        if server is None:
            node.NodeProvisionStatusTypeID = ProvisionStatus.UNINSTALL_FAILED
            node.StatusMessage = "No SSH server on record for this node"
            await log_event(db, node_id=node_id, panel_id=node.PanelID,
                            type_id=NodeEventType.UNINSTALL_FAILED,
                            message="No SSH server on record", is_success=False)
            return

        server_name = node.ServerNodeName or slugify_node_name(node.Name)
        node.NodeProvisionStatusTypeID = ProvisionStatus.UNINSTALLING
        await log_event(db, node_id=node_id, panel_id=node.PanelID,
                        type_id=NodeEventType.UNINSTALL_STARTED,
                        message=f"Uninstalling {server_name} on {server.Host}")

        on_progress, flush = _progress_sink(
            db, node_id, node.PanelID, NodeEventType.UNINSTALL_PROGRESS
        )
        result = await uninstall_node(
            _ssh_target(server), name=server_name,
            remove_node_data=remove_node_data, on_progress=on_progress,
        )
        await flush()

        if not result.ok:
            node.NodeProvisionStatusTypeID = ProvisionStatus.UNINSTALL_FAILED
            node.StatusMessage = result.error
            await log_event(db, node_id=node_id, panel_id=node.PanelID,
                            type_id=NodeEventType.UNINSTALL_FAILED,
                            message=result.error, is_success=False)
            return

        # Success: soft-delete the node and its server credentials.
        node.NodeProvisionStatusTypeID = ProvisionStatus.UNINSTALLED
        node.IsDeleted = True
        server.IsDeleted = True
        await log_event(db, node_id=node_id, panel_id=node.PanelID,
                        type_id=NodeEventType.UNINSTALL_COMPLETED,
                        message="Node uninstalled and removed", is_success=True)


# ---------------------------------------------------------------------------
# Startup reconciliation
# ---------------------------------------------------------------------------

async def reconcile_stale_jobs() -> None:
    """Rescue nodes left mid-job by a backend restart.

    Provisioning tasks live in the process that started them, so a restart
    silently orphans them. Any node still marked Installing/Uninstalling at
    startup is therefore moved to the matching failed state, which is the state
    the UI offers a retry from.
    """
    async with SessionLocal() as db:
        stale = (
            await db.execute(
                select(Node).where(
                    Node.NodeProvisionStatusTypeID.in_(BUSY_PROVISION_STATUSES),
                    Node.IsDeleted == False,  # noqa: E712
                )
            )
        ).scalars().all()
        for node in stale:
            if node.NodeProvisionStatusTypeID == ProvisionStatus.TRANSFERRING:
                # A transfer only rewrites the node once the panel has switched
                # over, so a node still marked Transferring was never switched:
                # it is exactly where it was, on its old server.
                node.NodeProvisionStatusTypeID = (
                    ProvisionStatus.INSTALLED if node.ServerID and node.ServerCa
                    else ProvisionStatus.MANUAL
                )
                await log_event(
                    db, node_id=node.NodeID, panel_id=node.PanelID,
                    type_id=NodeEventType.TRANSFER_FAILED,
                    message="The manager restarted while this node was being moved, so the move "
                            "was stopped. The node was left on its old server - you can start the "
                            "transfer again.",
                    is_success=False, commit=False,
                )
                continue
            installing = node.NodeProvisionStatusTypeID == ProvisionStatus.INSTALLING
            node.NodeProvisionStatusTypeID = (
                ProvisionStatus.INSTALL_FAILED if installing else ProvisionStatus.UNINSTALL_FAILED
            )
            node.StatusMessage = "Interrupted by a manager restart - retry when ready"
            await log_event(
                db, node_id=node.NodeID, panel_id=node.PanelID,
                type_id=(NodeEventType.INSTALL_FAILED if installing
                         else NodeEventType.UNINSTALL_FAILED),
                message="The manager restarted while this job was running, so it was stopped. "
                        "Nothing else changed on the server - you can retry.",
                is_success=False, commit=False,
            )
        if stale:
            await db.commit()
            logger.info("Reconciled %d stale provisioning job(s) after restart", len(stale))
