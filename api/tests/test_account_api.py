from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta

import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.account import (
    MAX_CODE_ATTEMPTS,
    MAX_CODES_PER_EMAIL,
    MAX_CODES_PER_EMAIL_DAILY,
    MAX_CODES_TOTAL,
)
from app.deps import get_mailer
from app.mailer import MailError
from app.main import app
from app.models import LoginCode, User, UserSession
from tests.test_admin_api import make_admin

EMAIL = "guest@example.test"


class FakeMailer:
    def __init__(self) -> None:
        self.sent: list[tuple[str, str, str]] = []
        self.fail = False

    async def send_login_code(self, to: str, code: str, idempotency_key: str) -> None:
        if self.fail:
            raise MailError("down")
        self.sent.append((to, code, idempotency_key))

    @property
    def last_code(self) -> str:
        return self.sent[-1][1]


@pytest_asyncio.fixture
async def mailer() -> AsyncIterator[FakeMailer]:
    fake = FakeMailer()
    app.dependency_overrides[get_mailer] = lambda: fake
    yield fake
    app.dependency_overrides.pop(get_mailer, None)


async def request_code(client: AsyncClient, email: str = EMAIL):
    return await client.post("/account/request-code", json={"email": email})


async def verify(client: AsyncClient, code: str, email: str = EMAIL):
    return await client.post("/account/verify", json={"email": email, "code": code})


async def sign_in(client: AsyncClient, mailer: FakeMailer, email: str = EMAIL) -> dict[str, str]:
    await request_code(client, email)
    response = await verify(client, mailer.last_code, email)
    return {"Authorization": f"Bearer {response.json()['token']}"}


async def test_code_is_emailed_and_stored_only_as_a_hash(
    client: AsyncClient, session: AsyncSession, mailer: FakeMailer
) -> None:
    response = await request_code(client, "  Guest@Example.TEST ")
    assert response.status_code == 204
    to, code, key = mailer.sent[0]
    assert to == EMAIL
    assert len(code) == 6 and code.isdigit()
    row = await session.scalar(select(LoginCode))
    assert row is not None
    assert code not in row.code_hash and row.code_hash != code
    assert key == f"login-code-{row.id}"
    assert await session.scalar(select(func.count()).select_from(User)) == 0


async def test_right_code_signs_in_and_creates_the_account_once(
    client: AsyncClient, session: AsyncSession, mailer: FakeMailer
) -> None:
    first = await sign_in(client, mailer)
    me = await client.get("/account/me", headers=first)
    assert me.status_code == 200
    assert me.json() == {"email": EMAIL}

    second = await sign_in(client, mailer)
    assert second != first
    assert await session.scalar(select(func.count()).select_from(User)) == 1
    assert await session.scalar(select(func.count()).select_from(UserSession)) == 2


async def test_a_code_works_only_once(client: AsyncClient, mailer: FakeMailer) -> None:
    await request_code(client)
    code = mailer.last_code
    assert (await verify(client, code)).status_code == 200
    assert (await verify(client, code)).status_code == 401


async def test_wrong_codes_burn_the_code(client: AsyncClient, mailer: FakeMailer) -> None:
    await request_code(client)
    right = mailer.last_code
    wrong = "000000" if right != "000000" else "111111"
    for _ in range(MAX_CODE_ATTEMPTS):
        assert (await verify(client, wrong)).status_code == 401
    assert (await verify(client, right)).status_code == 401


async def test_expired_code_is_refused(
    client: AsyncClient, session: AsyncSession, mailer: FakeMailer
) -> None:
    await request_code(client)
    now = datetime.now(UTC)
    await session.execute(
        update(LoginCode).values(
            created_at=now - timedelta(minutes=11), expires_at=now - timedelta(minutes=1)
        )
    )
    assert (await verify(client, mailer.last_code)).status_code == 401


async def test_only_the_newest_code_counts(client: AsyncClient, mailer: FakeMailer) -> None:
    await request_code(client)
    older = mailer.last_code
    await request_code(client)
    newer = mailer.last_code
    if older != newer:
        assert (await verify(client, older)).status_code == 401
    assert (await verify(client, newer)).status_code == 200


async def test_a_burnt_newest_code_does_not_revive_an_older_one(
    client: AsyncClient, mailer: FakeMailer
) -> None:
    await request_code(client)
    await request_code(client)
    older, newer = mailer.sent[0][1], mailer.sent[1][1]
    wrong = next(guess for guess in ("000000", "111111") if guess not in (older, newer))
    for _ in range(MAX_CODE_ATTEMPTS):
        assert (await verify(client, wrong)).status_code == 401
    assert (await verify(client, older)).status_code == 401


async def test_signing_in_voids_older_unused_codes(
    client: AsyncClient, session: AsyncSession, mailer: FakeMailer
) -> None:
    await request_code(client)
    await request_code(client)
    older = mailer.sent[0][1]
    assert (await verify(client, mailer.last_code)).status_code == 200
    assert (await verify(client, older)).status_code == 401
    unused = await session.scalar(
        select(func.count()).select_from(LoginCode).where(LoginCode.consumed_at.is_(None))
    )
    assert unused == 0


async def test_requests_are_limited_per_email_per_day(
    client: AsyncClient, session: AsyncSession, mailer: FakeMailer
) -> None:
    long_ago = datetime.now(UTC) - timedelta(hours=2)
    session.add_all(
        LoginCode(
            email=EMAIL,
            code_hash="x",
            created_at=long_ago,
            expires_at=long_ago + timedelta(minutes=10),
        )
        for _ in range(MAX_CODES_PER_EMAIL_DAILY)
    )
    await session.flush()
    response = await request_code(client)
    assert response.status_code == 429
    assert response.headers["Retry-After"] == "86400"
    assert mailer.sent == []


async def test_unicode_forms_of_one_address_are_one_account(
    client: AsyncClient, mailer: FakeMailer
) -> None:
    await request_code(client, "ｇuest@example.test")  # fullwidth g
    assert mailer.sent[0][0] == EMAIL
    assert (await verify(client, mailer.last_code)).status_code == 200


async def test_code_of_another_email_is_refused(client: AsyncClient, mailer: FakeMailer) -> None:
    await request_code(client)
    assert (await verify(client, mailer.last_code, "other@example.test")).status_code == 401


async def test_requests_are_limited_per_email(client: AsyncClient, mailer: FakeMailer) -> None:
    for _ in range(MAX_CODES_PER_EMAIL):
        assert (await request_code(client)).status_code == 204
    response = await request_code(client)
    assert response.status_code == 429
    assert response.headers["Retry-After"] == "600"
    assert len(mailer.sent) == MAX_CODES_PER_EMAIL
    assert (await request_code(client, "another@example.test")).status_code == 204


async def test_requests_are_limited_in_total(
    client: AsyncClient, session: AsyncSession, mailer: FakeMailer
) -> None:
    session.add_all(
        LoginCode(
            email=f"user{index}@example.test",
            code_hash="x",
            expires_at=datetime.now(UTC) + timedelta(minutes=10),
        )
        for index in range(MAX_CODES_TOTAL)
    )
    await session.flush()
    response = await request_code(client, "late@example.test")
    assert response.status_code == 429
    assert response.headers["Retry-After"] == "3600"
    assert mailer.sent == []


async def test_a_mail_failure_is_reported_without_leaking_details(
    client: AsyncClient, mailer: FakeMailer
) -> None:
    mailer.fail = True
    response = await request_code(client)
    assert response.status_code == 503
    assert "down" not in response.text


@pytest.mark.parametrize(
    "email", ["", "no-at-sign", "a@b", "two words@example.test", "x" * 250 + "@a.bc"]
)
async def test_bad_emails_are_rejected(client: AsyncClient, mailer: FakeMailer, email: str) -> None:
    assert (await request_code(client, email)).status_code == 422
    assert mailer.sent == []


@pytest.mark.parametrize("code", ["", "12345", "1234567", "12345a", "abcdef"])
async def test_bad_codes_are_rejected_before_any_lookup(client: AsyncClient, code: str) -> None:
    assert (await verify(client, code)).status_code == 422


async def test_logout_ends_the_session(client: AsyncClient, mailer: FakeMailer) -> None:
    headers = await sign_in(client, mailer)
    assert (await client.post("/account/logout", headers=headers)).status_code == 204
    assert (await client.get("/account/me", headers=headers)).status_code == 401


async def test_expired_session_is_refused(
    client: AsyncClient, session: AsyncSession, mailer: FakeMailer
) -> None:
    headers = await sign_in(client, mailer)
    now = datetime.now(UTC)
    await session.execute(
        update(UserSession).values(
            created_at=now - timedelta(days=31), expires_at=now - timedelta(days=1)
        )
    )
    assert (await client.get("/account/me", headers=headers)).status_code == 401


async def test_account_and_admin_sessions_are_not_interchangeable(
    client: AsyncClient, session: AsyncSession, mailer: FakeMailer
) -> None:
    guest = await sign_in(client, mailer)
    assert (await client.get("/admin/me", headers=guest)).status_code == 401

    await make_admin(session)
    login = await client.post(
        "/admin/login", json={"email": "boss@example.test", "password": "correct horse battery"}
    )
    admin = {"Authorization": f"Bearer {login.json()['token']}"}
    assert (await client.get("/account/me", headers=admin)).status_code == 401


async def test_me_needs_a_token(client: AsyncClient) -> None:
    assert (await client.get("/account/me")).status_code == 401
