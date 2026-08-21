"""The accounts that can sign in to this manager.

Every account here is equal: there is no role model, because there is nothing a
second operator could be trusted with less than the first -- anyone who can sign
in can reach every panel's admin credentials. Adding an account is therefore the
same decision as sharing the password, made explicit.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from ..db import get_db
from ..deps import get_current_user
from ..models import AppUser, Panel
from ..schemas import UserCreateRequest, UserPasswordResetRequest, UserResponse
from ..security import hash_password
from .auth import count_users, find_user

router = APIRouter(prefix="/api/users", tags=["users"])


def _to_response(user: AppUser, current: AppUser) -> UserResponse:
    return UserResponse(
        id=user.UserID,
        username=user.Username,
        created_at=user.CreatedDate,
        is_self=user.UserID == current.UserID,
    )


@router.get("", response_model=list[UserResponse])
async def list_users(
    current: AppUser = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> list[UserResponse]:
    stmt = (
        select(AppUser)
        .where(AppUser.IsDeleted == False)  # noqa: E712
        .order_by(AppUser.CreatedDate)
    )
    rows = (await db.execute(stmt)).scalars().all()
    return [_to_response(row, current) for row in rows]


@router.post("", response_model=UserResponse, status_code=status.HTTP_201_CREATED)
async def create_user(
    body: UserCreateRequest,
    current: AppUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> UserResponse:
    if await find_user(db, body.username) is not None:
        raise HTTPException(status.HTTP_409_CONFLICT, "That username is already taken")

    user = AppUser(Username=body.username, PasswordHash=hash_password(body.password))
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return _to_response(user, current)


@router.put("/{user_id}/password", response_model=UserResponse)
async def reset_password(
    user_id: int,
    body: UserPasswordResetRequest,
    current: AppUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> UserResponse:
    """Set another account's password.

    Changing your own goes through ``PUT /api/auth/password``, which asks for
    the current one first. This route deliberately does not: an operator
    resetting a colleague's password does not have it, which is the whole
    reason they are here.
    """
    user = await db.get(AppUser, user_id)
    if user is None or user.IsDeleted:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such account")
    if user.UserID == current.UserID:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            "Change your own password from the Account section, where the current one is asked for.",
        )
    user.PasswordHash = hash_password(body.new_password)
    await db.commit()
    return _to_response(user, current)


@router.delete("/{user_id}", status_code=status.HTTP_200_OK)
async def delete_user(
    user_id: int,
    current: AppUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> dict[str, object]:
    """Remove an account, and take on whatever it was managing.

    Panels belong to the account that added them, so deleting an account without
    doing anything about its panels would make them invisible to everybody --
    the nodes would keep running, and nothing in the interface would admit they
    existed. Handing them to the operator doing the deleting is the only outcome
    that loses nothing.
    """
    if user_id == current.UserID:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "You cannot delete the account you are signed in with")
    user = await db.get(AppUser, user_id)
    if user is None or user.IsDeleted:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "No such account")
    if await count_users(db) <= 1:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "The last account cannot be deleted")

    moved = (
        await db.execute(
            select(func.count(Panel.PanelID)).where(
                Panel.UserID == user.UserID, Panel.IsDeleted == False  # noqa: E712
            )
        )
    ).scalar_one()
    if moved:
        await db.execute(
            update(Panel).where(Panel.UserID == user.UserID).values(UserID=current.UserID)
        )

    user.IsDeleted = True
    await db.commit()
    return {"deleted": True, "username": user.Username, "panels_transferred": int(moved)}
