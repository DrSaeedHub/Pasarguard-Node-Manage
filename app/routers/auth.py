"""Signing in, and the one moment before anybody can: creating the first account.

The panel is installed by a script that is given a username and a password, so
in practice the first account already exists by the time a browser reaches the
login screen. What is here covers the case where it does not -- an install whose
account creation failed, or a database restored without one -- and refuses to
let a second one be created that way.

That refusal is the point of ``/setup``. Open signup on an internet-facing panel
means the first stranger to find the URL owns it; signup that closes the moment
an account exists means the window is the few seconds between the service
starting and the installer's own call landing.
"""
from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..db import get_db
from ..deps import get_current_user
from ..models import AppUser
from ..schemas import (
    AuthStateResponse,
    LoginRequest,
    MeResponse,
    PasswordChangeRequest,
    SetupRequest,
    TokenResponse,
    UsernameChangeRequest,
)
from ..security import create_access_token, hash_password, verify_password
from ..version import get_version

router = APIRouter(prefix="/api/auth", tags=["auth"])


async def count_users(db: AsyncSession) -> int:
    stmt = select(func.count(AppUser.UserID)).where(AppUser.IsDeleted == False)  # noqa: E712
    return int((await db.execute(stmt)).scalar_one())


async def find_user(db: AsyncSession, username: str) -> AppUser | None:
    stmt = select(AppUser).where(
        func.lower(AppUser.Username) == username.lower(),
        AppUser.IsDeleted == False,  # noqa: E712
    )
    return (await db.execute(stmt)).scalar_one_or_none()


@router.get("/state", response_model=AuthStateResponse)
async def auth_state(db: AsyncSession = Depends(get_db)) -> AuthStateResponse:
    """What the login screen needs before anybody has typed anything."""
    return AuthStateResponse(needs_setup=await count_users(db) == 0, version=get_version())


@router.post("/setup", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
async def setup(body: SetupRequest, db: AsyncSession = Depends(get_db)) -> TokenResponse:
    """Create the first account. Refused once one exists.

    The installer calls this over the loopback interface as soon as the service
    answers, which is what makes the one-line install end with an account the
    operator already knows the password to.
    """
    if await count_users(db) > 0:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            "This panel already has an account. Sign in, or reset the password with 'pgm password'.",
        )

    user = AppUser(Username=body.username, PasswordHash=hash_password(body.password))
    db.add(user)
    await db.commit()
    await db.refresh(user)
    return TokenResponse(
        access_token=create_access_token(user.UserID, user.Username), username=user.Username
    )


@router.post("/signup", response_model=TokenResponse, status_code=status.HTTP_201_CREATED)
async def signup(body: SetupRequest, db: AsyncSession = Depends(get_db)) -> TokenResponse:
    """The old name for ``/setup``, kept so an older frontend still works.

    It has the same rule: first account only. Adding further accounts is done
    from Settings, by somebody already signed in.
    """
    return await setup(body, db)


@router.post("/login", response_model=TokenResponse)
async def login(body: LoginRequest, db: AsyncSession = Depends(get_db)) -> TokenResponse:
    user = await find_user(db, body.username)
    if user is None or not verify_password(body.password, user.PasswordHash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid username or password")
    return TokenResponse(
        access_token=create_access_token(user.UserID, user.Username), username=user.Username
    )


@router.get("/me", response_model=MeResponse)
async def me(user: AppUser = Depends(get_current_user)) -> MeResponse:
    return MeResponse(user_id=user.UserID, username=user.Username)


@router.put("/password", response_model=TokenResponse)
async def change_password(
    body: PasswordChangeRequest,
    user: AppUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TokenResponse:
    """Change your own password.

    The current password is required even though the caller is already
    authenticated: a token left behind on a shared machine should not be enough
    to lock its owner out.

    A fresh token comes back so the browser is not left holding one issued
    before the change.
    """
    if not verify_password(body.current_password, user.PasswordHash):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "The current password is not correct")
    user.PasswordHash = hash_password(body.new_password)
    await db.commit()
    return TokenResponse(
        access_token=create_access_token(user.UserID, user.Username), username=user.Username
    )


@router.put("/username", response_model=TokenResponse)
async def change_username(
    body: UsernameChangeRequest,
    user: AppUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> TokenResponse:
    """Change your own username, which the session token carries."""
    if not verify_password(body.current_password, user.PasswordHash):
        raise HTTPException(status.HTTP_403_FORBIDDEN, "The current password is not correct")

    existing = await find_user(db, body.username)
    if existing is not None and existing.UserID != user.UserID:
        raise HTTPException(status.HTTP_409_CONFLICT, "That username is already taken")

    user.Username = body.username
    await db.commit()
    return TokenResponse(
        access_token=create_access_token(user.UserID, user.Username), username=user.Username
    )
