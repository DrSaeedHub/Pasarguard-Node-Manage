"""Facts about this running process, decided once at start-up.

Only the address lives here, and only because it is fixed the moment the
application object is built: the web path becomes a mount point, so changing it
in the database changes where the panel *will* serve, not where it *is*
serving. Keeping the live value somewhere the Settings page can read it is what
lets that page say "restart to apply" instead of claiming a change that has not
happened yet.
"""
from __future__ import annotations

from typing import Any

from .config import settings

_live: dict[str, Any] = {
    "bind_host": settings.backend_host,
    "port": settings.backend_port,
    "web_path": settings.normalised_web_path,
    "source": "environment",
}


def set_live_address(address: dict[str, Any]) -> None:
    _live.update(address)


def live_address() -> dict[str, Any]:
    return dict(_live)


def live_web_path() -> str:
    return str(_live.get("web_path", ""))


def url_path(web_path: str | None = None) -> str:
    """A web path as a URL prefix.

    The one place that knows an empty path means the root. Interpolating
    ``/{path}/`` directly produces ``//`` the moment the path is empty, and that
    is not the URL the panel is serving.
    """
    path = live_web_path() if web_path is None else web_path
    return f"/{path}/" if path else "/"
