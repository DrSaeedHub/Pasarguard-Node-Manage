"""The panel's own configuration, stored where the panel can write it.

Two things live here. The first is a small typed key/value store over the
``AppSetting`` table. The second is the rule that decides where the panel
serves, which is the only genuinely subtle part of this module:

* the **database** holds the live address, because the Settings page has to be
  able to change it and the service runs with ``ProtectSystem=full`` — ``/etc``
  is read-only to it;
* the **environment file** seeds that address on a first install, and is the way
  back in when nobody can log in: edit a line, restart, and the panel adopts it.

Telling those two apart needs memory. The panel records the seed it last acted
on; a seed that differs from the recorded one is an instruction from an
operator, and a seed that matches is simply the same file it has already read,
which must not be allowed to overwrite a change made from the browser.
"""
from __future__ import annotations

import logging
from typing import Any

from sqlalchemy import select
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.ext.asyncio import AsyncSession

from .config import settings
from .models import AppSetting

logger = logging.getLogger(__name__)

# --- keys ------------------------------------------------------------------

BIND_HOST = "system.bind_host"
BIND_PORT = "system.bind_port"
WEB_PATH = "system.web_path"
#: The environment seed the panel last acted on, as "host|port|path".
ENV_SEED = "system.env_seed"
UPDATE_CHECK_ENABLED = "system.update_check_enabled"
UPDATE_CHECK_INTERVAL_HOURS = "system.update_check_interval_hours"
#: What a node moved to another server leaves its old panel copy called, when
#: the operator chooses to keep that copy renamed and disabled:
#: ``<prefix><old name><suffix>``.
TRANSFER_RENAME_PREFIX = "nodes.transfer_rename_prefix"
TRANSFER_RENAME_SUFFIX = "nodes.transfer_rename_suffix"

#: Everything the Settings page may read or write, with the default that applies
#: when the key has never been set. Anything not listed here is not a setting.
DEFAULTS: dict[str, Any] = {
    BIND_HOST: settings.backend_host,
    BIND_PORT: settings.backend_port,
    WEB_PATH: settings.normalised_web_path,
    UPDATE_CHECK_ENABLED: settings.update_check_enabled,
    UPDATE_CHECK_INTERVAL_HOURS: settings.update_check_interval_hours,
    TRANSFER_RENAME_PREFIX: "DELETE_",
    TRANSFER_RENAME_SUFFIX: "",
}


# --- raw access ------------------------------------------------------------

async def get_raw(db: AsyncSession, key: str) -> str | None:
    stmt = select(AppSetting.SettingValue).where(AppSetting.SettingKey == key)
    return (await db.execute(stmt)).scalar_one_or_none()


async def get_all(db: AsyncSession) -> dict[str, str]:
    rows = (await db.execute(select(AppSetting))).scalars().all()
    return {row.SettingKey: row.SettingValue or "" for row in rows}


async def set_raw(db: AsyncSession, key: str, value: Any) -> None:
    """Upsert one setting. Never raises on a concurrent write of the same key."""
    text_value = "" if value is None else str(value)
    stmt = (
        sqlite_insert(AppSetting)
        .values(SettingKey=key, SettingValue=text_value)
        .on_conflict_do_update(index_elements=[AppSetting.SettingKey], set_={"SettingValue": text_value})
    )
    await db.execute(stmt)


async def set_many(db: AsyncSession, values: dict[str, Any]) -> None:
    for key, value in values.items():
        await set_raw(db, key, value)


# --- typed access ----------------------------------------------------------

def _as_bool(value: str | None, default: bool) -> bool:
    if value is None or value == "":
        return default
    return value.strip().lower() in {"1", "true", "yes", "on"}


def _as_int(value: str | None, default: int) -> int:
    try:
        return int(str(value).strip())
    except (TypeError, ValueError):
        return default


async def get_bool(db: AsyncSession, key: str) -> bool:
    return _as_bool(await get_raw(db, key), bool(DEFAULTS.get(key, False)))


async def get_int(db: AsyncSession, key: str) -> int:
    return _as_int(await get_raw(db, key), int(DEFAULTS.get(key, 0)))


async def get_str(db: AsyncSession, key: str) -> str:
    value = await get_raw(db, key)
    if value is None:
        return str(DEFAULTS.get(key, ""))
    return value


# --- the address -----------------------------------------------------------

def env_seed() -> str:
    """The address the environment file is currently asking for, as one string."""
    return f"{settings.backend_host}|{settings.backend_port}|{settings.normalised_web_path}"


def normalise_web_path(value: str | None) -> str:
    return (value or "").strip().strip("/")


async def reconcile_address(db: AsyncSession) -> dict[str, Any]:
    """Settle where the panel serves, and return it.

    Called once per start, after the tables exist. Three cases, in the order
    they are checked:

    1. **Nothing stored.** A first install: take the environment file's values
       and remember the seed they came from.
    2. **The seed changed.** Somebody edited ``/etc/pasarguard-manager.env`` and
       restarted, which is the documented way back in when the panel is
       unreachable. Adopt it.
    3. **The seed is unchanged.** The stored address is the live one, even when
       it disagrees with the file — that disagreement is a change made from the
       Settings page, which is exactly what must not be undone here.
    """
    stored_seed = await get_raw(db, ENV_SEED)
    current_seed = env_seed()
    stored_port = await get_raw(db, BIND_PORT)

    if stored_port is None or stored_seed is None:
        await set_many(
            db,
            {
                BIND_HOST: settings.backend_host,
                BIND_PORT: settings.backend_port,
                WEB_PATH: settings.normalised_web_path,
                ENV_SEED: current_seed,
            },
        )
        await db.commit()
        logger.info("Address seeded from the environment: %s", current_seed)
    elif stored_seed != current_seed:
        await set_many(
            db,
            {
                BIND_HOST: settings.backend_host,
                BIND_PORT: settings.backend_port,
                WEB_PATH: settings.normalised_web_path,
                ENV_SEED: current_seed,
            },
        )
        await db.commit()
        logger.info("The environment file changed; adopting %s", current_seed)

    return await read_address(db)


async def read_address(db: AsyncSession) -> dict[str, Any]:
    return {
        "bind_host": await get_str(db, BIND_HOST),
        "port": await get_int(db, BIND_PORT),
        "web_path": normalise_web_path(await get_str(db, WEB_PATH)),
    }
