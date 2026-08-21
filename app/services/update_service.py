"""Checking for a newer release, and installing one from the panel.

Neither half does the work itself. The check reads the release host's own index
over HTTPS; the install goes through ``pgm update``, which goes through the
installer -- the same path an operator would take from a shell, so a panel that
updated itself and a panel updated by hand end up in exactly the same state.

What this module adds is the plumbing that makes that possible from inside a
request:

* a cached check that never blocks the caller on the network, because this is
  read every time a page is opened and the panel is often on a server with no
  outbound access at all, where every check ends in a timeout;
* a launcher that starts the installer **outside** the panel's own service.
  That is not a nicety. The installer restarts ``pasarguard-manager.service``,
  and anything this process forked would be a child in that service's cgroup,
  killed by the restart halfway through replacing itself. A transient systemd
  unit belongs to systemd, not to the panel, so it survives.
"""
from __future__ import annotations

import asyncio
import json
import logging
import os
import shutil
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import httpx

from ..config import settings
from ..version import get_version, is_newer, parse_version

logger = logging.getLogger(__name__)

#: The transient unit an update runs in. Fixed rather than generated, so a panel
#: that restarted in the middle of an update -- which is what an update does --
#: can find the run it started before it was replaced.
UPDATE_UNIT = "pasarguard-manager-update"
#: The transient unit that restarts the service after an address change.
RESTART_UNIT = "pasarguard-manager-restart"

#: One check, bounded. The release host is on the public internet and the panel
#: often cannot reach it; a check that hung would hold a request open.
CHECK_TIMEOUT_SECONDS = 15.0
#: How long an update may stay unresolved before it is called failed. Far beyond
#: a download plus a pip install, short enough that a stuck run does not disable
#: the button forever.
MAX_RUN_SECONDS = 30 * 60
#: How much of the installer's output is carried back to the browser. Enough to
#: show what failed, not so much that a status endpoint becomes a log viewer.
LOG_TAIL_LINES = 200
#: Release notes are shown in a dialog; a repository is free to publish a novel.
NOTES_LIMIT = 8000


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def _read_env_file(path: str) -> dict[str, str]:
    """Parse a KEY=value file, ignoring comments. A missing file is an empty dict."""
    values: dict[str, str] = {}
    try:
        text = Path(path).read_text(encoding="utf-8")
    except OSError:
        return values
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, value = line.partition("=")
        values[key.strip()] = value.strip().strip('"').strip("'")
    return values


def installed_repository() -> str:
    """The repository this host was installed from.

    Read from what the installer recorded rather than assumed, so a fork
    installed from its own releases checks its own releases. Falls back to the
    configured default when the file is absent -- a development checkout, or an
    installation from before the CLI existed.
    """
    recorded = _read_env_file(settings.cli_env_path).get("RELEASE_REPO", "").strip()
    return recorded or settings.release_repo


def under_systemd() -> bool:
    return Path("/run/systemd/system").is_dir()


# ---------------------------------------------------------------------------
# checking
# ---------------------------------------------------------------------------


class UpdateChecker:
    """Holds the last answer from the release host and decides when to ask again.

    The cache is the point: a panel that asked GitHub on every page load would
    be both slow and rude, and would be rate limited by address within minutes.
    Nothing here ever blocks a request on the network -- a stale answer is
    refreshed in the background and the caller is told a check is running.
    """

    def __init__(self, repo: str | None = None) -> None:
        self._repo = repo or installed_repository()
        self._checking = False
        self._checked_at: float | None = None
        self._checked_wall = ""
        self._latest: dict[str, str] = {}
        self._error = ""
        self._task: asyncio.Task[None] | None = None

    @property
    def repo(self) -> str:
        return self._repo

    @property
    def api_url(self) -> str:
        return f"https://api.github.com/repos/{self._repo}/releases/latest"

    async def status(self, *, enabled: bool, interval_hours: int) -> dict[str, Any]:
        """What is known now, refreshing in the background when it has aged out."""
        if enabled and self._stale(interval_hours):
            self._refresh_in_background()
        return self._snapshot(enabled=enabled)

    async def refresh(self, *, enabled: bool = True) -> dict[str, Any]:
        """Ask the release host now and wait.

        This is the "check again" button, where waiting is what was asked for.
        A check already in flight is joined rather than duplicated.
        """
        if not self._begin():
            if self._task is not None:
                await asyncio.gather(self._task, return_exceptions=True)
            return self._snapshot(enabled=enabled)
        await self._fetch()
        return self._snapshot(enabled=enabled)

    # -- internals ----------------------------------------------------------

    def _stale(self, interval_hours: int) -> bool:
        """Whether the cached answer is old enough to ask again.

        A *failed* check counts as an answer here. Without that, a panel with no
        outbound access would start a fresh lookup on every single request.
        """
        if self._checking:
            return False
        if self._checked_at is None:
            return True
        return (time.monotonic() - self._checked_at) >= max(1, interval_hours) * 3600

    def _begin(self) -> bool:
        if self._checking:
            return False
        self._checking = True
        return True

    def _refresh_in_background(self) -> None:
        if not self._begin():
            return
        self._task = asyncio.create_task(self._fetch())

    async def _fetch(self) -> None:
        """One lookup. Always clears the in-flight flag, however it ends."""
        try:
            release = await self._lookup()
        except Exception as exc:  # noqa: BLE001 - the reason is shown to the operator
            self._error = str(exc)
            logger.debug("checking for an update failed: %s", exc)
        else:
            self._error = ""
            self._latest = release
        finally:
            self._checking = False
            self._checked_at = time.monotonic()
            self._checked_wall = _now_iso()

    async def _lookup(self) -> dict[str, str]:
        headers = {
            "Accept": "application/vnd.github+json",
            # GitHub refuses a request with no User-Agent outright, and rate
            # limits an anonymous one by address; naming the panel is what makes
            # a refused check readable in their logs and ours.
            "User-Agent": f"pasarguard-manager/{get_version()}",
        }
        async with httpx.AsyncClient(timeout=CHECK_TIMEOUT_SECONDS, follow_redirects=True) as client:
            try:
                response = await client.get(self.api_url, headers=headers)
            except httpx.HTTPError as exc:
                raise RuntimeError(f"The release host could not be reached: {exc}") from exc

        if response.status_code == 404:
            raise RuntimeError(
                f"{self._repo} has no releases, or is not a repository this panel can see."
            )
        if response.status_code in (403, 429):
            raise RuntimeError(
                "The release host is rate limiting this address; the next check will try again."
            )
        if response.status_code != 200:
            raise RuntimeError(f"The release host answered HTTP {response.status_code}.")

        try:
            body = response.json()
        except ValueError as exc:
            raise RuntimeError("The release host's answer could not be read.") from exc

        tag = str(body.get("tag_name") or "").strip()
        if not tag:
            raise RuntimeError("The release host named no version.")

        notes = str(body.get("body") or "")
        if len(notes) > NOTES_LIMIT:
            notes = notes[:NOTES_LIMIT] + "\n..."
        return {
            "version": tag,
            "name": str(body.get("name") or "").strip(),
            "url": str(body.get("html_url") or ""),
            "published_at": str(body.get("published_at") or ""),
            "notes": notes,
        }

    def _snapshot(self, *, enabled: bool) -> dict[str, Any]:
        current = get_version()
        latest_version = self._latest.get("version", "")
        out: dict[str, Any] = {
            "current_version": current,
            "latest": {
                "version": latest_version,
                "name": self._latest.get("name", ""),
                "url": self._latest.get("url", ""),
                "published_at": self._latest.get("published_at", ""),
                "notes": self._latest.get("notes", ""),
            },
            "update_available": False,
            "checked_at": self._checked_wall,
            "checking": self._checking,
            "error": self._error,
            "note": "",
            "source": self._repo,
            "enabled": enabled,
        }
        if not latest_version:
            return out

        out["update_available"] = is_newer(current, latest_version)
        if out["update_available"]:
            return out

        running = parse_version(current)
        if running is None or not running.is_release:
            # A "no" that is not "you are up to date" is worth saying out loud:
            # the two look identical from a footer showing a version number.
            out["note"] = (
                "This build did not come from a release, so it cannot be compared against one."
            )
        return out


# ---------------------------------------------------------------------------
# applying
# ---------------------------------------------------------------------------


class UpdateUnavailable(RuntimeError):
    """This installation cannot update itself, carrying the reason why."""


class UpdateAlreadyRunning(RuntimeError):
    pass


class UpdateApplier:
    """Starts an update, and reports on the one it started.

    The state of a run cannot be held in memory: the process that starts an
    update is not the process that reports on it, because the update replaces
    it. So it is written to a file before the launch, and the outcome is read
    back from the transient unit -- which outlives the restart -- or, when that
    unit is gone entirely, inferred from whether the running version changed.
    """

    def __init__(self) -> None:
        self._data_dir = Path(settings.data_dir)
        self._state_path = self._data_dir / "update-state.json"
        self._log_path = self._data_dir / "update.log"
        self._lock = asyncio.Lock()

    # -- capability ---------------------------------------------------------

    def unavailable_reason(self) -> str | None:
        """Why the update button would not work here, or None when it would.

        Every reason is a real installation: a development panel run from a
        checkout, a container with no systemd, an install whose CLI was removed.
        """
        if not under_systemd():
            return (
                "This panel is not running under systemd, so it cannot restart itself into a "
                "new version. Update it the way it was installed."
            )
        if shutil.which("systemd-run") is None:
            return (
                "systemd-run was not found on this host, and the update has to run outside the "
                "panel's own service to survive the restart in the middle of it."
            )
        if not Path(settings.cli_path).exists():
            return (
                f"The {Path(settings.cli_path).name} command-line tool is not installed, and it is "
                "what runs the installer. Reinstall it, or update the panel from a shell."
            )
        if hasattr(os, "geteuid") and os.geteuid() != 0:
            return "The panel is not running as root, so it cannot install a new version."
        if not os.access(self._data_dir, os.W_OK):
            return f"{self._data_dir} is not writable, so an update could not be recorded."
        return None

    # -- state --------------------------------------------------------------

    def _read(self) -> dict[str, Any]:
        try:
            return json.loads(self._state_path.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            return {"stage": "idle"}

    def _write(self, state: dict[str, Any]) -> None:
        try:
            self._data_dir.mkdir(parents=True, exist_ok=True)
            self._state_path.write_text(json.dumps(state), encoding="utf-8")
        except OSError as exc:  # pragma: no cover - a read-only data dir
            logger.warning("could not record the update state: %s", exc)

    def _log_tail(self) -> list[str]:
        try:
            lines = self._log_path.read_text(encoding="utf-8", errors="replace").splitlines()
        except OSError:
            return []
        return lines[-LOG_TAIL_LINES:]

    async def state(self) -> dict[str, Any]:
        async with self._lock:
            resolved = dict(await self._resolve(self._read()))
        resolved["log"] = self._log_tail()
        return resolved

    # -- starting -----------------------------------------------------------

    async def start(self, version: str | None, started_by: str) -> dict[str, Any]:
        reason = self.unavailable_reason()
        if reason:
            raise UpdateUnavailable(reason)

        async with self._lock:
            current = await self._resolve(self._read())
            if current.get("stage") == "running":
                raise UpdateAlreadyRunning(
                    "An update is already running. Watch this one rather than starting a second."
                )

            target = (version or "").strip() or "latest"
            if target != "latest" and parse_version(target) is None:
                raise ValueError(f"{target} is not a version this panel can install.")

            # The previous run left its unit loaded on purpose, so its result
            # could be read after the restart. It has been read by now, and
            # clearing it is what frees the name for this run.
            await self._clear_unit()
            self._truncate_log()

            state = {
                "stage": "running",
                "target_version": target,
                "from_version": get_version(),
                "started_at": _now_iso(),
                "finished_at": "",
                "error": "",
                "unit": UPDATE_UNIT,
                "started_by": started_by,
            }
            # Written before the launch, not after: the installer replaces this
            # process, and a state file written afterwards can lose that race.
            self._write(state)

            try:
                await self._launch(target)
            except Exception as exc:  # noqa: BLE001
                state["stage"] = "failed"
                state["finished_at"] = _now_iso()
                state["error"] = str(exc)
                self._write(state)
                raise

            out = dict(state)
            out["log"] = self._log_tail()
            return out

    def _truncate_log(self) -> None:
        try:
            self._data_dir.mkdir(parents=True, exist_ok=True)
            self._log_path.write_text("", encoding="utf-8")
        except OSError:
            pass

    async def _launch(self, target: str) -> None:
        """Start the transient unit, with the installer's output captured.

        Redirecting a transient unit's output to a file needs systemd 240; on
        anything older the properties are refused outright, so the run is
        retried without them and the journal becomes the only record.
        """
        install_argv = [settings.cli_path, "update", "--yes", "--version", target]

        code, output = await _run([*self._unit_argv(redirect=True), *install_argv])
        if code == 0:
            return
        logger.warning("starting the update with redirected output failed: %s", output.strip())

        await self._clear_unit()
        code, output = await _run([*self._unit_argv(redirect=False), *install_argv])
        if code != 0:
            raise RuntimeError(
                f"The update could not be started: {output.strip() or 'systemd-run failed'}"
            )

    def _unit_argv(self, *, redirect: bool) -> list[str]:
        argv = [
            "systemd-run",
            f"--unit={UPDATE_UNIT}",
            "--description=PasarGuard Manager update",
            # The unit stays loaded after the command exits, which is what lets
            # the panel -- restarted by that very command -- come back and read
            # whether it worked. Without this a successful transient unit is
            # collected the moment it ends, and the result goes with it.
            "--remain-after-exit",
        ]
        if redirect:
            argv += [
                f"--property=StandardOutput=append:{self._log_path}",
                f"--property=StandardError=append:{self._log_path}",
            ]
        return argv

    async def _clear_unit(self) -> None:
        await _run(["systemctl", "stop", UPDATE_UNIT])
        await _run(["systemctl", "reset-failed", UPDATE_UNIT])

    # -- resolving ----------------------------------------------------------

    async def _resolve(self, state: dict[str, Any]) -> dict[str, Any]:
        """Decide what became of a run that is still marked running."""
        if state.get("stage") != "running":
            return state

        unit = await self._unit_status()
        if unit["loaded"] and unit["active"]:
            if self._started_long_ago(state):
                return self._finish(
                    state,
                    "failed",
                    "The update has been running for longer than half an hour. Check the log "
                    "below, and the panel's service.",
                )
            return state

        if unit["loaded"] and unit["failed"]:
            detail = unit["result"] or "the installer exited non-zero"
            return self._finish(state, "failed", f"The installer did not finish: {detail}.")

        if unit["loaded"] and unit["exited"]:
            if unit["status"] == 0:
                return self._finish(state, "succeeded", "")
            return self._finish(
                state, "failed", f"The installer exited with status {unit['status']}."
            )

        # The unit is not there at all: it never started, the host rebooted, or
        # somebody reset it. The version is the only evidence left, and it is
        # good evidence -- this process is the one the installer would have
        # replaced.
        if get_version() != state.get("from_version"):
            return self._finish(state, "succeeded", "")
        if self._started_long_ago(state):
            return self._finish(
                state,
                "failed",
                "The update service is no longer there and the panel is still on the same version.",
            )
        return state

    def _started_long_ago(self, state: dict[str, Any]) -> bool:
        try:
            started = datetime.fromisoformat(str(state.get("started_at")))
        except (TypeError, ValueError):
            return False
        if started.tzinfo is None:
            started = started.replace(tzinfo=timezone.utc)
        return (datetime.now(timezone.utc) - started).total_seconds() > MAX_RUN_SECONDS

    def _finish(self, state: dict[str, Any], stage: str, reason: str) -> dict[str, Any]:
        """Write the terminal state once, so the next caller reads a decision.

        It also survives the restart, which is the only reason the browser can
        report the outcome of an update at all.
        """
        state = dict(state)
        state["stage"] = stage
        state["finished_at"] = _now_iso()
        state["error"] = "" if stage == "succeeded" else reason
        self._write(state)
        return state

    async def _unit_status(self) -> dict[str, Any]:
        code, output = await _run(
            [
                "systemctl",
                "show",
                UPDATE_UNIT,
                "--property=LoadState",
                "--property=ActiveState",
                "--property=SubState",
                "--property=Result",
                "--property=ExecMainStatus",
            ]
        )
        values: dict[str, str] = {}
        if code == 0:
            for line in output.splitlines():
                key, _, value = line.partition("=")
                values[key.strip()] = value.strip()

        load = values.get("LoadState", "")
        active = values.get("ActiveState", "")
        sub = values.get("SubState", "")
        result = values.get("Result", "")
        try:
            status = int(values.get("ExecMainStatus") or 0)
        except ValueError:
            status = 0
        return {
            "loaded": load == "loaded",
            "active": active == "active" and sub != "exited",
            "exited": sub == "exited" or active == "inactive",
            "failed": active == "failed",
            "result": "" if result in ("", "success") else result,
            "status": status,
        }


async def restart_service(delay_seconds: int = 2) -> None:
    """Restart the panel's own service, from inside it.

    Same problem as an update and the same answer: a restart issued as a child
    of this service would be killed by the restart it asked for. The delay is
    what gives the response carrying "restarting now" time to reach the browser
    before the connection carrying it is closed.
    """
    if not under_systemd():
        raise UpdateUnavailable(
            "This panel is not running under systemd, so it cannot restart itself."
        )
    if shutil.which("systemd-run") is None:
        raise UpdateUnavailable(
            "systemd-run was not found on this host, so the panel cannot restart itself."
        )

    await _run(["systemctl", "reset-failed", RESTART_UNIT])
    code, output = await _run(
        [
            "systemd-run",
            f"--unit={RESTART_UNIT}",
            "--collect",
            f"--on-active={max(1, delay_seconds)}s",
            "--description=PasarGuard Manager restart",
            "systemctl",
            "restart",
            settings.service_name,
        ]
    )
    if code != 0:
        raise UpdateUnavailable(
            f"The restart could not be scheduled: {output.strip() or 'systemd-run failed'}"
        )


async def service_status() -> dict[str, Any]:
    """What systemd says about the panel's own unit, for the Settings page."""
    if not under_systemd():
        return {"managed": False, "active": "", "sub": "", "since": "", "unit": settings.service_name}
    code, output = await _run(
        [
            "systemctl",
            "show",
            settings.service_name,
            "--property=ActiveState",
            "--property=SubState",
            "--property=ActiveEnterTimestamp",
        ]
    )
    values: dict[str, str] = {}
    if code == 0:
        for line in output.splitlines():
            key, _, value = line.partition("=")
            values[key.strip()] = value.strip()
    return {
        "managed": bool(values.get("ActiveState")),
        "active": values.get("ActiveState", ""),
        "sub": values.get("SubState", ""),
        "since": values.get("ActiveEnterTimestamp", ""),
        "unit": settings.service_name,
    }


async def _run(argv: list[str]) -> tuple[int, str]:
    """Run a command, never raising. Returns (exit code, combined output).

    A missing binary is reported as a non-zero exit rather than an exception,
    because every caller here treats "it did not work" the same way regardless
    of which of the two happened.
    """
    try:
        proc = await asyncio.create_subprocess_exec(
            *argv,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT,
        )
    except (OSError, ValueError) as exc:
        return 127, str(exc)
    try:
        stdout, _ = await asyncio.wait_for(proc.communicate(), timeout=30)
    except asyncio.TimeoutError:
        proc.kill()
        return 124, "the command did not finish in time"
    return proc.returncode or 0, (stdout or b"").decode("utf-8", "replace")


#: One checker and one applier per process. Both hold state that must not be
#: duplicated: the cache, and the lock that stops two operators starting two
#: installers at the same moment.
checker = UpdateChecker()
applier = UpdateApplier()
