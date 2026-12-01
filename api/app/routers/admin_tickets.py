from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.account import normalize_email
from app.auth import current_admin
from app.deps import get_session
from app.models import AdminUser, Event, Ticket, TicketTier
from app.ticket_schemas import (
    AdminTicketOut,
    EntryOut,
    EventTicketsOut,
    IssueTicketIn,
    ScanIn,
    ScannedTicketOut,
    ScanOut,
    TierSalesOut,
)
from app.tickets import (
    CheckedIn,
    EventNotFound,
    InvalidEmail,
    KeyReused,
    NotOnSale,
    SoldOut,
    TicketNotFound,
    UnknownTier,
    cancel_ticket,
    check_in,
    entry_counts,
    issue_ticket,
    sold_counts,
    undo_check_in,
)

router = APIRouter(prefix="/admin", tags=["admin"], dependencies=[Depends(current_admin)])

Session = Annotated[AsyncSession, Depends(get_session)]
EMAIL_MAX_LENGTH = 254
Admin = Annotated[AdminUser, Depends(current_admin)]


def _out(ticket: Ticket) -> AdminTicketOut:
    return AdminTicketOut(
        id=ticket.id,
        email=ticket.email,
        tier_name=ticket.tier_name,
        price_uah=ticket.price_uah,
        status=ticket.status,  # type: ignore[arg-type]  # DB check constraint limits the values
        created_at=ticket.created_at,
        cancelled_at=ticket.cancelled_at,
        checked_in_at=ticket.checked_in_at,
    )


@router.get("/events/{event_id}/tickets", response_model=EventTicketsOut)
async def list_tickets(event_id: int, session: Session, _: Admin) -> EventTicketsOut:
    event = await session.scalar(select(Event).where(Event.id == event_id))
    if event is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Event not found")
    sold = await sold_counts(session, [event_id])
    tiers = await session.scalars(
        select(TicketTier).where(TicketTier.event_id == event_id).order_by(TicketTier.position)
    )
    tickets = await session.scalars(
        select(Ticket).where(Ticket.event_id == event_id).order_by(Ticket.id.desc())
    )
    return EventTicketsOut(
        title=event.title,
        tiers=[
            TierSalesOut(name=t.name, capacity=t.capacity, sold=sold.get((event_id, t.name), 0))
            for t in tiers
        ],
        tickets=[_out(t) for t in tickets],
    )


@router.post(
    "/events/{event_id}/tickets",
    response_model=AdminTicketOut,
    status_code=status.HTTP_201_CREATED,
)
async def post_ticket(
    event_id: int, body: IssueTicketIn, response: Response, session: Session, admin: Admin
) -> AdminTicketOut:
    email = normalize_email(body.email)
    if len(email) > EMAIL_MAX_LENGTH:  # NFKC can expand characters past the length the body allowed
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Invalid email")
    try:
        ticket, created = await issue_ticket(
            session,
            event_id=event_id,
            tier_name=body.tier_name,
            email=email,
            issue_key=body.issue_key,
            admin_id=admin.id,
        )
    except EventNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Event not found") from None
    except InvalidEmail:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Invalid email") from None
    except UnknownTier:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Unknown ticket tier") from None
    except NotOnSale:
        raise HTTPException(status.HTTP_409_CONFLICT, "The event is not on sale") from None
    except SoldOut:
        raise HTTPException(status.HTTP_409_CONFLICT, "This tier has no tickets left") from None
    except KeyReused:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "This request key was already used for another ticket"
        ) from None
    await session.commit()
    if not created:
        response.status_code = status.HTTP_200_OK
    return _out(ticket)


@router.post("/tickets/{ticket_id}/cancel", response_model=AdminTicketOut)
async def post_cancel(ticket_id: int, session: Session, _: Admin) -> AdminTicketOut:
    try:
        ticket = await cancel_ticket(session, ticket_id)
    except TicketNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Ticket not found") from None
    except CheckedIn:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "The guest already entered, undo the check-in first"
        ) from None
    await session.commit()
    return _out(ticket)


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
async def post_scan(event_id: int, body: ScanIn, session: Session, admin: Admin) -> ScanOut:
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
async def post_undo_check_in(ticket_id: int, session: Session, _: Admin) -> AdminTicketOut:
    try:
        ticket = await undo_check_in(session, ticket_id)
    except TicketNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Ticket not found") from None
    await session.commit()
    return _out(ticket)
