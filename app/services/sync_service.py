"""Reconciling the manager's node list with what the panel actually has.

The manager holds its own record of every node -- one ``Node`` row per node,
carrying the id the panel gave it (``PanelNodeID``) and, for nodes the manager
installed, the SSH credentials of the server it lives on. Over time that record
can drift from the panel: someone deletes a node from the panel directly, or
adds one the manager never saw.

Sync closes that gap, and it is deliberately a two-step, confirmed operation --
a plan the operator reads, then an apply that touches only what they ticked.
The rule is a mirror of the panel:

* a node **on the panel but not on the manager** is offered to be **added** here
  (a plain record; the manager has no SSH or key material for it, so it comes in
  as a manual node the operator can attach SSH to later);
* a node **on the manager but no longer on the panel** is offered to be
  **removed** here.

"Removed" means the manager forgets its stale record. It never calls the panel
(the node is already gone there) and never touches the server -- tearing a node
down is a different, destructive action with its own confirmation.
"""
from __future__ import annotations

import logging
from dataclasses import dataclass, field
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..lookups import CONNECTION_TYPE_BY_VALUE, ProvisionStatus
from ..models import Node, Panel
from ..pasarguard_client import PanelClient, PanelError
from . import jobs
from .node_service import node_status_id

logger = logging.getLogger(__name__)


@dataclass
class AddCandidate:
    """A node the panel has that the manager does not."""

    panel_node_id: int
    name: str
    address: str
    port: int
    api_port: int
    connection_type: str
    status: str


@dataclass
class RemoveCandidate:
    """A node the manager has that the panel no longer does."""

    node_id: int
    panel_node_id: int | None
    name: str
    address: str
    has_server: bool


@dataclass
class SyncPlan:
    to_add: list[AddCandidate] = field(default_factory=list)
    to_remove: list[RemoveCandidate] = field(default_factory=list)
    in_sync: int = 0


async def _panel_nodes(panel: Panel, db: AsyncSession) -> dict[int, dict[str, Any]]:
    """The panel's current nodes, keyed by id. Raises PanelError on failure.

    Unlike the dashboard's best-effort status fetch, sync must *know* it has the
    real list before it proposes deleting anything -- a fetch that quietly
    returned nothing would offer to remove every node the manager has.
    """
    client = PanelClient(panel, db)
    data = await client.request("GET", "/api/nodes", params={"limit": 500})
    nodes = data.get("nodes", []) if isinstance(data, dict) else (data or [])
    return {n["id"]: n for n in nodes if n.get("id") is not None}


async def _manager_nodes(panel: Panel, db: AsyncSession) -> list[Node]:
    stmt = select(Node).where(
        Node.PanelID == panel.PanelID, Node.IsDeleted == False  # noqa: E712
    )
    return list((await db.execute(stmt)).scalars().all())


async def build_plan(panel: Panel, db: AsyncSession) -> SyncPlan:
    """Compare the panel and the manager and report the differences."""
    panel_nodes = await _panel_nodes(panel, db)
    manager_nodes = await _manager_nodes(panel, db)

    known_ids = {n.PanelNodeID for n in manager_nodes if n.PanelNodeID is not None}
    plan = SyncPlan()

    # On the panel, not on the manager -> offer to add.
    for panel_id, live in panel_nodes.items():
        if panel_id in known_ids:
            continue
        plan.to_add.append(
            AddCandidate(
                panel_node_id=panel_id,
                name=str(live.get("name") or f"node-{panel_id}"),
                address=str(live.get("address") or ""),
                port=int(live.get("port") or 62050),
                api_port=int(live.get("api_port") or 62051),
                connection_type=str(live.get("connection_type") or "grpc"),
                status=str(live.get("status") or "unknown"),
            )
        )

    # On the manager, not on the panel -> offer to remove. Only nodes that were
    # actually registered (have a PanelNodeID) can be *missing* from the panel;
    # a node with no PanelNodeID is local and pending, not orphaned. A node with
    # a job in flight is left alone -- its record is about to change on its own.
    for node in manager_nodes:
        if node.PanelNodeID is None:
            continue
        if node.PanelNodeID in panel_nodes:
            plan.in_sync += 1
            continue
        if jobs.running_kind(node.NodeID) is not None:
            continue
        plan.to_remove.append(
            RemoveCandidate(
                node_id=node.NodeID,
                panel_node_id=node.PanelNodeID,
                name=node.Name,
                address=node.Address,
                has_server=node.ServerID is not None,
            )
        )

    return plan


@dataclass
class SyncResult:
    added: int = 0
    removed: int = 0
    skipped: int = 0


async def apply_plan(
    panel: Panel,
    db: AsyncSession,
    *,
    add_panel_node_ids: list[int],
    remove_node_ids: list[int],
) -> SyncResult:
    """Add and remove exactly what the operator confirmed.

    The plan is rebuilt here rather than trusted from the request: the panel may
    have changed since the preview, and an id that is no longer a valid add (or
    a node that reappeared on the panel and is no longer a valid remove) is
    skipped rather than acted on blindly.
    """
    plan = await build_plan(panel, db)
    addable = {c.panel_node_id: c for c in plan.to_add}
    removable = {c.node_id for c in plan.to_remove}

    result = SyncResult()

    for panel_node_id in add_panel_node_ids:
        candidate = addable.get(panel_node_id)
        if candidate is None:
            result.skipped += 1
            continue
        db.add(
            Node(
                PanelID=panel.PanelID,
                PanelNodeID=candidate.panel_node_id,
                Name=candidate.name,
                Address=candidate.address,
                Port=candidate.port,
                ApiPort=candidate.api_port,
                ConnectionTypeID=CONNECTION_TYPE_BY_VALUE.get(candidate.connection_type, 10),
                NodeStatusTypeID=node_status_id(candidate.status),
                # Synced in from the panel: the manager installed nothing and
                # holds no key material or server for it. It is a manual node
                # until an operator attaches SSH.
                NodeProvisionStatusTypeID=ProvisionStatus.MANUAL,
            )
        )
        result.added += 1

    for node_id in remove_node_ids:
        if node_id not in removable:
            result.skipped += 1
            continue
        node = await db.get(Node, node_id)
        if node is None or node.IsDeleted:
            result.skipped += 1
            continue
        # Forget the stale record only. The node is already gone on the panel,
        # and its server -- if any -- is left running.
        node.IsDeleted = True
        result.removed += 1

    await db.commit()
    logger.info(
        "Synced panel %s: +%d -%d (%d skipped)",
        panel.PanelID, result.added, result.removed, result.skipped,
    )
    return result
