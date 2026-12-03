import logging
import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app.account import normalize_email
from app.auth import current_manager
from app.config import Settings, get_settings
from app.deps import get_mailer, get_session
from app.mailer import Mailer, MailError
from app.models import AdminUser, Event, Ticket, TicketTier
from app.ticket_schemas import (
    AdminTicketOut,
    EventTicketsOut,
    IssueTicketIn,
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
    issue_ticket,
    sold_counts,
    ticket_url,
)

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/admin", tags=["admin"], dependencies=[Depends(current_manager)])

Session = Annotated[AsyncSession, Depends(get_session)]
EMAIL_MAX_LENGTH = 254
Admin = Annotated[AdminUser, Depends(current_manager)]


def _out(ticket: Ticket) -> AdminTicketOut:
    return AdminTicketOut(
        id=ticket.id,
        email=ticket.email,
        label=ticket.batch.label if ticket.batch else None,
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
        select(Ticket)
        .where(Ticket.event_id == event_id, Ticket.batch_id.is_(None))
        .order_by(Ticket.id.desc())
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


@router.post("/tickets/{ticket_id}/send", status_code=status.HTTP_204_NO_CONTENT)
async def post_send(
    ticket_id: int,
    session: Session,
    mailer: Annotated[Mailer, Depends(get_mailer)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> None:
    """Emails the ticket link to the address the ticket was issued to.

    Every click sends a new email (a fresh idempotency key): the point is to resend a lost one.
    """
    ticket = await session.scalar(
        select(Ticket).where(Ticket.id == ticket_id).options(joinedload(Ticket.event))
    )
    if ticket is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Ticket not found")
    if ticket.status != "valid":
        raise HTTPException(status.HTTP_409_CONFLICT, "A cancelled ticket cannot be sent")
    if ticket.email is None:
        raise HTTPException(status.HTTP_409_CONFLICT, "This ticket has no email, print it instead")
    site = (settings.public_site_url or "").rstrip("/")
    if not site:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "The site address is not set")
    try:
        await mailer.send_tickets(
            ticket.email,
            ticket.event.title,
            [ticket_url(site, ticket.code)],
            f"{site}/account",
            f"ticket-{ticket.id}-{uuid.uuid4().hex}",
        )
    except MailError:
        logger.exception("Could not email ticket %s", ticket.id)
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "The email could not be sent") from None
