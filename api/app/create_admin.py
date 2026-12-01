"""Create the admin account or reset its password: python -m app.create_admin EMAIL

The password is read from ADMIN_PASSWORD or prompted for; it never goes on the command line.
Resetting ends every open session of that account.
"""

import asyncio
import getpass
import os
import sys

from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.db import make_engine, make_session_factory
from app.models import AdminSession, AdminUser
from app.security import hash_password

MIN_PASSWORD_LENGTH = 12
MAX_PASSWORD_LENGTH = 1024  # the same cap the login endpoint enforces


async def upsert_admin(session: AsyncSession, email: str, password: str) -> bool:
    """Returns True when a new account was created, False when a password was reset."""
    email = email.strip().lower()
    if "@" not in email or len(email) > 254:
        raise ValueError("Enter a valid email address.")
    if not MIN_PASSWORD_LENGTH <= len(password) <= MAX_PASSWORD_LENGTH:
        raise ValueError(
            f"The password must be {MIN_PASSWORD_LENGTH}-{MAX_PASSWORD_LENGTH} characters long."
        )
    password_hash = hash_password(password)
    user = await session.scalar(select(AdminUser).where(AdminUser.email == email))
    created = user is None
    if user is None:
        session.add(AdminUser(email=email, password_hash=password_hash))
    else:
        user.password_hash = password_hash
        await session.execute(delete(AdminSession).where(AdminSession.user_id == user.id))
    await session.commit()
    return created


async def _main(email: str) -> None:
    password = os.environ.get("ADMIN_PASSWORD") or getpass.getpass("Password: ")
    engine = make_engine(get_settings().database_url)
    try:
        async with make_session_factory(engine)() as session:
            created = await upsert_admin(session, email, password)
    finally:
        await engine.dispose()
    print("Admin created." if created else "Password reset; open sessions were ended.")  # noqa: T201


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("Usage: python -m app.create_admin EMAIL")
    try:
        asyncio.run(_main(sys.argv[1]))
    except ValueError as error:
        sys.exit(str(error))
