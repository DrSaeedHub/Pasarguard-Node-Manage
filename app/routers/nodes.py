"""Node endpoints: list (with live status), manual add, install wizard, delete."""
from __future__ import annotations

import logging
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from ..db import get_db
from ..deps import get_owned_panel
from ..lookups import (
    CONNECTION_TYPE_BY_VALUE,
    RETRYABLE_PROVISION_STATUSES,
    NodeEventType,
    ProvisionStatus,
    SshAuthType,
)
from ..models import (
    ConnectionType,
    Node,
    NodeEvent,
    NodeEventType as NodeEventTypeModel,
    NodeProvisionStatusType,
    NodeStatusType,
    Panel,
    Server,
)
from ..pasarguard_client import PanelClient, PanelError
from ..schemas import (
    NodeDeleteRequest,
    NodeEventResponse,
    NodeInstallRequest,
    NodeManualCreate,
    NodeResponse,
    NodeRetryRequest,
    NodeRetryResponse,
    NodeServerRequest,
    NodeTransferRequest,
    PreflightResponse,
    SyncAddCandidate,
    SyncApplyRequest,
    SyncApplyResult,
    SyncPlanResponse,
    SyncRemoveCandidate,
)
from ..security import decrypt_secret, encrypt_secret
from ..services import jobs
from ..services.node_service import (
    log_event,
    node_status_id,
    plan_retry,
    register_node_on_panel,
    run_install_job,
    run_uninstall_job,
    slugify_node_name,
)
from ..services import sync_service
from ..services.transfer_service import TransferOptions, run_transfer_job
from ..services.ssh_service import SshTarget, preflight

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/panels/{panel_id}/nodes", tags=["nodes"])


async def _label_maps(db: AsyncSession) -> dict[str, dict[int, str]]:
    conn = {r.ConnectionTypeID: r.ConnectionTypeTitle
            for r in (await db.execute(select(ConnectionType))).scalars()}
    nstat = {r.NodeStatusTypeID: r.NodeStatusTypeTitle
             for r in (await db.execute(select(NodeStatusType))).scalars()}
    prov = {r.NodeProvisionStatusTypeID: r.NodeProvisionStatusTypeTitle
            for r in (await db.execute(select(NodeProvisionStatusType))).scalars()}
    return {"conn": conn, "nstat": nstat, "prov": prov}


def _can_retry(node: Node) -> bool:
    """Whether the UI should offer a retry for this node right now."""
    if jobs.is_running(node.NodeID):
        return False
    if node.NodeProvisionStatusTypeID in (
        ProvisionStatus.INSTALL_FAILED,
        ProvisionStatus.INSTALL_CANCELLED,
        ProvisionStatus.PENDING,
    ):
        return True
    # Installed on the server but never registered on the panel.
    return node.NodeProvisionStatusTypeID == ProvisionStatus.INSTALLED and node.PanelNodeID is None


def _to_response(node: Node, server: Server | None, labels: dict, live: dict | None) -> NodeResponse:
    live = live or {}
    job_kind = jobs.running_kind(node.NodeID)
    return NodeResponse(
        id=node.NodeID,
        panel_id=node.PanelID,
        panel_node_id=node.PanelNodeID,
        name=node.Name,
        server_node_name=node.ServerNodeName,
        address=node.Address,
        port=node.Port,
        api_port=node.ApiPort,
        connection_type=labels["conn"].get(node.ConnectionTypeID, "grpc"),
        core_config_id=node.CoreConfigID,
        usage_coefficient=float(node.UsageCoefficient or 1),
        keep_alive=node.KeepAlive,
        data_limit=node.DataLimit,
        status=live.get("status") or labels["nstat"].get(node.NodeStatusTypeID, "unknown"),
        provision_status=labels["prov"].get(node.NodeProvisionStatusTypeID, "Manual"),
        status_message=live.get("message") or node.StatusMessage,
        job_running=job_kind is not None,
        job_kind=job_kind,
        can_retry=_can_retry(node),
        has_server=node.ServerID is not None,
        server_host=server.Host if server else None,
        api_key=decrypt_secret(node.ApiKeyEncrypted),
        server_ca=node.ServerCa,
        xray_version=live.get("xray_version"),
        node_version=live.get("node_version"),
        uplink=live.get("uplink"),
        downlink=live.get("downlink"),
        created_at=node.CreatedDate,
    )


async def _fetch_live_nodes(panel: Panel, db: AsyncSession) -> dict[int, dict[str, Any]]:
    """Return the panel's live node data keyed by panel node id (best effort)."""
    client = PanelClient(panel, db)
    try:
        data = await client.request("GET", "/api/nodes", params={"limit": 200})
    except PanelError as exc:
        logger.info("Could not fetch live node status for panel %s: %s", panel.PanelID, exc)
        return {}
    nodes = data.get("nodes", []) if isinstance(data, dict) else (data or [])
    return {n["id"]: n for n in nodes if n.get("id") is not None}


async def _get_node(
    db: AsyncSession, panel_id: int, node_id: int, *, include_deleted: bool = False
) -> Node:
    node = await db.get(Node, node_id)
    if node is None or node.PanelID != panel_id or (node.IsDeleted and not include_deleted):
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Node not found")
    return node


@router.get("", response_model=list[NodeResponse])
async def list_nodes(
    panel: Panel = Depends(get_owned_panel), db: AsyncSession = Depends(get_db)
) -> list[NodeResponse]:
    nodes = (
        await db.execute(
            select(Node).where(Node.PanelID == panel.PanelID, Node.IsDeleted == False)  # noqa: E712
            .order_by(Node.CreatedDate.desc())
        )
    ).scalars().all()
    labels = await _label_maps(db)
    live = await _fetch_live_nodes(panel, db)

    # Persist any status drift we learned from the panel.
    out: list[NodeResponse] = []
    for node in nodes:
        server = await db.get(Server, node.ServerID) if node.ServerID else None
        node_live = live.get(node.PanelNodeID) if node.PanelNodeID else None
        if node_live:
            node.NodeStatusTypeID = node_status_id(node_live.get("status"))
            node.StatusMessage = node_live.get("message")
        out.append(_to_response(node, server, labels, node_live))
    await db.commit()
    return out


@router.post("", response_model=NodeResponse, status_code=status.HTTP_201_CREATED)
async def add_node_manual(
    body: NodeManualCreate,
    panel: Panel = Depends(get_owned_panel),
    db: AsyncSession = Depends(get_db),
) -> NodeResponse:
    """Register an already-installed node on the panel (the 'Add Node' form)."""
    node = Node(
        PanelID=panel.PanelID,
        Name=body.name,
        Address=body.address,
        Port=body.port,
        ApiPort=body.api_port,
        ConnectionTypeID=CONNECTION_TYPE_BY_VALUE.get(body.connection_type, 10),
        CoreConfigID=body.core_config_id,
        UsageCoefficient=body.usage_coefficient,
        KeepAlive=body.keep_alive,
        DataLimit=body.data_limit,
        ApiKeyEncrypted=encrypt_secret(body.api_key),
        ServerCa=body.server_ca,
        NodeProvisionStatusTypeID=ProvisionStatus.MANUAL,
    )
    db.add(node)
    await db.flush()

    client = PanelClient(panel, db)
    try:
        created = await register_node_on_panel(client, node)
    except PanelError as exc:
        # Don't leave a phantom node behind; the panel call is what matters here.
        await db.rollback()
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, f"Failed to register node: {exc}")

    await log_event(db, node_id=node.NodeID, panel_id=panel.PanelID,
                    type_id=NodeEventType.NODE_REGISTERED,
                    message=f"Registered on panel as node #{created.get('id')}",
                    is_success=True, commit=False)
    await db.commit()
    await db.refresh(node)
    labels = await _label_maps(db)
    return _to_response(node, None, labels, created)


@router.post("/install", response_model=NodeResponse, status_code=status.HTTP_202_ACCEPTED)
async def install_node_wizard(
    body: NodeInstallRequest,
    panel: Panel = Depends(get_owned_panel),
    db: AsyncSession = Depends(get_db),
) -> NodeResponse:
    """Wizard: store SSH info, create the node row, kick off the install job."""
    address = (body.address or body.ssh.host).strip()
    server_name = slugify_node_name(body.server_name or body.name)
    auth_type_id = SshAuthType.PASSWORD if body.ssh.auth_type == "password" else SshAuthType.PRIVATE_KEY
    server = Server(
        Host=body.ssh.host,
        SshPort=body.ssh.ssh_port,
        SshUsername=body.ssh.ssh_username,
        SshAuthTypeID=auth_type_id,
        SshPasswordEncrypted=encrypt_secret(body.ssh.password),
        SshPrivateKeyEncrypted=encrypt_secret(body.ssh.private_key),
        SshKeyPassphraseEncrypted=encrypt_secret(body.ssh.key_passphrase),
    )
    db.add(server)
    await db.flush()

    node = Node(
        PanelID=panel.PanelID,
        ServerID=server.ServerID,
        Name=body.name,
        ServerNodeName=server_name,
        Address=address,
        Port=body.service_port,
        ApiPort=body.api_port,
        ConnectionTypeID=CONNECTION_TYPE_BY_VALUE.get(body.connection_type, 10),
        CoreConfigID=body.core_config_id,
        UsageCoefficient=body.usage_coefficient,
        KeepAlive=body.keep_alive,
        DataLimit=body.data_limit,
        ApiKeyEncrypted=encrypt_secret(body.api_key) if body.api_key else None,
        NodeProvisionStatusTypeID=ProvisionStatus.PENDING,
    )
    db.add(node)
    await db.commit()
    await db.refresh(node)

    _start_install(node.NodeID, smart_ports=body.smart_port_selection,
                   force_reinstall=body.force_reinstall)

    labels = await _label_maps(db)
    return _to_response(node, server, labels, None)


def _start_install(
    node_id: int, *, smart_ports: bool, force_reinstall: bool, register_only: bool = False
) -> None:
    """Schedule the install job, refusing to double-run the same node."""
    started = jobs.start(
        node_id,
        "install",
        lambda: run_install_job(node_id, smart_ports, force_reinstall, register_only),
    )
    if not started:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "A job is already running for this node. Wait for it to finish or cancel it first.",
        )


def _start_uninstall(node_id: int, remove_node_data: bool) -> None:
    started = jobs.start(
        node_id, "uninstall", lambda: run_uninstall_job(node_id, remove_node_data)
    )
    if not started:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "A job is already running for this node. Wait for it to finish or cancel it first.",
        )


# --- sync with the panel ---------------------------------------------------
#
# Declared before GET /{node_id}: a literal path has to be registered ahead of
# the parameterised one, or a request for /sync is captured as a node id.


@router.get("/sync", response_model=SyncPlanResponse)
async def sync_preview(
    panel: Panel = Depends(get_owned_panel), db: AsyncSession = Depends(get_db)
) -> SyncPlanResponse:
    """Compare the manager's nodes with the panel's, without changing anything.

    This is the half the operator reads before deciding: what the panel has that
    the manager does not (offered to add here) and what the manager still has
    that the panel has dropped (offered to remove here).
    """
    try:
        plan = await sync_service.build_plan(panel, db)
    except PanelError as exc:
        # Sync must be sure of the panel's list before proposing deletions, so a
        # failure to reach it is reported rather than treated as "the panel has
        # no nodes", which would offer to remove every node the manager has.
        raise HTTPException(
            status.HTTP_502_BAD_GATEWAY,
            f"Could not read the panel's nodes, so nothing was compared: {exc}",
        ) from exc

    await db.commit()  # the client may have refreshed the panel's token
    return SyncPlanResponse(
        to_add=[SyncAddCandidate(**vars(c)) for c in plan.to_add],
        to_remove=[SyncRemoveCandidate(**vars(c)) for c in plan.to_remove],
        in_sync=plan.in_sync,
    )


@router.post("/sync", response_model=SyncApplyResult)
async def sync_apply(
    body: SyncApplyRequest,
    panel: Panel = Depends(get_owned_panel),
    db: AsyncSession = Depends(get_db),
) -> SyncApplyResult:
    """Apply exactly the additions and removals the operator confirmed.

    Adding creates a plain record from the panel's data; the manager holds no
    SSH or key material for a node it did not install, so a synced-in node
    arrives as a manual one. Removing forgets the manager's stale record only --
    the node is already gone on the panel, and its server is left running.
    """
    try:
        result = await sync_service.apply_plan(
            panel,
            db,
            add_panel_node_ids=body.add_panel_node_ids,
            remove_node_ids=body.remove_node_ids,
        )
    except PanelError as exc:
        raise HTTPException(
            status.HTTP_502_BAD_GATEWAY,
            f"Could not read the panel's nodes, so nothing was changed: {exc}",
        ) from exc
    return SyncApplyResult(added=result.added, removed=result.removed, skipped=result.skipped)


@router.get("/{node_id}", response_model=NodeResponse)
async def get_node(
    node_id: int, panel: Panel = Depends(get_owned_panel), db: AsyncSession = Depends(get_db)
) -> NodeResponse:
    node = await _get_node(db, panel.PanelID, node_id)
    server = await db.get(Server, node.ServerID) if node.ServerID else None
    labels = await _label_maps(db)
    live = await _fetch_live_nodes(panel, db)
    node_live = live.get(node.PanelNodeID) if node.PanelNodeID else None
    await db.commit()
    return _to_response(node, server, labels, node_live)


@router.post("/{node_id}/retry", response_model=NodeRetryResponse, status_code=status.HTTP_202_ACCEPTED)
async def retry_node_install(
    node_id: int,
    body: NodeRetryRequest,
    panel: Panel = Depends(get_owned_panel),
    db: AsyncSession = Depends(get_db),
) -> NodeRetryResponse:
    """Run a failed install again.

    In ``auto`` mode this only redoes what is actually missing: a node whose
    server side finished but whose panel registration failed just gets
    re-registered, which is both faster and avoids tripping over the install
    that is already on the server.
    """
    node = await _get_node(db, panel.PanelID, node_id)

    if jobs.is_running(node_id):
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "This node is already being worked on. Cancel the running job first.",
        )
    if node.NodeProvisionStatusTypeID not in RETRYABLE_PROVISION_STATUSES:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "This node is not in a state that can be retried.",
        )
    if node.ServerID is None and body.mode != "register":
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "No SSH credentials saved for this node, so it cannot be installed again. "
            "Delete it and use the install wizard.",
        )

    mode = plan_retry(node) if body.mode == "auto" else body.mode
    if mode == "register" and not node.ServerCa:
        mode = "install"  # nothing to register with; do the real thing

    node.NodeProvisionStatusTypeID = ProvisionStatus.PENDING
    node.StatusMessage = None
    await log_event(
        db, node_id=node_id, panel_id=panel.PanelID, type_id=NodeEventType.INSTALL_RETRY,
        message=(
            f"Retry requested ({mode}"
            + (", reinstall over the existing node" if mode == "install" and body.force_reinstall else "")
            + ")"
        ),
        commit=False,
    )
    await db.commit()
    await db.refresh(node)

    _start_install(
        node_id,
        smart_ports=body.smart_port_selection,
        force_reinstall=body.force_reinstall,
        register_only=(mode == "register"),
    )

    server = await db.get(Server, node.ServerID) if node.ServerID else None
    labels = await _label_maps(db)
    return NodeRetryResponse(
        started=True, mode=mode, node=_to_response(node, server, labels, None)
    )


@router.post("/{node_id}/cancel", response_model=NodeResponse)
async def cancel_node_job(
    node_id: int,
    panel: Panel = Depends(get_owned_panel),
    db: AsyncSession = Depends(get_db),
) -> NodeResponse:
    """Stop the install/uninstall currently running for this node.

    The SSH session is dropped; whatever the installer already wrote on the
    server stays there, so a later retry may need "reinstall over the existing
    node".
    """
    node = await _get_node(db, panel.PanelID, node_id, include_deleted=True)
    if not await jobs.cancel(node_id):
        raise HTTPException(status.HTTP_409_CONFLICT, "No job is running for this node.")
    await db.refresh(node)
    server = await db.get(Server, node.ServerID) if node.ServerID else None
    labels = await _label_maps(db)
    return _to_response(node, server, labels, None)


@router.get("/{node_id}/events", response_model=list[NodeEventResponse])
async def node_events(
    node_id: int,
    after_id: int = Query(0, ge=0, description="Only return events newer than this id"),
    panel: Panel = Depends(get_owned_panel),
    db: AsyncSession = Depends(get_db),
) -> list[NodeEventResponse]:
    """The node's activity log, oldest first.

    Pass ``after_id`` to fetch only what is new — the wizard polls every second
    or so and a long install produces hundreds of lines.
    """
    # Allow reading events for a just-uninstalled (soft-deleted) node so the
    # wizard can observe the final UninstallCompleted event.
    await _get_node(db, panel.PanelID, node_id, include_deleted=True)
    type_titles = {r.NodeEventTypeID: r.NodeEventTypeTitle
                   for r in (await db.execute(select(NodeEventTypeModel))).scalars()}
    stmt = select(NodeEvent).where(NodeEvent.NodeID == node_id)
    if after_id:
        stmt = stmt.where(NodeEvent.NodeEventID > after_id)
    events = (
        await db.execute(stmt.order_by(NodeEvent.NodeEventID.asc()))
    ).scalars().all()
    return [
        NodeEventResponse(
            id=e.NodeEventID,
            type=type_titles.get(e.NodeEventTypeID, "Event"),
            message=e.Message,
            is_success=e.IsSuccess,
            created_at=e.CreatedDate,
        )
        for e in events
    ]


@router.post("/{node_id}/server", response_model=NodeResponse)
async def attach_server(
    node_id: int,
    body: NodeServerRequest,
    panel: Panel = Depends(get_owned_panel),
    db: AsyncSession = Depends(get_db),
) -> NodeResponse:
    """Give a node the SSH details of the server it runs on.

    A manually-added or synced-in node has no server attached, so the manager
    cannot uninstall it or reinstall it. This attaches (or replaces) those
    credentials. It reuses the node's existing ``Server`` row when it already
    has one, so re-attaching does not orphan the old credentials.
    """
    node = await _get_node(db, panel.PanelID, node_id)

    auth_type_id = SshAuthType.PASSWORD if body.auth_type == "password" else SshAuthType.PRIVATE_KEY
    if body.auth_type == "password" and not body.password:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "A password is required for password auth.")
    if body.auth_type == "key" and not body.private_key:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "A private key is required for key auth.")

    server = await db.get(Server, node.ServerID) if node.ServerID else None
    if server is None:
        server = Server()
        db.add(server)

    server.Host = body.host
    server.SshPort = body.ssh_port
    server.SshUsername = body.ssh_username
    server.SshAuthTypeID = auth_type_id
    server.SshPasswordEncrypted = encrypt_secret(body.password) if body.auth_type == "password" else None
    server.SshPrivateKeyEncrypted = encrypt_secret(body.private_key) if body.auth_type == "key" else None
    server.SshKeyPassphraseEncrypted = encrypt_secret(body.key_passphrase) if body.key_passphrase else None
    await db.flush()

    node.ServerID = server.ServerID
    # An uninstall needs the install slug to find the node on the server. A
    # synced-in node has none; take what the operator gave, or derive it.
    if body.server_name:
        node.ServerNodeName = slugify_node_name(body.server_name)
    elif not node.ServerNodeName:
        node.ServerNodeName = slugify_node_name(node.Name)
    await db.commit()
    await db.refresh(node)

    labels = await _label_maps(db)
    return _to_response(node, server, labels, None)


@router.post("/{node_id}/transfer", response_model=NodeResponse, status_code=status.HTTP_202_ACCEPTED)
async def transfer_node(
    node_id: int,
    body: NodeTransferRequest,
    panel: Panel = Depends(get_owned_panel),
    db: AsyncSession = Depends(get_db),
) -> NodeResponse:
    """Move a node to another server, keeping it the same node.

    Installs it on the new server under the same install name, ports and
    protocol, switches the panel over (edit in place, delete-and-recreate, or
    keep the old one renamed and disabled), then optionally uninstalls it from
    the old server. Runs in the background; follow it through ``/events``.
    """
    node = await _get_node(db, panel.PanelID, node_id)

    if jobs.is_running(node_id):
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "A job is already running for this node. Wait for it to finish or cancel it first.",
        )
    if node.NodeProvisionStatusTypeID in (ProvisionStatus.UNINSTALLING, ProvisionStatus.UNINSTALLED):
        raise HTTPException(status.HTTP_409_CONFLICT, "This node is being removed and cannot be moved.")
    if body.ssh.auth_type == "password" and not body.ssh.password:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "A password is required for password auth.")
    if body.ssh.auth_type == "key" and not body.ssh.private_key:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, "A private key is required for key auth.")

    old_server = await db.get(Server, node.ServerID) if node.ServerID else None
    if body.uninstall_old and old_server is None:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "No SSH access is saved for the old server, so it cannot be uninstalled there. "
            "Add SSH access first, or move it without uninstalling.",
        )
    new_host = body.ssh.host.strip()
    same_host = {h.strip().lower() for h in (old_server.Host if old_server else "", node.Address) if h}
    if new_host.lower() in same_host:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            f"{new_host} is the server this node already runs on. Choose a different server.",
        )

    auth_type_id = SshAuthType.PASSWORD if body.ssh.auth_type == "password" else SshAuthType.PRIVATE_KEY
    new_server = Server(
        Host=new_host,
        SshPort=body.ssh.ssh_port,
        SshUsername=body.ssh.ssh_username.strip() or "root",
        SshAuthTypeID=auth_type_id,
        SshPasswordEncrypted=encrypt_secret(body.ssh.password) if body.ssh.auth_type == "password" else None,
        SshPrivateKeyEncrypted=encrypt_secret(body.ssh.private_key) if body.ssh.auth_type == "key" else None,
        SshKeyPassphraseEncrypted=encrypt_secret(body.ssh.key_passphrase) if body.ssh.key_passphrase else None,
    )
    db.add(new_server)
    await db.flush()

    previous_status = node.NodeProvisionStatusTypeID
    if previous_status == ProvisionStatus.TRANSFERRING:
        previous_status = ProvisionStatus.INSTALL_FAILED if node.ServerID else ProvisionStatus.MANUAL
    opts = TransferOptions(
        new_server_id=new_server.ServerID,
        address=(body.address or new_host).strip(),
        panel_action=body.panel_action,
        uninstall_old=body.uninstall_old,
        remove_old_data=body.remove_old_data,
        keep_api_key=body.keep_api_key,
        smart_ports=body.smart_port_selection,
        force_reinstall=body.force_reinstall,
        previous_status=previous_status,
    )
    node.NodeProvisionStatusTypeID = ProvisionStatus.TRANSFERRING
    await db.commit()

    if not jobs.start(node_id, "transfer", lambda: run_transfer_job(node_id, opts)):
        node.NodeProvisionStatusTypeID = previous_status
        new_server.IsDeleted = True
        await db.commit()
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "A job is already running for this node. Wait for it to finish or cancel it first.",
        )

    await db.refresh(node)
    labels = await _label_maps(db)
    return _to_response(node, old_server, labels, None)


@router.post("/test-ssh", response_model=PreflightResponse)
async def test_ssh(
    body: NodeInstallRequest,
    panel: Panel = Depends(get_owned_panel),
) -> PreflightResponse:
    """Check the server before running the full install.

    Beyond verifying the SSH credentials this reports the things that most often
    make an install fail — no root/sudo, an install name already taken, the
    chosen ports already listening — so the user can fix them up front instead
    of reading it out of a failed install log.
    """
    target = SshTarget(
        host=body.ssh.host, port=body.ssh.ssh_port, username=body.ssh.ssh_username,
        password=body.ssh.password, private_key=body.ssh.private_key,
        key_passphrase=body.ssh.key_passphrase,
    )
    result = await preflight(
        target,
        name=slugify_node_name(body.server_name or body.name),
        service_port=body.service_port,
        api_port=body.api_port,
    )
    return PreflightResponse(**vars(result))


@router.delete("/{node_id}")
async def delete_node(
    node_id: int,
    body: NodeDeleteRequest,
    panel: Panel = Depends(get_owned_panel),
    db: AsyncSession = Depends(get_db),
) -> dict[str, Any]:
    """Delete a node: from the panel, optionally uninstall on the server, and
    remove it from the manager.

    With ``force`` the manager gives up on doing it cleanly and just forgets the
    node: a panel error is recorded instead of raised and any running job is
    cancelled first. That is the escape hatch after a uninstall that keeps
    failing.
    """
    node = await _get_node(db, panel.PanelID, node_id)
    result: dict[str, Any] = {
        "removed_from_panel": False,
        "uninstall_started": False,
        "deleted": False,
        "panel_error": None,
    }

    if jobs.is_running(node_id):
        if not body.force:
            raise HTTPException(
                status.HTTP_409_CONFLICT,
                "A job is running for this node. Cancel it first, or use 'remove anyway'.",
            )
        await jobs.cancel(node_id)
        await db.refresh(node)

    # 1. Remove from the PasarGuard panel.
    if body.remove_from_panel and node.PanelNodeID is not None:
        client = PanelClient(panel, db)
        try:
            await client.request("DELETE", f"/api/node/{node.PanelNodeID}")
            result["removed_from_panel"] = True
        except PanelError as exc:
            # Tolerate already-gone nodes (404); fail loudly on anything else
            # unless the caller explicitly asked to remove it regardless.
            if getattr(exc, "status_code", None) == 404:
                result["removed_from_panel"] = True
            elif body.force:
                result["panel_error"] = str(exc)
                logger.warning("Force-deleting node %s despite panel error: %s", node_id, exc)
            else:
                await db.commit()
                raise HTTPException(status.HTTP_502_BAD_GATEWAY, f"Failed to delete on panel: {exc}")
        await log_event(
            db, node_id=node.NodeID, panel_id=panel.PanelID,
            type_id=NodeEventType.NODE_DELETED,
            message=("Deleted from panel" if result["removed_from_panel"]
                     else f"Could not delete on panel: {result['panel_error']}"),
            is_success=result["removed_from_panel"], commit=False,
        )

    # 2. Optionally uninstall on the server (background; node stays until done).
    if body.uninstall_from_server and node.ServerID is not None:
        previous_status = node.NodeProvisionStatusTypeID
        node.NodeProvisionStatusTypeID = ProvisionStatus.UNINSTALLING
        await db.commit()
        try:
            _start_uninstall(node.NodeID, body.remove_node_data)
        except HTTPException:
            # Never leave the node marked "Uninstalling" with nothing running.
            node.NodeProvisionStatusTypeID = previous_status
            await db.commit()
            raise
        result["uninstall_started"] = True
        return result

    # 3. No server uninstall -> soft-delete now.
    node.IsDeleted = True
    if node.ServerID:
        server = await db.get(Server, node.ServerID)
        if server:
            server.IsDeleted = True
    if body.force:
        await log_event(db, node_id=node.NodeID, panel_id=panel.PanelID,
                        type_id=NodeEventType.NODE_FORCE_REMOVED,
                        message="Removed from the manager without a clean uninstall",
                        is_success=True, commit=False)
    result["deleted"] = True
    await db.commit()
    return result
