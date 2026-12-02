"""Guest accounts: one-time email codes, sessions and the dependency that guards account routes."""

import asyncio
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
from app.config import Settings, get_settings
from app.deps import get_session
from app.mailer import Mailer
from app.models import GuestLoginFailure, LoginCode, User, UserSession
from app.security import DUMMY_HASH, hash_password, hash_token, new_token, verify_password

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
PASSWORD_LOCK_KEY = 7_301_003
MIN_PASSWORD_LENGTH = 10
MAX_PASSWORD_LENGTH = 128
# Password guesses are recorded before they are checked, so parallel requests cannot overshoot.
FAILURE_WINDOW = timedelta(minutes=15)
MAX_PASSWORD_TRIES_PER_EMAIL = 5
# A backstop for Argon2 CPU under a flood, not a per-account guard. It is high on purpose: when
# it trips, password sign-in is closed for everyone (the code sign-in stays), and the API sees
# no client IP to limit by.
MAX_PASSWORD_TRIES_TOTAL = 1000


def _normalize_password(password: str) -> str:
    """NFC, so the same typed password matches whatever keyboard form the device produced."""
    return unicodedata.normalize("NFC", password)


class TooManyRequests(Exception):
    def __init__(self, retry_after: timedelta) -> None:
        super().__init__("Too many sign-in codes requested")
        self.retry_after = retry_after


class InvalidCode(Exception):
    pass


class EmailTaken(Exception):
    pass


class TooManyRegistrations(Exception):
    pass


# New accounts without an email code, all together per window: a cheap brake on scripted sign-ups
# (each one costs an Argon2 hash and a row).
MAX_REGISTRATIONS_PER_HOUR = 100


class InvalidCredentials(Exception):
    """Unknown email, no password set, or a wrong password: deliberately indistinguishable."""


class TooManyAttempts(Exception):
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


async def _consume_code(session: AsyncSession, email: str, code: str, now: datetime) -> None:
    """Checks the newest code of the address and burns it. Raises InvalidCode.

    A wrong guess commits its attempt count before raising; a right one leaves the burn in the
    caller's transaction.
    """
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


async def _ensure_user(session: AsyncSession, email: str, now: datetime) -> int:
    """Finds or creates the account of an address whose emailed code was just accepted, and
    records that the address is proven.

    An account that existed before the proof was made by someone who never showed they own the
    address (registration without a code), so its password and sessions are dropped: the owner
    just proved the address and chooses their own."""
    await session.execute(insert(User).values(email=email).on_conflict_do_nothing())
    unproven_id = await session.scalar(
        select(User.id).where(User.email == email, User.email_verified_at.is_(None))
    )
    if unproven_id is not None:
        await session.execute(delete(UserSession).where(UserSession.user_id == unproven_id))
        await session.execute(
            update(User)
            .where(User.id == unproven_id)
            .values(password_hash=None, email_verified_at=now)
        )
    user_id = await session.scalar(select(User.id).where(User.email == email))
    assert user_id is not None  # noqa: S101 - the insert above guarantees the row
    return user_id


async def _open_session(session: AsyncSession, user_id: int, now: datetime) -> tuple[str, datetime]:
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


async def verify_code(session: AsyncSession, email: str, code: str) -> tuple[str, datetime]:
    """Returns a new session token and its expiry. Creates the account on the first success."""
    email = normalize_email(email)
    now = datetime.now(UTC)
    await _consume_code(session, email, code, now)
    user_id = await _ensure_user(session, email, now)
    return await _open_session(session, user_id, now)


async def set_password(
    session: AsyncSession, email: str, code: str, password: str
) -> tuple[str, datetime]:
    """Registration, "set a password" and "forgot password" in one step: the email code proves
    the address, so the account is created if missing and the password is replaced if present.

    Every other session of the account ends, so a stolen session does not outlive a reset.
    """
    email = normalize_email(email)
    now = datetime.now(UTC)
    await _consume_code(session, email, code, now)
    user_id = await _ensure_user(session, email, now)
    # Argon2 is deliberately slow CPU work: keep it off the event loop.
    password_hash = await asyncio.to_thread(hash_password, _normalize_password(password))
    await session.execute(
        update(User).where(User.id == user_id).values(password_hash=password_hash)
    )
    await session.execute(delete(UserSession).where(UserSession.user_id == user_id))
    return await _open_session(session, user_id, now)


async def register_with_password(
    session: AsyncSession, email: str, password: str
) -> tuple[str, datetime]:
    """Registration without an email code. Raises EmailTaken when the address has an account."""
    email = normalize_email(email)
    now = datetime.now(UTC)
    # Cheap checks first, so a taken address or a flood never reaches the slow hash.
    if await session.scalar(select(User.id).where(User.email == email)) is not None:
        raise EmailTaken
    recent = await session.scalar(
        select(func.count()).select_from(User).where(User.created_at > now - timedelta(hours=1))
    )
    if (recent or 0) >= MAX_REGISTRATIONS_PER_HOUR:
        raise TooManyRegistrations
    password_hash = await asyncio.to_thread(hash_password, _normalize_password(password))
    # The unique email decides a race between two registrations: the loser inserts nothing.
    user_id = await session.scalar(
        insert(User)
        .values(email=email, password_hash=password_hash)
        .on_conflict_do_nothing()
        .returning(User.id)
    )
    if user_id is None:
        await session.rollback()
        raise EmailTaken
    return await _open_session(session, user_id, now)


async def _check_password(
    session: AsyncSession, email: str, password: str, *, require_verified: bool
) -> User:
    """Counts the try against the limits, then checks the password. With `require_verified`, an
    account whose address was never proven by a code fails like a wrong password.
    Raises InvalidCredentials or TooManyAttempts."""
    now = datetime.now(UTC)
    since = now - FAILURE_WINDOW

    # The lock is held only to count and record the try, not while hashing, so a flood of guesses
    # cannot queue behind slow Argon2 work. The try counts as failed until the password checks out.
    await session.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": PASSWORD_LOCK_KEY})
    await session.execute(delete(GuestLoginFailure).where(GuestLoginFailure.created_at < since))
    recent = GuestLoginFailure.created_at >= since
    for_email = await session.scalar(
        select(func.count())
        .select_from(GuestLoginFailure)
        .where(recent, GuestLoginFailure.email == email)
    )
    total = await session.scalar(select(func.count()).select_from(GuestLoginFailure).where(recent))
    if (for_email or 0) >= MAX_PASSWORD_TRIES_PER_EMAIL or (total or 0) >= MAX_PASSWORD_TRIES_TOTAL:
        await session.commit()
        raise TooManyAttempts
    session.add(GuestLoginFailure(email=email))
    await session.commit()

    user = await session.scalar(select(User).where(User.email == email))
    stored = user.password_hash if user and user.password_hash else None
    valid = await asyncio.to_thread(
        verify_password, stored or DUMMY_HASH, _normalize_password(password)
    )
    if user is None or stored is None or not valid:
        raise InvalidCredentials
    if require_verified and user.email_verified_at is None:
        raise InvalidCredentials

    await session.execute(delete(GuestLoginFailure).where(GuestLoginFailure.email == email))
    return user


async def sign_in_with_password(
    session: AsyncSession, email: str, password: str, *, require_verified: bool
) -> tuple[str, datetime]:
    """Raises InvalidCredentials or TooManyAttempts."""
    user = await _check_password(
        session, normalize_email(email), password, require_verified=require_verified
    )
    return await _open_session(session, user.id, datetime.now(UTC))


async def change_password(
    session: AsyncSession,
    user: User,
    current_token: str,
    current: str,
    new: str,
    *,
    require_verified: bool,
) -> None:
    """The signed-in guest replaces the password. The old one must be given (and counts toward
    the same guess limits as signing in); every other session of the account ends.
    Raises InvalidCredentials or TooManyAttempts."""
    await _check_password(session, user.email, current, require_verified=require_verified)
    password_hash = await asyncio.to_thread(hash_password, _normalize_password(new))
    await session.execute(
        update(User).where(User.id == user.id).values(password_hash=password_hash)
    )
    await session.execute(
        delete(UserSession).where(
            UserSession.user_id == user.id, UserSession.token_hash != hash_token(current_token)
        )
    )
    await session.commit()


def _unauthorized() -> HTTPException:
    return HTTPException(
        status.HTTP_401_UNAUTHORIZED,
        detail="Not authenticated",
        headers={"WWW-Authenticate": "Bearer"},
    )


async def current_user(
    token: Annotated[str, Depends(bearer_token)],
    session: Annotated[AsyncSession, Depends(get_session)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> User:
    """Authorizes from the database on every request: the token alone proves nothing. While
    verification is required, an account whose address was never proven has no access."""
    user = await session.scalar(
        select(User)
        .join(UserSession, UserSession.user_id == User.id)
        .where(
            UserSession.token_hash == hash_token(token),
            UserSession.expires_at > datetime.now(UTC),
        )
    )
    if user is None or (settings.require_email_verification and user.email_verified_at is None):
        raise _unauthorized()
    return user


async def sign_out(session: AsyncSession, token: str) -> None:
    await session.execute(delete(UserSession).where(UserSession.token_hash == hash_token(token)))
    await session.commit()
