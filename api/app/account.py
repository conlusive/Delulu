"""Guest accounts: one-time email codes, sessions and the dependency that guards account routes."""

import hmac
import secrets
import unicodedata
from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import Depends, HTTPException, status
from sqlalchemy import delete, func, select, text, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import bearer_token
from app.deps import get_session
from app.mailer import Mailer
from app.models import LoginCode, User, UserSession
from app.security import hash_token, new_token

CODE_TTL = timedelta(minutes=10)
SESSION_TTL = timedelta(days=30)
EMAIL_WINDOW = timedelta(minutes=10)
MAX_CODES_PER_EMAIL = 3
# Caps guessing against one address: 3 codes x 5 attempts per 10 minutes alone would allow
# about 790k tries a year.
DAILY_WINDOW = timedelta(days=1)
MAX_CODES_PER_EMAIL_DAILY = 10
# The API only sees the website server, so the client IP is useless; this caps what one flood
# can spend of the mail quota (and of the guests' inboxes) across many addresses.
TOTAL_WINDOW = timedelta(hours=1)
MAX_CODES_TOTAL = 200
MAX_CODE_ATTEMPTS = 5
REQUEST_LOCK_KEY = 7_301_002


class TooManyRequests(Exception):
    def __init__(self, retry_after: timedelta) -> None:
        super().__init__("Too many sign-in codes requested")
        self.retry_after = retry_after


class InvalidCode(Exception):
    pass


def normalize_email(email: str) -> str:
    # NFKC so one address written with different Unicode forms is one account and one limit.
    return unicodedata.normalize("NFKC", email.strip()).lower()


def hash_code(email: str, code: str) -> str:
    # Bound to the email so a leaked hash is not reusable for another address.
    return hash_token(f"{email}:{code}")


def new_code() -> str:
    return f"{secrets.randbelow(1_000_000):06d}"


async def request_code(session: AsyncSession, mailer: Mailer, email: str) -> None:
    """Issues a code and emails it. Unknown and known addresses behave identically.

    Raises TooManyRequests, or MailError when the email could not be sent.
    """
    email = normalize_email(email)
    now = datetime.now(UTC)

    # Serialize requests until commit, or parallel ones all read the count before any records one.
    await session.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": REQUEST_LOCK_KEY})
    await session.execute(delete(LoginCode).where(LoginCode.created_at < now - DAILY_WINDOW))
    for_email = await session.scalar(
        select(func.count())
        .select_from(LoginCode)
        .where(LoginCode.email == email, LoginCode.created_at >= now - EMAIL_WINDOW)
    )
    for_email_daily = await session.scalar(
        select(func.count())
        .select_from(LoginCode)
        .where(LoginCode.email == email, LoginCode.created_at >= now - DAILY_WINDOW)
    )
    total = await session.scalar(
        select(func.count())
        .select_from(LoginCode)
        .where(LoginCode.created_at >= now - TOTAL_WINDOW)
    )
    if (for_email_daily or 0) >= MAX_CODES_PER_EMAIL_DAILY:
        await session.commit()
        raise TooManyRequests(DAILY_WINDOW)
    if (for_email or 0) >= MAX_CODES_PER_EMAIL:
        await session.commit()
        raise TooManyRequests(EMAIL_WINDOW)
    if (total or 0) >= MAX_CODES_TOTAL:
        await session.commit()
        raise TooManyRequests(TOTAL_WINDOW)

    code = new_code()
    row = LoginCode(
        email=email, code_hash=hash_code(email, code), created_at=now, expires_at=now + CODE_TTL
    )
    session.add(row)
    await session.flush()
    code_id = row.id
    # Release the lock before the network call.
    await session.commit()
    await mailer.send_login_code(email, code, idempotency_key=f"login-code-{code_id}")


async def verify_code(session: AsyncSession, email: str, code: str) -> tuple[str, datetime]:
    """Returns a new session token and its expiry. Creates the account on the first success."""
    email = normalize_email(email)
    now = datetime.now(UTC)

    # Only the newest code counts, and the row lock makes attempts and single use atomic.
    row = await session.scalar(
        select(LoginCode)
        .where(
            LoginCode.email == email,
            LoginCode.consumed_at.is_(None),
            LoginCode.expires_at > now,
        )
        .order_by(LoginCode.created_at.desc(), LoginCode.id.desc())
        .limit(1)
        .with_for_update()
    )
    # A burnt newest code must not hand the turn to an older one, so attempts are checked here.
    if row is None or row.attempts >= MAX_CODE_ATTEMPTS:
        raise InvalidCode
    if not hmac.compare_digest(row.code_hash, hash_code(email, code)):
        row.attempts += 1
        await session.commit()
        raise InvalidCode
    # Older unused codes of this address die with the successful one.
    await session.execute(
        update(LoginCode)
        .where(LoginCode.email == email, LoginCode.consumed_at.is_(None))
        .values(consumed_at=now)
    )

    await session.execute(insert(User).values(email=email).on_conflict_do_nothing())
    user_id = await session.scalar(select(User.id).where(User.email == email))
    assert user_id is not None  # noqa: S101 - the insert above guarantees the row

    token = new_token()
    expires_at = now + SESSION_TTL
    session.add(
        UserSession(
            user_id=user_id, token_hash=hash_token(token), created_at=now, expires_at=expires_at
        )
    )
    await session.execute(delete(UserSession).where(UserSession.expires_at < now))
    await session.commit()
    return token, expires_at


def _unauthorized() -> HTTPException:
    return HTTPException(
        status.HTTP_401_UNAUTHORIZED,
        detail="Not authenticated",
        headers={"WWW-Authenticate": "Bearer"},
    )


async def current_user(
    token: Annotated[str, Depends(bearer_token)],
    session: Annotated[AsyncSession, Depends(get_session)],
) -> User:
    """Authorizes from the database on every request: the token alone proves nothing."""
    user = await session.scalar(
        select(User)
        .join(UserSession, UserSession.user_id == User.id)
        .where(
            UserSession.token_hash == hash_token(token),
            UserSession.expires_at > datetime.now(UTC),
        )
    )
    if user is None:
        raise _unauthorized()
    return user


async def sign_out(session: AsyncSession, token: str) -> None:
    await session.execute(delete(UserSession).where(UserSession.token_hash == hash_token(token)))
    await session.commit()
