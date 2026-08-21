"""FastAPI application entry point.

Two things happen here that do not happen in a normal FastAPI app, and both are
consequences of the panel being installed by a script rather than deployed by a
developer:

**Where to serve is settled before the application object exists.** The panel is
served under a secret URL prefix chosen at install time and changeable from the
Settings page, and a prefix is a mount point -- it has to be known before any
route is declared. Because the database is a single SQLite file, that is a
plain synchronous read (see :mod:`app.address`), so the address is settled first
and the application is built around the answer. The schema itself is created a
moment later, in the lifespan, once there is an event loop to do it on.

**The built frontend is rewritten as it is served.** The same build is served
from every panel whatever prefix it ended up with, so the prefix is injected
into ``index.html`` at request time as a ``<base>`` element rather than baked in
at build time.
"""
from __future__ import annotations

import json
import logging
import re
from contextlib import asynccontextmanager
from pathlib import Path

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, HTMLResponse
from fastapi.staticfiles import StaticFiles
from starlette.requests import Request
from starlette.responses import JSONResponse

from . import runtime
from .address import resolve_address
from .config import settings
from .db import SessionLocal, init_db
from .routers import auth, nodes, panels, system, users
from .services import jobs
from .services.node_service import reconcile_stale_jobs
from .settings_store import reconcile_address
from .version import get_version

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
logger = logging.getLogger(__name__)


# The address is read straight from the SQLite file, synchronously, at import.
# On the very first start the file (or its settings table) does not exist yet and
# this falls back to the environment; the lifespan then creates the schema and
# seeds the address, so the next start reads it back here.
ADDRESS = resolve_address()
runtime.set_live_address(ADDRESS)
WEB_PATH = str(ADDRESS.get("web_path", ""))
URL_PREFIX = f"/{WEB_PATH}" if WEB_PATH else ""


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Create the file, the tables and the lookup seeds, then settle the stored
    # address. A first start reaches this with nothing on disk; every later one
    # finds it all there and the calls are idempotent.
    await init_db()
    async with SessionLocal() as db:
        await reconcile_address(db)

    # Provisioning jobs live in this process, so any node still marked as
    # installing/uninstalling belongs to a previous run -- move it to a state the
    # UI can offer a retry from instead of leaving it spinning forever.
    await reconcile_stale_jobs()
    logger.info("PasarGuard Manager %s serving at %s", get_version(), runtime.url_path())
    yield
    await jobs.shutdown()


api = FastAPI(
    title="PasarGuard Manager",
    version=get_version(),
    # Named so the generated docs and the client both know the prefix they are
    # reached through, rather than producing URLs that 404 behind it.
    root_path=URL_PREFIX,
    # The lifespan belongs to whichever application is outermost: Starlette does
    # not propagate lifespan events into a mounted sub-application, so a panel
    # served under a prefix would never create its schema or reconcile its jobs.
    lifespan=None if URL_PREFIX else lifespan,
)

api.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

api.include_router(auth.router)
api.include_router(users.router)
api.include_router(system.router)
api.include_router(panels.router)
api.include_router(nodes.router)


@api.get("/api/health")
async def health() -> dict[str, str]:
    """Liveness, and the one endpoint the installer waits on.

    It carries the version so the installer can report what it just installed
    without asking a second question.
    """
    return {"status": "ok", "version": get_version()}


# --- serve the built frontend (production) ---------------------------------

# The frontend lives inside the package now (app/web), and its production build
# is app/web/dist -- one directory up from this file.
_DIST = Path(__file__).resolve().parent / "web" / "dist"
_INDEX = _DIST / "index.html"

#: The rewritten index.html, cached against the file's modification time so a
#: redeployed build is picked up without a restart.
_index_cache: tuple[float, str] | None = None


def _bootstrap_script() -> str:
    """What the frontend needs to know about the panel serving it.

    The base element is what makes one build work under any prefix: every asset
    URL in the build is relative, and a base of ``/abc/`` resolves them to
    ``/abc/assets/...`` from any depth of route.
    """
    payload = json.dumps(
        {
            "base": runtime.url_path(),
            "version": get_version(),
        }
    )
    return (
        f'<base href="{runtime.url_path()}">'
        f"<script>window.__PGM__={payload};</script>"
    )


def _rendered_index() -> str:
    global _index_cache
    try:
        stamp = _INDEX.stat().st_mtime
    except OSError:
        return "<!doctype html><title>PasarGuard Manager</title><p>The frontend build is missing."

    if _index_cache is not None and _index_cache[0] == stamp:
        return _index_cache[1]

    html = _INDEX.read_text(encoding="utf-8")
    injected = _bootstrap_script()
    # Immediately after <head>, not before </head>. A <base> element only
    # affects URLs that come *after* it in document order, and the build's
    # script and stylesheet tags are in the head -- injecting at the end of it
    # would leave exactly the two URLs that matter resolving against the
    # document instead, which 404s on every route below the root.
    head = re.search(r"<head[^>]*>", html, re.IGNORECASE)
    if head:
        html = html[: head.end()] + injected + html[head.end() :]
    else:  # pragma: no cover - a build without a head is not one we produce
        html = injected + html
    _index_cache = (stamp, html)
    return html


if _DIST.is_dir():
    if (_DIST / "assets").is_dir():
        api.mount("/assets", StaticFiles(directory=_DIST / "assets"), name="assets")

    @api.get("/{full_path:path}")
    async def spa(full_path: str, request: Request):
        # Let unknown API routes 404 as JSON instead of returning index.html.
        if full_path.startswith("api/"):
            return JSONResponse({"detail": "Not Found"}, status_code=404)
        candidate = _DIST / full_path
        if full_path and candidate.is_file():
            return FileResponse(candidate)
        return HTMLResponse(_rendered_index())

else:
    logger.info("Frontend build not found at %s; run the Vite dev server instead.", _DIST)


# --- mount under the web path ----------------------------------------------
#
# A prefix is served by mounting the whole application under it, so everything
# outside it -- including the root -- answers 404. That is the point of a secret
# path: a scan of the server's root learns nothing about what is on it.
if URL_PREFIX:
    app = FastAPI(title="PasarGuard Manager", version=get_version(), lifespan=lifespan)
    app.mount(URL_PREFIX, api)
else:
    app = api
