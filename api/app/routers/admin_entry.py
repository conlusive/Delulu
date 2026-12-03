"""The door: scanning, entry count and undo. A scanner account may use only these routes."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import current_admin
from app.deps import get_session
from app.models import AdminUser, Event, Ticket
from app.routers.admin_tickets import _out
from app.ticket_schemas import (
    AdminTicketOut,
    EntryOut,
    ScanIn,
    ScannedTicketOut,
    ScanOut,
)
from app.tickets import TicketNotFound, check_in, entry_counts, undo_check_in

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
