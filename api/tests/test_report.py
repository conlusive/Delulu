from datetime import UTC, datetime, timedelta

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Order, Ticket, TicketTier
from tests.test_admin_api import auth
from tests.test_roles import scanner_headers
from tests.test_scan_api import issued
from tests.test_tickets_api import make_event


async def online_ticket(session: AsyncSession, event, order: Order, n: int, **fields) -> Ticket:
    ticket = Ticket(
        code=f"online-code-{n:04d}-padding",
        event_id=event.id,
        tier_name="Std",
        price_uah=300,
        email="buyer@example.test",
        order_id=order.id,
        **fields,
    )
    session.add(ticket)
    await session.flush()
    return ticket


class TestReport:
    async def test_adds_up_the_night(self, client: AsyncClient, session: AsyncSession):
        event = await make_event(
            session,
            tiers=[TicketTier(position=1, name="Std", price_uah=300, capacity=50)],
        )
        admin = await auth(client, session)
        now = datetime.now(UTC)
        paid = Order(
            reference="ref-paid",
            event_id=event.id,
            tier_name="Std",
            price_uah=300,
            quantity=2,
            amount_uah=600,
            email="buyer@example.test",
            status="paid",
            expires_at=now + timedelta(hours=1),
            paid_at=now,
        )
        refunded = Order(
            reference="ref-refunded",
            event_id=event.id,
            tier_name="Std",
            price_uah=300,
            quantity=1,
            amount_uah=300,
            email="gone@example.test",
            status="refunded",
            expires_at=now + timedelta(hours=1),
            paid_at=now,
            refunded_at=now,
        )
        session.add_all([paid, refunded])
        await session.flush()
        first = await online_ticket(session, event, paid, 1)
        await online_ticket(session, event, paid, 2)
        await online_ticket(session, event, refunded, 3, status="cancelled", cancelled_at=now)
        hand_id, hand_code = await issued(client, session, admin, event)
        await client.post(
            f"/admin/events/{event.id}/scan", headers=admin, json={"code": first.code}
        )
        await client.post(f"/admin/events/{event.id}/scan", headers=admin, json={"code": hand_code})

        response = await client.get(f"/admin/events/{event.id}/report", headers=admin)
        assert response.status_code == 200
        body = response.json()
        assert body["title"] == event.title
        assert (body["soldOnline"], body["soldManual"], body["sold"]) == (2, 1, 3)
        assert (body["entered"], body["noShow"], body["cancelled"]) == (2, 1, 1)
        # Money: only what was paid online and not returned; hand-issued tickets are not takings.
        assert (body["revenueUah"], body["refundedUah"]) == (600, 300)
        std = body["tiers"][0]
        assert std["name"] == "Std" and (std["soldOnline"], std["soldManual"], std["entered"]) == (
            2,
            1,
            2,
        )
        assert std["capacity"] == 50 and std["revenueUah"] == 600
        assert sum(item["count"] for item in body["entriesByHour"]) == 2

    async def test_an_empty_event_is_all_zeros(self, client: AsyncClient, session: AsyncSession):
        event = await make_event(session)
        admin = await auth(client, session)
        body = (await client.get(f"/admin/events/{event.id}/report", headers=admin)).json()
        assert (body["sold"], body["entered"], body["revenueUah"], body["refundedUah"]) == (
            0,
            0,
            0,
            0,
        )
        assert body["entriesByHour"] == []

    async def test_needs_the_admin_role_and_a_real_event(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session)
        admin = await auth(client, session)
        scanner = await scanner_headers(client, session)
        assert (
            await client.get(f"/admin/events/{event.id}/report", headers=scanner)
        ).status_code == 403
        assert (await client.get(f"/admin/events/{event.id}/report")).status_code == 401
        assert (await client.get("/admin/events/999999/report", headers=admin)).status_code == 404
