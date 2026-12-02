from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta

import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy import func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

import app.account as account_module
from app.account import (
    MAX_CODE_ATTEMPTS,
    MAX_CODES_PER_EMAIL,
    MAX_CODES_PER_EMAIL_DAILY,
    MAX_CODES_TOTAL,
    MAX_PASSWORD_TRIES_PER_EMAIL,
)
from app.deps import get_mailer
from app.mailer import MailError
from app.main import app
from app.models import GuestLoginFailure, LoginCode, User, UserSession
from app.security import hash_password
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
    assert me.json() == {"email": EMAIL, "hasPassword": False}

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


PASSWORD = "correct horse battery"


async def set_password(
    client: AsyncClient, code: str, password: str = PASSWORD, email: str = EMAIL
):
    return await client.post(
        "/account/set-password", json={"email": email, "code": code, "password": password}
    )


async def password_login(client: AsyncClient, password: str = PASSWORD, email: str = EMAIL):
    return await client.post("/account/login", json={"email": email, "password": password})


async def register(client: AsyncClient, mailer: FakeMailer, email: str = EMAIL) -> dict[str, str]:
    await request_code(client, email)
    response = await set_password(client, mailer.last_code, email=email)
    assert response.status_code == 200
    return {"Authorization": f"Bearer {response.json()['token']}"}


async def test_registration_needs_the_emailed_code(
    client: AsyncClient, session: AsyncSession, mailer: FakeMailer
) -> None:
    await request_code(client)
    wrong = "000000" if mailer.last_code != "000000" else "111111"
    assert (await set_password(client, wrong)).status_code == 401
    # Nothing exists until the address is proven.
    assert await session.scalar(select(func.count()).select_from(User)) == 0
    assert (await password_login(client)).status_code == 401


async def test_registration_creates_an_account_with_a_hashed_password_and_a_session(
    client: AsyncClient, session: AsyncSession, mailer: FakeMailer
) -> None:
    headers = await register(client, mailer)
    me = (await client.get("/account/me", headers=headers)).json()
    assert me == {"email": EMAIL, "hasPassword": True}
    user = await session.scalar(select(User))
    assert user is not None and user.password_hash is not None
    assert PASSWORD not in user.password_hash
    assert (await password_login(client)).status_code == 200


async def test_password_login_is_case_insensitive_on_the_email(
    client: AsyncClient, mailer: FakeMailer
) -> None:
    await register(client, mailer)
    assert (await password_login(client, email="  Guest@Example.TEST ")).status_code == 200


@pytest.mark.parametrize("password", ["x" * 9, "x" * 129, ""])
async def test_password_length_is_checked_when_setting_it(
    client: AsyncClient, mailer: FakeMailer, password: str
) -> None:
    await request_code(client)
    assert (await set_password(client, mailer.last_code, password)).status_code == 422


@pytest.mark.parametrize("password", ["x" * 10, "x" * 128])
async def test_password_length_boundaries_are_accepted(
    client: AsyncClient, mailer: FakeMailer, password: str
) -> None:
    await request_code(client)
    assert (await set_password(client, mailer.last_code, password)).status_code == 200
    assert (await password_login(client, password)).status_code == 200


async def test_a_wrong_password_and_an_unknown_email_look_the_same(
    client: AsyncClient, mailer: FakeMailer
) -> None:
    await register(client, mailer)
    wrong = await password_login(client, "not the password")
    unknown = await password_login(client, PASSWORD, email="nobody@example.test")
    assert wrong.status_code == unknown.status_code == 401
    assert wrong.json() == unknown.json()


async def test_a_guest_without_a_password_cannot_sign_in_by_password(
    client: AsyncClient, session: AsyncSession, mailer: FakeMailer
) -> None:
    await sign_in(client, mailer)
    response = await password_login(client, "anything at all")
    assert response.status_code == 401
    assert response.json() == (await password_login(client, "other", "nobody@example.test")).json()


async def test_the_password_attempts_are_limited_per_email(
    client: AsyncClient, session: AsyncSession, mailer: FakeMailer
) -> None:
    await register(client, mailer)
    for _ in range(MAX_PASSWORD_TRIES_PER_EMAIL):
        assert (await password_login(client, "wrong password!")).status_code == 401
    blocked = await password_login(client, PASSWORD)
    assert blocked.status_code == 429
    assert int(blocked.headers["Retry-After"]) > 0
    # Another address is not affected.
    await request_code(client, "other@example.test")
    other = await set_password(client, mailer.last_code, email="other@example.test")
    assert other.status_code == 200
    assert (await password_login(client, email="other@example.test")).status_code == 200


async def test_a_successful_login_clears_the_failures(
    client: AsyncClient, session: AsyncSession, mailer: FakeMailer
) -> None:
    await register(client, mailer)
    for _ in range(MAX_PASSWORD_TRIES_PER_EMAIL - 1):
        await password_login(client, "wrong password!")
    assert (await password_login(client)).status_code == 200
    assert await session.scalar(select(func.count()).select_from(GuestLoginFailure)) == 0


async def test_old_failures_stop_counting(
    client: AsyncClient, session: AsyncSession, mailer: FakeMailer
) -> None:
    await register(client, mailer)
    for _ in range(MAX_PASSWORD_TRIES_PER_EMAIL):
        await password_login(client, "wrong password!")
    await session.execute(
        update(GuestLoginFailure).values(created_at=datetime.now(UTC) - timedelta(minutes=16))
    )
    assert (await password_login(client)).status_code == 200


async def test_the_guest_limit_does_not_touch_the_admin_limit(
    client: AsyncClient, session: AsyncSession, mailer: FakeMailer
) -> None:
    await register(client, mailer)
    for _ in range(MAX_PASSWORD_TRIES_PER_EMAIL):
        await password_login(client, "wrong password!")
    await make_admin(session)
    response = await client.post(
        "/admin/login", json={"email": "boss@example.test", "password": "wrong"}
    )
    assert response.status_code == 401


async def test_resetting_the_password_ends_every_other_session(
    client: AsyncClient, mailer: FakeMailer
) -> None:
    old = await register(client, mailer)
    await request_code(client)
    new_password = "a brand new password"
    response = await set_password(client, mailer.last_code, new_password)
    assert response.status_code == 200
    assert (await client.get("/account/me", headers=old)).status_code == 401
    fresh = {"Authorization": f"Bearer {response.json()['token']}"}
    assert (await client.get("/account/me", headers=fresh)).status_code == 200
    assert (await password_login(client)).status_code == 401
    assert (await password_login(client, new_password)).status_code == 200


async def test_a_code_signed_in_guest_can_set_a_password_and_keeps_the_account(
    client: AsyncClient, session: AsyncSession, mailer: FakeMailer
) -> None:
    await sign_in(client, mailer)
    user = await session.scalar(select(User))
    assert user is not None and user.password_hash is None
    user_id = user.id
    await request_code(client)
    assert (await set_password(client, mailer.last_code)).status_code == 200
    assert await session.scalar(select(func.count()).select_from(User)) == 1
    await session.refresh(user)
    assert user.id == user_id and user.password_hash is not None


async def test_a_registration_code_cannot_be_reused(
    client: AsyncClient, mailer: FakeMailer
) -> None:
    await request_code(client)
    code = mailer.last_code
    assert (await set_password(client, code)).status_code == 200
    assert (await set_password(client, code, "another long password")).status_code == 401
    assert (await verify(client, code)).status_code == 401


async def test_wrong_codes_burn_the_code_for_registration_too(
    client: AsyncClient, mailer: FakeMailer
) -> None:
    await request_code(client)
    right = mailer.last_code
    wrong = "000000" if right != "000000" else "111111"
    for _ in range(MAX_CODE_ATTEMPTS):
        assert (await set_password(client, wrong)).status_code == 401
    assert (await set_password(client, right)).status_code == 401


async def test_an_attacker_cannot_take_over_an_address_without_its_code(
    client: AsyncClient, session: AsyncSession, mailer: FakeMailer
) -> None:
    """Registering a victim's address with the attacker's password must not work unconfirmed."""
    victim = await register(client, mailer)
    await request_code(client)
    wrong = "000000" if mailer.last_code != "000000" else "111111"
    assert (await set_password(client, wrong, "attacker password!")).status_code == 401
    assert (await client.get("/account/me", headers=victim)).status_code == 200
    assert (await password_login(client, "attacker password!")).status_code == 401
    assert (await password_login(client)).status_code == 200


async def test_login_hashes_are_checked_for_stored_password(
    client: AsyncClient, session: AsyncSession
) -> None:
    session.add(
        User(
            email=EMAIL,
            password_hash=hash_password(PASSWORD),
            email_verified_at=datetime.now(UTC),
        )
    )
    await session.flush()
    assert (await password_login(client)).status_code == 200


async def test_the_total_password_limit_closes_password_sign_in_for_everyone(
    client: AsyncClient, session: AsyncSession, mailer: FakeMailer, monkeypatch: pytest.MonkeyPatch
) -> None:
    await register(client, mailer)
    monkeypatch.setattr(account_module, "MAX_PASSWORD_TRIES_TOTAL", 3)
    for index in range(3):
        await password_login(client, "wrong password!", email=f"nobody{index}@example.test")
    blocked = await password_login(client)
    assert blocked.status_code == 429
    assert int(blocked.headers["Retry-After"]) > 0


async def test_a_password_typed_in_another_unicode_form_still_matches(
    client: AsyncClient, mailer: FakeMailer
) -> None:
    composed = "pa\u00e9ssword-\u00e9\u00e9"  # NFC
    decomposed = "pae\u0301ssword-e\u0301e\u0301"  # NFD, as a Mac keyboard may produce
    await request_code(client, EMAIL)
    assert (await set_password(client, mailer.last_code, password=composed)).status_code == 200
    assert (await password_login(client, decomposed)).status_code == 200


async def test_spaces_around_a_password_are_part_of_it(
    client: AsyncClient, mailer: FakeMailer
) -> None:
    padded = "  a long passphrase  "
    await request_code(client, EMAIL)
    assert (await set_password(client, mailer.last_code, password=padded)).status_code == 200
    assert (await password_login(client, padded.strip())).status_code == 401
    assert (await password_login(client, padded)).status_code == 200


@pytest_asyncio.fixture
async def no_verification(client: AsyncClient) -> AsyncIterator[None]:
    from app.config import get_settings
    from tests.conftest import test_settings

    app.dependency_overrides[get_settings] = lambda: test_settings(
        require_email_verification=False, wayforpay_merchant_account=None
    )
    yield
    app.dependency_overrides[get_settings] = lambda: test_settings()


class TestRegistrationWithoutEmailCode:
    PASSWORD = "example-long-enough-password"

    async def test_config_says_which_flow_is_on(self, client: AsyncClient) -> None:
        assert (await client.get("/account/config")).json() == {"emailVerification": True}

    async def test_register_is_hidden_while_verification_is_required(
        self, client: AsyncClient
    ) -> None:
        response = await client.post(
            "/account/register", json={"email": EMAIL, "password": self.PASSWORD}
        )
        assert response.status_code == 404

    @pytest.mark.usefixtures("no_verification")
    async def test_register_opens_a_session_and_the_password_signs_in(
        self, client: AsyncClient, session: AsyncSession
    ) -> None:
        assert (await client.get("/account/config")).json() == {"emailVerification": False}
        response = await client.post(
            "/account/register", json={"email": " Guest@Example.TEST ", "password": self.PASSWORD}
        )
        assert response.status_code == 201
        headers = {"Authorization": f"Bearer {response.json()['token']}"}
        me = (await client.get("/account/me", headers=headers)).json()
        assert me == {"email": EMAIL, "hasPassword": True}
        user = await session.scalar(select(User))
        assert user is not None and user.password_hash
        assert self.PASSWORD not in user.password_hash

        login = await client.post(
            "/account/login", json={"email": EMAIL, "password": self.PASSWORD}
        )
        assert login.status_code == 200

    @pytest.mark.usefixtures("no_verification")
    async def test_a_taken_email_is_refused_and_keeps_its_password(
        self, client: AsyncClient
    ) -> None:
        await client.post("/account/register", json={"email": EMAIL, "password": self.PASSWORD})
        again = await client.post(
            "/account/register",
            json={"email": EMAIL.upper(), "password": "example-another-password-1"},
        )
        assert again.status_code == 409
        old = await client.post("/account/login", json={"email": EMAIL, "password": self.PASSWORD})
        assert old.status_code == 200

    @pytest.mark.usefixtures("no_verification")
    async def test_short_password_is_refused(self, client: AsyncClient) -> None:
        response = await client.post(
            "/account/register", json={"email": EMAIL, "password": "short"}
        )
        assert response.status_code == 422

    @pytest.mark.usefixtures("no_verification")
    async def test_code_endpoints_are_hidden_without_mail(self, client: AsyncClient) -> None:
        assert (await request_code(client)).status_code == 404
        assert (await verify(client, "123456")).status_code == 404
        reset = await client.post(
            "/account/set-password",
            json={"email": EMAIL, "code": "123456", "password": self.PASSWORD},
        )
        assert reset.status_code == 404

    @pytest.mark.usefixtures("no_verification")
    async def test_a_flood_of_sign_ups_is_stopped(
        self, client: AsyncClient, session: AsyncSession
    ) -> None:
        for number in range(account_module.MAX_REGISTRATIONS_PER_HOUR):
            session.add(User(email=f"bulk{number}@example.test"))
        await session.flush()
        response = await client.post(
            "/account/register", json={"email": EMAIL, "password": self.PASSWORD}
        )
        assert response.status_code == 429


class TestChangePassword:
    OLD = "example-old-password-1"
    NEW = "example-new-password-2"

    async def signed_in(self, client: AsyncClient, session: AsyncSession) -> dict[str, str]:
        session.add(
            User(
                email=EMAIL,
                password_hash=hash_password(self.OLD),
                email_verified_at=datetime.now(UTC),
            )
        )
        await session.flush()
        response = await client.post("/account/login", json={"email": EMAIL, "password": self.OLD})
        return {"Authorization": f"Bearer {response.json()['token']}"}

    async def test_changes_the_password_and_ends_other_sessions(
        self, client: AsyncClient, session: AsyncSession
    ) -> None:
        mine = await self.signed_in(client, session)
        other = await client.post("/account/login", json={"email": EMAIL, "password": self.OLD})
        other_headers = {"Authorization": f"Bearer {other.json()['token']}"}

        body = {"currentPassword": self.OLD, "newPassword": self.NEW}
        changed = await client.post("/account/change-password", json=body, headers=mine)
        assert changed.status_code == 204

        assert (await client.get("/account/me", headers=mine)).status_code == 200
        assert (await client.get("/account/me", headers=other_headers)).status_code == 401
        old = await client.post("/account/login", json={"email": EMAIL, "password": self.OLD})
        assert old.status_code == 401
        new = await client.post("/account/login", json={"email": EMAIL, "password": self.NEW})
        assert new.status_code == 200

    async def test_a_wrong_current_password_changes_nothing_and_is_limited(
        self, client: AsyncClient, session: AsyncSession
    ) -> None:
        mine = await self.signed_in(client, session)
        body = {"currentPassword": "not-the-password", "newPassword": self.NEW}
        url = "/account/change-password"
        for _ in range(MAX_PASSWORD_TRIES_PER_EMAIL):
            assert (await client.post(url, json=body, headers=mine)).status_code == 403
        assert (await client.post(url, json=body, headers=mine)).status_code == 429

    async def test_needs_a_session_and_a_long_enough_new_password(
        self, client: AsyncClient, session: AsyncSession
    ) -> None:
        body = {"currentPassword": self.OLD, "newPassword": self.NEW}
        assert (await client.post("/account/change-password", json=body)).status_code == 401
        mine = await self.signed_in(client, session)
        short = {"currentPassword": self.OLD, "newPassword": "short"}
        refused = await client.post("/account/change-password", json=short, headers=mine)
        assert refused.status_code == 422
