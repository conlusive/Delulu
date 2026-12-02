import asyncio
from datetime import UTC, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy import delete, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.models import AdminUser, Event, Ticket, TicketTier, User, UserSession, Venue
from app.security import hash_token, new_token
from app.tickets import SoldOut, effective_status, issue_ticket
from tests.test_admin_api import auth, event_body, make_admin
from tests.test_events_api import add_event, make_venue

GUEST = "guest@example.test"
OTHER = "other@example.test"


async def make_event(
    session: AsyncSession,
    tiers: list[TicketTier] | None = None,
    venue: Venue | None = None,
    **overrides: object,
) -> Event:
    venue = venue or await make_venue(session)
    start = datetime.now(UTC) + timedelta(days=10)
    fields: dict[str, object] = {
        "starts_at": start,
        "ends_at": start + timedelta(hours=8),
        "tickets": tiers
        if tiers is not None
        else [TicketTier(position=1, name="Std", price_uah=300)],
        **overrides,
    }
    return await add_event(session, venue, 1, **fields)


async def guest_headers(session: AsyncSession, email: str = GUEST) -> dict[str, str]:
    user = User(email=email, email_verified_at=datetime.now(UTC))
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


def issue(
    client: AsyncClient,
    headers: dict[str, str],
    event: Event,
    key: str = "key-00000001",
    email: str = GUEST,
    tier: str = "Std",
):
    return client.post(
        f"/admin/events/{event.id}/tickets",
        headers=headers,
        json={"email": email, "tierName": tier, "issueKey": key},
    )


class TestEffectiveStatus:
    @pytest.mark.parametrize(
        ("manual", "capacity", "sold", "expected"),
        [
            ("available", None, 999, "available"),  # no limit, nothing derived
            ("available", 100, 0, "available"),
            ("available", 100, 80, "low"),  # exactly 20% left
            ("available", 100, 79, "available"),
            ("available", 100, 100, "soldOut"),
            ("available", 100, 120, "soldOut"),  # capacity lowered under what was sold
            ("available", 3, 2, "low"),  # at least one ticket left counts as low
            ("low", 100, 0, "low"),  # the admin's own "low" is never lowered
            ("low", 100, 100, "soldOut"),
            ("soon", 100, 100, "soon"),  # not on sale yet, whatever the stock
            ("soldOut", 100, 0, "soldOut"),  # closed by hand
            ("available", 0, 0, "soldOut"),
        ],
    )
    def test_capacity_only_moves_a_tier_towards_sold_out(
        self, manual: str, capacity: int | None, sold: int, expected: str
    ):
        assert effective_status(manual, capacity, sold) == expected


class TestIssue:
    async def test_needs_an_admin(self, client: AsyncClient, session: AsyncSession):
        event = await make_event(session)
        assert (await issue(client, {}, event)).status_code == 401
        guest = await guest_headers(session)
        assert (await issue(client, guest, event)).status_code == 401

    async def test_issues_a_ticket_with_a_snapshot_and_a_secret_code(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session)
        admin = await auth(client, session)
        response = await issue(client, admin, event, email="  Guest@Example.TEST ")
        assert response.status_code == 201
        body = response.json()
        assert body["email"] == GUEST
        assert (body["tierName"], body["priceUah"], body["status"]) == ("Std", 300, "valid")
        assert "code" not in body
        stored = await session.scalar(select(Ticket))
        assert stored is not None and len(stored.code) >= 20
        assert stored.issued_by is not None

    async def test_the_same_key_returns_the_same_ticket(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session)
        admin = await auth(client, session)
        first = await issue(client, admin, event)
        again = await issue(client, admin, event)
        assert (first.status_code, again.status_code) == (201, 200)
        assert again.json()["id"] == first.json()["id"]
        assert await session.scalar(select(func.count()).select_from(Ticket)) == 1

    async def test_a_key_cannot_be_reused_for_another_ticket(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session)
        admin = await auth(client, session)
        await issue(client, admin, event)
        assert (await issue(client, admin, event, email=OTHER)).status_code == 409

    async def test_stops_at_the_capacity_and_a_cancellation_frees_a_place(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(
            session, [TicketTier(position=1, name="Std", price_uah=300, capacity=2)]
        )
        admin = await auth(client, session)
        first = await issue(client, admin, event, key="key-00000001")
        await issue(client, admin, event, key="key-00000002")
        full = await issue(client, admin, event, key="key-00000003")
        assert full.status_code == 409

        cancel = await client.post(f"/admin/tickets/{first.json()['id']}/cancel", headers=admin)
        assert cancel.status_code == 200
        assert (await issue(client, admin, event, key="key-00000003")).status_code == 201

    async def test_a_tier_without_capacity_has_no_limit(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session)
        admin = await auth(client, session)
        for number in range(5):
            assert (
                await issue(client, admin, event, key=f"key-0000000{number}")
            ).status_code == 201

    async def test_capacity_is_counted_per_tier(self, client: AsyncClient, session: AsyncSession):
        event = await make_event(
            session,
            [
                TicketTier(position=1, name="Std", price_uah=300, capacity=1),
                TicketTier(position=2, name="VIP", price_uah=900, capacity=1),
            ],
        )
        admin = await auth(client, session)
        assert (await issue(client, admin, event, key="key-00000001")).status_code == 201
        assert (
            await issue(client, admin, event, key="key-00000002", tier="VIP")
        ).status_code == 201

    @pytest.mark.parametrize(
        ("overrides", "tier", "code"),
        [
            ({}, "Nope", 422),
            ({"status": "draft"}, "Std", 409),
            ({"status": "cancelled"}, "Std", 409),
            (
                {
                    "starts_at": datetime.now(UTC) - timedelta(days=1),
                    "ends_at": datetime.now(UTC) - timedelta(hours=1),
                },
                "Std",
                409,
            ),
        ],
    )
    async def test_refuses_tiers_and_events_that_are_not_on_sale(
        self,
        client: AsyncClient,
        session: AsyncSession,
        overrides: dict[str, object],
        tier: str,
        code: int,
    ):
        event = await make_event(session, **overrides)
        admin = await auth(client, session)
        assert (await issue(client, admin, event, tier=tier)).status_code == code
        assert await session.scalar(select(func.count()).select_from(Ticket)) == 0

    async def test_a_manual_soon_or_sold_out_status_does_not_block_the_admin(
        self, client: AsyncClient, session: AsyncSession
    ):
        tiers = [
            TicketTier(position=1, name="Soon", price_uah=1, status="soon"),
            TicketTier(position=2, name="Gone", price_uah=1, status="soldOut"),
        ]
        event = await make_event(session, tiers)
        admin = await auth(client, session)
        for key, tier in (("key-00000001", "Soon"), ("key-00000002", "Gone")):
            response = await issue(client, admin, event, key=key, tier=tier)
            assert response.status_code == 201

    async def test_a_replay_still_answers_after_the_ticket_or_event_changed(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session)
        admin = await auth(client, session)
        first = await issue(client, admin, event)
        await client.post(f"/admin/tickets/{first.json()['id']}/cancel", headers=admin)
        event.status = "draft"
        await session.flush()
        again = await issue(client, admin, event)
        assert again.status_code == 200
        assert (again.json()["id"], again.json()["status"]) == (first.json()["id"], "cancelled")

    async def test_a_key_used_for_another_event_is_a_conflict(
        self, client: AsyncClient, session: AsyncSession
    ):
        first = await make_event(session)
        venue = await session.get(Venue, first.venue_id)
        second = await make_event(session, venue=venue, slug="second-event", route_number=2)
        admin = await auth(client, session)
        assert (await issue(client, admin, first)).status_code == 201
        assert (await issue(client, admin, second)).status_code == 409

    async def test_an_email_that_grows_past_the_limit_when_normalized_is_422(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session)
        admin = await auth(client, session)
        # U+FDFA becomes 18 characters under NFKC.
        email = "\ufdfa" * 14 + "@example.test"
        assert len(email) <= 254
        response = await issue(client, admin, event, email=email)
        assert response.status_code == 422
        assert await session.scalar(select(func.count()).select_from(Ticket)) == 0

    async def test_unknown_event_is_404(self, client: AsyncClient, session: AsyncSession):
        await make_event(session)
        admin = await auth(client, session)
        response = await client.post(
            "/admin/events/999999/tickets",
            headers=admin,
            json={"email": GUEST, "tierName": "Std", "issueKey": "key-00000001"},
        )
        assert response.status_code == 404

    @pytest.mark.parametrize(
        "payload",
        [
            {"email": "nope", "tierName": "Std", "issueKey": "key-00000001"},
            {"email": GUEST, "tierName": "", "issueKey": "key-00000001"},
            {"email": GUEST, "tierName": "Std", "issueKey": "short"},
            {"email": GUEST, "tierName": "Std", "issueKey": "has space in it"},
        ],
    )
    async def test_validates_the_body(
        self, client: AsyncClient, session: AsyncSession, payload: dict[str, str]
    ):
        event = await make_event(session)
        admin = await auth(client, session)
        response = await client.post(
            f"/admin/events/{event.id}/tickets", headers=admin, json=payload
        )
        assert response.status_code == 422


class TestParallelIssue:
    async def test_parallel_requests_cannot_oversell(self, engine: AsyncEngine):
        """Real committed sessions: the shared per-test session cannot run requests in parallel."""
        async with AsyncSession(engine) as setup:
            venue = await make_venue(setup)
            event = await make_event_for(setup, venue)
            admin = AdminUser(email="parallel@example.test", password_hash="x")
            setup.add(admin)
            await setup.flush()
            event_id, admin_id, venue_id = event.id, admin.id, venue.id
            await setup.commit()

        async def attempt(number: int) -> str:
            async with AsyncSession(engine) as own:
                try:
                    await issue_ticket(
                        own,
                        event_id=event_id,
                        tier_name="Std",
                        email=GUEST,
                        issue_key=f"parallel-{number}",
                        admin_id=admin_id,
                    )
                    await own.commit()
                except SoldOut:
                    return "sold-out"
            return "issued"

        try:
            outcomes = await asyncio.gather(*(attempt(n) for n in range(8)))
            async with AsyncSession(engine) as check:
                count = await check.scalar(select(func.count()).select_from(Ticket))
        finally:
            async with AsyncSession(engine) as cleanup:
                await cleanup.execute(delete(Ticket))
                await cleanup.execute(delete(TicketTier).where(TicketTier.event_id == event_id))
                await cleanup.execute(delete(Event).where(Event.id == event_id))
                await cleanup.execute(delete(Venue).where(Venue.id == venue_id))
                await cleanup.execute(delete(AdminUser).where(AdminUser.id == admin_id))
                await cleanup.commit()

        assert sorted(outcomes) == ["issued"] * 3 + ["sold-out"] * 5
        assert count == 3


async def make_event_for(session: AsyncSession, venue: Venue) -> Event:
    start = datetime.now(UTC) + timedelta(days=10)
    return await add_event(
        session,
        venue,
        1,
        starts_at=start,
        ends_at=start + timedelta(hours=8),
        tickets=[TicketTier(position=1, name="Std", price_uah=300, capacity=3)],
    )


class TestCancel:
    async def test_cancelling_twice_is_fine(self, client: AsyncClient, session: AsyncSession):
        event = await make_event(session)
        admin = await auth(client, session)
        ticket_id = (await issue(client, admin, event)).json()["id"]
        first = await client.post(f"/admin/tickets/{ticket_id}/cancel", headers=admin)
        second = await client.post(f"/admin/tickets/{ticket_id}/cancel", headers=admin)
        assert first.status_code == second.status_code == 200
        assert second.json()["status"] == "cancelled"
        assert second.json()["cancelledAt"] == first.json()["cancelledAt"]

    async def test_unknown_ticket_is_404_and_a_guest_cannot_cancel(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session)
        admin = await auth(client, session)
        ticket_id = (await issue(client, admin, event)).json()["id"]
        assert (await client.post("/admin/tickets/99999/cancel", headers=admin)).status_code == 404
        guest = await guest_headers(session)
        response = await client.post(f"/admin/tickets/{ticket_id}/cancel", headers=guest)
        assert response.status_code == 401


class TestAdminList:
    async def test_shows_sales_per_tier_and_the_tickets(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(
            session, [TicketTier(position=1, name="Std", price_uah=300, capacity=5)]
        )
        admin = await auth(client, session)
        await issue(client, admin, event, key="key-00000001")
        cancelled = await issue(client, admin, event, key="key-00000002", email=OTHER)
        await client.post(f"/admin/tickets/{cancelled.json()['id']}/cancel", headers=admin)

        response = await client.get(f"/admin/events/{event.id}/tickets", headers=admin)
        body = response.json()
        assert body["tiers"] == [{"name": "Std", "capacity": 5, "sold": 1}]
        assert [t["status"] for t in body["tickets"]] == ["cancelled", "valid"]
        assert all("code" not in t for t in body["tickets"])

    async def test_needs_an_admin_and_a_known_event(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session)
        assert (await client.get(f"/admin/events/{event.id}/tickets")).status_code == 401
        admin = await auth(client, session)
        assert (await client.get("/admin/events/99999/tickets", headers=admin)).status_code == 404


class TestMyTickets:
    async def test_a_guest_sees_only_their_own_tickets(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session)
        admin = await auth(client, session)
        await issue(client, admin, event, key="key-00000001", email=GUEST)
        await issue(client, admin, event, key="key-00000002", email=OTHER)
        mine = await guest_headers(session, GUEST)
        theirs = await guest_headers(session, OTHER)

        response = await client.get("/account/tickets", headers=mine)
        assert response.status_code == 200
        tickets = response.json()
        assert len(tickets) == 1
        stored = await session.scalar(select(Ticket).where(Ticket.email == GUEST))
        assert stored is not None
        assert tickets[0] == {
            "code": stored.code,
            "status": "valid",
            "tierName": "Std",
            "priceUah": 300,
            "event": {
                "slug": "night-1",
                "title": "Ніч 1",
                "tone": "ember",
                "startsAt": tickets[0]["event"]["startsAt"],
                "endsAt": tickets[0]["event"]["endsAt"],
                "venueName": "Майданчик",
                "cancelled": False,
            },
            "ended": False,
            "refund": "none",
        }
        other = (await client.get("/account/tickets", headers=theirs)).json()
        assert [t["code"] for t in other] != [stored.code]

    async def test_shows_cancelled_tickets_and_cancelled_or_finished_events(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session)
        admin = await auth(client, session)
        ticket_id = (await issue(client, admin, event)).json()["id"]
        await client.post(f"/admin/tickets/{ticket_id}/cancel", headers=admin)
        event.status = "cancelled"
        event.ends_at = datetime.now(UTC) - timedelta(hours=1)
        event.starts_at = event.ends_at - timedelta(hours=8)
        await session.flush()

        mine = await guest_headers(session)
        (ticket,) = (await client.get("/account/tickets", headers=mine)).json()
        assert ticket["status"] == "cancelled"
        assert ticket["event"]["cancelled"] is True
        assert ticket["ended"] is True

    async def test_needs_a_guest_session(self, client: AsyncClient, session: AsyncSession):
        assert (await client.get("/account/tickets")).status_code == 401
        admin = await auth(client, session)
        assert (await client.get("/account/tickets", headers=admin)).status_code == 401

    async def test_an_empty_list_for_a_guest_without_tickets(
        self, client: AsyncClient, session: AsyncSession
    ):
        mine = await guest_headers(session)
        assert (await client.get("/account/tickets", headers=mine)).json() == []


class TestPublicStatus:
    async def test_the_site_shows_the_status_derived_from_the_stock(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(
            session,
            [
                TicketTier(position=1, name="Std", price_uah=300, status="available", capacity=1),
                TicketTier(position=2, name="Soon", price_uah=400, status="soon", capacity=1),
            ],
        )
        admin = await auth(client, session)
        before = (await client.get(f"/events/{event.slug}")).json()["tickets"]
        assert [t["status"] for t in before] == ["low", "soon"]

        await issue(client, admin, event)
        after = (await client.get(f"/events/{event.slug}")).json()["tickets"]
        assert [t["status"] for t in after] == ["soldOut", "soon"]
        assert "capacity" not in after[0]
        listed = (await client.get("/events")).json()[0]["tickets"]
        assert [t["status"] for t in listed] == ["soldOut", "soon"]


class TestEventEditing:
    async def _create(self, client: AsyncClient, session: AsyncSession, **overrides: object):
        venue = await make_venue(session)
        admin = await auth(client, session)
        body = event_body(venue.id, status="published", **overrides)
        created = await client.post("/admin/events", headers=admin, json=body)
        assert created.status_code == 201, created.text
        return admin, body, created.json()["id"]

    async def test_capacity_round_trips(self, client: AsyncClient, session: AsyncSession):
        tiers = [
            {"name": "Early", "priceUah": 300, "status": "available", "capacity": 40},
            {"name": "Door", "priceUah": 500, "status": "soon"},
        ]
        admin, _, event_id = await self._create(client, session, tickets=tiers)
        saved = (await client.get(f"/admin/events/{event_id}", headers=admin)).json()
        assert [t["capacity"] for t in saved["tickets"]] == [40, None]

    async def test_duplicate_tier_names_are_rejected(
        self, client: AsyncClient, session: AsyncSession
    ):
        venue = await make_venue(session)
        admin = await auth(client, session)
        tiers = [
            {"name": "Same", "priceUah": 1, "status": "available"},
            {"name": "Same", "priceUah": 2, "status": "available"},
        ]
        response = await client.post(
            "/admin/events", headers=admin, json=event_body(venue.id, tickets=tiers)
        )
        assert response.status_code == 422

    async def test_a_tier_with_valid_tickets_cannot_be_removed_or_renamed(
        self, client: AsyncClient, session: AsyncSession
    ):
        admin, body, event_id = await self._create(client, session)
        event = await session.get(Event, event_id)
        assert event is not None
        await issue(client, admin, event, tier="Early")

        renamed = {**body, "tickets": [{**body["tickets"][0], "name": "Renamed"}]}  # type: ignore[index]
        refused = await client.put(f"/admin/events/{event_id}", headers=admin, json=renamed)
        assert refused.status_code == 409
        assert "Early" in refused.json()["detail"]

        # Editing the price or capacity of the same tier is fine.
        edited = {**body, "tickets": [{**body["tickets"][0], "priceUah": 350, "capacity": 9}]}  # type: ignore[index]
        edited["tickets"].append(body["tickets"][1])  # type: ignore[attr-defined]
        assert (
            await client.put(f"/admin/events/{event_id}", headers=admin, json=edited)
        ).status_code == 200

    async def test_capacity_cannot_drop_below_the_valid_tickets(
        self, client: AsyncClient, session: AsyncSession
    ):
        admin, body, event_id = await self._create(client, session)
        event = await session.get(Event, event_id)
        assert event is not None
        await issue(client, admin, event, key="key-00000001", tier="Early")
        await issue(client, admin, event, key="key-00000002", tier="Early", email=OTHER)

        def with_capacity(capacity: int) -> dict[str, object]:
            tiers = [{**body["tickets"][0], "capacity": capacity}, body["tickets"][1]]  # type: ignore[index]
            return {**body, "tickets": tiers}

        refused = await client.put(
            f"/admin/events/{event_id}", headers=admin, json=with_capacity(1)
        )
        assert refused.status_code == 409
        assert "Early" in refused.json()["detail"]
        assert (
            await client.put(f"/admin/events/{event_id}", headers=admin, json=with_capacity(2))
        ).status_code == 200

    async def test_a_tier_with_only_cancelled_tickets_can_go(
        self, client: AsyncClient, session: AsyncSession
    ):
        admin, body, event_id = await self._create(client, session)
        event = await session.get(Event, event_id)
        assert event is not None
        ticket_id = (await issue(client, admin, event, tier="Early")).json()["id"]
        await client.post(f"/admin/tickets/{ticket_id}/cancel", headers=admin)

        trimmed = {**body, "tickets": [body["tickets"][1]]}  # type: ignore[index]
        assert (
            await client.put(f"/admin/events/{event_id}", headers=admin, json=trimmed)
        ).status_code == 200


class TestConstraints:
    async def test_the_database_guards_capacity_and_the_cancel_time(self, session: AsyncSession):
        await make_admin(session)
        event = await make_event(session)
        for bad in (
            Ticket(
                code="a" * 20,
                event_id=event.id,
                tier_name="Std",
                price_uah=1,
                email=GUEST,
                status="cancelled",
            ),  # fmt: skip
            Ticket(code="b" * 20, event_id=event.id, tier_name="Std", price_uah=1, email="A@B.C"),
            Ticket(code="c" * 20, event_id=event.id, tier_name="Std", price_uah=-1, email=GUEST),
            Ticket(
                code="d" * 20,
                event_id=event.id,
                tier_name="Std",
                price_uah=1,
                email=GUEST,
                status="used",
            ),  # fmt: skip
        ):
            async with session.begin_nested():
                session.add(bad)
                with pytest.raises(IntegrityError):
                    await session.flush()
        async with session.begin_nested():
            session.add(
                TicketTier(event_id=event.id, position=9, name="Neg", price_uah=1, capacity=-1)
            )
            with pytest.raises(IntegrityError):
                await session.flush()
