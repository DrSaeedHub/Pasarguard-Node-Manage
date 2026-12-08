"""The panel's own settings: where it serves, what version it is, updating it.

Everything here is about the installation rather than about the panels it
manages, which is why it is one router and one Settings page rather than being
scattered through the ones that manage nodes.
"""
from __future__ import annotations

import platform
import socket
import sys
from pathlib import Path

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.ext.asyncio import AsyncSession

from .. import runtime, settings_store
from ..config import settings
from ..db import get_db
from ..deps import get_current_user
from ..models import AppUser
from ..schemas import (
    AddressRequest,
    AddressResponse,
    NodePreferences,
    ServiceInfo,
    SystemInfoResponse,
    UpdatePreferencesRequest,
    UpdateStartRequest,
    UpdateStateInfo,
    UpdateStatusResponse,
)
from ..services import update_service
from ..version import APP_ROOT, get_version

router = APIRouter(prefix="/api/system", tags=["system"])


# --- helpers ---------------------------------------------------------------


async def _address_response(db: AsyncSession) -> AddressResponse:
    stored = await settings_store.read_address(db)
    live = runtime.live_address()
    # The mount point is fixed when the application object is built, so a stored
    # address the running process predates is a change that has been saved and
    # not yet applied. Saying so is the difference between "it did not work" and
    # "restart to apply".
    restart_required = (
        int(stored["port"]) != int(live.get("port", 0))
        or stored["web_path"] != live.get("web_path", "")
        or stored["bind_host"] != live.get("bind_host", "")
    )
    return AddressResponse(
        bind_host=str(stored["bind_host"]),
        port=int(stored["port"]),
        web_path=str(stored["web_path"]),
        url_path=runtime.url_path(str(stored["web_path"])),
        restart_required=restart_required,
        env_file=settings.env_file_path,
    )


async def _update_status(db: AsyncSession, *, refresh: bool = False) -> UpdateStatusResponse:
    enabled = await settings_store.get_bool(db, settings_store.UPDATE_CHECK_ENABLED)
    interval = await settings_store.get_int(db, settings_store.UPDATE_CHECK_INTERVAL_HOURS)

    if refresh:
        status_payload = await update_service.checker.refresh(enabled=enabled)
    else:
        status_payload = await update_service.checker.status(enabled=enabled, interval_hours=interval)

    reason = update_service.applier.unavailable_reason()
    return UpdateStatusResponse(
        **status_payload,
        state=await update_service.applier.state(),
        can_apply=reason is None,
        reason=reason or "",
    )


def _port_is_free(host: str, port: int) -> bool:
    """Whether something else already holds this port.

    Checked before the address is stored rather than after the restart, because
    a port that will not bind is discovered by an operator as a panel that never
    came back -- with the new port already saved and no way to reach the page
    that would change it.
    """
    bind_host = "" if host in ("0.0.0.0", "::") else host
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        try:
            probe.bind((bind_host, port))
        except OSError:
            return False
    return True


# --- routes ----------------------------------------------------------------


@router.get("/info", response_model=SystemInfoResponse)
async def system_info(
    _: AppUser = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> SystemInfoResponse:
    service = await update_service.service_status()
    # The environment file is an installer artefact: it exists on a server the
    # one-line command set up, and not on a development checkout. Reporting
    # whether it is actually there keeps the UI from naming a file that a
    # developer running `python run.py` does not have.
    env_file_present = Path(settings.env_file_path).is_file()
    return SystemInfoResponse(
        version=get_version(),
        python_version=sys.version.split()[0],
        platform=f"{platform.system()} {platform.release()} ({platform.machine()})",
        app_root=str(APP_ROOT),
        data_dir=settings.data_dir,
        env_file=settings.env_file_path,
        env_file_present=env_file_present,
        database=str(settings.database_file),
        installed=update_service.under_systemd() and bool(service.get("managed")),
        service=ServiceInfo(**service),
        address=await _address_response(db),
        update_check_enabled=await settings_store.get_bool(db, settings_store.UPDATE_CHECK_ENABLED),
        update_check_interval_hours=await settings_store.get_int(
            db, settings_store.UPDATE_CHECK_INTERVAL_HOURS
        ),
        release_source=update_service.checker.repo,
    )


@router.get("/address", response_model=AddressResponse)
async def get_address(
    _: AppUser = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> AddressResponse:
    return await _address_response(db)


@router.put("/address", response_model=AddressResponse)
async def set_address(
    body: AddressRequest,
    _: AppUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> AddressResponse:
    """Store a new port, web path or bind address. Applied on the next restart.

    The stored value is the live one as far as the *next* start is concerned, so
    this deliberately does not restart the service by itself: an operator moving
    the panel is told the new URL first, and presses restart when they are ready
    to follow it.
    """
    web_path = settings_store.normalise_web_path(body.web_path)
    live = runtime.live_address()

    if int(body.port) != int(live.get("port", 0)) and not _port_is_free(body.bind_host, body.port):
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            f"Port {body.port} is already in use on this server. Choose another.",
        )

    await settings_store.set_many(
        db,
        {
            settings_store.BIND_HOST: body.bind_host,
            settings_store.BIND_PORT: body.port,
            settings_store.WEB_PATH: web_path,
        },
    )
    await db.commit()
    return await _address_response(db)


@router.post("/restart", status_code=status.HTTP_202_ACCEPTED)
async def restart(_: AppUser = Depends(get_current_user)) -> dict[str, object]:
    """Restart the service, which is how a stored address becomes the live one."""
    try:
        await update_service.restart_service()
    except update_service.UpdateUnavailable as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc
    return {"restarting": True, "unit": settings.service_name}


@router.get("/update", response_model=UpdateStatusResponse)
async def update_status(
    _: AppUser = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> UpdateStatusResponse:
    """What is running, what is being served, and where the last attempt got to.

    Never waits on the release host: a stale answer is refreshed in the
    background and ``checking`` says so, because this is polled by every open
    page and the panel is often on a server that cannot reach GitHub at all.
    """
    return await _update_status(db)


@router.post("/update/check", response_model=UpdateStatusResponse)
async def update_check(
    _: AppUser = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> UpdateStatusResponse:
    """Ask the release host now. This one waits -- it is what was asked for."""
    return await _update_status(db, refresh=True)


@router.post("/update", response_model=UpdateStatusResponse, status_code=status.HTTP_202_ACCEPTED)
async def update_start(
    body: UpdateStartRequest | None = None,
    user: AppUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> UpdateStatusResponse:
    """Install a new version.

    The answer goes out before anything restarts, for the same reason the
    address change does: the connection carrying it is one of the ones the
    restart ends, and a client that never got a reply cannot tell a refused
    update from a started one. From here the browser polls the status endpoint,
    which fails while the panel is down -- that failure *is* the restart, and it
    is what the progress dialog is watching for.
    """
    target = (body.version if body else "") or ""
    try:
        state = await update_service.applier.start(target, user.Username)
    except update_service.UpdateUnavailable as exc:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, str(exc)) from exc
    except update_service.UpdateAlreadyRunning as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, str(exc)) from exc

    response = await _update_status(db)
    response.state = UpdateStateInfo.model_validate(state)
    return response


@router.put("/update-preferences", response_model=UpdateStatusResponse)
async def set_update_preferences(
    body: UpdatePreferencesRequest,
    _: AppUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> UpdateStatusResponse:
    """Turn the automatic check off, or change how often it runs.

    Turning it off leaves the button; what stops is the panel reaching out by
    itself, which is what an operator on an air-gapped server is asking for.
    """
    await settings_store.set_many(
        db,
        {
            settings_store.UPDATE_CHECK_ENABLED: "true" if body.enabled else "false",
            settings_store.UPDATE_CHECK_INTERVAL_HOURS: body.interval_hours,
        },
    )
    await db.commit()
    return await _update_status(db)


@router.get("/node-preferences", response_model=NodePreferences)
async def get_node_preferences(
    _: AppUser = Depends(get_current_user), db: AsyncSession = Depends(get_db)
) -> NodePreferences:
    """How a transferred node's old panel copy is renamed."""
    return NodePreferences(
        transfer_rename_prefix=await settings_store.get_str(db, settings_store.TRANSFER_RENAME_PREFIX),
        transfer_rename_suffix=await settings_store.get_str(db, settings_store.TRANSFER_RENAME_SUFFIX),
    )


@router.put("/node-preferences", response_model=NodePreferences)
async def set_node_preferences(
    body: NodePreferences,
    _: AppUser = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
) -> NodePreferences:
    if not (body.transfer_rename_prefix or body.transfer_rename_suffix):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            "Set a prefix or a suffix: with neither, the old node would keep the same name.",
        )
    await settings_store.set_many(
        db,
        {
            settings_store.TRANSFER_RENAME_PREFIX: body.transfer_rename_prefix,
            settings_store.TRANSFER_RENAME_SUFFIX: body.transfer_rename_suffix,
        },
    )
    await db.commit()
    return body
