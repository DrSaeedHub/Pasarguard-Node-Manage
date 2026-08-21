"""Administrative commands that do not need the panel to be reachable.

This is what ``pgm`` calls. Everything here has a browser equivalent; the
difference is that these keep working when the browser one cannot be reached --
nobody knows the password, the port was changed to one that was already taken,
the web path was written down wrong. That is the whole reason the management CLI
exists, and why it talks to the database directly rather than to the API.

    python -m app.manage password --username admin --password '...'
    python -m app.manage address --port 8443 --web-path abc123
    python -m app.manage users
"""
from __future__ import annotations

import argparse
import asyncio
import json
import sys

from sqlalchemy import select

from . import settings_store
from .db import SessionLocal, init_db
from .models import AppUser
from .security import hash_password
from .version import get_version


async def _users() -> int:
    await init_db()
    async with SessionLocal() as db:
        rows = (
            await db.execute(
                select(AppUser)
                .where(AppUser.IsDeleted == False)  # noqa: E712
                .order_by(AppUser.CreatedDate)
            )
        ).scalars().all()
    if not rows:
        print("No accounts exist. Create one with: pgm password")
        return 0
    for row in rows:
        print(f"{row.UserID}\t{row.Username}\t{row.CreatedDate:%Y-%m-%d %H:%M}")
    return 0


async def _set_password(username: str, password: str) -> int:
    """Set an account's password, creating the account when it does not exist.

    Creating is not a separate command on purpose: an operator reaching for this
    is locked out, and being told "no such user" by the tool that exists to let
    them back in would be a dead end.
    """
    await init_db()
    async with SessionLocal() as db:
        from sqlalchemy import func

        user = (
            await db.execute(
                select(AppUser).where(
                    func.lower(AppUser.Username) == username.lower(),
                    AppUser.IsDeleted == False,  # noqa: E712
                )
            )
        ).scalar_one_or_none()

        if user is None:
            db.add(AppUser(Username=username, PasswordHash=hash_password(password)))
            await db.commit()
            print(f"Created the account {username}.")
            return 0

        user.PasswordHash = hash_password(password)
        await db.commit()
        print(f"The password for {username} was changed.")
    return 0


async def _address(port: int | None, web_path: str | None, bind_host: str | None) -> int:
    """Read or change where the panel serves.

    With no arguments this prints the stored address as JSON, which is how the
    installer finds out where a panel it is upgrading actually is rather than
    trusting an environment file the panel may have been moved away from.
    """
    await init_db()
    async with SessionLocal() as db:
        changes: dict[str, object] = {}
        if port is not None:
            changes[settings_store.BIND_PORT] = port
        if bind_host is not None:
            changes[settings_store.BIND_HOST] = bind_host
        if web_path is not None:
            changes[settings_store.WEB_PATH] = settings_store.normalise_web_path(web_path)

        if changes:
            await settings_store.set_many(db, changes)
            # The seed is stamped with the change so the next start does not
            # mistake the unchanged environment file for an instruction and
            # undo what was just asked for.
            await settings_store.set_raw(db, settings_store.ENV_SEED, settings_store.env_seed())
            await db.commit()

        address = await settings_store.read_address(db)

    address["url_path"] = f"/{address['web_path']}/" if address["web_path"] else "/"
    json.dump(address, sys.stdout)
    sys.stdout.write("\n")
    return 0


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="app.manage", description=__doc__)
    parser.add_argument("--version", action="version", version=get_version())
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("users", help="List the accounts that can sign in")

    password = sub.add_parser("password", help="Set an account's password, creating it if needed")
    password.add_argument("--username", required=True)
    password.add_argument("--password", required=True)

    address = sub.add_parser("address", help="Read or change where the panel serves")
    address.add_argument("--port", type=int)
    address.add_argument("--bind-host")
    # An empty web path is a choice -- it serves the panel at the root -- so the
    # flag being absent and the flag being empty have to mean different things.
    address.add_argument("--web-path")

    args = parser.parse_args(argv)

    if args.command == "users":
        return asyncio.run(_users())
    if args.command == "password":
        return asyncio.run(_set_password(args.username, args.password))
    if args.command == "address":
        return asyncio.run(_address(args.port, args.web_path, args.bind_host))
    parser.error(f"unknown command {args.command}")
    return 2


if __name__ == "__main__":  # pragma: no cover - a command, not a library
    raise SystemExit(main())
