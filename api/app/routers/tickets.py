"""The page behind a ticket link: whoever has the code can see the ticket and its QR."""

import re
from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app.deps import get_session
from app.models import Event, Ticket
from app.rate_limit import limit_by_client
from app.ticket_schemas import MyTicketEventOut, PublicTicketOut

router = APIRouter(prefix="/tickets", tags=["tickets"])

# Codes are 144 random bits, so guessing is hopeless; the limit only stops a scraper's noise.
# It is high because a whole crowd at the door shares one venue Wi-Fi or mobile-operator address.
VIEW_LIMIT = limit_by_client("ticket-view", 600, timedelta(minutes=15))
CODE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


@router.get("/{code}", response_model=PublicTicketOut, dependencies=[VIEW_LIMIT])
async def get_ticket(
    code: str, session: Annotated[AsyncSession, Depends(get_session)]
) -> PublicTicketOut:
    ticket = (
        await session.scalar(
            select(Ticket)
            .where(Ticket.code == code)
            .options(joinedload(Ticket.event).joinedload(Event.venue))
        )
        if CODE.fullmatch(code)
        else None
    )
    if ticket is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Ticket not found")
    event = ticket.event
    return PublicTicketOut(
        status="cancelled" if ticket.status == "cancelled" else "valid",
        tier_name=ticket.tier_name,
        price_uah=ticket.price_uah,
        used=ticket.checked_in_at is not None,
        ended=event.ends_at <= datetime.now(UTC),
        event=MyTicketEventOut(
            slug=event.slug,
            title=event.title,
            tone=event.tone,
            starts_at=event.starts_at,
            ends_at=event.ends_at,
            venue_name=event.venue.name,
            cancelled=event.status == "cancelled",
        ),
    )
