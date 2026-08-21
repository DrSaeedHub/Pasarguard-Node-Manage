"""Where the panel serves, answered before the application is built.

The web path is a URL prefix the whole application is mounted under, so it has
to be known at import time -- before FastAPI exists, and long before an async
session does. With the database being a single SQLite file, that is a plain,
synchronous read with the standard library and no event loop in sight, which is
why this module is so much simpler than the rest of the data layer.

It is deliberately unfailable. A database file that does not exist yet, a
settings table that has not been created, a first install where nothing has ever
been stored: each falls back to the environment, which is the same answer the
panel would have given before any of this existed.

Run as a module it prints the answer as JSON:

    python -m app.address

which is how ``pgm`` and the installer find out where a running panel actually
is, rather than assuming the environment is still current.
"""
from __future__ import annotations

import json
import sqlite3
import sys

from .config import settings
from .settings_store import BIND_HOST, BIND_PORT, WEB_PATH, normalise_web_path


def env_address() -> dict[str, object]:
    """What the environment alone says. The fallback for every failure."""
    return {
        "bind_host": settings.backend_host,
        "port": settings.backend_port,
        "web_path": settings.normalised_web_path,
        "source": "environment",
    }


def read_stored_address() -> dict[str, object]:
    """The stored address, or the environment's when it cannot be read."""
    fallback = env_address()
    path = settings.database_file
    if not path.exists():
        return fallback

    try:
        # read-only, and never create the file as a side effect of asking.
        conn = sqlite3.connect(f"file:{path.as_posix()}?mode=ro", uri=True, timeout=3)
    except sqlite3.Error:
        return fallback

    try:
        rows = conn.execute(
            'SELECT "SettingKey", "SettingValue" FROM "AppSetting" '
            'WHERE "SettingKey" IN (?, ?, ?)',
            (BIND_HOST, BIND_PORT, WEB_PATH),
        ).fetchall()
    except sqlite3.Error:
        # Most often: the table does not exist yet (first start).
        return fallback
    finally:
        conn.close()

    stored = {key: value for key, value in rows}
    if not stored.get(BIND_PORT):
        return fallback
    try:
        port = int(stored[BIND_PORT])
    except (TypeError, ValueError):
        return fallback

    return {
        "bind_host": stored.get(BIND_HOST) or settings.backend_host,
        "port": port,
        "web_path": normalise_web_path(stored.get(WEB_PATH)),
        "source": "database",
    }


def resolve_address() -> dict[str, object]:
    """The synchronous entry point used while the application is being built."""
    try:
        return read_stored_address()
    except Exception:  # noqa: BLE001 - startup must survive a cold database
        return env_address()


def main() -> int:
    address = resolve_address()
    address["url_path"] = f"/{address['web_path']}/" if address["web_path"] else "/"
    json.dump(address, sys.stdout)
    sys.stdout.write("\n")
    return 0


if __name__ == "__main__":  # pragma: no cover - a command, not a library
    raise SystemExit(main())
