"""The door: scanning, entry count and undo. A scanner account may use only these routes."""

import hashlib
from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import current_admin
from app.deps import get_session
from app.models import AdminUser, Event, Ticket, Venue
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
from app.tickets import TicketNotFound, check_in, entry_counts, find_guests, undo_check_in

# An event stays on the door list until this long after its end.
DOOR_GRACE = timedelta(hours=12)
DOOR_EVENTS_LIMIT = 20
GUEST_QUERY_MIN = 3

router = APIRouter(prefix="/admin", tags=["door"], dependencies=[Depends(current_admin)])

Session = Annotated[AsyncSession, Depends(get_session)]
Staff = Annotated[AdminUser, Depends(current_admin)]


def _scanned(ticket: Ticket) -> ScannedTicketOut:
    return ScannedTicketOut(
        id=ticket.id,
        email=ticket.email,
        tier_name=ticket.tier_name,
        checked_in_at=ticket.checked_in_at,
    )


@router.get("/events/{event_id}/entry", response_model=EntryOut)
async def get_entry(event_id: int, session: Session) -> EntryOut:
    event = await session.scalar(select(Event).where(Event.id == event_id))
    if event is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Event not found")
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
    if await session.scalar(select(Event.id).where(Event.id == event_id)) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Event not found")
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
async def post_undo_check_in(ticket_id: int, session: Session, _: Staff) -> AdminTicketOut:
    try:
        ticket = await undo_check_in(session, ticket_id)
    except TicketNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Ticket not found") from None
    await session.commit()
    return _out(ticket)


async def _event_or_404(session: AsyncSession, event_id: int) -> Event:
    event = await session.scalar(select(Event).where(Event.id == event_id))
    if event is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Event not found")
    return event


@router.get("/entry/events", response_model=list[DoorEventOut])
async def get_door_events(session: Session) -> list[DoorEventOut]:
    """Published events that are on or still to come: what a scanner may choose from."""
    rows = await session.execute(
        select(Event, Venue.name)
        .join(Venue, Venue.id == Event.venue_id)
        .where(Event.status == "published", Event.ends_at >= datetime.now(UTC) - DOOR_GRACE)
        .order_by(Event.starts_at)
        .limit(DOOR_EVENTS_LIMIT)
    )
    return [
        DoorEventOut(id=event.id, title=event.title, starts_at=event.starts_at, venue_name=venue)
        for event, venue in rows
    ]


@router.get("/events/{event_id}/manifest", response_model=ManifestOut)
async def get_manifest(event_id: int, session: Session) -> ManifestOut:
    """Everything a scanner needs to judge tickets with no connection.

    Only hashes of the codes leave the server, and no emails.
    """
    await _event_or_404(session, event_id)
    tickets = await session.scalars(
        select(Ticket).where(Ticket.event_id == event_id).order_by(Ticket.id)
    )
    return ManifestOut(
        generated_at=datetime.now(UTC),
        tickets=[
            ManifestTicketOut(
                h=hashlib.sha256(ticket.code.encode()).hexdigest(),
                id=ticket.id,
                tier=ticket.tier_name,
                state="cancelled" if ticket.status == "cancelled" else "valid",
                used_at=ticket.checked_in_at,
            )
            for ticket in tickets
        ],
    )


@router.post("/events/{event_id}/scan-batch", response_model=BatchOut)
async def post_scan_batch(event_id: int, body: BatchIn, session: Session, admin: Staff) -> BatchOut:
    """Applies scans made offline, oldest first. Each item gets its own verdict."""
    await _event_or_404(session, event_id)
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
    q: Annotated[str, Query(min_length=GUEST_QUERY_MIN, max_length=100)],
) -> list[GuestOut]:
    """Finds a guest who lost the phone: by part of the email, at most 20 tickets."""
    await _event_or_404(session, event_id)
    guests = await find_guests(session, event_id, q.strip().lower())
    return [
        GuestOut(
            id=t.id,
            email=t.email,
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
