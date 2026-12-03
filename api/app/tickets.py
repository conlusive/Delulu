"""Issuing and cancelling tickets, and the capacity rules around them."""

import math
import secrets
from collections.abc import Collection, Mapping
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Literal

from sqlalchemy import ColumnElement, func, select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Event, Order, Ticket, TicketBatch, TicketTier

# Remaining share of a tier at which the site starts saying "few left".
LOW_SHARE = 0.2
# Order of the public statuses a tier moves through while it sells.
_SELLING = ("available", "low", "soldOut")

Sold = Mapping[tuple[int, str], int]


class EventNotFound(Exception):
    pass


class NotOnSale(Exception):
    """The event is a draft, cancelled or already over."""


class UnknownTier(Exception):
    pass


class SoldOut(Exception):
    pass


class InvalidEmail(Exception):
    """The normalized email does not fit the column or a DB check."""


class KeyReused(Exception):
    """The same issue key arrived with different content."""


class TicketNotFound(Exception):
    pass


class NotYourScan(Exception):
    """A scanner tried to take back an entry that another account made."""


class CheckedIn(Exception):
    """The guest already entered, so the ticket can no longer be cancelled."""


def new_code() -> str:
    # 144 random bits: the code alone is the proof of a ticket, so it must not be guessable.
    return secrets.token_urlsafe(18)


def effective_status(manual: str, capacity: int | None, sold: int) -> str:
    """The tier status the site shows. Capacity can only move a tier towards sold out.

    "soon" and "soldOut" set by hand always win; "available" and "low" are raised by the stock.
    """
    if capacity is None or manual not in _SELLING:
        return manual
    left = capacity - sold
    if left <= 0:
        derived = "soldOut"
    elif left <= max(1, math.ceil(capacity * LOW_SHARE)):
        derived = "low"
    else:
        derived = "available"
    return max(manual, derived, key=_SELLING.index)


async def sold_counts(
    session: AsyncSession, event_ids: Collection[int]
) -> dict[tuple[int, str], int]:
    """Valid tickets per (event id, tier name)."""
    if not event_ids:
        return {}
    rows = await session.execute(
        select(Ticket.event_id, Ticket.tier_name, func.count())
        .where(Ticket.event_id.in_(event_ids), Ticket.status == "valid")
        .group_by(Ticket.event_id, Ticket.tier_name)
    )
    return {(event_id, name): count for event_id, name, count in rows}


def alive_order(now: datetime) -> ColumnElement[bool]:
    return (Order.status == "pending") & (Order.expires_at > now)


async def reserved_counts(
    session: AsyncSession, event_ids: Collection[int], now: datetime | None = None
) -> dict[tuple[int, str], int]:
    """Tickets held by open orders per (event id, tier name)."""
    if not event_ids:
        return {}
    rows = await session.execute(
        select(Order.event_id, Order.tier_name, func.sum(Order.quantity))
        .where(Order.event_id.in_(event_ids), alive_order(now or datetime.now(UTC)))
        .group_by(Order.event_id, Order.tier_name)
    )
    return {(event_id, name): int(total) for event_id, name, total in rows}


async def taken_counts(
    session: AsyncSession, event_ids: Collection[int]
) -> dict[tuple[int, str], int]:
    """Valid tickets plus reservations: what the stock check must treat as gone."""
    taken = await sold_counts(session, event_ids)
    for key, count in (await reserved_counts(session, event_ids)).items():
        taken[key] = taken.get(key, 0) + count
    return taken


async def issue_ticket(
    session: AsyncSession,
    *,
    event_id: int,
    tier_name: str,
    email: str,
    issue_key: str,
    admin_id: int,
) -> tuple[Ticket, bool]:
    """Returns the ticket and whether it is new. The caller commits.

    The event row lock serializes issuing for one event, so the capacity count cannot be
    outrun by a parallel request, and a replay of the same key finds the first ticket.
    """
    event = await session.scalar(select(Event).where(Event.id == event_id).with_for_update())
    if event is None:
        raise EventNotFound

    existing = await session.scalar(select(Ticket).where(Ticket.issue_key == issue_key))
    if existing is not None:
        if (existing.event_id, existing.tier_name, existing.email) != (event_id, tier_name, email):
            raise KeyReused
        return existing, False

    if event.status != "published" or event.ends_at <= datetime.now(UTC):
        raise NotOnSale
    tier = await session.scalar(
        select(TicketTier).where(TicketTier.event_id == event_id, TicketTier.name == tier_name)
    )
    if tier is None:
        raise UnknownTier
    # A manual "soon"/"soldOut" status only hides the tier from the public sale: the admin may
    # still issue it by hand. Only capacity limits this path.
    if tier.capacity is not None:
        sold = (await taken_counts(session, [event_id])).get((event_id, tier_name), 0)
        if sold >= tier.capacity:
            raise SoldOut

    ticket = Ticket(
        code=new_code(),
        event_id=event_id,
        tier_name=tier.name,
        price_uah=tier.price_uah,
        email=email,
        issue_key=issue_key,
        issued_by=admin_id,
    )
    try:
        # A savepoint keeps the event lock and the caller's session usable after a failed insert.
        async with session.begin_nested():
            session.add(ticket)
    except IntegrityError:
        # The key is unique across events, which the event lock does not serialize: a parallel
        # request for another event may have taken it. Otherwise the email broke a DB check
        # (Python and Postgres can lowercase some characters differently).
        taken = await session.scalar(select(Ticket.id).where(Ticket.issue_key == issue_key))
        raise KeyReused if taken is not None else InvalidEmail from None
    return ticket, True


BATCH_MAX = 500


class BatchNotFound(Exception):
    pass


async def create_batch(
    session: AsyncSession,
    *,
    event_id: int,
    tier_name: str,
    label: str,
    quantity: int,
    create_key: str,
    admin_id: int,
) -> tuple[TicketBatch, list[Ticket], bool]:
    """Makes `quantity` tickets at once. Returns the batch, its tickets and whether it is new.

    The caller commits. All tickets or none: the event row lock serializes the capacity check, so
    a parallel sale cannot take the places in between, and a replay of the key finds the batch.
    """
    event = await session.scalar(select(Event).where(Event.id == event_id).with_for_update())
    if event is None:
        raise EventNotFound

    existing = await session.scalar(select(TicketBatch).where(TicketBatch.create_key == create_key))
    if existing is not None:
        same = (existing.event_id, existing.tier_name, existing.label, existing.quantity) == (
            event_id,
            tier_name,
            label,
            quantity,
        )
        if not same:
            raise KeyReused
        tickets = await session.scalars(
            select(Ticket).where(Ticket.batch_id == existing.id).order_by(Ticket.id)
        )
        return existing, list(tickets), False

    # Unlike a sale, a batch may be prepared for a draft: the codes are needed before the doors.
    if event.status == "cancelled" or event.ends_at <= datetime.now(UTC):
        raise NotOnSale
    tier = await session.scalar(
        select(TicketTier).where(TicketTier.event_id == event_id, TicketTier.name == tier_name)
    )
    if tier is None:
        raise UnknownTier
    if tier.capacity is not None:
        taken = (await taken_counts(session, [event_id])).get((event_id, tier_name), 0)
        if taken + quantity > tier.capacity:
            raise SoldOut

    batch = TicketBatch(
        event_id=event_id,
        tier_name=tier.name,
        label=label,
        quantity=quantity,
        create_key=create_key,
        created_by=admin_id,
    )
    try:
        async with session.begin_nested():
            session.add(batch)
    except IntegrityError:
        # The key is unique across events, which the event lock does not serialize.
        raise KeyReused from None
    await session.flush()
    tickets = [
        Ticket(
            code=new_code(),
            event_id=event_id,
            tier_name=tier.name,
            # Free in the books: see TicketBatch.
            price_uah=0,
            email=None,
            batch_id=batch.id,
            issued_by=admin_id,
        )
        for _ in range(quantity)
    ]
    session.add_all(tickets)
    await session.flush()
    return batch, tickets, True


async def cancel_batch(session: AsyncSession, batch_id: int) -> int:
    """Cancels every ticket of the batch that has not been used. Returns how many it cancelled.

    Repeating it cancels nothing more. Tickets already scanned at the door stay valid. The caller
    commits.
    """
    if await session.scalar(select(TicketBatch.id).where(TicketBatch.id == batch_id)) is None:
        raise BatchNotFound
    cancelled = await session.scalars(
        update(Ticket)
        .where(
            Ticket.batch_id == batch_id,
            Ticket.status == "valid",
            Ticket.checked_in_at.is_(None),
        )
        .values(status="cancelled", cancelled_at=func.now())
        .returning(Ticket.id)
    )
    return len(cancelled.all())


async def cancel_ticket(session: AsyncSession, ticket_id: int) -> Ticket:
    """Cancelling twice is not an error. The caller commits."""
    ticket = await session.scalar(select(Ticket).where(Ticket.id == ticket_id).with_for_update())
    if ticket is None:
        raise TicketNotFound
    if ticket.checked_in_at is not None:
        raise CheckedIn
    if ticket.status != "cancelled":
        ticket.status = "cancelled"
        ticket.cancelled_at = datetime.now(UTC)
    return ticket


ScanResult = Literal["ok", "already_used", "cancelled", "wrong_event", "unknown"]


@dataclass(frozen=True)
class ScanOutcome:
    result: ScanResult
    ticket: Ticket | None = None


async def check_in(
    session: AsyncSession,
    *,
    event_id: int,
    code: str,
    admin_id: int,
    at: datetime | None = None,
) -> ScanOutcome:
    """Marks the ticket with this code as used. The caller commits.

    The conditional UPDATE is the whole race guard: of two scanners reading the same ticket,
    only one matches `checked_in_at IS NULL`. A ticket of another event reveals nothing about it.

    `at` is the moment an offline scanner saw the guest. It is never in the future and never before
    the ticket existed. Replaying the same scan by the same account is not a conflict.
    """
    ticket = await session.scalar(select(Ticket).where(Ticket.code == code))
    if ticket is None:
        return ScanOutcome("unknown")
    if ticket.event_id != event_id:
        return ScanOutcome("wrong_event")
    when = None if at is None else max(min(at, datetime.now(UTC)), ticket.created_at)
    # A clamped time says the device clock is off: two different guests could then share it, so
    # only an untouched time may pass as the replay of the same scan.
    replayable = when is not None and when == at
    marked = await session.scalar(
        update(Ticket)
        .where(Ticket.id == ticket.id, Ticket.status == "valid", Ticket.checked_in_at.is_(None))
        .values(checked_in_at=func.now() if when is None else when, checked_in_by=admin_id)
        .returning(Ticket.id)
    )
    await session.refresh(ticket)
    if marked is not None:
        return ScanOutcome("ok", ticket)
    if (
        replayable
        and when is not None
        and ticket.status == "valid"
        and ticket.checked_in_by == admin_id
        and ticket.checked_in_at is not None
        and abs((ticket.checked_in_at - when).total_seconds()) < 1
    ):
        return ScanOutcome("ok", ticket)
    return ScanOutcome("cancelled" if ticket.status == "cancelled" else "already_used", ticket)


async def undo_check_in(
    session: AsyncSession, ticket_id: int, only_by: int | None = None
) -> Ticket:
    """Takes back a mistaken scan. Undoing twice is not an error. The caller commits.

    With `only_by`, only an entry made by that account may be taken back.
    """
    ticket = await session.scalar(select(Ticket).where(Ticket.id == ticket_id).with_for_update())
    if ticket is None:
        raise TicketNotFound
    if only_by is not None and ticket.checked_in_at is not None and ticket.checked_in_by != only_by:
        raise NotYourScan
    ticket.checked_in_at = None
    ticket.checked_in_by = None
    return ticket


async def entry_counts(session: AsyncSession, event_id: int) -> tuple[int, int]:
    """(checked in, valid) tickets of an event."""
    row = (
        await session.execute(
            select(
                func.count().filter(Ticket.checked_in_at.is_not(None)),
                func.count(),
            ).where(Ticket.event_id == event_id, Ticket.status == "valid")
        )
    ).one()
    return row[0], row[1]


async def find_guests(
    session: AsyncSession, event_id: int, query: str, limit: int = 20
) -> list[Ticket]:
    """Tickets of one event whose email contains the text; `%` and `_` match themselves."""
    escaped = query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    rows = await session.scalars(
        select(Ticket)
        .where(Ticket.event_id == event_id, Ticket.email.ilike(f"%{escaped}%", escape="\\"))
        .order_by(Ticket.email, Ticket.id)
        .limit(limit)
    )
    return list(rows)


def ticket_url(site: str, code: str) -> str:
    """The page that shows one ticket. The code in it is the ticket's only secret."""
    return f"{site.rstrip('/')}/t/{code}"
