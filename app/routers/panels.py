"""Panel CRUD plus helpers used by the node forms (cores, connection test)."""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..db import get_db
from ..deps import get_current_user, get_owned_panel
from ..lookups import PanelStatus
from ..models import AppUser, Node, Panel, PanelStatusType
from ..pasarguard_client import PanelAuthError, PanelClient, PanelError
from ..schemas import CoreOption, PanelCreate, PanelResponse, PanelUpdate
from ..security import encrypt_secret

router = APIRouter(prefix="/api/panels", tags=["panels"])


async def _status_titles(db: AsyncSession) -> dict[int, str]:
    rows = (await db.execute(select(PanelStatusType))).scalars().all()
    return {r.PanelStatusTypeID: r.PanelStatusTypeTitle for r in rows}


async def _to_response(db: AsyncSession, panel: Panel, titles: dict[int, str]) -> PanelResponse:
    count = (
        await db.execute(
            select(func.count(Node.NodeID)).where(
                Node.PanelID == panel.PanelID, Node.IsDeleted == False  # noqa: E712
            )
        )
    ).scalar_one()
    return PanelResponse(
        id=panel.PanelID,
        name=panel.Name,
        base_url=panel.BaseUrl,
        admin_username=panel.AdminUsername,
        verify_ssl=panel.VerifySsl,
        status=titles.get(panel.PanelStatusTypeID, "Unknown"),
        status_message=panel.StatusMessage,
        last_checked=panel.LastCheckedDate,
        node_count=count,
        created_at=panel.CreatedDate,
    )


@router.get("", response_model=list[PanelResponse])
async def list_panels(
    user: AppUser = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> list[PanelResponse]:
    panels = (
        await db.execute(
            select(Panel).where(Panel.UserID == user.UserID, Panel.IsDeleted == False)  # noqa: E712
            .order_by(Panel.CreatedDate.desc())
        )
    ).scalars().all()
    titles = await _status_titles(db)
    return [await _to_response(db, p, titles) for p in panels]


@router.post("", response_model=PanelResponse, status_code=status.HTTP_201_CREATED)
async def create_panel(
    body: PanelCreate, user: AppUser = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> PanelResponse:
    panel = Panel(
        UserID=user.UserID,
        Name=body.name,
        BaseUrl=body.base_url,
        AdminUsername=body.admin_username,
        AdminPasswordEncrypted=encrypt_secret(body.admin_password),
        VerifySsl=body.verify_ssl,
        PanelStatusTypeID=PanelStatus.UNKNOWN,
    )
    db.add(panel)
    await db.flush()

    # Try to authenticate immediately so we surface bad credentials early and
    # cache a token. A failure is reflected in the panel status, not fatal.
    client = PanelClient(panel, db)
    try:
        await client.authenticate()
    except PanelError:
        pass
    await db.commit()
    await db.refresh(panel)
    titles = await _status_titles(db)
    return await _to_response(db, panel, titles)


@router.get("/{panel_id}", response_model=PanelResponse)
async def get_panel(
    panel: Panel = Depends(get_owned_panel), db: AsyncSession = Depends(get_db)
) -> PanelResponse:
    titles = await _status_titles(db)
    return await _to_response(db, panel, titles)


@router.put("/{panel_id}", response_model=PanelResponse)
async def update_panel(
    body: PanelUpdate,
    panel: Panel = Depends(get_owned_panel),
    db: AsyncSession = Depends(get_db),
) -> PanelResponse:
    if body.name is not None:
        panel.Name = body.name
    if body.base_url is not None:
        panel.BaseUrl = body.base_url
    if body.admin_username is not None:
        panel.AdminUsername = body.admin_username
    if body.verify_ssl is not None:
        panel.VerifySsl = body.verify_ssl
    if body.admin_password:
        panel.AdminPasswordEncrypted = encrypt_secret(body.admin_password)
        panel.TokenEncrypted = None  # force re-auth with new creds
    await db.flush()

    client = PanelClient(panel, db)
    try:
        await client.authenticate()
    except PanelError:
        pass
    await db.commit()
    await db.refresh(panel)
    titles = await _status_titles(db)
    return await _to_response(db, panel, titles)


@router.delete("/{panel_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_panel(
    panel: Panel = Depends(get_owned_panel), db: AsyncSession = Depends(get_db)
):
    # Soft-delete the panel and its node rows (does not touch the remote panel).
    panel.IsDeleted = True
    for node in (
        await db.execute(select(Node).where(Node.PanelID == panel.PanelID))
    ).scalars().all():
        node.IsDeleted = True
    await db.commit()


@router.post("/{panel_id}/test", response_model=PanelResponse)
async def test_panel(
    panel: Panel = Depends(get_owned_panel), db: AsyncSession = Depends(get_db)
) -> PanelResponse:
    client = PanelClient(panel, db)
    try:
        await client.authenticate()
    except PanelAuthError as exc:
        await db.commit()
        raise HTTPException(status.HTTP_400_BAD_REQUEST, str(exc))
    except PanelError as exc:
        await db.commit()
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(exc))
    await db.commit()
    await db.refresh(panel)
    titles = await _status_titles(db)
    return await _to_response(db, panel, titles)


@router.get("/{panel_id}/cores", response_model=list[CoreOption])
async def list_cores(
    panel: Panel = Depends(get_owned_panel), db: AsyncSession = Depends(get_db)
) -> list[CoreOption]:
    """List the panel's core configs (for the core_config_id selector)."""
    client = PanelClient(panel, db)
    try:
        data = await client.request("GET", "/api/cores", params={"limit": 100})
    except PanelError as exc:
        await db.commit()
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, str(exc))
    await db.commit()
    cores = data.get("cores", []) if isinstance(data, dict) else (data or [])
    return [
        CoreOption(id=c.get("id"), name=c.get("name", f"core {c.get('id')}"), type=c.get("type"))
        for c in cores
    ]
