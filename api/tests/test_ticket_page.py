from datetime import UTC, datetime, timedelta

from httpx import AsyncClient
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.deps import get_mailer
from app.mailer import MailError
from app.main import app
from app.models import Event, Ticket
from tests.test_admin_api import auth
from tests.test_roles import scanner_headers
from tests.test_scan_api import issued
from tests.test_tickets_api import make_event


class TestPublicTicket:
    async def test_shows_what_the_holder_needs_and_no_email(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session)
        admin = await auth(client, session)
        _, code = await issued(client, session, admin, event)

        response = await client.get(f"/tickets/{code}")
        assert response.status_code == 200
        body = response.json()
        assert body["status"] == "valid" and body["used"] is False and body["ended"] is False
        assert body["tierName"] == "Std" and body["priceUah"] == 300
        assert body["event"]["slug"] == event.slug and body["event"]["venueName"]
        assert "email" not in response.text and "guest@example.test" not in response.text

    async def test_tells_when_it_was_used_or_cancelled(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session)
        admin = await auth(client, session)
        used_id, used = await issued(client, session, admin, event, key="key-00000001")
        cancelled_id, cancelled = await issued(client, session, admin, event, key="key-00000002")
        await client.post(f"/admin/events/{event.id}/scan", headers=admin, json={"code": used})
        await client.post(f"/admin/tickets/{cancelled_id}/cancel", headers=admin)

        assert (await client.get(f"/tickets/{used}")).json()["used"] is True
        assert (await client.get(f"/tickets/{cancelled}")).json()["status"] == "cancelled"

    async def test_an_ended_event_is_marked(self, client: AsyncClient, session: AsyncSession):
        event = await make_event(session)
        admin = await auth(client, session)
        ticket_id, code = await issued(client, session, admin, event)
        now = datetime.now(UTC)
        await session.execute(
            update(Event).values(
                starts_at=now - timedelta(hours=10), ends_at=now - timedelta(hours=2)
            )
        )
        await session.execute(update(Ticket).values(created_at=now - timedelta(days=3)))
        assert (await client.get(f"/tickets/{code}")).json()["ended"] is True

    async def test_unknown_or_malformed_codes_are_not_found(self, client: AsyncClient):
        for code in ("nope", "a" * 65, "..%2F..", "has space"):
            assert (await client.get(f"/tickets/{code}")).status_code == 404, code

    async def test_a_visitor_cannot_try_codes_without_limit(self, client: AsyncClient):
        statuses = {(await client.get("/tickets/guess-me")).status_code for _ in range(610)}
        assert 429 in statuses


class FakeMailer:
    def __init__(self) -> None:
        self.sent: list[tuple[str, str, list[str], str, str]] = []
        self.fail = False

    async def send_login_code(self, to: str, code: str, idempotency_key: str) -> None:
        raise AssertionError("not used here")

    async def send_tickets(self, to, event_title, ticket_urls, account_url, idempotency_key):
        if self.fail:
            raise MailError("down")
        self.sent.append((to, event_title, ticket_urls, account_url, idempotency_key))


class TestSendTicket:
    async def test_an_admin_sends_the_ticket_link_to_its_holder(
        self, client: AsyncClient, session: AsyncSession
    ):
        fake = FakeMailer()
        app.dependency_overrides[get_mailer] = lambda: fake
        try:
            event = await make_event(session)
            admin = await auth(client, session)
            ticket_id, code = await issued(client, session, admin, event)

            first = await client.post(f"/admin/tickets/{ticket_id}/send", headers=admin)
            second = await client.post(f"/admin/tickets/{ticket_id}/send", headers=admin)
        finally:
            app.dependency_overrides.pop(get_mailer, None)
        assert first.status_code == second.status_code == 204
        assert len(fake.sent) == 2
        to, title, urls, account_url, key = fake.sent[0]
        assert to == "guest@example.test" and title == event.title
        assert urls == [f"https://site.example.test/t/{code}"]
        assert account_url == "https://site.example.test/account"
        # A second click is a new email on purpose, so it must not reuse the idempotency key.
        assert key != fake.sent[1][4]

    async def test_a_scanner_cannot_send_and_a_cancelled_ticket_is_not_sent(
        self, client: AsyncClient, session: AsyncSession
    ):
        fake = FakeMailer()
        app.dependency_overrides[get_mailer] = lambda: fake
        try:
            event = await make_event(session)
            admin = await auth(client, session)
            ticket_id, _ = await issued(client, session, admin, event)
            scanner = await scanner_headers(client, session)
            assert (
                await client.post(f"/admin/tickets/{ticket_id}/send", headers=scanner)
            ).status_code == 403
            await client.post(f"/admin/tickets/{ticket_id}/cancel", headers=admin)
            assert (
                await client.post(f"/admin/tickets/{ticket_id}/send", headers=admin)
            ).status_code == 409
            assert (
                await client.post("/admin/tickets/999999/send", headers=admin)
            ).status_code == 404
        finally:
            app.dependency_overrides.pop(get_mailer, None)
        assert fake.sent == []

    async def test_a_mail_failure_is_a_gateway_error(
        self, client: AsyncClient, session: AsyncSession
    ):
        fake = FakeMailer()
        fake.fail = True
        app.dependency_overrides[get_mailer] = lambda: fake
        try:
            event = await make_event(session)
            admin = await auth(client, session)
            ticket_id, _ = await issued(client, session, admin, event)
            response = await client.post(f"/admin/tickets/{ticket_id}/send", headers=admin)
        finally:
            app.dependency_overrides.pop(get_mailer, None)
        assert response.status_code == 502
