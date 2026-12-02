"""Online orders: reserving stock, fulfilling a paid order, and the provider's later verdicts.

Capacity rules: a pending, unexpired order holds its quantity, so two buyers never pay for the
last ticket. An approved payment is turned into tickets exactly once, under the order row lock.
"""

import logging
import math
import secrets
from datetime import UTC, datetime, timedelta
from decimal import Decimal, InvalidOperation

from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload
from sqlalchemy.sql.elements import ColumnElement

from app.models import MAX_ORDER_QUANTITY, Event, Order, Ticket, TicketTier
from app.payments import APPROVED, CURRENCY, FAILED, REFUNDED
from app.tickets import (
    CheckedIn,
    EventNotFound,
    InvalidEmail,
    KeyReused,
    NotOnSale,
    SoldOut,
    UnknownTier,
    alive_order,
    effective_status,
    new_code,
    reserved_counts,
    taken_counts,
)

logger = logging.getLogger(__name__)

RESERVATION = timedelta(minutes=15)
# Open (pending, unexpired) orders one address may hold per event: a cheap brake on reserving
# the whole stock.
MAX_OPEN_ORDERS_PER_EMAIL = 3
# Unpaid reservations may hold at most this share of a tier (but always room for one full order),
# so a flood of reservations cannot make the tier look sold out to real buyers.
MAX_RESERVED_SHARE = 0.25
PAID_STATUSES = ("paid", "refund_needed", "refunded")
# A guest can ask for a refund until this long before the party starts (any time before it
# starts when the party is cancelled). The refund page on the site states the same number.
REFUND_REQUEST_DEADLINE = timedelta(hours=72)


class RefundRefused(Exception):
    """The ticket cannot be refunded any more (used, cancelled, not paid online, or too late)."""


def needs_refund() -> ColumnElement[bool]:
    """Orders waiting for the organizer to return the money by hand."""
    return (Order.status == "refund_needed") | (
        (Order.status == "paid") & Order.refund_requested_at.is_not(None)
    )


def refund_state(
    ticket: Ticket,
    order: Order | None,
    event: Event,
    now: datetime,
    *,
    order_used: bool = False,
) -> str:
    """What the guest may do about this ticket: none, can_request or requested.
    `order_used` means some ticket of the same order has been scanned: the money of an order
    cannot be returned after that, because the admin has to undo the entry first."""
    if order is None or order.status != "paid" or ticket.status != "valid":
        return "none"
    if order.refund_requested_at is not None:
        return "requested"
    if order_used or ticket.checked_in_at is not None:
        return "none"
    if event.ends_at <= now or event.starts_at <= now:
        return "none"
    if event.status == "cancelled" or now <= event.starts_at - REFUND_REQUEST_DEADLINE:
        return "can_request"
    return "none"


async def request_refund(session: AsyncSession, ticket_id: int) -> None:
    """Records the guest's request on the ticket's order. Asking twice is fine.
    Raises RefundRefused; the caller commits."""
    ticket = await session.get(Ticket, ticket_id)
    if ticket is None or ticket.order_id is None:
        raise RefundRefused
    order = await session.scalar(select(Order).where(Order.id == ticket.order_id).with_for_update())
    # The order lock is held now: read the ticket again so a parallel refund is seen.
    await session.refresh(ticket)
    event = await session.get(Event, ticket.event_id)
    if order is None or event is None:
        raise RefundRefused
    order_used = bool(
        await session.scalar(
            select(func.count())
            .select_from(Ticket)
            .where(Ticket.order_id == order.id, Ticket.checked_in_at.is_not(None))
        )
    )
    state = refund_state(ticket, order, event, datetime.now(UTC), order_used=order_used)
    if state == "none":
        raise RefundRefused
    if state == "can_request":
        order.refund_requested_at = datetime.now(UTC)


class NotPurchasable(Exception):
    """The tier is free or has no capacity, so it is not sold through the checkout."""


class TooManyOpenOrders(Exception):
    pass


class ReservationsFull(TooManyOpenOrders):
    """Unpaid reservations already hold the share of the tier that may be held at once."""


class OrderNotFound(Exception):
    pass


class NotPaid(Exception):
    """Only an order the provider was paid for can be marked as refunded."""


def new_reference() -> str:
    # 128 random bits: knowing the reference is enough to see the order's status page.
    return secrets.token_hex(16)


def is_purchasable(tier: TicketTier, taken: int, payments_enabled: bool) -> bool:
    """Whether the public site may offer the tier for online payment."""
    return (
        payments_enabled
        and tier.price_uah > 0
        and tier.capacity is not None
        and effective_status(tier.status, tier.capacity, taken) in ("available", "low")
    )


async def create_order(
    session: AsyncSession,
    *,
    event_slug: str,
    tier_name: str,
    quantity: int,
    email: str,
    request_key: str,
) -> tuple[Order, bool]:
    """Returns the order and whether it is new. The caller commits.

    The event row lock serializes the stock check per event, like issuing by hand.
    """
    event = await session.scalar(select(Event).where(Event.slug == event_slug).with_for_update())
    if event is None or event.status != "published":
        raise EventNotFound

    existing = await session.scalar(select(Order).where(Order.request_key == request_key))
    if existing is not None:
        same = (existing.event_id, existing.tier_name, existing.quantity, existing.email) == (
            event.id,
            tier_name,
            quantity,
            email,
        )
        if not same:
            raise KeyReused
        return existing, False

    now = datetime.now(UTC)
    if event.ends_at <= now:
        raise NotOnSale
    tier = await session.scalar(
        select(TicketTier).where(TicketTier.event_id == event.id, TicketTier.name == tier_name)
    )
    if tier is None:
        raise UnknownTier
    if tier.price_uah <= 0 or tier.capacity is None:
        raise NotPurchasable
    if tier.status == "soon":
        raise NotOnSale
    taken = (await taken_counts(session, [event.id])).get((event.id, tier.name), 0)
    if tier.status == "soldOut" or taken + quantity > tier.capacity:
        raise SoldOut

    open_orders = await session.scalar(
        select(func.count())
        .select_from(Order)
        .where(Order.event_id == event.id, Order.email == email, alive_order(now))
    )
    if (open_orders or 0) >= MAX_OPEN_ORDERS_PER_EMAIL:
        raise TooManyOpenOrders
    reserved = (await reserved_counts(session, [event.id], now)).get((event.id, tier.name), 0)
    allowed = max(MAX_ORDER_QUANTITY, math.ceil(tier.capacity * MAX_RESERVED_SHARE))
    if reserved + quantity > allowed:
        raise ReservationsFull

    order = Order(
        reference=new_reference(),
        request_key=request_key,
        event_id=event.id,
        tier_name=tier.name,
        price_uah=tier.price_uah,
        quantity=quantity,
        amount_uah=tier.price_uah * quantity,
        email=email,
        expires_at=now + RESERVATION,
    )
    try:
        async with session.begin_nested():
            session.add(order)
    except IntegrityError:
        # The key is unique across events, which the event lock does not serialize; otherwise
        # the email broke a DB check (Python and Postgres lowercase some characters differently)
        taken_key = await session.scalar(select(Order.id).where(Order.request_key == request_key))
        raise KeyReused if taken_key is not None else InvalidEmail from None
    await session.refresh(order, ["created_at"])
    return order, True


async def get_order(session: AsyncSession, reference: str, *, lock: bool = False) -> Order | None:
    query = select(Order).where(Order.reference == reference).options(selectinload(Order.event))
    return await session.scalar(query.with_for_update() if lock else query)


def public_status(order: Order, now: datetime) -> str:
    """The status the buyer sees: a pending order past its time reads as expired."""
    if order.status == "pending" and order.expires_at <= now:
        return "expired"
    return order.status


def _issue_tickets(session: AsyncSession, order: Order) -> None:
    for _ in range(order.quantity):
        session.add(
            Ticket(
                code=new_code(),
                event_id=order.event_id,
                tier_name=order.tier_name,
                price_uah=order.price_uah,
                email=order.email,
                order_id=order.id,
            )
        )


async def _can_issue(
    session: AsyncSession, order: Order, event: Event, now: datetime, *, holds_stock: bool
) -> bool:
    """Whether an approved payment can still become tickets: the event is on sale, the tier
    exists and fits. A live reservation already counts in the taken tickets, a late payment not."""
    if event.status != "published" or event.ends_at <= now:
        return False
    tier = await session.scalar(
        select(TicketTier).where(
            TicketTier.event_id == order.event_id, TicketTier.name == order.tier_name
        )
    )
    if tier is None or tier.capacity is None:
        return False
    counts = await taken_counts(session, [order.event_id])
    taken = counts.get((order.event_id, order.tier_name), 0)
    return taken + (0 if holds_stock else order.quantity) <= tier.capacity


async def _fulfil(session: AsyncSession, order: Order) -> bool:
    """Turns an approved payment into tickets once. Returns True when tickets were issued now."""
    if order.status in PAID_STATUSES:
        return False
    # The event lock keeps new reservations and admin tier edits out; time is read after it.
    event = await session.scalar(select(Event).where(Event.id == order.event_id).with_for_update())
    now = datetime.now(UTC)
    holds_stock = order.status == "pending" and order.expires_at > now
    issue = event is not None and await _can_issue(
        session, order, event, now, holds_stock=holds_stock
    )
    order.paid_at = now
    if issue:
        order.status = "paid"
        _issue_tickets(session, order)
    else:
        order.status = "refund_needed"
        logger.warning("Order %s was paid but cannot be fulfilled", order.reference)
    return issue


async def _cancel_tickets(session: AsyncSession, order: Order, now: datetime) -> None:
    tickets = list(await session.scalars(select(Ticket).where(Ticket.order_id == order.id)))
    if any(ticket.checked_in_at is not None for ticket in tickets):
        raise CheckedIn
    for ticket in tickets:
        if ticket.status != "cancelled":
            ticket.status = "cancelled"
            ticket.cancelled_at = now


def _covers_order(order: Order, amount: str) -> bool:
    try:
        return Decimal(amount) >= order.amount_uah
    except InvalidOperation:
        return False


async def apply_callback(
    session: AsyncSession, order: Order, *, status: str, amount: str, currency: str
) -> bool:
    """Applies a verified provider callback to the locked order. Idempotent: a repeat changes
    nothing. Returns True when tickets were issued by this call. The caller commits."""
    now = datetime.now(UTC)
    order.provider_status = status[:32]
    if status == APPROVED:
        try:
            matches = Decimal(amount) == order.amount_uah and currency == CURRENCY
        except InvalidOperation:
            matches = False
        if not matches:
            # Money was taken but not for this order's price: never issue, let a human decide.
            logger.error("Order %s approved with a different amount or currency", order.reference)
            if order.status not in PAID_STATUSES:
                order.status = "refund_needed"
                order.paid_at = now
            return False
        return await _fulfil(session, order)
    if status in REFUNDED:
        if status == "Refunded" and not _covers_order(order, amount):
            # A partial refund: the order and its tickets stay, a human decides.
            logger.error("Order %s: refund %s does not cover the order", order.reference, amount)
            return False
        if order.status in ("paid", "refund_needed"):
            try:
                await _cancel_tickets(session, order, now)
            except CheckedIn:
                logger.error("Order %s was refunded after the guest entered", order.reference)
            else:
                order.status = "refunded"
                order.refunded_at = now
        elif order.status in ("pending", "declined", "expired"):
            # Money returned before or without tickets: a delayed "Approved" retry must not
            # issue tickets for it later (refunded is final).
            order.status = "refunded"
            order.refunded_at = now
        return False
    if status in FAILED and order.status == "pending":
        order.status = "expired" if status == "Expired" else "declined"
    return False


async def mark_refunded(session: AsyncSession, order_id: int) -> Order:
    """The admin returned the money in the provider's cabinet. Refunding twice is fine."""
    order = await session.scalar(select(Order).where(Order.id == order_id).with_for_update())
    if order is None:
        raise OrderNotFound
    if order.status == "refunded":
        return order
    if order.status not in ("paid", "refund_needed"):
        raise NotPaid
    now = datetime.now(UTC)
    await _cancel_tickets(session, order, now)
    order.status = "refunded"
    order.refunded_at = now
    return order
