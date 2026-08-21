"""SSH automation for installing and uninstalling PasarGuard nodes.

Two-step server flow (matches the official CLI):

  1. Install the ``pg-node`` CLI once:
       bash -c "$(curl -sL .../pg-node.sh)" @ install-script
  2. Install a named node instance:
       pg-node install --name <name>

Step 2 is interactive. The installer reads its prompts from **stdin** (plain
``read -p``), so we drive it expect-style: answer each prompt as it appears and,
when a chosen port is already in use, bump it by +10 and retry ("smart port
selection"). Ports can therefore shift, so afterwards we read the authoritative
values back from ``/opt/<name>/.env`` and the certificate from
``/var/lib/<name>/certs/ssl_cert.pem``.

Uninstall:
       pg-node uninstall --name <name>      (answers: y, then y/n for data files)
"""
from __future__ import annotations

import asyncio
import logging
import re
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field
from typing import Optional

import asyncssh

logger = logging.getLogger(__name__)

# Strip terminal colour / control sequences so logs are readable and prompt
# matching is reliable.
_ANSI = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]")


def _clean(text: str) -> str:
    return _ANSI.sub("", text).replace("\r", "")

INSTALL_SCRIPT_URL = "https://github.com/PasarGuard/scripts/raw/main/pg-node.sh"
PG_NODE_BIN = "/usr/local/bin/pg-node"
DATA_DIR = "/var/lib"   # /var/lib/<name>
APP_DIR = "/opt"        # /opt/<name>

ProgressCb = Callable[[str], Awaitable[None]]

# Prompt patterns (matched against the trailing, not-yet-newline-terminated tail).
_P_CERT_OWN = re.compile(r"use your own public certificate instead\?\s*\(Y/n\):\s*$", re.I)
_P_SAN = re.compile(r"additional SAN entries.*:\s*$", re.I | re.S)
_P_API_KEY = re.compile(r"Enter your API Key.*:\s*$", re.I | re.S)
_P_REST = re.compile(r"use REST protocol instead\?\s*\(Y/n\):\s*$", re.I)
_P_SERVICE_PORT = re.compile(r"Enter the SERVICE_PORT \(default \d+\):\s*$", re.I)
_P_API_PORT = re.compile(r"Enter the API_PORT for node service \(default \d+\):\s*$", re.I)
_P_SYSTEMD = re.compile(r"install and start the systemd service.*\(Y/n\):\s*$", re.I | re.S)
_P_OVERRIDE = re.compile(r"override the previous installation\?\s*\(y/n\)\s*$", re.I)
# Full-line signals
_P_IN_USE = re.compile(r"Port (\d+) is already in use", re.I)
_P_ALREADY = re.compile(r"node is already installed", re.I)


@dataclass
class SshTarget:
    host: str
    port: int = 22
    username: str = "root"
    password: Optional[str] = None
    private_key: Optional[str] = None
    key_passphrase: Optional[str] = None


@dataclass
class InstallResult:
    ok: bool
    api_key: Optional[str] = None
    server_ca: Optional[str] = None
    service_port: Optional[int] = None
    api_port: Optional[int] = None
    connection_type: Optional[str] = None
    exit_status: Optional[int] = None
    log: str = ""
    error: Optional[str] = None


@dataclass
class PreflightResult:
    """What we learned about a server before committing to an install."""
    ok: bool
    error: Optional[str] = None
    username: Optional[str] = None
    is_root: bool = False
    can_sudo: bool = False
    has_docker: bool = False
    has_cli: bool = False
    name_in_use: bool = False
    busy_ports: list[int] = field(default_factory=list)
    os_name: Optional[str] = None
    warnings: list[str] = field(default_factory=list)


@dataclass
class CommandResult:
    ok: bool
    exit_status: Optional[int]
    log: str = ""
    error: Optional[str] = None


def _connect_kwargs(target: SshTarget) -> dict:
    kwargs: dict = {
        "host": target.host,
        "port": target.port,
        "username": target.username,
        "known_hosts": None,  # arbitrary new VPS hosts; we don't pin keys
        "connect_timeout": 30,
    }
    if target.private_key:
        key = asyncssh.import_private_key(target.private_key, passphrase=target.key_passphrase or None)
        kwargs["client_keys"] = [key]
        if target.password:
            kwargs["password"] = target.password
    else:
        kwargs["password"] = target.password or ""
    return kwargs


def _sudo(target: SshTarget, command: str) -> str:
    if target.username.strip() == "root":
        return command
    return f"sudo -S -p '' {command}"


async def _safe_drain(proc) -> None:
    try:
        await proc.stdin.drain()
    except Exception:  # noqa: BLE001
        pass


def _is_domain(address: str) -> bool:
    """True for domain names (need a SAN entry); False for bare IPs."""
    a = address.strip()
    if ":" in a:  # IPv6
        return False
    return bool(re.search(r"[A-Za-z]", a)) and "." in a


async def _stream_simple(
    conn: asyncssh.SSHClientConnection,
    command: str,
    on_progress: Optional[ProgressCb],
    timeout: float,
) -> tuple[int | None, str]:
    """Run a non-interactive command (plain pipe) streaming whole lines."""
    out: list[str] = []
    async with conn.create_process(command, stderr=asyncssh.STDOUT, term_type=None) as proc:
        buf = ""
        while True:
            try:
                data = await asyncio.wait_for(proc.stdout.read(2048), timeout=timeout)
            except asyncio.TimeoutError:
                break
            if not data:
                break
            out.append(data)
            buf += _clean(data)
            while "\n" in buf:
                line, buf = buf.split("\n", 1)
                if on_progress and line.strip():
                    await on_progress(line.rstrip())
        await proc.wait_closed()
        return proc.exit_status, "".join(out)


async def _drive_install(
    conn: asyncssh.SSHClientConnection,
    command: str,
    *,
    node_name: str,
    san_entry: str,
    api_key: str,
    use_rest: bool,
    service_port: int,
    api_port: int,
    smart_ports: bool,
    force_reinstall: bool,
    on_progress: Optional[ProgressCb],
    timeout: float = 1800.0,
) -> tuple[int | None, str, Optional[str]]:
    """Run ``pg-node install`` and answer its prompts as they appear.

    Runs under a **PTY** so the installer's ``read -p`` prompts are actually
    displayed (bash only prints them to a terminal) and output is flushed
    immediately. Returns (exit_status, full_log, error_message_or_None).
    """
    out: list[str] = []
    svc = service_port
    apiport = api_port
    current_field: Optional[str] = None  # "service" | "api"
    abort_error: Optional[str] = None
    saw_already_installed = False
    max_silence = 480.0  # seconds with no output before we declare it stuck

    async def emit(line: str) -> None:
        if on_progress and line.strip():
            await on_progress(line.rstrip())

    # PTY: term_type set => prompts display; wide size so prompts never wrap.
    async with conn.create_process(
        command, stdin=asyncssh.PIPE, term_type="xterm", term_size=(240, 60)
    ) as proc:
        buf = ""
        emitted_upto = 0  # index in buf of last emitted newline
        last_data = time.monotonic()
        next_heartbeat = 45.0

        async def send(value: str, what: str) -> None:
            nonlocal buf, emitted_upto
            await emit(f"[manager] prompt: {what} → sending {value!r}")
            proc.stdin.write(value + "\n")
            try:
                await proc.stdin.drain()
            except Exception:  # noqa: BLE001
                pass
            # Neutralise the answered prompt so its tail can't match again.
            buf += "\n"
            emitted_upto = len(buf)

        while True:
            try:
                data = await asyncio.wait_for(proc.stdout.read(1024), timeout=20)
            except asyncio.TimeoutError:
                silence = time.monotonic() - last_data
                if silence > max_silence:
                    abort_error = (
                        f"No output for {int(silence)}s — the installer looks stuck. "
                        f"Last output:\n{_clean(buf)[-600:]}"
                    )
                    try:
                        proc.terminate()
                    except Exception:  # noqa: BLE001
                        pass
                    break
                if silence >= next_heartbeat:
                    await emit(f"[manager] …still working ({int(silence)}s with no new output)")
                    next_heartbeat = silence + 45.0
                continue
            if not data:
                break
            last_data = time.monotonic()
            next_heartbeat = 45.0
            out.append(data)
            buf += _clean(data)

            # Emit any newly completed lines (skip the unfinished tail / prompts).
            while True:
                nl = buf.find("\n", emitted_upto)
                if nl == -1:
                    break
                line = buf[emitted_upto:nl]
                emitted_upto = nl + 1
                await emit(line)
                if _P_ALREADY.search(line):
                    saw_already_installed = True
                m = _P_IN_USE.search(line)
                if m and current_field:
                    if smart_ports:
                        if current_field == "service":
                            svc += 10
                            await emit(f"[manager] port {m.group(1)} in use → trying {svc}")
                        else:
                            apiport += 10
                            await emit(f"[manager] port {m.group(1)} in use → trying {apiport}")
                    else:
                        abort_error = (
                            f"Port {m.group(1)} is already in use on the server. "
                            "Enable smart port selection or choose a free port."
                        )

            tail = buf[emitted_upto:]

            if abort_error:
                try:
                    proc.stdin.write_eof()
                    proc.terminate()
                except Exception:  # noqa: BLE001
                    pass
                break

            # Answer whichever prompt the tail currently is.
            if _P_OVERRIDE.search(tail):
                if force_reinstall:
                    await send("y", "override the existing install")
                else:
                    await send("n", "override existing install")
                    abort_error = (
                        f"A node named '{node_name}' is already installed on this server. "
                        "Retry with 'Reinstall over the existing node' enabled, or "
                        "choose a different server install name."
                    )
            elif _P_CERT_OWN.search(tail):
                await send("n", "use your own certificate")
            elif _P_SAN.search(tail):
                await send(san_entry, "additional SAN entries")
            elif _P_API_KEY.search(tail):
                await send(api_key, "API key (blank = auto-generate)")
            elif _P_REST.search(tail):
                await send("y" if use_rest else "n", "use REST instead of gRPC")
            elif _P_SERVICE_PORT.search(tail):
                current_field = "service"
                await send(str(svc), "SERVICE_PORT")
            elif _P_SYSTEMD.search(tail):
                await send("y", "install systemd service")
            elif _P_API_PORT.search(tail):
                current_field = "api"
                await send(str(apiport), "API_PORT")

        await proc.wait_closed()
        await emit(f"[manager] installer exited with status {proc.exit_status}")
        if abort_error is None and saw_already_installed and proc.exit_status not in (0, None):
            abort_error = (
                f"A node named '{node_name}' is already installed on this server. "
                "Retry with 'Reinstall over the existing node' enabled, or "
                "choose a different server install name."
            )
        return proc.exit_status, "".join(out), abort_error


def _parse_env(text: str) -> dict[str, str]:
    """Parse simple KEY= value lines from a node .env file."""
    values: dict[str, str] = {}
    for raw in text.splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        key, _, val = line.partition("=")
        values[key.strip()] = val.strip().strip('"').strip("'")
    return values


async def install_node(
    target: SshTarget,
    *,
    name: str,
    address: str,
    service_port: int,
    api_port: int,
    use_rest: bool,
    api_key: str,
    smart_ports: bool = True,
    force_reinstall: bool = False,
    on_progress: Optional[ProgressCb] = None,
) -> InstallResult:
    """Install the ``pg-node`` CLI then a named node, returning its credentials."""
    san_entry = address if _is_domain(address) else ""
    try:
        async with await asyncssh.connect(**_connect_kwargs(target)) as conn:
            if on_progress:
                await on_progress(f"[manager] Connected to {target.host}:{target.port} as {target.username}")
                await on_progress(
                    f"[manager] plan: name={name} address={address} ports={service_port}/{api_port} "
                    f"protocol={'rest' if use_rest else 'grpc'} smart_ports={smart_ports} "
                    f"force_reinstall={force_reinstall}"
                )

            # Step 1 — install the CLI (idempotent; replaces if present).
            cli_cmd = _sudo(target, f'bash -c "$(curl -sL {INSTALL_SCRIPT_URL})" @ install-script')
            if on_progress:
                await on_progress(f"[manager] $ {cli_cmd}")
            status, cli_log = await _stream_simple(conn, cli_cmd, on_progress, timeout=600)
            if status not in (0, None):
                return InstallResult(ok=False, exit_status=status, log=cli_log,
                                     error=f"Installing the pg-node CLI failed (exit {status})")
            if on_progress:
                await on_progress("[manager] CLI installed")

            # Step 2 — install the named node, driving the prompts.
            install_cmd = _sudo(target, f"{PG_NODE_BIN} install --name {name}")
            if on_progress:
                await on_progress(f"[manager] $ {install_cmd}  (this can take a few minutes)")
            status, inst_log, drive_err = await _drive_install(
                conn, install_cmd,
                node_name=name, san_entry=san_entry, api_key=api_key, use_rest=use_rest,
                service_port=service_port, api_port=api_port, smart_ports=smart_ports,
                force_reinstall=force_reinstall,
                on_progress=on_progress,
            )
            full_log = cli_log + "\n" + inst_log
            if drive_err:
                return InstallResult(ok=False, exit_status=status, log=full_log, error=drive_err)
            if status not in (0, None):
                return InstallResult(ok=False, exit_status=status, log=full_log,
                                     error=f"Node installer exited with status {status}")

            # Read back authoritative values.
            if on_progress:
                await on_progress("[manager] Reading certificate and API key…")
            env_res = await conn.run(_sudo(target, f"cat {APP_DIR}/{name}/.env"), check=False)
            cert_res = await conn.run(
                _sudo(target, f"cat {DATA_DIR}/{name}/certs/ssl_cert.pem"), check=False
            )
            env = _parse_env(env_res.stdout or "")
            server_ca = (cert_res.stdout or "").strip()
            if "BEGIN CERTIFICATE" not in server_ca:
                return InstallResult(ok=False, exit_status=status, log=full_log,
                                     error="Install finished but the certificate could not be read")

            final_key = env.get("API_KEY") or api_key or None
            proto = (env.get("SERVICE_PROTOCOL") or ("rest" if use_rest else "grpc")).lower()
            try:
                svc_port = int(env.get("SERVICE_PORT", service_port))
            except ValueError:
                svc_port = service_port
            try:
                ap_port = int(env.get("API_PORT", api_port))
            except ValueError:
                ap_port = api_port

            if on_progress:
                await on_progress("[manager] Captured certificate and API key")
            return InstallResult(
                ok=True, api_key=final_key, server_ca=server_ca,
                service_port=svc_port, api_port=ap_port,
                connection_type="rest" if proto == "rest" else "grpc",
                exit_status=0, log=full_log,
            )
    except asyncssh.PermissionDenied as exc:
        return InstallResult(ok=False, error=f"SSH authentication failed: {exc}")
    except (OSError, asyncssh.Error) as exc:
        return InstallResult(ok=False, error=f"SSH error: {exc}")


async def uninstall_node(
    target: SshTarget,
    *,
    name: str,
    remove_node_data: bool = True,
    on_progress: Optional[ProgressCb] = None,
) -> CommandResult:
    """Run ``pg-node uninstall --name <name>``, answering its two prompts."""
    out: list[str] = []
    answered_confirm = False
    answered_data = False
    try:
        async with await asyncssh.connect(**_connect_kwargs(target)) as conn:
            if on_progress:
                await on_progress(f"[manager] Connected to {target.host}:{target.port} as {target.username}")
            command = _sudo(target, f"{PG_NODE_BIN} uninstall --name {name}")
            if on_progress:
                await on_progress(f"[manager] $ {command}")
            async with conn.create_process(
                command, stdin=asyncssh.PIPE, term_type="xterm", term_size=(240, 60)
            ) as proc:
                buf = ""
                emitted = 0
                last_data = time.monotonic()
                next_heartbeat = 45.0
                while True:
                    try:
                        data = await asyncio.wait_for(proc.stdout.read(1024), timeout=20)
                    except asyncio.TimeoutError:
                        silence = time.monotonic() - last_data
                        if silence > 300:
                            if on_progress:
                                await on_progress(f"[manager] no output for {int(silence)}s — aborting uninstall")
                            try:
                                proc.terminate()
                            except Exception:  # noqa: BLE001
                                pass
                            break
                        if silence >= next_heartbeat and on_progress:
                            await on_progress(f"[manager] …still working ({int(silence)}s with no new output)")
                            next_heartbeat = silence + 45.0
                        continue
                    if not data:
                        break
                    last_data = time.monotonic()
                    next_heartbeat = 45.0
                    out.append(data)
                    buf += _clean(data)
                    while True:
                        nl = buf.find("\n", emitted)
                        if nl == -1:
                            break
                        line = buf[emitted:nl]
                        emitted = nl + 1
                        if on_progress and line.strip():
                            await on_progress(line.rstrip())
                    tail = buf[emitted:]
                    if not answered_confirm and re.search(r"really want to uninstall.*\(y/n\)\s*$", tail, re.I):
                        if on_progress:
                            await on_progress("[manager] prompt: confirm uninstall → sending 'y'")
                        proc.stdin.write("y\n")
                        await _safe_drain(proc)
                        buf += "\n"
                        emitted = len(buf)
                        answered_confirm = True
                    elif not answered_data and re.search(r"remove node data files too.*\(y/n\)\s*$", tail, re.I):
                        ans = "y" if remove_node_data else "n"
                        if on_progress:
                            await on_progress(f"[manager] prompt: remove data files → sending {ans!r}")
                        proc.stdin.write(ans + "\n")
                        await _safe_drain(proc)
                        buf += "\n"
                        emitted = len(buf)
                        answered_data = True
                await proc.wait_closed()
                status = proc.exit_status
            if on_progress:
                await on_progress(f"[manager] uninstall exited with status {status}")
            ok = status in (0, None)
            return CommandResult(ok=ok, exit_status=status, log="".join(out),
                                 error=None if ok else f"Uninstall exited with status {status}")
    except asyncssh.PermissionDenied as exc:
        return CommandResult(ok=False, exit_status=None, error=f"SSH authentication failed: {exc}")
    except (OSError, asyncssh.Error) as exc:
        return CommandResult(ok=False, exit_status=None, error=f"SSH error: {exc}")


# One shell probe that answers every preflight question in a single round-trip.
_PREFLIGHT_SCRIPT = """
echo "PGM_USER=$(id -un)"
echo "PGM_UID=$(id -u)"
if [ "$(id -u)" = "0" ]; then echo "PGM_SUDO=root";
elif sudo -n true 2>/dev/null; then echo "PGM_SUDO=ok";
else echo "PGM_SUDO=no"; fi
if command -v docker >/dev/null 2>&1; then echo "PGM_DOCKER=yes"; else echo "PGM_DOCKER=no"; fi
if [ -x {cli} ]; then echo "PGM_CLI=yes"; else echo "PGM_CLI=no"; fi
if [ -d {app_dir}/{name} ]; then echo "PGM_NAME=yes"; else echo "PGM_NAME=no"; fi
echo "PGM_OS=$(uname -srm)"
echo "PGM_PORTS_BEGIN"
{{ ss -H -ltn 2>/dev/null || netstat -ltn 2>/dev/null; }} | awk '{{ print $4; print $5 }}'
echo "PGM_PORTS_END"
"""


def _listening_ports(block: str) -> set[int]:
    """Extract listening port numbers from the ss/netstat address column."""
    ports: set[int] = set()
    for token in block.split():
        # 0.0.0.0:22, [::]:22, *:62051 — the port is the trailing :<digits>
        m = re.search(r":(\d{1,5})$", token.strip())
        if m:
            port = int(m.group(1))
            if 0 < port < 65536:
                ports.add(port)
    return ports


async def preflight(
    target: SshTarget, *, name: str, service_port: int, api_port: int
) -> PreflightResult:
    """Check a server *before* installing: access, sudo, docker, name and ports.

    Everything here is advisory — the caller decides whether a warning should
    block the install. Failing to reach the server is the only hard error.
    """
    safe_name = re.sub(r"[^A-Za-z0-9._-]", "", name) or "pg-node"
    script = _PREFLIGHT_SCRIPT.format(cli=PG_NODE_BIN, app_dir=APP_DIR, name=safe_name)
    try:
        async with await asyncssh.connect(**_connect_kwargs(target)) as conn:
            res = await conn.run(script, check=False)
    except asyncssh.PermissionDenied as exc:
        return PreflightResult(ok=False, error=f"SSH authentication failed: {exc}")
    except (OSError, asyncssh.Error) as exc:
        return PreflightResult(ok=False, error=f"SSH error: {exc}")

    text = _clean(res.stdout or "")
    values: dict[str, str] = {}
    for line in text.splitlines():
        if line.startswith("PGM_") and "=" in line:
            key, _, val = line.partition("=")
            values[key.strip()] = val.strip()

    ports_block = ""
    if "PGM_PORTS_BEGIN" in text and "PGM_PORTS_END" in text:
        ports_block = text.split("PGM_PORTS_BEGIN", 1)[1].split("PGM_PORTS_END", 1)[0]
    listening = _listening_ports(ports_block)

    sudo = values.get("PGM_SUDO", "no")
    result = PreflightResult(
        ok=True,
        username=values.get("PGM_USER"),
        is_root=sudo == "root",
        can_sudo=sudo in ("root", "ok"),
        has_docker=values.get("PGM_DOCKER") == "yes",
        has_cli=values.get("PGM_CLI") == "yes",
        name_in_use=values.get("PGM_NAME") == "yes",
        busy_ports=sorted(p for p in (service_port, api_port) if p in listening),
        os_name=values.get("PGM_OS"),
    )

    if not result.can_sudo:
        result.warnings.append(
            f"'{result.username or target.username}' is not root and cannot sudo without a "
            "password — the installer will not be able to run."
        )
    if result.name_in_use:
        result.warnings.append(
            f"A node named '{safe_name}' already exists on this server ({APP_DIR}/{safe_name}). "
            "Pick another install name, or enable 'Reinstall over the existing node'."
        )
    if result.busy_ports:
        result.warnings.append(
            "Port(s) " + ", ".join(str(p) for p in result.busy_ports) + " are already in use. "
            "Smart port selection will move the node to the next free port."
        )
    if not result.has_docker:
        result.warnings.append("Docker is not installed yet — the installer will add it (slower first run).")
    return result


async def test_connection(target: SshTarget) -> CommandResult:
    """Verify we can SSH in and run a trivial command."""
    try:
        async with await asyncssh.connect(**_connect_kwargs(target)) as conn:
            res = await conn.run("echo pg-manager-ok && id", check=False)
            ok = "pg-manager-ok" in (res.stdout or "")
            return CommandResult(ok=ok, exit_status=res.exit_status, log=res.stdout or "")
    except asyncssh.PermissionDenied as exc:
        return CommandResult(ok=False, exit_status=None, error=f"SSH authentication failed: {exc}")
    except (OSError, asyncssh.Error) as exc:
        return CommandResult(ok=False, exit_status=None, error=f"SSH error: {exc}")
