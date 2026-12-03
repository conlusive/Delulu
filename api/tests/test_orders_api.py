import asyncio
import hashlib
import hmac
import json
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta

import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.config import get_settings
from app.mailer import MailError
from app.main import app
from app.models import Event, Order, Ticket, TicketTier, Venue
from app.orders import (
    MAX_OPEN_ORDERS_PER_EMAIL,
    SoldOut,
    TooManyOpenOrders,
    create_order,
)
from app.payments import accept_response, callback_signature_valid, purchase_fields
from app.routers.payments import optional_mailer
from app.tickets import issue_ticket
from tests.conftest import test_settings as make_settings
from tests.test_admin_api import auth, make_admin
from tests.test_events_api import add_event, make_venue
from tests.test_tickets_api import GUEST, guest_headers, make_event

SECRET = "fake-secret-for-tests"
MERCHANT = "test_merchant"


class FakeMailer:
    def __init__(self) -> None:
        self.sent: list[tuple[str, str, list[str], str, str]] = []
        self.fail = False

    async def send_login_code(self, to: str, code: str, idempotency_key: str) -> None:
        raise AssertionError("not used here")

    async def send_tickets(
        self,
        to: str,
        event_title: str,
        ticket_urls: list[str],
        account_url: str,
        idempotency_key: str,
    ) -> None:
        if self.fail:
            raise MailError("down")
        self.sent.append((to, event_title, ticket_urls, account_url, idempotency_key))


@pytest_asyncio.fixture(autouse=True)
async def mailer() -> AsyncIterator[FakeMailer]:
    fake = FakeMailer()
    app.dependency_overrides[optional_mailer] = lambda: fake
    yield fake
    app.dependency_overrides.pop(optional_mailer, None)


def tier(capacity: int | None = 10, price: int = 300, **fields: object) -> TicketTier:
    return TicketTier(
        position=1, name="Std", price_uah=price, capacity=capacity, status="available", **fields
    )


def hmac_md5(parts: list[str]) -> str:
    return hmac.new(SECRET.encode(), ";".join(parts).encode(), hashlib.md5).hexdigest()


def order_body(event: Event, key: str = "order-key-0001", **overrides: object) -> dict[str, object]:
    return {
        "eventSlug": event.slug,
        "tierName": "Std",
        "quantity": 2,
        "email": GUEST,
        "requestKey": key,
        **overrides,
    }


async def place(
    client: AsyncClient, event: Event, key: str = "order-key-0001", **overrides: object
):
    return await client.post("/orders", json=order_body(event, key, **overrides))


def callback_body(
    reference: str,
    amount: str = "600.00",
    status: str = "Approved",
    currency: str = "UAH",
    sign: bool = True,
) -> bytes:
    payload = {
        "merchantAccount": MERCHANT,
        "orderReference": reference,
        "amount": 600.0 if amount == "600.00" else amount,
        "currency": currency,
        "authCode": "123456",
        "cardPan": "41****1111",
        "transactionStatus": status,
        "reasonCode": 1100,
    }
    # The provider sends amount as a JSON number; keep its exact text by building the JSON by hand.
    text = json.dumps({**payload, "amount": "@@AMOUNT@@"}).replace('"@@AMOUNT@@"', amount)
    parts = [
        MERCHANT,
        reference,
        amount,
        currency,
        "123456",
        "41****1111",
        status,
        "1100",
    ]
    signature = hmac_md5(parts) if sign else "0" * 32
    return text[:-1].encode() + f', "merchantSignature": "{signature}"}}'.encode()


async def callback(client: AsyncClient, body: bytes):
    return await client.post(
        "/payments/wayforpay/callback", content=body, headers={"Content-Type": "application/json"}
    )


async def tickets_of(session: AsyncSession, reference: str) -> list[Ticket]:
    rows = await session.scalars(
        select(Ticket).join(Order, Ticket.order_id == Order.id).where(Order.reference == reference)
    )
    return list(rows)


class TestSignatures:
    def test_purchase_signature_matches_the_documented_composition(self):
        order = Order(
            reference="ref1",
            tier_name="Std",
            price_uah=300,
            quantity=2,
            amount_uah=600,
            created_at=datetime(2026, 1, 1, tzinfo=UTC),
        )
        event = Event(title="Ніч")
        fields = purchase_fields(make_settings(), order, event, remaining_seconds=900)
        sent = dict(fields)
        expected = hmac_md5(
            [
                MERCHANT,
                "shop.example.test",
                "ref1",
                "1767225600",
                "600",
                "UAH",
                "Ніч: Std",
                "2",
                "300",
            ]
        )
        assert sent["merchantSignature"] == expected
        assert sent["orderTimeout"] == "900"
        assert sent["returnUrl"] == "https://site.example.test/checkout/ref1/return"
        assert sent["serviceUrl"] == "https://api.example.test/payments/wayforpay/callback"

    def test_callback_signature(self):
        payload = {
            "merchantAccount": MERCHANT,
            "orderReference": "ref1",
            "amount": "600.00",
            "currency": "UAH",
            "authCode": "1",
            "cardPan": "41****1111",
            "transactionStatus": "Approved",
            "reasonCode": "1100",
        }
        payload["merchantSignature"] = hmac_md5(
            [MERCHANT, "ref1", "600.00", "UAH", "1", "41****1111", "Approved", "1100"]
        )
        assert callback_signature_valid(SECRET, payload)
        assert not callback_signature_valid(SECRET, {**payload, "amount": "1.00"})
        assert not callback_signature_valid(SECRET, {**payload, "merchantSignature": ""})

    def test_accept_response_is_signed(self):
        moment = datetime(2026, 1, 1, tzinfo=UTC)
        answer = accept_response(SECRET, "ref1", moment)
        assert answer["status"] == "accept"
        assert answer["signature"] == hmac_md5(["ref1", "accept", "1767225600"])


class TestCreateOrder:
    async def test_creates_a_reservation_and_replays_by_key(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, [tier(capacity=3)])
        first = await place(client, event)
        again = await place(client, event)
        assert first.status_code == 201
        assert again.status_code == 200
        assert again.json()["reference"] == first.json()["reference"]
        assert await session.scalar(select(func.count()).select_from(Order)) == 1
        # Two of three places are held, so a second pair does not fit.
        assert (await place(client, event, key="order-key-0002")).status_code == 409
        assert (await place(client, event, key="order-key-0003", quantity=1)).status_code == 201

    async def test_the_same_key_for_another_order_is_refused(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, [tier()])
        await place(client, event)
        assert (await place(client, event, quantity=3)).status_code == 409

    @pytest.mark.parametrize("capacity,price", [(None, 300), (10, 0)])
    async def test_tiers_without_a_limit_or_a_price_are_not_sold_online(
        self, client: AsyncClient, session: AsyncSession, capacity: int | None, price: int
    ):
        event = await make_event(session, [tier(capacity=capacity, price=price)])
        assert (await place(client, event)).status_code == 422

    async def test_unknown_event_tier_and_bad_quantity(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, [tier()])
        assert (await place(client, event, eventSlug="nope")).status_code == 404
        assert (await place(client, event, tierName="VIP")).status_code == 422
        assert (await place(client, event, quantity=0)).status_code == 422
        assert (await place(client, event, quantity=7)).status_code == 422
        assert (await place(client, event, email="not-an-email")).status_code == 422

    async def test_draft_and_finished_events_are_not_on_sale(
        self, client: AsyncClient, session: AsyncSession
    ):
        venue = await make_venue(session)
        draft = await make_event(session, [tier()], venue, status="draft", slug="draft-night")
        assert (await place(client, draft)).status_code == 404
        past = datetime.now(UTC) - timedelta(days=2)
        old = await make_event(
            session,
            [tier()],
            venue,
            slug="old-night",
            route_number=5,
            starts_at=past,
            ends_at=past + timedelta(hours=8),
        )
        assert (await place(client, old)).status_code == 409

    async def test_too_many_open_orders_for_one_email(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, [tier(capacity=50)])
        for number in range(MAX_OPEN_ORDERS_PER_EMAIL):
            assert (await place(client, event, key=f"order-key-{number:04}")).status_code == 201
        assert (await place(client, event, key="order-key-9999")).status_code == 429

    async def test_payments_disabled_is_503(self, client: AsyncClient, session: AsyncSession):
        event = await make_event(session, [tier()])
        app.dependency_overrides[get_settings] = lambda: make_settings(wayforpay_secret_key=None)
        assert (await place(client, event)).status_code == 503

    async def test_event_page_shows_reservations_and_purchasable(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, [tier(capacity=2)])
        before = (await client.get(f"/events/{event.slug}")).json()["tickets"][0]
        assert before["purchasable"] is True
        await place(client, event)
        after = (await client.get(f"/events/{event.slug}")).json()["tickets"][0]
        assert after["status"] == "soldOut"
        assert after["purchasable"] is False

    async def test_admin_cannot_issue_into_reserved_places(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, [tier(capacity=2)])
        admin = await make_admin(session)
        await place(client, event)
        with pytest.raises(SoldOut):
            await issue_ticket(
                session,
                event_id=event.id,
                tier_name="Std",
                email=GUEST,
                issue_key="manual-0001",
                admin_id=admin.id,
            )


class TestOrderStatusAndCheckout:
    async def test_status_page_data_has_no_email(self, client: AsyncClient, session: AsyncSession):
        event = await make_event(session, [tier()])
        reference = (await place(client, event)).json()["reference"]
        response = await client.get(f"/orders/{reference}")
        body = response.json()
        assert response.status_code == 200
        assert body["status"] == "pending"
        assert body["amountUah"] == 600
        assert GUEST not in response.text

    async def test_unknown_or_malformed_reference_is_404_or_422(self, client: AsyncClient):
        assert (await client.get(f"/orders/{'a' * 32}")).status_code == 404
        assert (await client.get("/orders/short")).status_code == 422

    async def test_checkout_form_is_signed_and_expired_orders_cannot_be_paid(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, [tier()])
        reference = (await place(client, event)).json()["reference"]
        form = (await client.get(f"/orders/{reference}/checkout")).json()
        assert form["action"] == "https://secure.wayforpay.com/pay"
        names = [field["name"] for field in form["fields"]]
        assert "merchantSignature" in names and "productName[]" in names
        await session.execute(
            update(Order).values(expires_at=datetime.now(UTC) - timedelta(minutes=1))
        )
        assert (await client.get(f"/orders/{reference}/checkout")).status_code == 409
        assert (await client.get(f"/orders/{reference}")).json()["status"] == "expired"


class TestCallback:
    async def test_approved_issues_tickets_once_and_emails_once(
        self, client: AsyncClient, session: AsyncSession, mailer: FakeMailer
    ):
        event = await make_event(session, [tier()])
        reference = (await place(client, event)).json()["reference"]
        first = await callback(client, callback_body(reference))
        second = await callback(client, callback_body(reference))
        assert first.status_code == second.status_code == 200
        assert first.json()["status"] == "accept"
        tickets = await tickets_of(session, reference)
        assert len(tickets) == 2
        assert {ticket.email for ticket in tickets} == {GUEST}
        assert all(ticket.price_uah == 300 for ticket in tickets)
        assert (await client.get(f"/orders/{reference}")).json()["status"] == "paid"
        assert len(mailer.sent) == 1
        urls = mailer.sent[0][2]
        assert sorted(urls) == sorted(
            f"https://site.example.test/t/{ticket.code}" for ticket in tickets
        )

    async def test_a_mail_failure_does_not_undo_the_payment(
        self, client: AsyncClient, session: AsyncSession, mailer: FakeMailer
    ):
        mailer.fail = True
        event = await make_event(session, [tier()])
        reference = (await place(client, event)).json()["reference"]
        assert (await callback(client, callback_body(reference))).status_code == 200
        assert len(await tickets_of(session, reference)) == 2

    async def test_bad_signature_or_merchant_is_refused(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, [tier()])
        reference = (await place(client, event)).json()["reference"]
        assert (await callback(client, callback_body(reference, sign=False))).status_code == 400
        assert (await callback(client, b"not json")).status_code == 400
        assert (await callback(client, b"[]")).status_code == 400
        assert await tickets_of(session, reference) == []

    async def test_wrong_amount_or_currency_takes_no_tickets(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, [tier()])
        reference = (await place(client, event)).json()["reference"]
        assert (await callback(client, callback_body(reference, amount="1.00"))).status_code == 200
        assert (await client.get(f"/orders/{reference}")).json()["status"] == "refund_needed"
        assert await tickets_of(session, reference) == []

    async def test_unknown_order_is_accepted_without_effect(self, client: AsyncClient):
        response = await callback(client, callback_body("f" * 32))
        assert response.status_code == 200
        assert response.json()["status"] == "accept"

    async def test_late_payment_with_stock_still_gets_tickets(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, [tier(capacity=2)])
        reference = (await place(client, event)).json()["reference"]
        await session.execute(
            update(Order).values(expires_at=datetime.now(UTC) - timedelta(minutes=1))
        )
        await callback(client, callback_body(reference))
        assert (await client.get(f"/orders/{reference}")).json()["status"] == "paid"
        assert len(await tickets_of(session, reference)) == 2

    async def test_late_payment_without_stock_needs_a_refund(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, [tier(capacity=2)])
        admin = await make_admin(session)
        reference = (await place(client, event)).json()["reference"]
        await session.execute(
            update(Order).values(expires_at=datetime.now(UTC) - timedelta(minutes=1))
        )
        for number in range(2):
            await issue_ticket(
                session,
                event_id=event.id,
                tier_name="Std",
                email="other@example.test",
                issue_key=f"manual-000{number}",
                admin_id=admin.id,
            )
        await callback(client, callback_body(reference))
        assert (await client.get(f"/orders/{reference}")).json()["status"] == "refund_needed"
        assert await tickets_of(session, reference) == []

    async def test_declined_closes_a_pending_order_and_frees_the_places(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, [tier(capacity=2)])
        reference = (await place(client, event)).json()["reference"]
        await callback(client, callback_body(reference, status="Declined"))
        assert (await client.get(f"/orders/{reference}")).json()["status"] == "declined"
        assert (await place(client, event, key="order-key-0002")).status_code == 201

    async def test_provider_refund_cancels_the_tickets(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, [tier()])
        reference = (await place(client, event)).json()["reference"]
        await callback(client, callback_body(reference))
        await callback(client, callback_body(reference, status="Refunded"))
        assert (await client.get(f"/orders/{reference}")).json()["status"] == "refunded"
        assert {t.status for t in await tickets_of(session, reference)} == {"cancelled"}

    async def test_partial_refund_leaves_the_order_for_a_human(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, [tier()])
        reference = (await place(client, event)).json()["reference"]
        await callback(client, callback_body(reference))
        await callback(client, callback_body(reference, status="Refunded", amount="100.00"))
        assert (await client.get(f"/orders/{reference}")).json()["status"] == "paid"
        assert {t.status for t in await tickets_of(session, reference)} == {"valid"}

    async def test_a_delayed_approval_after_a_refund_issues_nothing(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, [tier()])
        reference = (await place(client, event)).json()["reference"]
        await callback(client, callback_body(reference, status="Refunded"))
        await callback(client, callback_body(reference))
        assert (await client.get(f"/orders/{reference}")).json()["status"] == "refunded"
        assert await tickets_of(session, reference) == []

    async def test_payment_for_a_cancelled_event_needs_a_refund(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, [tier()])
        reference = (await place(client, event)).json()["reference"]
        await session.execute(update(Event).values(status="cancelled"))
        await callback(client, callback_body(reference))
        assert (await client.get(f"/orders/{reference}")).json()["status"] == "refund_needed"
        assert await tickets_of(session, reference) == []

    async def test_approval_at_the_edge_of_the_reservation_is_not_oversold(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, [tier(capacity=2)])
        reference = (await place(client, event)).json()["reference"]
        await session.execute(
            update(Order).values(expires_at=datetime.now(UTC) - timedelta(seconds=1))
        )
        # Someone else took the freed places before the late approval arrived.
        other = await place(client, event, key="order-key-0002", email="b@example.test")
        assert other.status_code == 201
        await callback(client, callback_body(reference))
        assert (await client.get(f"/orders/{reference}")).json()["status"] == "refund_needed"

    async def test_admin_cannot_shrink_a_tier_below_open_reservations(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, [tier(capacity=10)], status="published")
        admin = await auth(client, session)
        await place(client, event)
        body = {
            "slug": event.slug,
            "title": event.title,
            "summary": event.summary,
            "tone": event.tone,
            "routeNumber": event.route_number,
            "genres": ["house"],
            "startsAt": event.starts_at.isoformat(),
            "endsAt": event.ends_at.isoformat(),
            "venueId": event.venue_id,
            "minAge": 18,
            "dressCode": "",
            "ticketUrl": None,
            "status": "published",
            "lineup": [{"time": "20:00", "artist": "A", "style": "house"}],
            "tickets": [{"name": "Std", "priceUah": 300, "status": "available", "capacity": 1}],
        }
        response = await client.put(f"/admin/events/{event.id}", json=body, headers=admin)
        assert response.status_code == 409
        body["tickets"][0]["name"] = "Renamed"  # type: ignore[index]
        response = await client.put(f"/admin/events/{event.id}", json=body, headers=admin)
        assert response.status_code == 409

    async def test_a_hostile_callback_body_is_a_400_not_a_crash(self, client: AsyncClient):
        deep = b"[" * 8000 + b"]" * 8000
        assert (await callback(client, deep)).status_code == 400
        odd = rb'{"merchantSignature": "\u00e9"}'
        assert (await callback(client, odd)).status_code == 400

    async def test_an_oversized_callback_body_is_refused_before_it_is_parsed(
        self, client: AsyncClient
    ):
        big = b'{"merchantSignature": "' + b"a" * 20_000 + b'"}'
        assert (await callback(client, big)).status_code == 413


class TestAdminOrders:
    async def paid_order(self, client: AsyncClient, session: AsyncSession) -> tuple[Event, str]:
        event = await make_event(session, [tier()])
        reference = (await place(client, event)).json()["reference"]
        await callback(client, callback_body(reference))
        return event, reference

    async def test_list_and_mark_refunded(self, client: AsyncClient, session: AsyncSession):
        event, reference = await self.paid_order(client, session)
        admin = await auth(client, session)
        listing = (await client.get(f"/admin/events/{event.id}/orders", headers=admin)).json()
        assert [o["reference"] for o in listing["orders"]] == [reference]
        order_id = listing["orders"][0]["id"]
        first = await client.post(f"/admin/orders/{order_id}/refunded", headers=admin)
        second = await client.post(f"/admin/orders/{order_id}/refunded", headers=admin)
        assert first.status_code == second.status_code == 200
        assert first.json()["status"] == "refunded"
        assert first.json()["refundedAt"] == second.json()["refundedAt"]
        assert {t.status for t in await tickets_of(session, reference)} == {"cancelled"}

    async def test_refund_is_refused_for_an_unpaid_order_and_after_entry(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session, [tier()])
        admin = await auth(client, session)
        reference = (await place(client, event)).json()["reference"]
        order_id = await session.scalar(select(Order.id).where(Order.reference == reference))
        assert (
            await client.post(f"/admin/orders/{order_id}/refunded", headers=admin)
        ).status_code == 409
        await callback(client, callback_body(reference))
        await session.execute(
            update(Ticket)
            .values(checked_in_at=datetime.now(UTC))
            .where(Ticket.order_id == order_id)
        )
        assert (
            await client.post(f"/admin/orders/{order_id}/refunded", headers=admin)
        ).status_code == 409
        assert (
            await client.post("/admin/orders/999999/refunded", headers=admin)
        ).status_code == 404

    async def test_endpoints_need_an_admin(self, client: AsyncClient, session: AsyncSession):
        event = await make_event(session, [tier()])
        assert (await client.get(f"/admin/events/{event.id}/orders")).status_code == 401
        assert (await client.post("/admin/orders/1/refunded")).status_code == 401


class TestAdminOverview:
    async def test_all_orders_filter_search_and_counts(
        self, client: AsyncClient, session: AsyncSession
    ):
        event, paid_reference = await TestAdminOrders().paid_order(client, session)
        second = await place(client, event, "order-key-0002", email="wait_er@example.test")
        waiting = second.json()["reference"]
        admin = await auth(client, session)

        everything = (await client.get("/admin/orders", headers=admin)).json()
        assert {o["reference"] for o in everything["orders"]} == {paid_reference, waiting}
        assert everything["orders"][0]["eventTitle"] == event.title
        assert everything["counts"]["paid"] == 1 and everything["counts"]["pending"] == 1
        assert everything["truncated"] is False

        only_paid = (await client.get("/admin/orders?status=paid", headers=admin)).json()
        assert [o["reference"] for o in only_paid["orders"]] == [paid_reference]
        # Counts ignore the filters, so the tabs always show the whole picture.
        assert only_paid["counts"]["pending"] == 1

        # "_" is a literal character in a search, not a LIKE wildcard.
        found = (await client.get("/admin/orders?q=wait_er", headers=admin)).json()
        assert [o["reference"] for o in found["orders"]] == [waiting]
        assert (await client.get("/admin/orders?q=wait%25", headers=admin)).json()["orders"] == []
        assert (await client.get("/admin/orders?status=nope", headers=admin)).status_code == 422

    async def test_overview_and_event_sales(self, client: AsyncClient, session: AsyncSession):
        event, reference = await TestAdminOrders().paid_order(client, session)
        admin = await auth(client, session)
        order = await session.scalar(select(Order).where(Order.reference == reference))
        assert order is not None
        before = (await client.get("/admin/overview", headers=admin)).json()
        assert before["ticketsSold"] == order.quantity
        assert before["revenueUah"] == order.amount_uah
        assert before["refundedUah"] == 0 and before["refundNeeded"] == 0

        [summary] = (await client.get("/admin/events", headers=admin)).json()
        assert summary["sold"] == order.quantity
        assert summary["revenueUah"] == before["revenueUah"]
        assert summary["capacity"] is not None and summary["refundNeeded"] == 0

        await client.post(f"/admin/orders/{order.id}/refunded", headers=admin)
        after = (await client.get("/admin/overview", headers=admin)).json()
        assert after["ticketsSold"] == 0 and after["revenueUah"] == 0
        assert after["refundedUah"] == before["revenueUah"]

    async def test_new_endpoints_need_an_admin(self, client: AsyncClient):
        assert (await client.get("/admin/orders")).status_code == 401
        assert (await client.get("/admin/overview")).status_code == 401


class TestRefundRequest:
    async def bought(self, client: AsyncClient, session: AsyncSession, **event_fields: object):
        event = await make_event(session, [tier()], **event_fields)
        reference = (await place(client, event)).json()["reference"]
        await callback(client, callback_body(reference))
        guest = await guest_headers(session)
        mine = (await client.get("/account/tickets", headers=guest)).json()
        return event, reference, guest, mine

    async def test_a_guest_asks_once_and_the_admin_sees_it(
        self, client: AsyncClient, session: AsyncSession
    ):
        event, reference, guest, mine = await self.bought(client, session)
        assert {ticket["refund"] for ticket in mine} == {"can_request"}
        code = mine[0]["code"]

        for _ in range(2):  # asking again is fine
            asked = await client.post(f"/account/tickets/{code}/refund-request", headers=guest)
            assert asked.status_code == 204
        again = (await client.get("/account/tickets", headers=guest)).json()
        assert {ticket["refund"] for ticket in again} == {"requested"}

        admin = await auth(client, session)
        waiting = (await client.get("/admin/orders?refund=true", headers=admin)).json()
        assert [o["reference"] for o in waiting["orders"]] == [reference]
        assert waiting["orders"][0]["refundRequestedAt"] is not None
        assert waiting["needsRefund"] == 1
        assert (await client.get("/admin/overview", headers=admin)).json()["refundNeeded"] == 1

        order_id = waiting["orders"][0]["id"]
        await client.post(f"/admin/orders/{order_id}/refunded", headers=admin)
        done = (await client.get("/admin/orders?refund=true", headers=admin)).json()
        assert done["orders"] == [] and done["needsRefund"] == 0
        assert event.id

    async def test_too_late_before_the_party(self, client: AsyncClient, session: AsyncSession):
        soon = datetime.now(UTC) + timedelta(hours=10)
        _, _, guest, mine = await self.bought(
            client, session, starts_at=soon, ends_at=soon + timedelta(hours=8)
        )
        assert {ticket["refund"] for ticket in mine} == {"none"}
        refused = await client.post(
            f"/account/tickets/{mine[0]['code']}/refund-request", headers=guest
        )
        assert refused.status_code == 409

    async def test_a_cancelled_party_can_be_refunded_up_to_its_start(
        self, client: AsyncClient, session: AsyncSession
    ):
        soon = datetime.now(UTC) + timedelta(hours=10)
        event, _, guest, mine = await self.bought(
            client, session, starts_at=soon, ends_at=soon + timedelta(hours=8)
        )
        assert {ticket["refund"] for ticket in mine} == {"none"}
        await session.execute(update(Event).values(status="cancelled").where(Event.id == event.id))
        after = (await client.get("/account/tickets", headers=guest)).json()
        assert {ticket["refund"] for ticket in after} == {"can_request"}

    async def test_a_guest_who_entered_cannot_ask(self, client: AsyncClient, session: AsyncSession):
        _, reference, guest, mine = await self.bought(client, session)
        await session.execute(
            update(Ticket).values(checked_in_at=datetime.now(UTC)).where(Ticket.email == GUEST)
        )
        refused = await client.post(
            f"/account/tickets/{mine[0]['code']}/refund-request", headers=guest
        )
        assert refused.status_code == 409
        assert reference

    async def test_one_used_ticket_blocks_the_whole_order(
        self, client: AsyncClient, session: AsyncSession
    ):
        # The order has two tickets; the admin cannot return money for an order with a used ticket.
        _, _, guest, mine = await self.bought(client, session)
        assert len(mine) == 2
        first, second = sorted(mine, key=lambda ticket: ticket["code"])
        await session.execute(
            update(Ticket)
            .values(checked_in_at=datetime.now(UTC))
            .where(Ticket.code == first["code"])
        )
        listed = (await client.get("/account/tickets", headers=guest)).json()
        assert {ticket["refund"] for ticket in listed} == {"none"}
        refused = await client.post(
            f"/account/tickets/{second['code']}/refund-request", headers=guest
        )
        assert refused.status_code == 409

    async def test_only_the_owner_online_tickets_count(
        self, client: AsyncClient, session: AsyncSession
    ):
        _, _, _, mine = await self.bought(client, session)
        stranger = await guest_headers(session, "other@example.test")
        response = await client.post(
            f"/account/tickets/{mine[0]['code']}/refund-request", headers=stranger
        )
        assert response.status_code == 404
        no_session = await client.post(f"/account/tickets/{mine[0]['code']}/refund-request")
        assert no_session.status_code == 401


class TestParallelOrders:
    async def test_parallel_orders_cannot_reserve_more_than_the_capacity(self, engine: AsyncEngine):
        async with AsyncSession(engine) as setup:
            venue: Venue = await make_venue(setup)
            event = await add_event(
                setup,
                venue,
                1,
                starts_at=datetime.now(UTC) + timedelta(days=10),
                ends_at=datetime.now(UTC) + timedelta(days=10, hours=8),
                tickets=[tier(capacity=3)],
            )
            event_id, venue_id, slug = event.id, venue.id, event.slug
            await setup.commit()

        async def attempt(number: int) -> str:
            async with AsyncSession(engine) as own:
                try:
                    await create_order(
                        own,
                        event_slug=slug,
                        tier_name="Std",
                        quantity=1,
                        email=f"buyer{number}@example.test",
                        request_key=f"parallel-order-{number}",
                    )
                    await own.commit()
                except (SoldOut, TooManyOpenOrders):
                    return "refused"
            return "reserved"

        try:
            outcomes = await asyncio.gather(*(attempt(n) for n in range(8)))
        finally:
            async with AsyncSession(engine) as cleanup:
                await cleanup.execute(delete(Order))
                await cleanup.execute(delete(TicketTier).where(TicketTier.event_id == event_id))
                await cleanup.execute(delete(Event).where(Event.id == event_id))
                await cleanup.execute(delete(Venue).where(Venue.id == venue_id))
                await cleanup.commit()

        assert sorted(outcomes) == ["refused"] * 5 + ["reserved"] * 3
