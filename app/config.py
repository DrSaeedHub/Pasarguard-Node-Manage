"""Application configuration.

There is no configuration file to write. Everything here has a working default,
so a fresh checkout and a fresh install both start with nothing but the command
that started them.

What *can* be set comes from real environment variables, which is what systemd
hands the service from ``/etc/pasarguard-manager.env``. That file holds only
deployment facts -- where the data lives, what the service is called, which
repository to follow -- and never a secret or a password: those are generated on
first start (see :mod:`app.secrets_store`) or changed from the panel and the
``pgm`` command, both of which write to the database.
"""
from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

# app/config.py -> app -> <application root>
APP_ROOT = Path(__file__).resolve().parents[1]


class Settings(BaseSettings):
    """Runtime settings, every one of them optional."""

    # Deliberately no env_file: configuration is environment variables or
    # defaults, so there is no file for an operator to get wrong, and no file
    # that has to exist before the panel will start.
    model_config = SettingsConfigDict(env_file=None, extra="ignore")

    # --- storage ---
    # Everything the panel owns lives in one directory, and the database is one
    # file inside it. Backing the panel up is copying that directory.
    #
    # The default is inside the checkout, which is what makes `python run.py`
    # work with no setup; the installer overrides it with /var/lib.
    data_dir: str = str(APP_ROOT / "data")
    # An explicit path to the database file. Empty means "manager.db inside the
    # data directory", which is what every real installation uses.
    db_path: str = ""

    # --- Ports / hosts ---
    backend_host: str = "0.0.0.0"
    backend_port: int = 8000
    frontend_port: int = 5173

    # --- Where the panel serves ---
    # A secret URL prefix the whole application is mounted under; empty serves it
    # at the root. This is a *seed*: the live value lives in the database,
    # because the service runs with ProtectSystem=full and cannot write /etc, so
    # a change made from the Settings page could never be written back here.
    # See :mod:`app.settings_store` for how the two are reconciled.
    web_path: str = ""

    # --- Security ---
    # Both of these are normally empty and generated on first start. They exist
    # as settings only so a developer can pin them, and so an operator restoring
    # a backup can supply the passphrase the backup was encrypted with.
    #
    # secret_key signs login sessions; changing it signs everybody out.
    secret_key: str = ""
    # encryption_passphrase derives the key that encrypts stored panel
    # passwords, node API keys and SSH credentials. Changing it makes every one
    # of them unreadable.
    encryption_passphrase: str = ""
    access_token_expire_minutes: int = 60 * 24 * 7  # 7 days

    # --- Installed layout (set by the installer; harmless defaults for a checkout) ---
    # The systemd unit the installer created, which is what an update restarts.
    service_name: str = "pasarguard-manager"
    # The management CLI. It is what actually runs the installer during an
    # update; the panel only launches it.
    cli_path: str = "/usr/local/bin/pgm"
    # Where the installer recorded what this host was installed from.
    cli_env_path: str = "/usr/local/share/pasarguard-manager/cli.env"
    # The environment file systemd hands the service, named here so the Settings
    # page can point an operator at it.
    env_file_path: str = "/etc/pasarguard-manager.env"
    # The repository whose releases this installation follows. A fork installed
    # from its own releases checks its own, because the installer records it.
    release_repo: str = "DrSaeedHub/Pasarguard-Node-Manage"

    # --- Behaviour ---
    # Verify TLS certificates when talking to PasarGuard panels by default.
    default_verify_ssl: bool = False
    # CORS origins for the dev frontend (Vite).
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    # Check the release host for a newer version on a schedule. Turning this off
    # leaves the button; what stops is the panel reaching out by itself.
    update_check_enabled: bool = True
    update_check_interval_hours: int = 6

    @property
    def data_path(self) -> Path:
        return Path(self.data_dir).expanduser()

    @property
    def database_file(self) -> Path:
        """The one file the whole panel is stored in."""
        if self.db_path:
            return Path(self.db_path).expanduser()
        return self.data_path / "manager.db"

    @property
    def sqlalchemy_url(self) -> str:
        """SQLAlchemy async URL for the application database.

        SQLite takes a path rather than a host and a set of credentials, which
        is the whole reason the installer no longer has a database to set up.
        """
        return f"sqlite+aiosqlite:///{self.database_file.as_posix()}"

    @property
    def normalised_web_path(self) -> str:
        """The seed web path with any surrounding slashes removed."""
        return self.web_path.strip().strip("/")

    @property
    def cors_origin_list(self) -> list[str]:
        # Always allow the dev frontend on its configured port, plus any extras.
        origins = [
            f"http://localhost:{self.frontend_port}",
            f"http://127.0.0.1:{self.frontend_port}",
        ]
        origins += [o.strip() for o in self.cors_origins.split(",") if o.strip()]
        # de-dupe, preserve order
        return list(dict.fromkeys(origins))


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
