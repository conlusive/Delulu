"""The API is for the website server only, public actions are limited per visitor, and an
account must have proven its email once verification is required."""

from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from pydantic import ValidationError
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings
from app.deps import get_mailer
from app.internal_key import InternalKeyMiddleware
from app.main import app
from app.models import RateHit, User, UserSession
from app.rate_limit import client_key, hit
from app.routers.payments import optional_mailer
from app.security import hash_password, hash_token, new_token
from tests.conftest import test_settings as make_settings
from tests.test_orders_api import order_body, tier
from tests.test_tickets_api import make_event

KEY = "example-internal-key-for-tests"
EMAIL = "guest@example.test"
PASSWORD = "example horse battery staple"


class TestInternalKey:
    async def test_requests_without_the_key_are_refused(self, client: AsyncClient):
        guarded = InternalKeyMiddleware(app, key=KEY)
        async with AsyncClient(transport=ASGITransport(app=guarded), base_url="http://t") as raw:
            assert (await raw.get("/account/config")).status_code == 401
            wrong = await raw.get("/account/config", headers={"X-Internal-Key": "nope"})
            assert wrong.status_code == 401
            ok = await raw.get("/account/config", headers={"X-Internal-Key": KEY})
            assert ok.status_code == 200

    async def test_health_and_the_payment_callback_stay_open(self, client: AsyncClient):
        guarded = InternalKeyMiddleware(app, key=KEY)
        async with AsyncClient(transport=ASGITransport(app=guarded), base_url="http://t") as raw:
            assert (await raw.get("/health")).status_code == 200
            # The provider cannot send our key: the callback is checked by its own signature.
            app.dependency_overrides[optional_mailer] = lambda: None
            try:
                callback = await raw.post("/payments/wayforpay/callback", content=b"{}")
            finally:
                app.dependency_overrides.pop(optional_mailer, None)
            assert callback.status_code != 401


class TestOnlineSalesNeedTheKey:
    def test_payments_without_the_key_do_not_start(self):
        with pytest.raises(ValidationError, match="INTERNAL_API_KEY"):
            make_settings(internal_api_key=None)

    def test_without_payments_the_key_is_optional(self):
        settings = make_settings(internal_api_key=None, wayforpay_merchant_account=None)
        assert not settings.payments_enabled


class TestClientKey:
    def test_ipv4_is_kept(self):
        assert client_key("203.0.113.7") == "203.0.113.7"
        assert client_key(" 203.0.113.7 ") == "203.0.113.7"

    def test_ipv6_shares_one_bucket_per_64_network(self):
        first = client_key("2001:db8:1:2:aaaa::1")
        assert first == client_key("2001:db8:1:2:bbbb::9") == "2001:db8:1:2::/64"
        assert first != client_key("2001:db8:1:3::1")

    def test_missing_or_garbage_falls_into_one_shared_bucket(self):
        assert client_key(None) == client_key("not an address") == "unknown"


class TestHit:
    async def test_the_limit_counts_per_kind_and_client(self, session: AsyncSession):
        hour = timedelta(hours=1)
        assert await hit(session, "a", "1.1.1.1", 2, hour)
        assert await hit(session, "a", "1.1.1.1", 2, hour)
        assert not await hit(session, "a", "1.1.1.1", 2, hour)
        assert await hit(session, "a", "2.2.2.2", 2, hour)  # another client
        assert await hit(session, "b", "1.1.1.1", 2, hour)  # another action

    async def test_a_refused_request_is_not_counted(self, session: AsyncSession):
        hour = timedelta(hours=1)
        await hit(session, "a", "1.1.1.1", 1, hour)
        for _ in range(3):
            assert not await hit(session, "a", "1.1.1.1", 1, hour)
        rows = list(await session.scalars(select(RateHit).where(RateHit.kind == "a")))
        assert len(rows) == 1

    async def test_old_requests_leave_the_window(self, session: AsyncSession):
        session.add(
            RateHit(kind="a", key="1.1.1.1", created_at=datetime.now(UTC) - timedelta(hours=2))
        )
        await session.flush()
        assert await hit(session, "a", "1.1.1.1", 1, timedelta(hours=1))


class TestEndpointLimits:
    async def test_orders_are_limited_per_visitor(self, client: AsyncClient, session: AsyncSession):
        event = await make_event(session, [tier(capacity=10)])

        async def order(number: int, ip: str):
            body = order_body(
                event, f"order-key-{number:04d}", email=f"buyer{number}@example.test", quantity=1
            )
            return await client.post("/orders", json=body, headers={"X-Client-IP": ip})

        for number in range(5):
            assert (await order(number, "203.0.113.7")).status_code == 201
        assert (await order(5, "203.0.113.7")).status_code == 429
        assert (await order(5, "203.0.113.8")).status_code == 201

    async def test_admin_sign_in_is_limited_per_visitor(self, client: AsyncClient):
        async def attempt(number: int, ip: str):
            return await client.post(
                "/admin/login",
                json={"email": f"nobody{number}@example.test", "password": "example-wrong-pass-1"},
                headers={"X-Client-IP": ip},
            )

        for number in range(20):
            assert (await attempt(number, "203.0.113.7")).status_code == 401
        assert (await attempt(20, "203.0.113.7")).status_code == 429
        # The block belongs to one visitor: everyone else still reaches the sign-in.
        assert (await attempt(21, "203.0.113.9")).status_code == 401


class TestReservationCap:
    async def test_unpaid_reservations_cannot_hold_more_than_a_quarter_of_a_tier(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, [tier(capacity=40)])  # at most 10 held at once

        async def order(number: int, quantity: int):
            body = order_body(
                event,
                f"order-key-{number:04d}",
                email=f"buyer{number}@example.test",
                quantity=quantity,
            )
            return await client.post("/orders", json=body)

        assert (await order(1, 6)).status_code == 201
        refused = await order(2, 6)
        assert refused.status_code == 429
        assert (await order(3, 4)).status_code == 201

    async def test_a_small_tier_still_takes_one_full_order(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, [tier(capacity=10)])
        body = order_body(event, "order-key-0001", quantity=6)
        assert (await client.post("/orders", json=body)).status_code == 201


class FakeMailer:
    def __init__(self) -> None:
        self.last_code = ""

    async def send_login_code(self, to: str, code: str, idempotency_key: str) -> None:
        self.last_code = code


@pytest_asyncio.fixture
async def mailer() -> AsyncIterator[FakeMailer]:
    fake = FakeMailer()
    app.dependency_overrides[get_mailer] = lambda: fake
    yield fake
    app.dependency_overrides.pop(get_mailer, None)


async def unverified_account(session: AsyncSession) -> dict[str, str]:
    """An account made while verification was off: a password and a session, no proven email."""
    user = User(email=EMAIL, password_hash=hash_password(PASSWORD))
    session.add(user)
    await session.flush()
    token = new_token()
    session.add(
        UserSession(
            user_id=user.id,
            token_hash=hash_token(token),
            expires_at=datetime.now(UTC) + timedelta(days=1),
        )
    )
    await session.flush()
    return {"Authorization": f"Bearer {token}"}


class TestVerifiedEmail:
    async def test_an_unverified_account_has_no_access_once_verification_is_required(
        self, client: AsyncClient, session: AsyncSession
    ):
        headers = await unverified_account(session)
        assert (await client.get("/account/me", headers=headers)).status_code == 401
        login = await client.post("/account/login", json={"email": EMAIL, "password": PASSWORD})
        assert login.status_code == 401

    async def test_while_verification_is_off_it_still_works(
        self, client: AsyncClient, session: AsyncSession
    ):
        headers = await unverified_account(session)
        app.dependency_overrides[get_settings] = lambda: make_settings(
            require_email_verification=False, wayforpay_merchant_account=None
        )
        try:
            assert (await client.get("/account/me", headers=headers)).status_code == 200
            login = await client.post("/account/login", json={"email": EMAIL, "password": PASSWORD})
            assert login.status_code == 200
        finally:
            app.dependency_overrides[get_settings] = lambda: make_settings()

    async def test_a_code_verifies_the_address_and_restores_access(
        self, client: AsyncClient, session: AsyncSession, mailer: FakeMailer
    ):
        await unverified_account(session)
        await client.post("/account/request-code", json={"email": EMAIL})
        reset = await client.post(
            "/account/set-password",
            json={
                "email": EMAIL,
                "code": mailer.last_code,
                "password": "example new long password",
            },
        )
        assert reset.status_code == 200
        user = await session.scalar(select(User).where(User.email == EMAIL))
        assert user is not None and user.email_verified_at is not None
        headers = {"Authorization": f"Bearer {reset.json()['token']}"}
        assert (await client.get("/account/me", headers=headers)).status_code == 200

    async def test_signing_in_by_code_marks_a_new_account_verified(
        self, client: AsyncClient, session: AsyncSession, mailer: FakeMailer
    ):
        await client.post("/account/request-code", json={"email": EMAIL})
        verified = await client.post(
            "/account/verify", json={"email": EMAIL, "code": mailer.last_code}
        )
        assert verified.status_code == 200
        user = await session.scalar(select(User).where(User.email == EMAIL))
        assert user is not None and user.email_verified_at is not None

    async def test_the_proof_keeps_its_first_time(
        self, client: AsyncClient, session: AsyncSession, mailer: FakeMailer
    ):
        await client.post("/account/request-code", json={"email": EMAIL})
        await client.post("/account/verify", json={"email": EMAIL, "code": mailer.last_code})
        first = await session.scalar(select(User.email_verified_at).where(User.email == EMAIL))
        await session.execute(
            update(User).where(User.email == EMAIL).values(created_at=datetime.now(UTC))
        )
        await client.post("/account/request-code", json={"email": EMAIL})
        await client.post("/account/verify", json={"email": EMAIL, "code": mailer.last_code})
        again = await session.scalar(select(User.email_verified_at).where(User.email == EMAIL))
        assert again == first

    async def test_a_squatted_account_loses_its_password_and_sessions_when_the_owner_proves_it(
        self, client: AsyncClient, session: AsyncSession, mailer: FakeMailer
    ):
        # Someone registered the address without a code and set their own password.
        squatter = await unverified_account(session)
        await client.post("/account/request-code", json={"email": EMAIL})
        owner = await client.post(
            "/account/verify", json={"email": EMAIL, "code": mailer.last_code}
        )
        assert owner.status_code == 200

        user = await session.scalar(select(User).where(User.email == EMAIL))
        assert user is not None and user.password_hash is None
        assert (await client.get("/account/me", headers=squatter)).status_code == 401
        login = await client.post("/account/login", json={"email": EMAIL, "password": PASSWORD})
        assert login.status_code == 401
