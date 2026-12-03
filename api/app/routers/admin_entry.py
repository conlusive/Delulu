"""The door: scanning, entry count and undo. A scanner account may use only these routes."""

import hashlib
from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import ColumnElement, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import current_admin
from app.deps import get_session
from app.models import AdminUser, Event, Ticket, Venue
from app.rate_limit import hit
from app.routers.admin_tickets import _out
from app.ticket_schemas import (
    AdminTicketOut,
    BatchIn,
    BatchOut,
    BatchResultOut,
    DoorEventOut,
    EntryOut,
    GuestOut,
    ManifestOut,
    ManifestTicketOut,
    ScanIn,
    ScannedTicketOut,
    ScanOut,
)
from app.tickets import (
    NotYourScan,
    TicketNotFound,
    check_in,
    entry_counts,
    find_guests,
    undo_check_in,
)

# An event stays on the door list until this long after its end.
DOOR_GRACE = timedelta(hours=12)
DOOR_EVENTS_LIMIT = 20
GUEST_QUERY_MIN = 3
GUEST_SEARCH_LIMIT = 30
GUEST_SEARCH_WINDOW = timedelta(minutes=10)

router = APIRouter(prefix="/admin", tags=["door"], dependencies=[Depends(current_admin)])

Session = Annotated[AsyncSession, Depends(get_session)]
Staff = Annotated[AdminUser, Depends(current_admin)]


def _scanned(ticket: Ticket) -> ScannedTicketOut:
    return ScannedTicketOut(
        id=ticket.id,
        email=ticket.email,
        label=ticket.batch.label if ticket.batch else None,
        tier_name=ticket.tier_name,
        checked_in_at=ticket.checked_in_at,
    )


@router.get("/events/{event_id}/entry", response_model=EntryOut)
async def get_entry(event_id: int, session: Session, staff: Staff) -> EntryOut:
    event = await _door_event(session, event_id, staff)
    checked_in, total = await entry_counts(session, event_id)
    recent = await session.scalars(
        select(Ticket)
        .where(Ticket.event_id == event_id, Ticket.checked_in_at.is_not(None))
        .order_by(Ticket.checked_in_at.desc(), Ticket.id.desc())
        .limit(10)
    )
    return EntryOut(
        title=event.title,
        checked_in=checked_in,
        total=total,
        recent=[_scanned(t) for t in recent],
    )


@router.post("/events/{event_id}/scan", response_model=ScanOut)
async def post_scan(event_id: int, body: ScanIn, session: Session, admin: Staff) -> ScanOut:
    await _door_event(session, event_id, admin)
    outcome = await check_in(session, event_id=event_id, code=body.code, admin_id=admin.id)
    await session.commit()
    checked_in, total = await entry_counts(session, event_id)
    return ScanOut(
        result=outcome.result,
        ticket=_scanned(outcome.ticket) if outcome.ticket else None,
        checked_in=checked_in,
        total=total,
    )


@router.post("/tickets/{ticket_id}/undo-check-in", response_model=AdminTicketOut)
async def post_undo_check_in(ticket_id: int, session: Session, staff: Staff) -> AdminTicketOut:
    """Takes back a mistaken scan. A scanner may undo only its own scans, on events at the door."""
    event_id = await session.scalar(select(Ticket.event_id).where(Ticket.id == ticket_id))
    if event_id is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Ticket not found")
    await _door_event(session, event_id, staff)
    try:
        ticket = await undo_check_in(
            session, ticket_id, only_by=staff.id if staff.role != "admin" else None
        )
    except TicketNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Ticket not found") from None
    except NotYourScan:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, "A scanner can only undo entries it made itself"
        ) from None
    await session.commit()
    return _out(ticket)


def _on_the_door_list() -> tuple[ColumnElement[bool], ...]:
    """Which events a scanner may work: the list it picks from, and the check on every route."""
    return (Event.status == "published", Event.ends_at >= datetime.now(UTC) - DOOR_GRACE)


async def _door_event(session: AsyncSession, event_id: int, staff: AdminUser) -> Event:
    """The event, or 404. A scanner sees only events on the door list; an admin sees any."""
    query = select(Event).where(Event.id == event_id)
    if staff.role != "admin":
        query = query.where(*_on_the_door_list())
    event = await session.scalar(query)
    if event is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Event not found")
    return event


@router.get("/entry/events", response_model=list[DoorEventOut])
async def get_door_events(session: Session) -> list[DoorEventOut]:
    """Published events that are on or still to come: what a scanner may choose from."""
    rows = await session.execute(
        select(Event, Venue.name)
        .join(Venue, Venue.id == Event.venue_id)
        .where(*_on_the_door_list())
        .order_by(Event.starts_at)
        .limit(DOOR_EVENTS_LIMIT)
    )
    return [
        DoorEventOut(id=event.id, title=event.title, starts_at=event.starts_at, venue_name=venue)
        for event, venue in rows
    ]


@router.get("/events/{event_id}/manifest", response_model=ManifestOut)
async def get_manifest(event_id: int, session: Session, staff: Staff) -> ManifestOut:
    """Everything a scanner needs to judge tickets with no connection.

    Only hashes of the codes leave the server, and no emails.
    """
    await _door_event(session, event_id, staff)
    tickets = await session.scalars(
        select(Ticket).where(Ticket.event_id == event_id).order_by(Ticket.id)
    )
    return ManifestOut(
        generated_at=datetime.now(UTC),
        tickets=[
            ManifestTicketOut(
                h=hashlib.sha256(ticket.code.encode()).hexdigest(),
                id=ticket.id,
                tier=f"{ticket.tier_name} · {ticket.batch.label}"
                if ticket.batch
                else ticket.tier_name,
                state="cancelled" if ticket.status == "cancelled" else "valid",
                used_at=ticket.checked_in_at,
            )
            for ticket in tickets
        ],
    )


@router.post("/events/{event_id}/scan-batch", response_model=BatchOut)
async def post_scan_batch(event_id: int, body: BatchIn, session: Session, admin: Staff) -> BatchOut:
    """Applies scans made offline, oldest first. Each item gets its own verdict."""
    await _door_event(session, event_id, admin)
    order = sorted(range(len(body.items)), key=lambda i: body.items[i].scanned_at)
    results: dict[int, BatchResultOut] = {}
    for index in order:
        item = body.items[index]
        outcome = await check_in(
            session, event_id=event_id, code=item.code, admin_id=admin.id, at=item.scanned_at
        )
        results[index] = BatchResultOut(
            result=outcome.result, ticket=_scanned(outcome.ticket) if outcome.ticket else None
        )
    await session.commit()
    checked_in, total = await entry_counts(session, event_id)
    return BatchOut(
        results=[results[i] for i in range(len(body.items))], checked_in=checked_in, total=total
    )


@router.get("/events/{event_id}/guests", response_model=list[GuestOut])
async def get_guests(
    event_id: int,
    session: Session,
    staff: Staff,
    q: Annotated[str, Query(min_length=GUEST_QUERY_MIN, max_length=100)],
) -> list[GuestOut]:
    """Finds a guest who lost the phone: by part of the email, at most 20 tickets."""
    await _door_event(session, event_id, staff)
    # Searching by a fragment such as "@gmail" would list customers: a person at a door needs a few.
    allowed = await hit(
        session, "guest-search", str(staff.id), GUEST_SEARCH_LIMIT, GUEST_SEARCH_WINDOW
    )
    if not allowed:
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many searches, try again later")
    guests = await find_guests(session, event_id, q.strip().lower())
    return [
        GuestOut(
            id=t.id,
            email=t.email or "",
            tier_name=t.tier_name,
            status="cancelled" if t.status == "cancelled" else "valid",
            checked_in_at=t.checked_in_at,
        )
        for t in guests
    ]


@router.post("/events/{event_id}/tickets/{ticket_id}/check-in", response_model=ScanOut)
async def post_manual_check_in(
    event_id: int, ticket_id: int, session: Session, admin: Staff
) -> ScanOut:
    await _door_event(session, event_id, admin)
    ticket = await session.scalar(
        select(Ticket).where(Ticket.id == ticket_id, Ticket.event_id == event_id)
    )
    if ticket is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Ticket not found")
    outcome = await check_in(session, event_id=event_id, code=ticket.code, admin_id=admin.id)
    await session.commit()
    checked_in, total = await entry_counts(session, event_id)
    return ScanOut(
        result=outcome.result,
        ticket=_scanned(outcome.ticket) if outcome.ticket else None,
        checked_in=checked_in,
        total=total,
    )
