import asyncio

import pytest
from httpx import AsyncClient
from sqlalchemy import delete, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.models import AdminUser, Event, Ticket, TicketTier, Venue
from app.tickets import check_in
from tests.test_admin_api import auth
from tests.test_events_api import make_venue
from tests.test_tickets_api import (
    GUEST,
    OTHER,
    guest_headers,
    issue,
    make_event,
    make_event_for,
)


async def code_of(session: AsyncSession, ticket_id: int) -> str:
    code = await session.scalar(select(Ticket.code).where(Ticket.id == ticket_id))
    assert code is not None
    return code


def scan(client: AsyncClient, headers: dict[str, str], event: Event, code: str):
    return client.post(f"/admin/events/{event.id}/scan", headers=headers, json={"code": code})


async def issued(
    client: AsyncClient, session: AsyncSession, headers, event, **kw
) -> tuple[int, str]:
    ticket_id = (await issue(client, headers, event, **kw)).json()["id"]
    return ticket_id, await code_of(session, ticket_id)


class TestScan:
    async def test_needs_an_admin(self, client: AsyncClient, session: AsyncSession):
        event = await make_event(session)
        assert (await scan(client, {}, event, "whatever")).status_code == 401
        guest = await guest_headers(session)
        assert (await scan(client, guest, event, "whatever")).status_code == 401
        assert (await client.get(f"/admin/events/{event.id}/entry")).status_code == 401

    async def test_a_valid_ticket_is_checked_in_once(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session)
        admin = await auth(client, session)
        ticket_id, code = await issued(client, session, admin, event)

        first = await scan(client, admin, event, f"  {code}\n")
        assert first.status_code == 200
        body = first.json()
        assert (body["result"], body["checkedIn"], body["total"]) == ("ok", 1, 1)
        assert body["ticket"]["id"] == ticket_id and body["ticket"]["email"] == GUEST
        assert body["ticket"]["checkedInAt"] is not None

        again = (await scan(client, admin, event, code)).json()
        assert again["result"] == "already_used"
        assert again["ticket"]["checkedInAt"] == body["ticket"]["checkedInAt"]
        assert again["checkedIn"] == 1

    async def test_unknown_cancelled_and_foreign_codes_are_refused(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session)
        venue = await session.get(Venue, event.venue_id)
        other_event = await make_event(session, venue=venue, slug="other-night", route_number=2)
        admin = await auth(client, session)

        _, cancelled_code = await issued(client, session, admin, event, key="key-00000001")
        cancelled_id = await session.scalar(select(Ticket.id).where(Ticket.code == cancelled_code))
        await client.post(f"/admin/tickets/{cancelled_id}/cancel", headers=admin)
        _, foreign_code = await issued(client, session, admin, other_event, key="key-00000002")

        assert (await scan(client, admin, event, "no-such-code")).json()["result"] == "unknown"
        cancelled = (await scan(client, admin, event, cancelled_code)).json()
        assert cancelled["result"] == "cancelled" and cancelled["checkedIn"] == 0
        foreign = (await scan(client, admin, event, foreign_code)).json()
        assert foreign["result"] == "wrong_event" and foreign["ticket"] is None
        # Nothing was marked.
        marked = await session.scalars(select(Ticket).where(Ticket.checked_in_at.is_not(None)))
        assert list(marked) == []

    async def test_unknown_event_is_404_and_the_body_is_validated(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session)
        admin = await auth(client, session)
        missing = await client.post("/admin/events/99999/scan", headers=admin, json={"code": "x"})
        assert missing.status_code == 404
        for bad in ({"code": ""}, {"code": "   "}, {"code": "x" * 65}, {}):
            response = await client.post(f"/admin/events/{event.id}/scan", headers=admin, json=bad)
            assert response.status_code == 422


class TestUndoAndCancel:
    async def test_a_checked_in_ticket_cannot_be_cancelled_until_undone(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session)
        admin = await auth(client, session)
        ticket_id, code = await issued(client, session, admin, event)
        await scan(client, admin, event, code)

        refused = await client.post(f"/admin/tickets/{ticket_id}/cancel", headers=admin)
        assert refused.status_code == 409

        undone = await client.post(f"/admin/tickets/{ticket_id}/undo-check-in", headers=admin)
        assert undone.status_code == 200 and undone.json()["checkedInAt"] is None
        again = await client.post(f"/admin/tickets/{ticket_id}/undo-check-in", headers=admin)
        assert again.status_code == 200
        assert (await scan(client, admin, event, code)).json()["result"] == "ok"
        await client.post(f"/admin/tickets/{ticket_id}/undo-check-in", headers=admin)
        cancelled = await client.post(f"/admin/tickets/{ticket_id}/cancel", headers=admin)
        assert cancelled.status_code == 200

    async def test_undo_needs_an_admin_and_a_known_ticket(
        self, client: AsyncClient, session: AsyncSession
    ):
        admin = await auth(client, session)
        guest = await guest_headers(session)
        assert (await client.post("/admin/tickets/1/undo-check-in")).status_code == 401
        assert (
            await client.post("/admin/tickets/1/undo-check-in", headers=guest)
        ).status_code == 401
        assert (
            await client.post("/admin/tickets/99999/undo-check-in", headers=admin)
        ).status_code == 404

    async def test_a_checked_in_ticket_still_counts_against_the_capacity(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(
            session, [TicketTier(position=1, name="Std", price_uah=1, capacity=1)]
        )
        admin = await auth(client, session)
        _, code = await issued(client, session, admin, event)
        await scan(client, admin, event, code)
        refused = await issue(client, admin, event, key="key-00000002", email=OTHER)
        assert refused.status_code == 409

    async def test_the_database_refuses_a_cancelled_ticket_that_is_checked_in(
        self, session: AsyncSession
    ):
        event = await make_event(session)
        from datetime import UTC, datetime

        now = datetime.now(UTC)
        async with session.begin_nested():
            session.add(
                Ticket(
                    code="z" * 20,
                    event_id=event.id,
                    tier_name="Std",
                    price_uah=1,
                    email=GUEST,
                    status="cancelled",
                    cancelled_at=now,
                    checked_in_at=now,
                )
            )
            with pytest.raises(IntegrityError):
                await session.flush()


class TestEntry:
    async def test_shows_the_counts_and_the_latest_check_ins(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session)
        admin = await auth(client, session)
        codes = []
        for number in range(12):
            _, code = await issued(
                client,
                session,
                admin,
                event,
                key=f"key-{number:08d}",
                email=f"guest{number}@example.test",
            )
            codes.append(code)
        for code in codes[:11]:
            await scan(client, admin, event, code)

        response = await client.get(f"/admin/events/{event.id}/entry", headers=admin)
        body = response.json()
        assert (body["checkedIn"], body["total"]) == (11, 12)
        assert len(body["recent"]) == 10
        assert body["recent"][0]["email"] == "guest10@example.test"
        listed = await client.get(f"/admin/events/{event.id}/tickets", headers=admin)
        assert sum(t["checkedInAt"] is not None for t in listed.json()["tickets"]) == 11

    async def test_unknown_event_is_404(self, client: AsyncClient, session: AsyncSession):
        admin = await auth(client, session)
        assert (await client.get("/admin/events/99999/entry", headers=admin)).status_code == 404


class TestParallelScan:
    async def test_two_scanners_cannot_admit_one_ticket_twice(self, engine: AsyncEngine):
        async with AsyncSession(engine) as setup:
            venue = await make_venue(setup)
            event = await make_event_for(setup, venue)
            admin = AdminUser(email="scanner@example.test", password_hash="x")
            setup.add(admin)
            await setup.flush()
            ticket = Ticket(
                code="parallel-scan-code",
                event_id=event.id,
                tier_name="Std",
                price_uah=1,
                email=GUEST,
            )
            setup.add(ticket)
            await setup.flush()
            event_id, admin_id, venue_id = event.id, admin.id, venue.id
            await setup.commit()

        async def attempt() -> str:
            async with AsyncSession(engine) as own:
                outcome = await check_in(
                    own, event_id=event_id, code="parallel-scan-code", admin_id=admin_id
                )
                await own.commit()
                return outcome.result

        try:
            outcomes = await asyncio.gather(*(attempt() for _ in range(6)))
        finally:
            async with AsyncSession(engine) as cleanup:
                await cleanup.execute(delete(Ticket))
                await cleanup.execute(delete(TicketTier).where(TicketTier.event_id == event_id))
                await cleanup.execute(delete(Event).where(Event.id == event_id))
                await cleanup.execute(delete(Venue).where(Venue.id == venue_id))
                await cleanup.execute(delete(AdminUser).where(AdminUser.id == admin_id))
                await cleanup.commit()

        assert sorted(outcomes) == ["already_used"] * 5 + ["ok"]
