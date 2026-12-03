import hashlib
from datetime import UTC, datetime, timedelta

from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.deps import get_mailer
from app.main import app
from app.models import Event, Ticket, TicketTier
from tests.test_admin_api import auth
from tests.test_roles import scanner_headers
from tests.test_ticket_page import FakeMailer
from tests.test_tickets_api import make_event


def make(client: AsyncClient, headers, event, **fields):
    body = {
        "tierName": "Std",
        "label": "Каса",
        "quantity": 3,
        "createKey": "batch-key-0001",
        **fields,
    }
    return client.post(f"/admin/events/{event.id}/batches", headers=headers, json=body)


def tier(capacity: int | None) -> list[TicketTier]:
    return [TicketTier(position=1, name="Std", price_uah=300, capacity=capacity)]


class TestCreate:
    async def test_makes_the_tickets_at_once_with_no_email_and_no_price(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, status="published")
        admin = await auth(client, session)
        response = await make(client, admin, event)
        assert response.status_code == 201
        body = response.json()
        assert (body["label"], body["quantity"], body["valid"], body["entered"]) == (
            "Каса",
            3,
            3,
            0,
        )
        assert len({t["code"] for t in body["tickets"]}) == 3
        tickets = list(await session.scalars(select(Ticket).where(Ticket.event_id == event.id)))
        assert [t.email for t in tickets] == [None] * 3
        assert [t.price_uah for t in tickets] == [0] * 3

    async def test_a_repeated_key_returns_the_same_batch(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, status="published")
        admin = await auth(client, session)
        first = (await make(client, admin, event)).json()
        again = await make(client, admin, event)
        assert again.status_code == 200
        assert again.json()["tickets"] == first["tickets"]
        count = len(list(await session.scalars(select(Ticket).where(Ticket.event_id == event.id))))
        assert count == 3

    async def test_a_key_cannot_be_reused_for_another_batch(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, status="published")
        admin = await auth(client, session)
        await make(client, admin, event)
        other = await make(client, admin, event, quantity=4)
        assert other.status_code == 409

    async def test_batches_count_against_the_capacity_of_the_tier(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, tiers=tier(5), status="published")
        admin = await auth(client, session)
        assert (await make(client, admin, event, quantity=4)).status_code == 201
        too_many = await make(client, admin, event, quantity=2, createKey="batch-key-0002")
        assert too_many.status_code == 409
        assert (
            await make(client, admin, event, quantity=1, createKey="batch-key-0003")
        ).status_code == 201
        count = len(list(await session.scalars(select(Ticket).where(Ticket.event_id == event.id))))
        assert count == 5

    async def test_a_draft_may_get_a_batch_but_a_finished_event_may_not(
        self, client: AsyncClient, session: AsyncSession
    ):
        draft = await make_event(session, status="draft")
        admin = await auth(client, session)
        assert (await make(client, admin, draft)).status_code == 201
        await session.execute(
            update(Event)
            .where(Event.id == draft.id)
            .values(
                starts_at=datetime.now(UTC) - timedelta(days=2),
                ends_at=datetime.now(UTC) - timedelta(days=2) + timedelta(hours=8),
            )
        )
        await session.flush()
        over = await make(client, admin, draft, createKey="batch-key-0009")
        assert over.status_code == 409

    async def test_validates_the_body(self, client: AsyncClient, session: AsyncSession):
        event = await make_event(session, status="published")
        admin = await auth(client, session)
        for bad in (
            {"quantity": 0},
            {"quantity": 501},
            {"label": "   "},
            {"createKey": "short"},
            {"tierName": "No such tier"},
        ):
            response = await make(client, admin, event, **bad)
            assert response.status_code == 422, bad

    async def test_unknown_event_and_missing_account(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, status="published")
        assert (await make(client, {}, event)).status_code == 401
        admin = await auth(client, session)
        body = {"tierName": "Std", "label": "x", "quantity": 1, "createKey": "batch-key-0001"}
        missing = await client.post("/admin/events/99999/batches", headers=admin, json=body)
        assert missing.status_code == 404

    async def test_a_scanner_cannot_make_or_read_batches(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, status="published")
        admin = await auth(client, session)
        batch = (await make(client, admin, event)).json()
        scanner = await scanner_headers(client, session)
        assert (await make(client, scanner, event, createKey="batch-key-0002")).status_code == 403
        assert (
            await client.get(f"/admin/batches/{batch['id']}", headers=scanner)
        ).status_code == 403
        assert (
            await client.get(f"/admin/events/{event.id}/batches", headers=scanner)
        ).status_code == 403
        cancel = await client.post(f"/admin/batches/{batch['id']}/cancel", headers=scanner)
        assert cancel.status_code == 403


class TestUse:
    async def test_a_batch_ticket_scans_once_and_shows_its_label(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, status="published")
        admin = await auth(client, session)
        code = (await make(client, admin, event)).json()["tickets"][0]["code"]
        scanner = await scanner_headers(client, session)
        url = f"/admin/events/{event.id}/scan"
        first = (await client.post(url, headers=scanner, json={"code": code})).json()
        assert first["result"] == "ok"
        assert first["ticket"]["email"] is None and first["ticket"]["label"] == "Каса"
        second = (await client.post(url, headers=scanner, json={"code": code})).json()
        assert second["result"] == "already_used"

    async def test_the_offline_list_names_the_batch_and_the_ticket_page_works(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, status="published")
        admin = await auth(client, session)
        code = (await make(client, admin, event)).json()["tickets"][0]["code"]
        manifest = (await client.get(f"/admin/events/{event.id}/manifest", headers=admin)).json()
        digest = hashlib.sha256(code.encode()).hexdigest()
        mine = next(t for t in manifest["tickets"] if t["h"] == digest)
        assert mine["tier"] == "Std · Каса"
        page = await client.get(f"/tickets/{code}")
        assert page.status_code == 200 and "email" not in page.json()

    async def test_batch_tickets_stay_out_of_the_ticket_list_but_count_as_sold(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, tiers=tier(10), status="published")
        admin = await auth(client, session)
        await make(client, admin, event)
        listing = (await client.get(f"/admin/events/{event.id}/tickets", headers=admin)).json()
        assert listing["tickets"] == []
        assert listing["tiers"][0]["sold"] == 3

    async def test_a_batch_ticket_cannot_be_emailed(
        self, client: AsyncClient, session: AsyncSession
    ):
        fake = FakeMailer()
        app.dependency_overrides[get_mailer] = lambda: fake
        try:
            event = await make_event(session, status="published")
            admin = await auth(client, session)
            batch = (await make(client, admin, event)).json()
            ticket_id = batch["tickets"][0]["id"]
            response = await client.post(f"/admin/tickets/{ticket_id}/send", headers=admin)
        finally:
            app.dependency_overrides.pop(get_mailer, None)
        assert response.status_code == 409
        assert fake.sent == []

    async def test_the_list_counts_valid_entered_and_cancelled(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, status="published")
        admin = await auth(client, session)
        batch = (await make(client, admin, event)).json()
        used, cancelled = batch["tickets"][0], batch["tickets"][1]
        await client.post(
            f"/admin/events/{event.id}/scan", headers=admin, json={"code": used["code"]}
        )
        await client.post(f"/admin/tickets/{cancelled['id']}/cancel", headers=admin)
        rows = (await client.get(f"/admin/events/{event.id}/batches", headers=admin)).json()
        assert [(r["quantity"], r["valid"], r["entered"], r["cancelled"]) for r in rows] == [
            (3, 2, 1, 1)
        ]


class TestCancel:
    async def test_cancels_only_the_unused_tickets_and_frees_the_places(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, tiers=tier(3), status="published")
        admin = await auth(client, session)
        batch = (await make(client, admin, event)).json()
        used = batch["tickets"][0]["code"]
        await client.post(f"/admin/events/{event.id}/scan", headers=admin, json={"code": used})
        result = await client.post(f"/admin/batches/{batch['id']}/cancel", headers=admin)
        assert result.json() == {"cancelled": 2}
        again = await client.post(f"/admin/batches/{batch['id']}/cancel", headers=admin)
        assert again.json() == {"cancelled": 0}
        detail = (await client.get(f"/admin/batches/{batch['id']}", headers=admin)).json()
        assert [t["status"] for t in detail["tickets"]] == ["valid", "cancelled", "cancelled"]
        # Two places are free again, the one that entered still counts.
        more = await make(client, admin, event, quantity=2, createKey="batch-key-0002")
        assert more.status_code == 201

    async def test_unknown_batch(self, client: AsyncClient, session: AsyncSession):
        admin = await auth(client, session)
        assert (await client.post("/admin/batches/99999/cancel", headers=admin)).status_code == 404
        assert (await client.get("/admin/batches/99999", headers=admin)).status_code == 404


class TestReport:
    async def test_batch_tickets_are_counted_apart_and_bring_no_money(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, status="published")
        admin = await auth(client, session)
        batch = (await make(client, admin, event)).json()
        await client.post(
            f"/admin/events/{event.id}/scan",
            headers=admin,
            json={"code": batch["tickets"][0]["code"]},
        )
        report = (await client.get(f"/admin/events/{event.id}/report", headers=admin)).json()
        assert report["soldBatch"] == 3 and report["soldManual"] == 0 and report["soldOnline"] == 0
        assert report["sold"] == 3 and report["entered"] == 1 and report["noShow"] == 2
        assert report["revenueUah"] == 0
        assert report["tiers"][0]["soldBatch"] == 3
