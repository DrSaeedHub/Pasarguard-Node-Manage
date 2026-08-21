"""One-command launcher for the PasarGuard Manager, for local development.

There is nothing to configure. The database is a SQLite file created under
``data/`` on first run, and the session and encryption keys are generated beside
it -- so this installs any missing dependencies, then starts the FastAPI app and
the Vite dev server together and streams both logs. Press Ctrl+C to stop both.

    python run.py            # dev: app + Vite dev server (default)
    python run.py --prod     # build the frontend, run the app only (serves it)
    python run.py --no-bootstrap   # skip the dependency install checks

On a server you would not use this at all -- the one-line installer sets up a
systemd service instead. This is the developer's convenience.
"""
from __future__ import annotations

import os
import shutil
import signal
import subprocess
import sys
import threading
from pathlib import Path

ROOT = Path(__file__).resolve().parent
# Monolithic layout: the Python package and the frontend both live under app/.
APP = ROOT / "app"
FRONTEND = APP / "web"
VENV = ROOT / ".venv"

IS_WIN = os.name == "nt"
RESET = "\033[0m"
C_API = "\033[38;5;141m"   # violet
C_WEB = "\033[38;5;79m"    # teal
C_SYS = "\033[38;5;245m"   # grey
C_ERR = "\033[38;5;203m"   # red

# Ports have plain defaults; override by exporting BACKEND_PORT / FRONTEND_PORT.
BACKEND_HOST = os.environ.get("BACKEND_HOST", "127.0.0.1")
BACKEND_PORT = os.environ.get("BACKEND_PORT", "8000")
FRONTEND_PORT = os.environ.get("FRONTEND_PORT", "5173")


def enable_ansi() -> None:
    if IS_WIN:
        os.system("")  # enables VT/ANSI escape processing in modern terminals


def say(msg: str, color: str = C_SYS) -> None:
    print(f"{color}[run]{RESET} {msg}", flush=True)


def die(msg: str) -> None:
    print(f"{C_ERR}[run] {msg}{RESET}", flush=True)
    sys.exit(1)


def venv_python() -> Path:
    return VENV / ("Scripts/python.exe" if IS_WIN else "bin/python")


def npm_exe() -> str | None:
    return shutil.which("npm.cmd") or shutil.which("npm") if IS_WIN else shutil.which("npm")


# --- bootstrap -------------------------------------------------------------

def ensure_backend() -> Path:
    py = venv_python()
    if not py.exists():
        say("Creating the Python virtual environment (.venv)...")
        subprocess.run([sys.executable, "-m", "venv", str(VENV)], check=True)
    probe = subprocess.run(
        [str(py), "-c", "import uvicorn, fastapi, aiosqlite, asyncssh"],
        capture_output=True,
    )
    if probe.returncode != 0:
        say("Installing dependencies (first run)...")
        subprocess.run([str(py), "-m", "pip", "install", "--upgrade", "pip"], check=True)
        subprocess.run(
            [str(py), "-m", "pip", "install", "-r", str(ROOT / "requirements.txt")], check=True
        )
    return py


def ensure_frontend(npm: str) -> None:
    if not (FRONTEND / "node_modules").is_dir():
        say("Installing frontend dependencies (first run)...")
        subprocess.run([npm, "install"], check=True, cwd=str(FRONTEND), shell=False)


# --- process management ----------------------------------------------------

def popen(cmd: list[str], cwd: Path, env: dict[str, str]) -> subprocess.Popen:
    kwargs: dict = dict(
        cwd=str(cwd),
        env=env,
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
        bufsize=1,
        text=True,
    )
    if IS_WIN:
        kwargs["creationflags"] = subprocess.CREATE_NEW_PROCESS_GROUP
    else:
        kwargs["start_new_session"] = True
    return subprocess.Popen(cmd, **kwargs)


def pump(proc: subprocess.Popen, prefix: str, color: str) -> None:
    assert proc.stdout is not None
    for line in iter(proc.stdout.readline, ""):
        sys.stdout.write(f"{color}{prefix}{RESET} {line.rstrip()}\n")
        sys.stdout.flush()


def terminate(proc: subprocess.Popen | None) -> None:
    if proc is None or proc.poll() is not None:
        return
    try:
        if IS_WIN:
            subprocess.run(["taskkill", "/PID", str(proc.pid), "/T", "/F"], capture_output=True)
        else:
            os.killpg(os.getpgid(proc.pid), signal.SIGTERM)
    except Exception:  # noqa: BLE001
        try:
            proc.terminate()
        except Exception:  # noqa: BLE001
            pass


# --- main ------------------------------------------------------------------

def main() -> None:
    enable_ansi()
    args = set(sys.argv[1:])
    prod = "--prod" in args
    do_bootstrap = "--no-bootstrap" not in args

    npm = npm_exe()
    py = ensure_backend() if do_bootstrap else venv_python()
    if not py.exists():
        die("The virtualenv was not found. Run without --no-bootstrap to create it.")

    procs: list[subprocess.Popen] = []
    threads: list[threading.Thread] = []

    base_env = os.environ.copy()
    base_env["BACKEND_HOST"] = BACKEND_HOST
    base_env["BACKEND_PORT"] = BACKEND_PORT
    base_env["FRONTEND_PORT"] = FRONTEND_PORT
    base_env["PYTHONUNBUFFERED"] = "1"

    # uvicorn resolves the import string against its working directory, so it
    # runs from the repo root where the `app` package is.
    def start_api(reload: bool) -> subprocess.Popen:
        cmd = [
            str(py), "-m", "uvicorn", "app.main:app",
            "--host", BACKEND_HOST, "--port", BACKEND_PORT,
        ]
        if reload:
            cmd.append("--reload")
        return popen(cmd, ROOT, base_env)

    try:
        if prod:
            if npm is None:
                die("npm not found on PATH -- install Node.js to build the frontend.")
            if do_bootstrap:
                ensure_frontend(npm)
            say("Building the frontend for production...")
            subprocess.run([npm, "run", "build"], check=True, cwd=str(FRONTEND), env=base_env)
            say(f"Starting the app on http://{BACKEND_HOST}:{BACKEND_PORT} (serving the built UI)...")
            api = start_api(reload=False)
            procs.append(api)
            threads.append(threading.Thread(target=pump, args=(api, "[app]", C_API), daemon=True))
            say(f"Open  ->  http://localhost:{BACKEND_PORT}")
        else:
            if npm is None:
                die("npm not found on PATH -- install Node.js to run the frontend.")
            if do_bootstrap:
                ensure_frontend(npm)
            say(f"Starting the app     ->  http://localhost:{BACKEND_PORT}")
            api = start_api(reload=True)
            procs.append(api)
            threads.append(threading.Thread(target=pump, args=(api, "[app]", C_API), daemon=True))

            say(f"Starting the frontend->  http://localhost:{FRONTEND_PORT}")
            web = popen([npm, "run", "dev"], FRONTEND, base_env)
            procs.append(web)
            threads.append(threading.Thread(target=pump, args=(web, "[web]", C_WEB), daemon=True))
            say(f"Open  ->  http://localhost:{FRONTEND_PORT}   (Ctrl+C to stop)")

        for t in threads:
            t.start()

        while True:
            for p in procs:
                code = p.poll()
                if code is not None:
                    say(f"A process exited (code {code}); shutting down...", C_ERR)
                    raise KeyboardInterrupt
            for t in threads:
                t.join(timeout=0.3)
    except KeyboardInterrupt:
        say("Stopping...")
    finally:
        for p in procs:
            terminate(p)
        say("Stopped.")


if __name__ == "__main__":
    main()
