import hashlib
from datetime import UTC, datetime, timedelta

from httpx import AsyncClient
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Event, Ticket, Venue
from tests.test_admin_api import auth
from tests.test_roles import scanner_headers
from tests.test_scan_api import issued
from tests.test_tickets_api import make_event


def sha(code: str) -> str:
    return hashlib.sha256(code.encode()).hexdigest()


def batch(client: AsyncClient, headers, event, items: list[dict[str, str]]):
    return client.post(
        f"/admin/events/{event.id}/scan-batch", headers=headers, json={"items": items}
    )


async def age_tickets(session: AsyncSession, minutes: int = 120) -> None:
    """Tickets are made a moment ago in a test; an offline scan can only come after the sale."""
    await session.execute(
        update(Ticket).values(created_at=datetime.now(UTC) - timedelta(minutes=minutes))
    )
    await session.flush()


def stamp(minutes_ago: int) -> str:
    return (datetime.now(UTC) - timedelta(minutes=minutes_ago)).isoformat()


class TestDoorEvents:
    async def test_lists_only_events_that_are_on_or_coming(
        self, client: AsyncClient, session: AsyncSession
    ):
        now = datetime.now(UTC)
        coming = await make_event(session, status="published")
        venue = await session.get(Venue, coming.venue_id)
        await make_event(session, venue=venue, slug="draft-night", route_number=2, status="draft")
        await make_event(
            session,
            venue=venue,
            slug="old-night",
            route_number=3,
            status="published",
            starts_at=now - timedelta(days=40),
            ends_at=now - timedelta(days=40) + timedelta(hours=8),
        )
        scanner = await scanner_headers(client, session)
        response = await client.get("/admin/entry/events", headers=scanner)
        assert response.status_code == 200
        assert [item["id"] for item in response.json()] == [coming.id]

    async def test_needs_a_signed_in_account(self, client: AsyncClient):
        assert (await client.get("/admin/entry/events")).status_code == 401


class TestManifest:
    async def test_lists_hashed_codes_and_no_personal_data(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session)
        admin = await auth(client, session)
        ticket_id, code = await issued(client, session, admin, event)
        scanner = await scanner_headers(client, session)

        response = await client.get(f"/admin/events/{event.id}/manifest", headers=scanner)
        assert response.status_code == 200
        body = response.json()
        assert body["tickets"] == [
            {"h": sha(code), "id": ticket_id, "tier": "Std", "state": "valid", "usedAt": None}
        ]
        assert code not in response.text and "guest@example.test" not in response.text

    async def test_shows_used_and_cancelled_tickets_and_skips_other_events(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session)
        venue = await session.get(Venue, event.venue_id)
        other = await make_event(session, venue=venue, slug="other-night", route_number=2)
        admin = await auth(client, session)
        used_id, used_code = await issued(client, session, admin, event, key="key-00000001")
        cancelled_id, _ = await issued(client, session, admin, event, key="key-00000002")
        await issued(client, session, admin, other, key="key-00000003")
        await client.post(f"/admin/events/{event.id}/scan", headers=admin, json={"code": used_code})
        await client.post(f"/admin/tickets/{cancelled_id}/cancel", headers=admin)

        tickets = (await client.get(f"/admin/events/{event.id}/manifest", headers=admin)).json()[
            "tickets"
        ]
        by_id = {item["id"]: item for item in tickets}
        assert set(by_id) == {used_id, cancelled_id}
        assert by_id[used_id]["usedAt"] is not None and by_id[used_id]["state"] == "valid"
        assert by_id[cancelled_id]["state"] == "cancelled"

    async def test_unknown_event_and_anonymous(self, client: AsyncClient, session: AsyncSession):
        scanner = await scanner_headers(client, session)
        assert (
            await client.get("/admin/events/999999/manifest", headers=scanner)
        ).status_code == 404
        assert (await client.get("/admin/events/1/manifest")).status_code == 401


class TestScanBatch:
    async def test_marks_tickets_at_the_time_they_were_scanned(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session)
        admin = await auth(client, session)
        ticket_id, code = await issued(client, session, admin, event)
        scanner = await scanner_headers(client, session)
        await age_tickets(session)

        at = stamp(30)
        response = await batch(client, scanner, event, [{"code": code, "scannedAt": at}])
        assert response.status_code == 200
        body = response.json()
        assert [r["result"] for r in body["results"]] == ["ok"]
        assert (body["checkedIn"], body["total"]) == (1, 1)
        ticket = await session.get(Ticket, ticket_id)
        await session.refresh(ticket)
        assert ticket.checked_in_at is not None
        assert abs((ticket.checked_in_at - datetime.fromisoformat(at)).total_seconds()) < 1

    async def test_sending_the_same_batch_twice_changes_nothing(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session)
        admin = await auth(client, session)
        _, code = await issued(client, session, admin, event)
        scanner = await scanner_headers(client, session)
        await age_tickets(session)
        items = [{"code": code, "scannedAt": stamp(10)}]
        first = (await batch(client, scanner, event, items)).json()
        again = (await batch(client, scanner, event, items)).json()
        assert [r["result"] for r in first["results"]] == ["ok"]
        assert [r["result"] for r in again["results"]] == ["ok"]
        assert again["checkedIn"] == 1

    async def test_a_ticket_already_used_elsewhere_is_a_conflict(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session)
        admin = await auth(client, session)
        _, code = await issued(client, session, admin, event)
        await client.post(f"/admin/events/{event.id}/scan", headers=admin, json={"code": code})
        scanner = await scanner_headers(client, session)
        body = (await batch(client, scanner, event, [{"code": code, "scannedAt": stamp(5)}])).json()
        assert body["results"][0]["result"] == "already_used"
        assert body["results"][0]["ticket"]["checkedInAt"] is not None

    async def test_each_item_gets_its_own_verdict_in_order(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session)
        venue = await session.get(Venue, event.venue_id)
        other = await make_event(session, venue=venue, slug="other-night", route_number=2)
        admin = await auth(client, session)
        _, good = await issued(client, session, admin, event, key="key-00000001")
        cancelled_id, cancelled = await issued(client, session, admin, event, key="key-00000002")
        _, foreign = await issued(client, session, admin, other, key="key-00000003")
        await client.post(f"/admin/tickets/{cancelled_id}/cancel", headers=admin)
        await age_tickets(session)

        items = [
            {"code": "no-such-code", "scannedAt": stamp(9)},
            {"code": good, "scannedAt": stamp(8)},
            {"code": cancelled, "scannedAt": stamp(7)},
            {"code": foreign, "scannedAt": stamp(6)},
            {"code": good, "scannedAt": stamp(5)},
        ]
        results = (await batch(client, admin, event, items)).json()["results"]
        assert [r["result"] for r in results] == [
            "unknown",
            "ok",
            "cancelled",
            "wrong_event",
            "already_used",
        ]

    async def test_a_time_in_the_future_is_clamped_to_now(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session)
        admin = await auth(client, session)
        ticket_id, code = await issued(client, session, admin, event)
        future = (datetime.now(UTC) + timedelta(days=3)).isoformat()
        await batch(client, admin, event, [{"code": code, "scannedAt": future}])
        ticket = await session.get(Ticket, ticket_id)
        await session.refresh(ticket)
        assert ticket.checked_in_at is not None
        assert ticket.checked_in_at <= datetime.now(UTC) + timedelta(seconds=5)

    async def test_the_batch_is_bounded_and_validated(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session)
        admin = await auth(client, session)
        too_many = [{"code": "x", "scannedAt": stamp(1)}] * 201
        assert (await batch(client, admin, event, too_many)).status_code == 422
        assert (await batch(client, admin, event, [])).status_code == 422
        naive = [{"code": "x", "scannedAt": "2027-01-01T10:00:00"}]
        assert (await batch(client, admin, event, naive)).status_code == 422
        assert (await batch(client, {}, event, [])).status_code == 401


class TestGuestSearch:
    async def search(self, client, headers, event, q: str):
        return await client.get(
            f"/admin/events/{event.id}/guests", headers=headers, params={"q": q}
        )

    async def test_finds_guests_by_part_of_the_email(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session)
        admin = await auth(client, session)
        await issued(client, session, admin, event, key="key-00000001", email="olena@example.test")
        await issued(client, session, admin, event, key="key-00000002", email="petro@example.test")
        scanner = await scanner_headers(client, session)

        found = (await self.search(client, scanner, event, "OLEN")).json()
        assert [g["email"] for g in found] == ["olena@example.test"]
        assert {"id", "email", "tierName", "status", "checkedInAt"} == set(found[0])

    async def test_wildcards_are_literal_and_short_queries_are_refused(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session)
        admin = await auth(client, session)
        await issued(client, session, admin, event)
        assert (await self.search(client, admin, event, "%%%")).json() == []
        assert (await self.search(client, admin, event, "_u_")).json() == []
        assert (await self.search(client, admin, event, "ab")).status_code == 422

    async def test_only_the_guests_of_that_event_and_at_most_twenty(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, tiers=None)
        venue = await session.get(Venue, event.venue_id)
        other = await make_event(session, venue=venue, slug="other-night", route_number=2)
        admin = await auth(client, session)
        await issued(client, session, admin, other, key="key-00000099", email="olena@example.test")
        assert (await self.search(client, admin, event, "olena")).json() == []
        for n in range(22):
            ticket = Ticket(
                code=f"code-{n:04d}-padding-padding",
                event_id=event.id,
                tier_name="Std",
                price_uah=0,
                email=f"many{n:02d}@example.test",
            )
            session.add(ticket)
        await session.flush()
        assert len((await self.search(client, admin, event, "many")).json()) == 20

    async def test_needs_an_account(self, client: AsyncClient, session: AsyncSession):
        event = await make_event(session)
        assert (await self.search(client, {}, event, "olena")).status_code == 401


class TestManualCheckIn:
    async def test_checks_a_guest_in_by_ticket_and_refuses_a_repeat(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session)
        admin = await auth(client, session)
        ticket_id, _ = await issued(client, session, admin, event)
        scanner = await scanner_headers(client, session)
        url = f"/admin/events/{event.id}/tickets/{ticket_id}/check-in"
        first = (await client.post(url, headers=scanner)).json()
        assert (first["result"], first["checkedIn"]) == ("ok", 1)
        assert (await client.post(url, headers=scanner)).json()["result"] == "already_used"

    async def test_a_cancelled_ticket_and_a_foreign_event_are_refused(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session)
        venue = await session.get(Venue, event.venue_id)
        other = await make_event(session, venue=venue, slug="other-night", route_number=2)
        admin = await auth(client, session)
        ticket_id, _ = await issued(client, session, admin, event)
        await client.post(f"/admin/tickets/{ticket_id}/cancel", headers=admin)
        ok = await client.post(
            f"/admin/events/{event.id}/tickets/{ticket_id}/check-in", headers=admin
        )
        assert ok.json()["result"] == "cancelled"
        wrong = await client.post(
            f"/admin/events/{other.id}/tickets/{ticket_id}/check-in", headers=admin
        )
        assert wrong.status_code == 404
        assert (
            await client.post(f"/admin/events/{event.id}/tickets/1/check-in")
        ).status_code == 401


class TestScannerScope:
    """A scanner works the events on the door list and nothing else."""

    async def test_drafts_and_long_past_events_are_invisible_to_a_scanner(
        self, client: AsyncClient, session: AsyncSession
    ):
        now = datetime.now(UTC)
        draft = await make_event(session, status="draft")
        venue = await session.get(Venue, draft.venue_id)
        old = await make_event(
            session,
            venue=venue,
            slug="old-night",
            route_number=2,
            status="published",
            starts_at=now - timedelta(days=40),
            ends_at=now - timedelta(days=40) + timedelta(hours=8),
        )
        scanner = await scanner_headers(client, session)
        for event in (draft, old):
            base = f"/admin/events/{event.id}"
            assert (await client.get(f"{base}/entry", headers=scanner)).status_code == 404
            assert (await client.get(f"{base}/manifest", headers=scanner)).status_code == 404
            assert (await client.get(f"{base}/guests?q=abc", headers=scanner)).status_code == 404
            assert (
                await client.post(f"{base}/scan", headers=scanner, json={"code": "x"})
            ).status_code == 404
            one = [{"code": "x", "scannedAt": stamp(1)}]
            assert (await batch(client, scanner, event, one)).status_code == 404
            assert (
                await client.post(f"{base}/tickets/1/check-in", headers=scanner)
            ).status_code == 404

    async def test_an_admin_still_sees_a_draft(self, client: AsyncClient, session: AsyncSession):
        draft = await make_event(session, status="draft")
        admin = await auth(client, session)
        response = await client.get(f"/admin/events/{draft.id}/entry", headers=admin)
        assert response.status_code == 200

    async def test_a_scanner_cannot_undo_an_entry_it_did_not_make(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, status="published")
        admin = await auth(client, session)
        ticket_id, code = await issued(client, session, admin, event)
        await client.post(f"/admin/events/{event.id}/scan", headers=admin, json={"code": code})
        scanner = await scanner_headers(client, session)
        refused = await client.post(f"/admin/tickets/{ticket_id}/undo-check-in", headers=scanner)
        assert refused.status_code == 403
        ticket = await session.get(Ticket, ticket_id)
        await session.refresh(ticket)
        assert ticket.checked_in_at is not None
        # The admin may still take it back.
        allowed = await client.post(f"/admin/tickets/{ticket_id}/undo-check-in", headers=admin)
        assert allowed.status_code == 200

    async def test_a_scanner_can_undo_its_own_entry(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, status="published")
        admin = await auth(client, session)
        ticket_id, code = await issued(client, session, admin, event)
        scanner = await scanner_headers(client, session)
        await client.post(f"/admin/events/{event.id}/scan", headers=scanner, json={"code": code})
        undone = await client.post(f"/admin/tickets/{ticket_id}/undo-check-in", headers=scanner)
        assert undone.status_code == 200
        assert undone.json()["checkedInAt"] is None

    async def test_a_scanner_cannot_undo_a_ticket_of_a_hidden_event(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, status="published")
        admin = await auth(client, session)
        ticket_id, code = await issued(client, session, admin, event)
        scanner = await scanner_headers(client, session)
        await client.post(f"/admin/events/{event.id}/scan", headers=scanner, json={"code": code})
        await session.execute(update(Event).where(Event.id == event.id).values(status="draft"))
        await session.flush()
        response = await client.post(f"/admin/tickets/{ticket_id}/undo-check-in", headers=scanner)
        assert response.status_code == 404

    async def test_guest_search_is_limited_per_account(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, status="published")
        scanner = await scanner_headers(client, session)
        url = f"/admin/events/{event.id}/guests?q=abc"
        codes = {(await client.get(url, headers=scanner)).status_code for _ in range(35)}
        assert 429 in codes


class TestSkewedClock:
    async def test_two_scans_of_one_ticket_with_a_wrong_clock_are_a_conflict(
        self, client: AsyncClient, session: AsyncSession
    ):
        """A time pushed back to the sale moment can no longer pass as the replay of one scan."""
        event = await make_event(session, status="published")
        admin = await auth(client, session)
        _, code = await issued(client, session, admin, event)
        long_ago = (datetime.now(UTC) - timedelta(days=30)).isoformat()
        items = [{"code": code, "scannedAt": long_ago}, {"code": code, "scannedAt": long_ago}]
        results = (await batch(client, admin, event, items)).json()["results"]
        assert [r["result"] for r in results] == ["ok", "already_used"]
