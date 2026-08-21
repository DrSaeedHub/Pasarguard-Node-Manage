"""SQLAlchemy ORM models (code-first).

Naming follows the house style: PascalCase singular table names, ``<Table>ID``
primary keys, foreign keys reusing the referenced PK name, UTC audit timestamps
and ``IsDeleted`` soft-delete flags on every entity table. Categorical fields are
foreign keys into the seeded lookup tables defined in :mod:`app.lookups`.
"""
from __future__ import annotations

from datetime import datetime

from sqlalchemy import (
    BigInteger,
    Boolean,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    func,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    pass


# ---------------------------------------------------------------------------
# Lookup tables (fixed integer ids, seeded idempotently in app.db.seed_lookups)
# ---------------------------------------------------------------------------

class _Lookup:
    """Mixin shape for the <Dimension>Type lookup tables."""


class PanelStatusType(Base):
    __tablename__ = "PanelStatusType"
    PanelStatusTypeID: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    PanelStatusTypeTitle: Mapped[str] = mapped_column(Text, nullable=False)
    PanelStatusTypeDescription: Mapped[str | None] = mapped_column(Text)


class ConnectionType(Base):
    __tablename__ = "ConnectionType"
    ConnectionTypeID: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    ConnectionTypeTitle: Mapped[str] = mapped_column(Text, nullable=False)
    ConnectionTypeDescription: Mapped[str | None] = mapped_column(Text)


class NodeStatusType(Base):
    __tablename__ = "NodeStatusType"
    NodeStatusTypeID: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    NodeStatusTypeTitle: Mapped[str] = mapped_column(Text, nullable=False)
    NodeStatusTypeDescription: Mapped[str | None] = mapped_column(Text)


class SshAuthType(Base):
    __tablename__ = "SshAuthType"
    SshAuthTypeID: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    SshAuthTypeTitle: Mapped[str] = mapped_column(Text, nullable=False)
    SshAuthTypeDescription: Mapped[str | None] = mapped_column(Text)


class NodeProvisionStatusType(Base):
    __tablename__ = "NodeProvisionStatusType"
    NodeProvisionStatusTypeID: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    NodeProvisionStatusTypeTitle: Mapped[str] = mapped_column(Text, nullable=False)
    NodeProvisionStatusTypeDescription: Mapped[str | None] = mapped_column(Text)


class NodeEventType(Base):
    __tablename__ = "NodeEventType"
    NodeEventTypeID: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=False)
    NodeEventTypeTitle: Mapped[str] = mapped_column(Text, nullable=False)
    NodeEventTypeDescription: Mapped[str | None] = mapped_column(Text)


# ---------------------------------------------------------------------------
# Entity tables
# ---------------------------------------------------------------------------

class AppUser(Base):
    """A manager-panel login account (signup/login)."""
    __tablename__ = "AppUser"

    UserID: Mapped[int] = mapped_column(Integer, primary_key=True)
    Username: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    PasswordHash: Mapped[str] = mapped_column(Text, nullable=False)

    CreatedDate: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    UpdatedDate: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
    IsDeleted: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")

    panels: Mapped[list["Panel"]] = relationship(back_populates="owner")


class AppSetting(Base):
    """One row per settable knob: where the panel serves, how it updates.

    A key/value table rather than a column per setting, because these are not
    facts about an entity — they are the panel's own configuration, they arrive
    one at a time from a settings form, and a new one must not need a migration.

    Values are stored as text and interpreted by :mod:`app.settings_store`,
    which owns the defaults. A key that is absent is not an error; it means
    nobody has ever set it and the default applies.
    """

    __tablename__ = "AppSetting"

    AppSettingID: Mapped[int] = mapped_column(Integer, primary_key=True)
    SettingKey: Mapped[str] = mapped_column(String(128), nullable=False, unique=True, index=True)
    SettingValue: Mapped[str | None] = mapped_column(Text)

    CreatedDate: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    UpdatedDate: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


class Panel(Base):
    """A registered PasarGuard panel we manage."""
    __tablename__ = "Panel"

    PanelID: Mapped[int] = mapped_column(Integer, primary_key=True)
    UserID: Mapped[int] = mapped_column(ForeignKey("AppUser.UserID"), nullable=False, index=True)

    Name: Mapped[str] = mapped_column(String(128), nullable=False)
    BaseUrl: Mapped[str] = mapped_column(String(512), nullable=False)
    AdminUsername: Mapped[str] = mapped_column(String(128), nullable=False)
    AdminPasswordEncrypted: Mapped[str] = mapped_column(Text, nullable=False)
    VerifySsl: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")

    # Cached bearer token (encrypted) plus when we obtained it.
    TokenEncrypted: Mapped[str | None] = mapped_column(Text)
    TokenObtainedDate: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    PanelStatusTypeID: Mapped[int] = mapped_column(
        ForeignKey("PanelStatusType.PanelStatusTypeID"), default=10, server_default="10"
    )
    StatusMessage: Mapped[str | None] = mapped_column(Text)
    LastCheckedDate: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    CreatedDate: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    UpdatedDate: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
    IsDeleted: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")

    owner: Mapped["AppUser"] = relationship(back_populates="panels")
    nodes: Mapped[list["Node"]] = relationship(back_populates="panel")


class Server(Base):
    """SSH credentials for a server that hosts (or will host) a node."""
    __tablename__ = "Server"

    ServerID: Mapped[int] = mapped_column(Integer, primary_key=True)

    Host: Mapped[str] = mapped_column(String(256), nullable=False)
    SshPort: Mapped[int] = mapped_column(Integer, default=22, server_default="22")
    SshUsername: Mapped[str] = mapped_column(String(128), nullable=False, default="root")
    SshAuthTypeID: Mapped[int] = mapped_column(
        ForeignKey("SshAuthType.SshAuthTypeID"), default=10, server_default="10"
    )
    SshPasswordEncrypted: Mapped[str | None] = mapped_column(Text)
    SshPrivateKeyEncrypted: Mapped[str | None] = mapped_column(Text)
    SshKeyPassphraseEncrypted: Mapped[str | None] = mapped_column(Text)

    CreatedDate: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    UpdatedDate: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
    IsDeleted: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")


class Node(Base):
    """A node belonging to a panel, optionally installed by us over SSH."""
    __tablename__ = "Node"

    NodeID: Mapped[int] = mapped_column(Integer, primary_key=True)
    PanelID: Mapped[int] = mapped_column(ForeignKey("Panel.PanelID"), nullable=False, index=True)
    ServerID: Mapped[int | None] = mapped_column(ForeignKey("Server.ServerID"))

    # Id of this node on the PasarGuard panel (null until registered).
    PanelNodeID: Mapped[int | None] = mapped_column(Integer)
    # The slug passed to `pg-node install --name <…>` on the server (used for
    # paths, container/service names and uninstall). Null for manually-added nodes.
    ServerNodeName: Mapped[str | None] = mapped_column(String(128))

    Name: Mapped[str] = mapped_column(String(128), nullable=False)
    Address: Mapped[str] = mapped_column(String(256), nullable=False)
    Port: Mapped[int] = mapped_column(Integer, default=62050, server_default="62050")
    ApiPort: Mapped[int] = mapped_column(Integer, default=62051, server_default="62051")
    ConnectionTypeID: Mapped[int] = mapped_column(
        ForeignKey("ConnectionType.ConnectionTypeID"), default=10, server_default="10"
    )
    CoreConfigID: Mapped[int] = mapped_column(Integer, default=1, server_default="1")
    UsageCoefficient: Mapped[float] = mapped_column(Numeric(6, 2), default=1, server_default="1")
    KeepAlive: Mapped[int] = mapped_column(Integer, default=3600, server_default="3600")
    DataLimit: Mapped[int] = mapped_column(BigInteger, default=0, server_default="0")

    ApiKeyEncrypted: Mapped[str | None] = mapped_column(Text)
    ServerCa: Mapped[str | None] = mapped_column(Text)

    NodeStatusTypeID: Mapped[int] = mapped_column(
        ForeignKey("NodeStatusType.NodeStatusTypeID"), default=10, server_default="10"
    )
    NodeProvisionStatusTypeID: Mapped[int] = mapped_column(
        ForeignKey("NodeProvisionStatusType.NodeProvisionStatusTypeID"), default=10, server_default="10"
    )
    StatusMessage: Mapped[str | None] = mapped_column(Text)

    CreatedDate: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    UpdatedDate: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
    IsDeleted: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")

    panel: Mapped["Panel"] = relationship(back_populates="nodes")
    server: Mapped["Server | None"] = relationship()


class NodeEvent(Base):
    """Append-only audit log of node provisioning actions (install/uninstall)."""
    __tablename__ = "NodeEvent"

    NodeEventID: Mapped[int] = mapped_column(Integer, primary_key=True)
    NodeID: Mapped[int | None] = mapped_column(ForeignKey("Node.NodeID"), index=True)
    PanelID: Mapped[int | None] = mapped_column(ForeignKey("Panel.PanelID"))
    NodeEventTypeID: Mapped[int] = mapped_column(
        ForeignKey("NodeEventType.NodeEventTypeID"), nullable=False
    )
    Message: Mapped[str | None] = mapped_column(Text)
    IsSuccess: Mapped[bool | None] = mapped_column(Boolean)

    CreatedDate: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
