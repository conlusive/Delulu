import asyncio
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.auth import (
    MAX_FAILURES_PER_EMAIL,
    MAX_FAILURES_TOTAL,
    InvalidCredentials,
    TooManyAttempts,
    sign_in,
)
from app.models import AdminSession, AdminUser, Event, LoginFailure
from app.security import hash_password, hash_token
from tests.test_events_api import add_event, make_venue

PASSWORD = "correct horse battery"


async def make_admin(session: AsyncSession, email: str = "boss@example.test") -> AdminUser:
    admin = AdminUser(email=email, password_hash=hash_password(PASSWORD))
    session.add(admin)
    await session.flush()
    return admin


async def login(client: AsyncClient, email: str = "boss@example.test", password: str = PASSWORD):
    return await client.post("/admin/login", json={"email": email, "password": password})


async def auth(client: AsyncClient, session: AsyncSession) -> dict[str, str]:
    await make_admin(session)
    response = await login(client)
    return {"Authorization": f"Bearer {response.json()['token']}"}


def event_body(venue_id: int, **overrides: object) -> dict[str, object]:
    return {
        "slug": "new-night",
        "title": "Нова ніч",
        "summary": "Опис",
        "tone": "lime",
        "routeNumber": 7,
        "genres": ["house"],
        "startsAt": "2027-02-06T20:00:00+02:00",
        "endsAt": "2027-02-07T04:00:00+02:00",
        "venueId": venue_id,
        "minAge": 18,
        "dressCode": "",
        "ticketUrl": None,
        "status": "draft",
        "lineup": [
            {"time": "20:00", "artist": "A", "style": "house"},
            {"time": "00:30", "artist": "B", "style": "techno"},
        ],
        "tickets": [
            {"name": "Early", "priceUah": 300, "status": "available", "note": None},
            {"name": "Door", "priceUah": 500, "status": "soon"},
        ],
        **overrides,
    }


class TestLogin:
    async def test_returns_a_session_token(self, client: AsyncClient, session: AsyncSession):
        await make_admin(session)
        response = await login(client, email="  Boss@Example.test ")
        assert response.status_code == 200
        token = response.json()["token"]
        stored = await session.scalar(select(AdminSession.token_hash))
        assert stored == hash_token(token)
        assert stored != token

    async def test_wrong_password_and_unknown_email_look_the_same(
        self, client: AsyncClient, session: AsyncSession
    ):
        await make_admin(session)
        wrong = await login(client, password="nope")
        unknown = await login(client, email="who@example.test")
        assert wrong.status_code == unknown.status_code == 401
        assert wrong.json() == unknown.json()

    async def test_locks_an_email_after_repeated_failures(
        self, client: AsyncClient, session: AsyncSession
    ):
        await make_admin(session)
        for _ in range(MAX_FAILURES_PER_EMAIL):
            assert (await login(client, password="nope")).status_code == 401
        locked = await login(client)  # even the right password is refused while locked
        assert locked.status_code == 429
        assert "Retry-After" in locked.headers

    async def test_old_failures_do_not_count(self, client: AsyncClient, session: AsyncSession):
        await make_admin(session)
        old = datetime.now(UTC) - timedelta(hours=1)
        session.add_all(
            LoginFailure(email="boss@example.test", created_at=old)
            for _ in range(MAX_FAILURES_PER_EMAIL)
        )
        await session.flush()
        assert (await login(client)).status_code == 200
        assert await session.scalar(select(func.count()).select_from(LoginFailure)) == 0

    async def test_global_cap_stops_guessing_across_emails(
        self, client: AsyncClient, session: AsyncSession
    ):
        await make_admin(session)
        session.add_all(LoginFailure(email=f"x{i}@example.test") for i in range(MAX_FAILURES_TOTAL))
        await session.flush()
        assert (await login(client)).status_code == 429

    async def test_success_clears_that_emails_failures(
        self, client: AsyncClient, session: AsyncSession
    ):
        await make_admin(session)
        await login(client, password="nope")
        await login(client)
        assert await session.scalar(select(func.count()).select_from(LoginFailure)) == 0

    async def test_rejects_an_oversized_password(self, client: AsyncClient):
        assert (await login(client, password="x" * 2000)).status_code == 422


class TestSignInConcurrency:
    async def test_parallel_guesses_cannot_outrun_the_limit(self, engine: AsyncEngine):
        """Real committed sessions: the shared per-test session cannot run requests in parallel."""
        email = "parallel@example.test"
        async with AsyncSession(engine) as setup:
            setup.add(AdminUser(email=email, password_hash=hash_password("right-password")))
            await setup.commit()

        async def attempt() -> str:
            async with AsyncSession(engine) as own:
                try:
                    await sign_in(own, email, "wrong-password")
                except InvalidCredentials:
                    return "invalid"
                except TooManyAttempts:
                    return "locked"
            return "signed-in"

        try:
            outcomes = await asyncio.gather(*(attempt() for _ in range(MAX_FAILURES_PER_EMAIL * 2)))
        finally:
            async with AsyncSession(engine) as cleanup:
                await cleanup.execute(delete(LoginFailure).where(LoginFailure.email == email))
                await cleanup.execute(delete(AdminUser).where(AdminUser.email == email))
                await cleanup.commit()

        assert sorted(outcomes) == ["invalid"] * MAX_FAILURES_PER_EMAIL + [
            "locked"
        ] * MAX_FAILURES_PER_EMAIL


class TestSession:
    async def test_requires_a_token(self, client: AsyncClient):
        for headers in ({}, {"Authorization": "Bearer"}, {"Authorization": "Basic abc"}):
            response = await client.get("/admin/me", headers=headers)
            assert response.status_code == 401

    async def test_unknown_token_is_refused(self, client: AsyncClient):
        response = await client.get("/admin/me", headers={"Authorization": "Bearer nope"})
        assert response.status_code == 401

    async def test_me(self, client: AsyncClient, session: AsyncSession):
        headers = await auth(client, session)
        response = await client.get("/admin/me", headers=headers)
        assert response.json() == {"email": "boss@example.test", "role": "admin"}

    async def test_expired_session_is_refused(self, client: AsyncClient, session: AsyncSession):
        headers = await auth(client, session)
        await session.execute(
            update(AdminSession).values(
                created_at=datetime.now(UTC) - timedelta(days=9),
                expires_at=datetime.now(UTC) - timedelta(days=1),
            )
        )
        assert (await client.get("/admin/me", headers=headers)).status_code == 401

    async def test_logout_ends_the_session(self, client: AsyncClient, session: AsyncSession):
        headers = await auth(client, session)
        assert (await client.post("/admin/logout", headers=headers)).status_code == 204
        assert (await client.get("/admin/me", headers=headers)).status_code == 401

    async def test_login_removes_expired_sessions(self, client: AsyncClient, session: AsyncSession):
        admin = await make_admin(session)
        now = datetime.now(UTC)
        session.add(
            AdminSession(
                user_id=admin.id,
                token_hash="a" * 64,
                created_at=now - timedelta(days=9),
                expires_at=now - timedelta(days=2),
            )
        )
        await session.flush()
        await login(client)
        hashes = (await session.scalars(select(AdminSession.token_hash))).all()
        assert "a" * 64 not in hashes


ADMIN_ROUTES = [
    ("GET", "/admin/venues"),
    ("GET", "/admin/events"),
    ("GET", "/admin/events/1"),
    ("POST", "/admin/events"),
    ("PUT", "/admin/events/1"),
    ("POST", "/admin/venues"),
    ("PUT", "/admin/venues/1"),
]


@pytest.mark.parametrize(("method", "path"), ADMIN_ROUTES)
async def test_admin_routes_require_a_session(client: AsyncClient, method: str, path: str):
    assert (await client.request(method, path, json={})).status_code == 401


class TestEvents:
    async def test_lists_venues_and_events_including_drafts(
        self, client: AsyncClient, session: AsyncSession
    ):
        headers = await auth(client, session)
        venue = await make_venue(session)
        await add_event(session, venue, 1, status="draft")
        venues = (await client.get("/admin/venues", headers=headers)).json()
        assert [v["name"] for v in venues] == ["Майданчик"]
        events = (await client.get("/admin/events", headers=headers)).json()
        assert [(e["slug"], e["status"], e["venueName"]) for e in events] == [
            ("night-1", "draft", "Майданчик")
        ]

    async def test_creates_an_event_with_lineup_and_tickets(
        self, client: AsyncClient, session: AsyncSession
    ):
        headers = await auth(client, session)
        venue = await make_venue(session)
        response = await client.post("/admin/events", json=event_body(venue.id), headers=headers)
        assert response.status_code == 201
        created = response.json()
        assert [s["time"] for s in created["lineup"]] == ["20:00", "00:30"]
        assert [t["name"] for t in created["tickets"]] == ["Early", "Door"]
        fetched = await client.get(f"/admin/events/{created['id']}", headers=headers)
        assert fetched.json() == created

    async def test_draft_stays_out_of_the_public_api(
        self, client: AsyncClient, session: AsyncSession
    ):
        headers = await auth(client, session)
        venue = await make_venue(session)
        await client.post("/admin/events", json=event_body(venue.id), headers=headers)
        assert (await client.get("/events")).json() == []
        await client.post(
            "/admin/events",
            json=event_body(venue.id, slug="live", routeNumber=8, status="published"),
            headers=headers,
        )
        assert [e["slug"] for e in (await client.get("/events")).json()] == ["live"]

    async def test_update_replaces_lineup_and_tickets(
        self, client: AsyncClient, session: AsyncSession
    ):
        headers = await auth(client, session)
        venue = await make_venue(session)
        created = (
            await client.post("/admin/events", json=event_body(venue.id), headers=headers)
        ).json()
        body = event_body(
            venue.id,
            title="Інша назва",
            lineup=[{"time": "21:00", "artist": "C", "style": "disco"}],
            tickets=[{"name": "Only", "priceUah": 100, "status": "low"}],
        )
        response = await client.put(f"/admin/events/{created['id']}", json=body, headers=headers)
        assert response.status_code == 200
        updated = response.json()
        assert updated["title"] == "Інша назва"
        assert [s["artist"] for s in updated["lineup"]] == ["C"]
        assert [t["name"] for t in updated["tickets"]] == ["Only"]

    async def test_update_keeps_its_own_slug_and_route_number(
        self, client: AsyncClient, session: AsyncSession
    ):
        headers = await auth(client, session)
        venue = await make_venue(session)
        created = (
            await client.post("/admin/events", json=event_body(venue.id), headers=headers)
        ).json()
        response = await client.put(
            f"/admin/events/{created['id']}", json=event_body(venue.id), headers=headers
        )
        assert response.status_code == 200

    async def test_rejects_a_taken_slug_or_route_number(
        self, client: AsyncClient, session: AsyncSession
    ):
        headers = await auth(client, session)
        venue = await make_venue(session)
        await client.post("/admin/events", json=event_body(venue.id), headers=headers)
        same_slug = await client.post(
            "/admin/events", json=event_body(venue.id, routeNumber=9), headers=headers
        )
        same_route = await client.post(
            "/admin/events", json=event_body(venue.id, slug="other"), headers=headers
        )
        assert same_slug.status_code == same_route.status_code == 409

    async def test_unknown_venue_is_a_client_error(
        self, client: AsyncClient, session: AsyncSession
    ):
        headers = await auth(client, session)
        response = await client.post("/admin/events", json=event_body(999_999), headers=headers)
        assert response.status_code == 422

    async def test_missing_event_is_404(self, client: AsyncClient, session: AsyncSession):
        headers = await auth(client, session)
        venue = await make_venue(session)
        assert (await client.get("/admin/events/999999", headers=headers)).status_code == 404
        put = await client.put("/admin/events/999999", json=event_body(venue.id), headers=headers)
        assert put.status_code == 404

    @pytest.mark.parametrize(
        "override",
        [
            {"slug": "Bad Slug"},
            {"title": "  "},
            {"tone": "red"},
            {"status": "archived"},
            {"ticketUrl": "http://insecure.example.test"},
            {"endsAt": "2027-02-06T19:00:00+02:00"},
            {"endsAt": "2027-02-08T20:00:00+02:00"},
            {"startsAt": "2027-02-06T20:00:00"},
            {"minAge": 120},
            {"routeNumber": 0},
            {"lineup": [{"time": "25:00", "artist": "A", "style": "x"}]},
            {"tickets": [{"name": "T", "priceUah": -1, "status": "available"}]},
            {"tickets": [{"name": "T", "priceUah": 1, "status": "free"}]},
        ],
    )
    async def test_rejects_invalid_input(
        self, client: AsyncClient, session: AsyncSession, override: dict[str, object]
    ):
        headers = await auth(client, session)
        venue = await make_venue(session)
        response = await client.post(
            "/admin/events", json=event_body(venue.id, **override), headers=headers
        )
        assert response.status_code == 422
        assert await session.scalar(select(func.count()).select_from(Event)) == 0

    async def test_blank_ticket_link_becomes_null(self, client: AsyncClient, session: AsyncSession):
        headers = await auth(client, session)
        venue = await make_venue(session)
        response = await client.post(
            "/admin/events", json=event_body(venue.id, ticketUrl="  "), headers=headers
        )
        assert response.json()["ticketUrl"] is None


class TestVenues:
    BODY = {"name": "Новий клуб", "address": "Львів, вул. Тестова 1", "shelter": ""}

    async def test_create_and_edit_a_venue(self, client: AsyncClient, session: AsyncSession):
        headers = await auth(client, session)
        created = await client.post("/admin/venues", json=self.BODY, headers=headers)
        assert created.status_code == 201
        venue_id = created.json()["id"]
        changed = {
            **self.BODY,
            "address": "Львів, вул. Інша 2",
            "shelter": "Підвал сусіднього будинку",
        }
        edited = await client.put(f"/admin/venues/{venue_id}", json=changed, headers=headers)
        assert edited.status_code == 200
        assert edited.json()["address"] == "Львів, вул. Інша 2"
        assert edited.json()["shelter"] == "Підвал сусіднього будинку"

    async def test_name_must_be_unique_and_filled(self, client: AsyncClient, session: AsyncSession):
        headers = await auth(client, session)
        await client.post("/admin/venues", json=self.BODY, headers=headers)
        again = await client.post("/admin/venues", json=self.BODY, headers=headers)
        assert again.status_code == 409
        nameless = {**self.BODY, "name": "  "}
        blank = await client.post("/admin/venues", json=nameless, headers=headers)
        assert blank.status_code == 422

    async def test_unknown_venue_is_not_found(self, client: AsyncClient, session: AsyncSession):
        headers = await auth(client, session)
        response = await client.put("/admin/venues/999999", json=self.BODY, headers=headers)
        assert response.status_code == 404
