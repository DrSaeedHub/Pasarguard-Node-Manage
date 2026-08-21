"""Password hashing, JWT session tokens and at-rest encryption of secrets.

Stored secrets (panel admin passwords, node API keys, SSH credentials) are
encrypted with Fernet using a key derived from the encryption passphrase. Manager
login passwords are hashed with bcrypt (never reversible).

The two keys this uses -- the session-signing key and the encryption passphrase
-- are generated on first start and kept in the data directory; see
:mod:`app.secrets_store`. Nothing here needs a configuration file.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Any

import bcrypt
import jwt
from cryptography.fernet import Fernet, InvalidToken

from .config import settings
from .secrets_store import fernet_key, session_key

_fernet = Fernet(fernet_key())
_SESSION_KEY = session_key()
_ALGO = "HS256"


# --- manager login passwords (bcrypt) -------------------------------------

def hash_password(password: str) -> str:
    # bcrypt has a 72-byte input limit; encode and truncate defensively.
    pw = password.encode("utf-8")[:72]
    return bcrypt.hashpw(pw, bcrypt.gensalt()).decode("utf-8")


def verify_password(password: str, password_hash: str) -> bool:
    try:
        return bcrypt.checkpw(password.encode("utf-8")[:72], password_hash.encode("utf-8"))
    except (ValueError, TypeError):
        return False


# --- session JWTs ----------------------------------------------------------

def create_access_token(user_id: int, username: str) -> str:
    now = datetime.now(timezone.utc)
    payload: dict[str, Any] = {
        "sub": str(user_id),
        "username": username,
        "iat": now,
        "exp": now + timedelta(minutes=settings.access_token_expire_minutes),
    }
    return jwt.encode(payload, _SESSION_KEY, algorithm=_ALGO)


def decode_access_token(token: str) -> dict[str, Any] | None:
    try:
        return jwt.decode(token, _SESSION_KEY, algorithms=[_ALGO])
    except jwt.PyJWTError:
        return None


# --- at-rest secret encryption (Fernet) -----------------------------------

def encrypt_secret(plaintext: str | None) -> str | None:
    if plaintext is None:
        return None
    return _fernet.encrypt(plaintext.encode("utf-8")).decode("utf-8")


def decrypt_secret(ciphertext: str | None) -> str | None:
    if ciphertext is None:
        return None
    try:
        return _fernet.decrypt(ciphertext.encode("utf-8")).decode("utf-8")
    except InvalidToken:
        return None
