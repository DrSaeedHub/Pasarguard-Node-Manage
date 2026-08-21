"""Shared FastAPI dependencies (current-user auth, panel lookup)."""
from __future__ import annotations

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from .db import get_db
from .models import AppUser, Panel
from .security import decode_access_token

_bearer = HTTPBearer(auto_error=False)


async def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(_bearer),
    db: AsyncSession = Depends(get_db),
) -> AppUser:
    if credentials is None:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Not authenticated")
    payload = decode_access_token(credentials.credentials)
    if not payload:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or expired token")
    user_id = int(payload.get("sub", 0))
    user = await db.get(AppUser, user_id)
    if user is None or user.IsDeleted:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "User no longer exists")
    return user


async def get_owned_panel(
    panel_id: int,
    user: AppUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> Panel:
    """Fetch a panel owned by the current user or raise 404."""
    stmt = select(Panel).where(
        Panel.PanelID == panel_id,
        Panel.UserID == user.UserID,
        Panel.IsDeleted == False,  # noqa: E712
    )
    panel = (await db.execute(stmt)).scalar_one_or_none()
    if panel is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Panel not found")
    return panel
