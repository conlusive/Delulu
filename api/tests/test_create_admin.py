from datetime import UTC, datetime, timedelta

import pytest
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.create_admin import upsert_admin
from app.models import AdminSession, AdminUser
from app.security import verify_password

PASSWORD = "long enough secret"


async def test_creates_a_lowercase_account(session: AsyncSession):
    assert await upsert_admin(session, " Boss@Example.test ", PASSWORD) is True
    user = await session.scalar(select(AdminUser))
    assert user is not None
    assert user.email == "boss@example.test"
    assert verify_password(user.password_hash, PASSWORD)


async def test_reset_changes_the_password_and_ends_sessions(session: AsyncSession):
    await upsert_admin(session, "boss@example.test", PASSWORD)
    user = await session.scalar(select(AdminUser))
    assert user is not None
    now = datetime.now(UTC)
    session.add(
        AdminSession(
            user_id=user.id, token_hash="b" * 64, created_at=now, expires_at=now + timedelta(days=1)
        )
    )
    await session.flush()

    assert await upsert_admin(session, "BOSS@example.test", "another long secret") is False
    await session.refresh(user)
    assert verify_password(user.password_hash, "another long secret")
    assert not verify_password(user.password_hash, PASSWORD)
    assert await session.scalar(select(func.count()).select_from(AdminSession)) == 0
    assert await session.scalar(select(func.count()).select_from(AdminUser)) == 1


@pytest.mark.parametrize(
    ("email", "password"),
    [("not-an-email", PASSWORD), ("boss@example.test", "short"), ("boss@example.test", "x" * 2000)],
)
async def test_rejects_weak_or_invalid_input(session: AsyncSession, email: str, password: str):
    with pytest.raises(ValueError, match=r"email|password"):
        await upsert_admin(session, email, password)
