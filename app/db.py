"""Database engine, session and code-first initialisation.

The database is a single SQLite file inside the data directory. That is the
whole reason the installer has nothing to set up: there is no server to start,
no role to create, no password to generate -- the file is created the first time
the panel opens it, and backing the panel up is copying the directory it lives
in.

``init_db()`` is safe to run on every startup and on both an empty and an
existing database: it creates the file and its parent directory if missing,
creates any missing tables, adds any columns a new release introduced, and seeds
the lookup tables idempotently.
"""
from __future__ import annotations

import logging
from collections.abc import AsyncGenerator

from sqlalchemy import event, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from .config import settings
from .lookups import ALL_LOOKUPS
from .models import Base

logger = logging.getLogger(__name__)

engine = create_async_engine(settings.sqlalchemy_url, future=True)
SessionLocal = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)


@event.listens_for(engine.sync_engine, "connect")
def _sqlite_pragmas(dbapi_connection, _record) -> None:  # pragma: no cover - driver glue
    """Turn on the two SQLite settings a small server actually wants.

    WAL lets a reader and a writer coexist, which for this app is the request
    reading the dashboard while a background job writes a node's progress;
    foreign_keys makes the relationships in the schema actually enforced, which
    SQLite otherwise leaves off for backwards compatibility.
    """
    cursor = dbapi_connection.cursor()
    try:
        cursor.execute("PRAGMA journal_mode=WAL")
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.execute("PRAGMA busy_timeout=5000")
    finally:
        cursor.close()


def _ensure_data_dir() -> None:
    """Create the directory the database file lives in."""
    settings.database_file.parent.mkdir(parents=True, exist_ok=True)


async def _create_tables() -> None:
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)


def _missing_columns_sync(conn) -> None:
    """Add any model columns that don't yet exist on an existing table.

    ``create_all`` creates missing *tables* but never alters existing ones, so
    this provides additive, code-first column migrations: every column declared
    on a model but absent from the live table is added with ``ALTER TABLE ... ADD
    COLUMN``. Only safe (nullable / server-default) additions are expected, which
    is all SQLite's limited ALTER supports anyway.
    """
    from sqlalchemy import inspect as sa_inspect
    from sqlalchemy.schema import CreateColumn

    inspector = sa_inspect(conn)
    existing_tables = set(inspector.get_table_names())
    for table in Base.metadata.sorted_tables:
        if table.name not in existing_tables:
            continue
        have = {c["name"] for c in inspector.get_columns(table.name)}
        for column in table.columns:
            if column.name in have:
                continue
            col_spec = CreateColumn(column).compile(dialect=conn.dialect)
            conn.execute(text(f'ALTER TABLE "{table.name}" ADD COLUMN {col_spec}'))
            logger.info("Added missing column %s.%s", table.name, column.name)


async def _ensure_columns() -> None:
    async with engine.begin() as conn:
        await conn.run_sync(_missing_columns_sync)


async def seed_lookups() -> None:
    """Insert any missing lookup rows. Never overwrites existing rows.

    ``ON CONFLICT DO NOTHING`` is SQLite's own upsert clause (3.24+, which every
    supported Python ships), so the same idempotent seed runs on every start.
    """
    async with engine.begin() as conn:
        for table, rows in ALL_LOOKUPS:
            id_col = f"{table}ID"
            title_col = f"{table}Title"
            desc_col = f"{table}Description"
            stmt = text(
                f'INSERT INTO "{table}" ("{id_col}", "{title_col}", "{desc_col}") '
                f"VALUES (:id, :title, :description) "
                f'ON CONFLICT ("{id_col}") DO NOTHING'
            )
            for _id, _title, _desc in rows:
                await conn.execute(stmt, {"id": _id, "title": _title, "description": _desc})


async def init_db() -> None:
    """Full code-first bootstrap: file -> tables -> columns -> lookup seeds."""
    _ensure_data_dir()
    await _create_tables()
    await _ensure_columns()
    await seed_lookups()
    logger.info("Database initialised (%s)", settings.database_file)


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    """FastAPI dependency that yields a request-scoped session."""
    async with SessionLocal() as session:
        yield session
