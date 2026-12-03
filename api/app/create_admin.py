"""Create an admin or scanner account or reset its password:
python -m app.create_admin EMAIL [--role admin|scanner]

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
from app.models import ADMIN_ROLES, AdminSession, AdminUser
from app.security import hash_password

MIN_PASSWORD_LENGTH = 12
MAX_PASSWORD_LENGTH = 1024  # the same cap the login endpoint enforces


async def upsert_admin(
    session: AsyncSession, email: str, password: str, role: str | None = None
) -> bool:
    """Returns True when a new account was created, False when a password was reset.

    A reset keeps the account's role unless one is given.
    """
    if role is not None and role not in ADMIN_ROLES:
        raise ValueError(f"The role must be one of: {', '.join(ADMIN_ROLES)}.")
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
        session.add(AdminUser(email=email, password_hash=password_hash, role=role or "admin"))
    else:
        user.password_hash = password_hash
        if role is not None:
            user.role = role
        await session.execute(delete(AdminSession).where(AdminSession.user_id == user.id))
    await session.commit()
    return created


async def _main(email: str, role: str | None) -> None:
    password = os.environ.get("ADMIN_PASSWORD") or getpass.getpass("Password: ")
    engine = make_engine(get_settings().database_url)
    try:
        async with make_session_factory(engine)() as session:
            created = await upsert_admin(session, email, password, role)
            account = await session.scalar(
                select(AdminUser).where(AdminUser.email == email.strip().lower())
            )
    finally:
        await engine.dispose()
    # The role is printed so a forgotten --role scanner is seen at once.
    shown = f" (role: {account.role})" if account else ""
    outcome = "Account created" if created else "Password reset; open sessions were ended"
    print(f"{outcome}{shown}.")  # noqa: T201


if __name__ == "__main__":
    args = sys.argv[1:]
    role = None
    if len(args) == 3 and args[1] == "--role":
        role = args[2]
        args = args[:1]
    if len(args) != 1:
        sys.exit("Usage: python -m app.create_admin EMAIL [--role admin|scanner]")
    try:
        asyncio.run(_main(args[0], role))
    except ValueError as error:
        sys.exit(str(error))
