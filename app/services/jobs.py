"""In-process registry of running provisioning jobs (install / uninstall / transfer).

Provisioning runs as a long-lived asyncio task rather than a FastAPI
``BackgroundTask`` so that we can

* refuse to start a second job for a node that is already being worked on,
* tell the UI what is currently running, and
* **cancel** a job that is stuck or was started by mistake.

The registry is per-process. If the backend restarts mid-install the tasks are
gone, which is why :func:`app.services.node_service.reconcile_stale_jobs` marks
any node left in a busy state as failed-but-retryable on startup.
"""
from __future__ import annotations

import asyncio
import logging
from collections.abc import Awaitable, Callable
from typing import Literal

logger = logging.getLogger(__name__)

JobKind = Literal["install", "uninstall", "transfer"]

# node id -> (kind, task)
_jobs: dict[int, tuple[JobKind, asyncio.Task]] = {}


def running_kind(node_id: int) -> JobKind | None:
    """Return the kind of job running for this node, or ``None``."""
    entry = _jobs.get(node_id)
    if entry is None:
        return None
    kind, task = entry
    if task.done():
        _jobs.pop(node_id, None)
        return None
    return kind


def is_running(node_id: int) -> bool:
    return running_kind(node_id) is not None


def start(node_id: int, kind: JobKind, factory: Callable[[], Awaitable[None]]) -> bool:
    """Start a job for ``node_id`` unless one is already running.

    Returns ``True`` if a new task was scheduled, ``False`` if one was already
    in flight (the caller should surface that as a conflict).
    """
    if is_running(node_id):
        return False

    task = asyncio.get_running_loop().create_task(factory(), name=f"{kind}-node-{node_id}")
    _jobs[node_id] = (kind, task)

    def _cleanup(finished: asyncio.Task) -> None:
        current = _jobs.get(node_id)
        if current is not None and current[1] is finished:
            _jobs.pop(node_id, None)
        if finished.cancelled():
            logger.info("%s job for node %s was cancelled", kind, node_id)
            return
        exc = finished.exception()
        if exc is not None:  # already handled inside the job, log for the operator
            logger.error("%s job for node %s crashed: %s", kind, node_id, exc, exc_info=exc)

    task.add_done_callback(_cleanup)
    return True


async def cancel(node_id: int, *, timeout: float = 20.0) -> bool:
    """Cancel the running job for a node. Returns ``False`` if none was running."""
    entry = _jobs.get(node_id)
    if entry is None or entry[1].done():
        _jobs.pop(node_id, None)
        return False
    _, task = entry
    task.cancel()
    try:
        await asyncio.wait_for(asyncio.shield(_await_quietly(task)), timeout=timeout)
    except asyncio.TimeoutError:
        logger.warning("Job for node %s did not stop within %ss", node_id, timeout)
    return True


async def _await_quietly(task: asyncio.Task) -> None:
    try:
        await task
    except (asyncio.CancelledError, Exception):  # noqa: BLE001 - we only want it finished
        pass


async def shutdown() -> None:
    """Cancel every running job (called on application shutdown)."""
    for node_id in list(_jobs):
        await cancel(node_id, timeout=5.0)
