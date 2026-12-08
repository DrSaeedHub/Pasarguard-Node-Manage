"""Move a node to another server, keeping it the same node.

A transfer installs the node on the new server under the **same install name**,
with the same ports, protocol and (by default) the same API key, then points the
panel at it. Everything the panel knows about the node -- its name, core,
usage coefficient, data limit, timeouts -- is read from the panel itself and
carried over unchanged, so the node that comes up on the new server is the same
node with a new address and a new certificate.

The order is chosen so that a failure never leaves the operator with less than
they started with:

1. read the node as the panel has it (fail early if the panel is unreachable);
2. install on the new server (the old one keeps serving meanwhile);
3. switch the panel over, in one of three ways the operator picks:

   * ``replace`` -- edit the panel's node in place: same id, same usage history;
   * ``delete``  -- create a fresh panel node and delete the old one;
   * ``rename``  -- rename the old panel node (``<prefix><name><suffix>``),
     disable it, and create a fresh one under the original name;

4. only then, if asked, uninstall the node from the old server.

The manager's own record follows the node: the same ``Node`` row moves to the
new server. In ``rename`` mode a second row is added for the renamed, disabled
copy, holding the old server's SSH access so it can be cleaned up later.
"""
from __future__ import annotations

import asyncio
import logging
from dataclasses import dataclass, field
from typing import Any, Optional

from ..db import SessionLocal
from ..lookups import (
    CONNECTION_TYPE_BY_VALUE,
    CONNECTION_TYPE_VALUE,
    NodeEventType,
    NodeStatus,
    ProvisionStatus,
)
from ..models import Node, Panel, Server
from ..pasarguard_client import PanelAPIError, PanelClient, PanelError
from ..security import decrypt_secret, encrypt_secret
from .. import settings_store
from .node_service import (
    _progress_sink,
    _ssh_target,
    build_node_payload,
    log_event,
    node_status_id,
    slugify_node_name,
)
from .ssh_service import install_node, uninstall_node

logger = logging.getLogger(__name__)

PanelAction = str  # "replace" | "delete" | "rename"

#: The fields of the panel's NodeCreate model, i.e. what a new panel node can be
#: created with. Copied from the old node so the new one is configured the same.
_CREATE_FIELDS = (
    "name", "address", "port", "api_port", "usage_coefficient", "connection_type",
    "server_ca", "keep_alive", "core_config_id", "api_key", "data_limit",
    "data_limit_reset_strategy", "reset_time", "default_timeout", "internal_timeout",
    "proxy_url",
)


@dataclass
class TransferOptions:
    new_server_id: int
    address: str
    panel_action: PanelAction = "replace"
    uninstall_old: bool = False
    remove_old_data: bool = True
    keep_api_key: bool = True
    smart_ports: bool = True
    force_reinstall: bool = False
    #: Provision status to put back if the transfer stops before the switch.
    previous_status: int = ProvisionStatus.INSTALLED


@dataclass
class _Progress:
    """What has already happened, so a cancel or crash knows what to undo."""
    switched: bool = False
    notes: list[str] = field(default_factory=list)


class TransferError(Exception):
    """A step failed before the panel was switched over; nothing was changed."""


# ---------------------------------------------------------------------------
# Naming
# ---------------------------------------------------------------------------

def renamed_name(name: str, prefix: str, suffix: str) -> str:
    """``<prefix><name><suffix>``, never identical to ``name``."""
    out = f"{prefix}{name}{suffix}"
    return out if out != name else f"DELETE_{name}"


def unique_name(base: str, taken: set[str]) -> str:
    """``base``, or ``base_2``, ``base_3``… -- the first one nobody has."""
    if base not in taken:
        return base
    n = 2
    while f"{base}_{n}" in taken:
        n += 1
    return f"{base}_{n}"


async def _panel_node_names(client: PanelClient) -> set[str]:
    """Every node name on the panel (best effort; a failure returns what it has)."""
    names: set[str] = set()
    offset, limit = 0, 200
    for _ in range(50):
        try:
            data = await client.request("GET", "/api/nodes", params={"offset": offset, "limit": limit})
        except PanelError:
            break
        nodes = data.get("nodes", []) if isinstance(data, dict) else (data or [])
        names.update(str(n.get("name")) for n in nodes if n.get("name") is not None)
        total = data.get("total") if isinstance(data, dict) else None
        offset += limit
        if len(nodes) < limit or (total is not None and offset >= total):
            break
    return names


async def _rename_on_panel(
    client: PanelClient, panel_node_id: int, base: str, taken: set[str], extra: dict[str, Any]
) -> str:
    """Rename a panel node to a free name derived from ``base``.

    The name list is read up front, but another admin may take a name between
    that read and this write, so a 409 moves on to the next candidate.
    """
    taken = set(taken)
    for _ in range(25):
        candidate = unique_name(base, taken)
        try:
            await client.request("PUT", f"/api/node/{panel_node_id}", json={"name": candidate, **extra})
            return candidate
        except PanelAPIError as exc:
            if exc.status_code != 409:
                raise
            taken.add(candidate)
    raise TransferError(f"Could not find a free name for the old node starting with '{base}'")


def _create_payload(panel_node: dict[str, Any] | None, node: Node, new: dict[str, Any]) -> dict[str, Any]:
    """The body for a new panel node: the old one's configuration, the new location."""
    if panel_node:
        payload = {k: panel_node.get(k) for k in _CREATE_FIELDS if k in panel_node}
        if not payload.get("core_config_id"):
            payload["core_config_id"] = node.CoreConfigID or 1
    else:
        payload = build_node_payload(node)
    payload.update(new)
    return payload


# ---------------------------------------------------------------------------
# The job
# ---------------------------------------------------------------------------

async def run_transfer_job(node_id: int, opts: TransferOptions) -> None:
    """Background job wrapper: whatever happens, leave the node in a clear state."""
    progress = _Progress()
    try:
        await _transfer_job(node_id, opts, progress)
    except asyncio.CancelledError:
        if progress.switched:
            await _finish_after_switch(
                node_id, "The move finished, but the uninstall on the old server was cancelled. "
                         "The old server may still have the node installed."
            )
        else:
            await _abort(node_id, opts, NodeEventType.TRANSFER_CANCELLED,
                         "Transfer cancelled. The panel still points at the old server; anything "
                         "already written on the new server was left there.")
        raise
    except TransferError as exc:
        await _abort(node_id, opts, NodeEventType.TRANSFER_FAILED, str(exc))
    except Exception as exc:  # noqa: BLE001 - a crashed job must not strand the node
        logger.exception("Transfer job for node %s crashed", node_id)
        if progress.switched:
            await _finish_after_switch(node_id, f"The move finished, but a later step crashed: {exc!r}")
        else:
            await _abort(node_id, opts, NodeEventType.TRANSFER_FAILED,
                         f"Transfer crashed unexpectedly: {exc!r}. The node was left on its old server.")


async def _abort(node_id: int, opts: TransferOptions, event_type: int, message: str) -> None:
    """Put the node back as it was and drop the new server's credentials."""
    try:
        async with SessionLocal() as db:
            node = await db.get(Node, node_id)
            if node is None:
                return
            node.NodeProvisionStatusTypeID = opts.previous_status
            new_server = await db.get(Server, opts.new_server_id)
            if new_server is not None and new_server.ServerID != node.ServerID:
                new_server.IsDeleted = True
            await log_event(db, node_id=node_id, panel_id=node.PanelID, type_id=event_type,
                            message=message, is_success=False)
    except Exception:  # noqa: BLE001 - never let bookkeeping mask the original failure
        logger.exception("Could not record the transfer outcome for node %s", node_id)


async def _finish_after_switch(node_id: int, message: str) -> None:
    try:
        async with SessionLocal() as db:
            node = await db.get(Node, node_id)
            if node is None:
                return
            if node.NodeProvisionStatusTypeID == ProvisionStatus.TRANSFERRING:
                node.NodeProvisionStatusTypeID = ProvisionStatus.INSTALLED
            await log_event(db, node_id=node_id, panel_id=node.PanelID,
                            type_id=NodeEventType.TRANSFER_COMPLETED, message=message,
                            is_success=True)
    except Exception:  # noqa: BLE001
        logger.exception("Could not record the transfer outcome for node %s", node_id)


async def _transfer_job(node_id: int, opts: TransferOptions, progress: _Progress) -> None:
    async with SessionLocal() as db:
        node = await db.get(Node, node_id)
        if node is None:
            return
        panel = await db.get(Panel, node.PanelID)
        new_server = await db.get(Server, opts.new_server_id)
        old_server = await db.get(Server, node.ServerID) if node.ServerID else None
        if panel is None or new_server is None:
            raise TransferError("Missing panel or new server record")

        async def say(message: str, type_id: int = NodeEventType.TRANSFER_PROGRESS) -> None:
            await log_event(db, node_id=node_id, panel_id=node.PanelID, type_id=type_id,
                            message=message)

        slug = node.ServerNodeName or slugify_node_name(node.Name)
        old_where = old_server.Host if old_server else node.Address
        await say(
            f"Moving {node.Name} from {old_where} to {new_server.Host} "
            f"(install name {slug}, panel: {opts.panel_action}"
            f"{', uninstall from the old server' if opts.uninstall_old else ''})",
            NodeEventType.TRANSFER_STARTED,
        )

        # 1. What the panel has for this node, which is the configuration to keep.
        client = PanelClient(panel, db)
        panel_node: dict[str, Any] | None = None
        if node.PanelNodeID is not None:
            try:
                panel_node = await client.request("GET", f"/api/node/{node.PanelNodeID}")
                await say(f"[manager] Read panel node #{node.PanelNodeID} ({panel_node.get('name')})")
            except PanelAPIError as exc:
                if exc.status_code != 404:
                    raise TransferError(f"Could not read the node from the panel: {exc}") from exc
                await say(f"[manager] Panel node #{node.PanelNodeID} no longer exists; "
                          "a new one will be registered")
                node.PanelNodeID = None
            except PanelError as exc:
                raise TransferError(f"Could not reach the panel, so nothing was changed: {exc}") from exc
        await db.commit()

        def pick(key: str, fallback: Any) -> Any:
            if panel_node and panel_node.get(key) not in (None, ""):
                return panel_node[key]
            return fallback

        name = str(pick("name", node.Name))
        service_port = int(pick("port", node.Port))
        api_port = int(pick("api_port", node.ApiPort))
        protocol = str(pick("connection_type", CONNECTION_TYPE_VALUE.get(node.ConnectionTypeID, "grpc")))
        api_key = ""
        if opts.keep_api_key:
            api_key = str(pick("api_key", decrypt_secret(node.ApiKeyEncrypted) or "") or "")

        # 2. Install on the new server.
        await say(f"[manager] Installing on {new_server.Host} with ports {service_port}/{api_port}, "
                  f"{protocol}, {'the same' if api_key else 'a new'} API key")
        on_progress, flush = _progress_sink(db, node_id, node.PanelID, NodeEventType.TRANSFER_PROGRESS)
        result = await install_node(
            _ssh_target(new_server),
            name=slug,
            address=opts.address,
            service_port=service_port,
            api_port=api_port,
            use_rest=(protocol == "rest"),
            api_key=api_key,
            smart_ports=opts.smart_ports,
            force_reinstall=opts.force_reinstall,
            on_progress=on_progress,
        )
        await flush()
        if not result.ok:
            tail = (result.log or "")[-1500:]
            raise TransferError(
                f"Install on {new_server.Host} failed: {result.error}. The node was left on its old "
                f"server.\n--- last installer output ---\n{tail}"
            )

        new_fields = {
            "address": opts.address,
            "port": result.service_port or service_port,
            "api_port": result.api_port or api_port,
            "server_ca": result.server_ca,
            "api_key": result.api_key or api_key,
            "connection_type": result.connection_type or protocol,
        }
        await say(f"[manager] Installed on {new_server.Host} "
                  f"(ports {new_fields['port']}/{new_fields['api_port']}); switching the panel over")

        # 3. Switch the panel over.
        old_snapshot = {
            "panel_node_id": node.PanelNodeID,
            "address": node.Address,
            "port": node.Port,
            "api_port": node.ApiPort,
            "server_ca": node.ServerCa,
            "api_key": node.ApiKeyEncrypted,
            "connection_type_id": node.ConnectionTypeID,
        }
        kept_copy_name: Optional[str] = None
        try:
            if panel_node is None:
                created = await client.request("POST", "/api/node", json=_create_payload(None, node, new_fields))
                new_panel = created
                await say(f"[manager] Registered on the panel as node #{created.get('id')}")
            elif opts.panel_action == "replace":
                new_panel = await client.request("PUT", f"/api/node/{node.PanelNodeID}", json=new_fields)
                await say(f"[manager] Edited panel node #{node.PanelNodeID} in place: "
                          f"address {opts.address}, new certificate")
            else:
                new_panel, kept_copy_name = await _swap_panel_node(
                    db, client, node, panel_node, new_fields, opts, say
                )
        except PanelError as exc:
            raise TransferError(
                f"Installed on {new_server.Host}, but switching the panel over failed: {exc}. "
                "The panel still points at the old server."
            ) from exc

        # The panel now points at the new server: record that, all at once.
        node.Name = name
        node.ServerNodeName = slug
        node.ServerID = new_server.ServerID
        node.Address = opts.address
        node.Port = int(new_fields["port"])
        node.ApiPort = int(new_fields["api_port"])
        node.ServerCa = new_fields["server_ca"]
        node.ApiKeyEncrypted = encrypt_secret(new_fields["api_key"]) if new_fields["api_key"] else None
        node.ConnectionTypeID = CONNECTION_TYPE_BY_VALUE.get(new_fields["connection_type"], node.ConnectionTypeID)
        node.PanelNodeID = new_panel.get("id", node.PanelNodeID)
        node.NodeStatusTypeID = node_status_id(new_panel.get("status"))
        node.StatusMessage = None
        node.NodeProvisionStatusTypeID = ProvisionStatus.INSTALLED

        kept_row: Optional[Node] = None
        if kept_copy_name is not None:
            kept_row = Node(
                PanelID=node.PanelID,
                ServerID=old_server.ServerID if old_server else None,
                PanelNodeID=old_snapshot["panel_node_id"],
                ServerNodeName=slug,
                Name=kept_copy_name,
                Address=old_snapshot["address"],
                Port=old_snapshot["port"],
                ApiPort=old_snapshot["api_port"],
                ConnectionTypeID=old_snapshot["connection_type_id"],
                CoreConfigID=node.CoreConfigID,
                UsageCoefficient=node.UsageCoefficient,
                KeepAlive=node.KeepAlive,
                DataLimit=node.DataLimit,
                ApiKeyEncrypted=old_snapshot["api_key"],
                ServerCa=old_snapshot["server_ca"],
                NodeStatusTypeID=NodeStatus.DISABLED,
                NodeProvisionStatusTypeID=(
                    ProvisionStatus.INSTALLED if old_server else ProvisionStatus.MANUAL
                ),
            )
            db.add(kept_row)
        await db.commit()
        progress.switched = True
        if kept_row is not None:
            await log_event(
                db, node_id=kept_row.NodeID, panel_id=node.PanelID,
                type_id=NodeEventType.NODE_REGISTERED,
                message=f"The old copy of {name}, renamed and disabled when it moved to "
                        f"{new_server.Host}",
                is_success=True,
            )

        # 4. The old server.
        if old_server is not None and old_server.ServerID != new_server.ServerID:
            if opts.uninstall_old:
                await say(f"[manager] Uninstalling {slug} from the old server {old_server.Host}")
                on_progress, flush = _progress_sink(
                    db, node_id, node.PanelID, NodeEventType.TRANSFER_PROGRESS
                )
                res = await uninstall_node(
                    _ssh_target(old_server), name=slug,
                    remove_node_data=opts.remove_old_data, on_progress=on_progress,
                )
                await flush()
                if res.ok:
                    old_server.IsDeleted = True
                    if kept_row is not None:
                        kept_row.ServerID = None
                        kept_row.NodeProvisionStatusTypeID = ProvisionStatus.MANUAL
                    await say(f"[manager] Removed from {old_server.Host}")
                else:
                    progress.notes.append(
                        f"the uninstall on the old server {old_server.Host} failed ({res.error}); "
                        "the old node may still be running there"
                    )
                    await say(f"[manager] Uninstall on {old_server.Host} failed: {res.error}")
            elif kept_row is None:
                # Nothing on the manager points at the old server any more.
                old_server.IsDeleted = True
            await db.commit()

        summary = f"{name} now runs on {new_server.Host} ({opts.address}:{node.Port})"
        if kept_copy_name:
            summary += f"; the old panel node was kept as '{kept_copy_name}' and disabled"
        if progress.notes:
            summary += ". Note: " + "; ".join(progress.notes)
        await log_event(db, node_id=node_id, panel_id=node.PanelID,
                        type_id=NodeEventType.TRANSFER_COMPLETED, message=summary,
                        is_success=not progress.notes)


async def _swap_panel_node(
    db, client: PanelClient, node: Node, panel_node: dict[str, Any],
    new_fields: dict[str, Any], opts: TransferOptions, say,
) -> tuple[dict[str, Any], Optional[str]]:
    """Replace the panel node with a fresh one carrying the same name.

    Panel node names are unique, so the old node is renamed out of the way
    first. If creating the new one then fails, the old one is renamed back (and
    re-enabled), so the panel ends up as it started.

    Returns the new panel node, and the old node's new name when it was kept.
    """
    old_id = node.PanelNodeID
    original = str(panel_node.get("name") or node.Name)
    prefix = await settings_store.get_str(db, settings_store.TRANSFER_RENAME_PREFIX)
    suffix = await settings_store.get_str(db, settings_store.TRANSFER_RENAME_SUFFIX)
    keep = opts.panel_action == "rename"
    base = renamed_name(original, prefix, suffix)

    # Disabled in both modes: in "delete" mode it is about to go anyway, and if
    # that delete is refused it must not keep pulling users to the old server.
    taken = await _panel_node_names(client)
    moved_name = await _rename_on_panel(client, old_id, base, taken, {"status": "disabled"})
    await say(f"[manager] Renamed the old panel node #{old_id} to '{moved_name}' and disabled it")

    try:
        created = await client.request(
            "POST", "/api/node", json=_create_payload(panel_node, node, {**new_fields, "name": original})
        )
    except PanelError:
        try:
            restore: dict[str, Any] = {"name": original}
            if str(panel_node.get("status")) != "disabled":
                restore["status"] = "connecting"
            await client.request("PUT", f"/api/node/{old_id}", json=restore)
            await say(f"[manager] Creating the new node failed; renamed #{old_id} back to '{original}'")
        except PanelError as exc:
            await say(f"[manager] Could not rename #{old_id} back to '{original}': {exc}")
        raise
    await say(f"[manager] Created panel node #{created.get('id')} '{original}' for the new server")

    if keep:
        return created, moved_name

    try:
        await client.request("DELETE", f"/api/node/{old_id}")
        await say(f"[manager] Deleted the old panel node #{old_id}")
    except PanelAPIError as exc:
        if exc.status_code != 404:
            await say(f"[manager] Could not delete the old panel node #{old_id} ({exc}); "
                      f"it is still there as '{moved_name}' - delete it from the panel")
    except PanelError as exc:
        await say(f"[manager] Could not delete the old panel node #{old_id} ({exc}); "
                  f"it is still there as '{moved_name}' - delete it from the panel")
    return created, None
