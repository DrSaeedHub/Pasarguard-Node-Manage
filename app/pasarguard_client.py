"""Thin PasarGuard panel client with DB-backed token storage + auto-refresh.

Every request flows through :meth:`PanelClient.request`. The cached bearer token
is loaded from (and persisted to) the ``Panel`` row. On a ``401`` the client
re-authenticates with the panel's stored admin credentials, saves the fresh
token, and retries the original request once — so callers never deal with token
expiry.
"""
from __future__ import annotations

import asyncio
import logging
from datetime import datetime, timezone
from typing import Any

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from .lookups import PanelStatus
from .models import Panel
from .security import decrypt_secret, encrypt_secret

logger = logging.getLogger(__name__)

# A panel behind a flaky link or a restarting reverse proxy shouldn't fail a
# whole install, so connection-level errors get a couple of quick retries.
_TRANSIENT_ATTEMPTS = 3
_TRANSIENT_BACKOFF = 1.5  # seconds, doubled each attempt


class PanelError(Exception):
    """Base error for panel operations."""


class PanelAuthError(PanelError):
    """Raised when the panel rejects the admin credentials."""


class PanelAPIError(PanelError):
    """Raised for non-success responses other than auth failures."""

    def __init__(self, message: str, status_code: int, detail: Any = None):
        super().__init__(message)
        self.status_code = status_code
        self.detail = detail


async def _send_with_retry(client: httpx.AsyncClient, method: str, url: str, **kwargs) -> httpx.Response:
    """Send a request, retrying connection-level failures a few times.

    Only :class:`httpx.RequestError` (DNS, connect, read timeouts) is retried —
    an HTTP error response is a real answer and is returned as-is.
    """
    delay = _TRANSIENT_BACKOFF
    last: httpx.RequestError | None = None
    for attempt in range(_TRANSIENT_ATTEMPTS):
        try:
            return await client.request(method, url, **kwargs)
        except httpx.RequestError as exc:
            last = exc
            if attempt == _TRANSIENT_ATTEMPTS - 1:
                break
            logger.info("Panel request %s %s failed (%s); retrying in %.1fs", method, url, exc, delay)
            await asyncio.sleep(delay)
            delay *= 2
    raise last  # type: ignore[misc]


class PanelClient:
    """Per-panel API client bound to a DB session for token persistence."""

    def __init__(self, panel: Panel, db: AsyncSession):
        self.panel = panel
        self.db = db
        self._token: str | None = decrypt_secret(panel.TokenEncrypted)

    def _http(self) -> httpx.AsyncClient:
        return httpx.AsyncClient(
            base_url=self.panel.BaseUrl.rstrip("/"),
            timeout=30.0,
            verify=self.panel.VerifySsl,
            headers={"Accept": "application/json"},
        )

    async def authenticate(self) -> str:
        """Obtain a fresh bearer token and persist it on the panel row."""
        password = decrypt_secret(self.panel.AdminPasswordEncrypted) or ""
        data = {
            "grant_type": "password",
            "username": self.panel.AdminUsername,
            "password": password,
        }
        async with self._http() as client:
            try:
                resp = await _send_with_retry(
                    client, "POST", "/api/admin/token",
                    data=data,
                    headers={"Content-Type": "application/x-www-form-urlencoded"},
                )
            except httpx.RequestError as exc:
                await self._mark_status(PanelStatus.UNREACHABLE, str(exc))
                raise PanelError(f"Panel unreachable: {exc}") from exc

        if resp.status_code in (400, 401, 403):
            await self._mark_status(PanelStatus.AUTH_FAILED, "Invalid admin credentials")
            raise PanelAuthError("Panel rejected the admin credentials")
        if not resp.is_success:
            raise PanelAPIError(
                f"Token request failed: {resp.status_code}", resp.status_code, _safe_json(resp)
            )

        token = resp.json().get("access_token")
        if not token:
            raise PanelAuthError("Panel did not return an access token")

        self._token = token
        self.panel.TokenEncrypted = encrypt_secret(token)
        self.panel.TokenObtainedDate = datetime.now(timezone.utc)
        await self._mark_status(PanelStatus.CONNECTED, None)
        await self.db.flush()
        return token

    async def request(self, method: str, endpoint: str, **kwargs) -> Any:
        """Perform an authenticated request, refreshing the token on 401."""
        if not self._token:
            await self.authenticate()

        for attempt in range(2):
            headers = dict(kwargs.pop("headers", {}) or {})
            headers["Authorization"] = f"Bearer {self._token}"
            async with self._http() as client:
                try:
                    resp = await _send_with_retry(client, method, endpoint, headers=headers, **kwargs)
                except httpx.RequestError as exc:
                    await self._mark_status(PanelStatus.UNREACHABLE, str(exc))
                    raise PanelError(f"Panel unreachable: {exc}") from exc

            if resp.status_code == 401 and attempt == 0:
                logger.info("Panel %s token rejected; re-authenticating", self.panel.PanelID)
                await self.authenticate()
                continue

            if resp.status_code in (401, 403):
                await self._mark_status(PanelStatus.AUTH_FAILED, "Token rejected")
                raise PanelAuthError("Panel rejected the token after refresh")
            if not resp.is_success:
                detail = _safe_json(resp)
                raise PanelAPIError(
                    f"{method} {endpoint} failed: {resp.status_code} - {_detail(detail)}",
                    resp.status_code,
                    detail,
                )
            await self._mark_status(PanelStatus.CONNECTED, None)
            return resp.json() if resp.content else {}

        raise PanelError("Request failed unexpectedly")  # pragma: no cover

    async def _mark_status(self, status_id: int, message: str | None) -> None:
        self.panel.PanelStatusTypeID = status_id
        self.panel.StatusMessage = message
        self.panel.LastCheckedDate = datetime.now(timezone.utc)


def _safe_json(resp: httpx.Response) -> Any:
    try:
        return resp.json()
    except ValueError:
        return {"raw": resp.text[:500]}


def _detail(data: Any) -> str:
    if isinstance(data, dict):
        d = data.get("detail")
        if isinstance(d, str):
            return d
        if d is not None:
            return str(d)
    return str(data)[:300]
