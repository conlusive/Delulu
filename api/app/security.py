"""Password hashing and session tokens. Nothing here touches the database."""

import hashlib
import secrets

from argon2 import PasswordHasher
from argon2.exceptions import InvalidHashError, VerificationError

_hasher = PasswordHasher()
# Checked when the email is unknown, so a wrong email costs the same time as a wrong password.
DUMMY_HASH = _hasher.hash("password-for-timing-only")


def hash_password(password: str) -> str:
    return _hasher.hash(password)


def verify_password(password_hash: str, password: str) -> bool:
    try:
        return _hasher.verify(password_hash, password)
    except (VerificationError, InvalidHashError):
        return False


def new_token() -> str:
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    """The database keeps only this hash, so a leaked table cannot be replayed as a session."""
    return hashlib.sha256(token.encode()).hexdigest()
