"""Admin sign-in, server-side sessions and the dependency that guards admin routes."""

import asyncio
from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import Depends, Header, HTTPException, status
from sqlalchemy import delete, func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.deps import get_session
from app.models import AdminSession, AdminUser, LoginFailure
from app.security import DUMMY_HASH, hash_token, new_token, verify_password

SESSION_TTL = timedelta(days=7)
FAILURE_WINDOW = timedelta(minutes=15)
MAX_FAILURES_PER_EMAIL = 5
# The API only sees the website server, so the client IP is useless;
# this caps guessing across many emails.
MAX_FAILURES_TOTAL = 50
SIGN_IN_LOCK_KEY = 7_301_001


class InvalidCredentials(Exception):
    pass


class TooManyAttempts(Exception):
    pass


async def sign_in(session: AsyncSession, email: str, password: str) -> tuple[str, datetime]:
    """Returns a new session token and its expiry. Raises InvalidCredentials or TooManyAttempts."""
    email = email.strip().lower()
    now = datetime.now(UTC)
    since = now - FAILURE_WINDOW

    # Serialize sign-ins until commit: otherwise parallel requests all read the failure count before
    # any of them records one, and the limit is bypassed. A single organizer logs in rarely.
    # The lock also means anyone can lock the admin out by failing on purpose (a known trade-off).
    await session.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": SIGN_IN_LOCK_KEY})
    await session.execute(delete(LoginFailure).where(LoginFailure.created_at < since))
    recent = LoginFailure.created_at >= since
    for_email = await session.scalar(
        select(func.count()).select_from(LoginFailure).where(recent, LoginFailure.email == email)
    )
    total = await session.scalar(select(func.count()).select_from(LoginFailure).where(recent))
    if (for_email or 0) >= MAX_FAILURES_PER_EMAIL or (total or 0) >= MAX_FAILURES_TOTAL:
        await session.commit()
        raise TooManyAttempts

    user = await session.scalar(select(AdminUser).where(AdminUser.email == email))
    # Argon2 is deliberately slow CPU work: keep it off the event loop.
    valid = await asyncio.to_thread(
        verify_password, user.password_hash if user else DUMMY_HASH, password
    )
    if user is None or not valid:
        session.add(LoginFailure(email=email))
        await session.commit()
        raise InvalidCredentials

    token = new_token()
    expires_at = now + SESSION_TTL
    session.add(
        AdminSession(
            user_id=user.id, token_hash=hash_token(token), created_at=now, expires_at=expires_at
        )
    )
    await session.execute(delete(AdminSession).where(AdminSession.expires_at < now))
    await session.execute(delete(LoginFailure).where(LoginFailure.email == email))
    await session.commit()
    return token, expires_at


def _unauthorized() -> HTTPException:
    return HTTPException(
        status.HTTP_401_UNAUTHORIZED,
        detail="Not authenticated",
        headers={"WWW-Authenticate": "Bearer"},
    )


def bearer_token(authorization: Annotated[str | None, Header()] = None) -> str:
    scheme, _, token = (authorization or "").partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise _unauthorized()
    return token


async def current_admin(
    token: Annotated[str, Depends(bearer_token)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> AdminUser:
    """Authorizes from the database on every request: the token alone proves nothing."""
    user = await session.scalar(
        select(AdminUser)
        .join(AdminSession, AdminSession.user_id == AdminUser.id)
        .where(
            AdminSession.token_hash == hash_token(token),
            AdminSession.expires_at > datetime.now(UTC),
        )
    )
    if user is None:
        raise _unauthorized()
    return user


async def current_manager(admin: Annotated[AdminUser, Depends(current_admin)]) -> AdminUser:
    """Management routes: a scanner account is signed in but may only work the door."""
    if admin.role != "admin":
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Not allowed for this account")
    return admin


async def sign_out(session: AsyncSession, token: str) -> None:
    await session.execute(delete(AdminSession).where(AdminSession.token_hash == hash_token(token)))
    await session.commit()
