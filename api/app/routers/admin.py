from datetime import time
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload, selectinload

from app.admin_schemas import (
    EventAdminOut,
    EventIn,
    EventSummaryOut,
    VenueAdminOut,
    to_admin,
)
from app.auth import current_admin
from app.deps import get_session
from app.models import Event, LineupSlot, TicketTier, Venue
from app.tickets import taken_counts

router = APIRouter(prefix="/admin", tags=["admin"], dependencies=[Depends(current_admin)])

Session = Annotated[AsyncSession, Depends(get_session)]

_LOAD = (selectinload(Event.lineup), selectinload(Event.tickets))


def _conflict(detail: str) -> HTTPException:
    return HTTPException(status.HTTP_409_CONFLICT, detail)


async def _check_unique(session: AsyncSession, body: EventIn, own_id: int | None) -> None:
    for column, value, message in (
        (Event.slug, body.slug, "An event with this slug already exists"),
        (Event.route_number, body.route_number, "This route number is already taken"),
    ):
        found = await session.scalar(select(Event.id).where(column == value))
        if found is not None and found != own_id:
            raise _conflict(message)
    if await session.get(Venue, body.venue_id) is None:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Venue not found")


async def _check_sold_tiers_stay(session: AsyncSession, event_id: int, body: EventIn) -> None:
    """Tickets and open reservations find their tier by name: it cannot go or shrink below them."""
    sold = {name: count for (_, name), count in (await taken_counts(session, [event_id])).items()}
    kept = {tier.name: tier for tier in body.tickets}
    missing = set(sold) - set(kept)
    if missing:
        raise _conflict(
            "Tickets were already issued for tiers that would disappear: "
            + ", ".join(sorted(missing))
        )
    short = sorted(
        name
        for name, count in sold.items()
        if kept[name].capacity is not None and kept[name].capacity < count
    )
    if short:
        raise _conflict(
            "The capacity is below the tickets already issued for: " + ", ".join(short)
        )


def _apply(event: Event, body: EventIn) -> None:
    for field in (
        "slug",
        "title",
        "summary",
        "tone",
        "route_number",
        "genres",
        "starts_at",
        "ends_at",
        "venue_id",
        "min_age",
        "dress_code",
        "ticket_url",
        "status",
    ):
        setattr(event, field, getattr(body, field))
    # On update the caller has already cleared and flushed the old rows: the ORM inserts
    # before it deletes, which would hit uq_ticket_tiers_event_id_position.
    event.lineup.extend(
        LineupSlot(time=time.fromisoformat(slot.time), artist=slot.artist, style=slot.style)
        for slot in body.lineup
    )
    event.tickets.extend(
        TicketTier(
            position=index,
            name=tier.name,
            price_uah=tier.price_uah,
            status=tier.status,
            note=tier.note,
            capacity=tier.capacity,
        )
        for index, tier in enumerate(body.tickets)
    )


async def _save(session: AsyncSession) -> None:
    try:
        await session.commit()
    except IntegrityError:
        # A concurrent save took the slug or route number between the check and the write.
        await session.rollback()
        raise _conflict("The event conflicts with another one, reload and try again") from None


@router.get("/venues", response_model=list[VenueAdminOut])
async def list_venues(session: Session) -> list[VenueAdminOut]:
    rows = await session.scalars(select(Venue).order_by(Venue.name))
    return [VenueAdminOut(id=v.id, name=v.name, address=v.address) for v in rows]


@router.get("/events", response_model=list[EventSummaryOut])
async def list_events(session: Session) -> list[EventSummaryOut]:
    rows = await session.scalars(
        select(Event).options(joinedload(Event.venue)).order_by(Event.starts_at.desc())
    )
    return [
        EventSummaryOut(
            id=e.id,
            slug=e.slug,
            title=e.title,
            tone=e.tone,
            route_number=e.route_number,
            status=e.status,
            starts_at=e.starts_at,
            venue_name=e.venue.name,
        )
        for e in rows
    ]


async def _load(session: AsyncSession, event_id: int, *, lock: bool = False) -> Event:
    query = select(Event).where(Event.id == event_id).options(*_LOAD)
    event = await session.scalar(query.with_for_update() if lock else query)
    if event is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Event not found")
    return event


@router.get("/events/{event_id}", response_model=EventAdminOut)
async def get_event(event_id: int, session: Session) -> EventAdminOut:
    return to_admin(await _load(session, event_id))


@router.post("/events", response_model=EventAdminOut, status_code=status.HTTP_201_CREATED)
async def create_event(body: EventIn, session: Session) -> EventAdminOut:
    await _check_unique(session, body, own_id=None)
    event = Event(lineup=[], tickets=[])
    _apply(event, body)
    session.add(event)
    await _save(session)
    return to_admin(await _load(session, event.id))


@router.put("/events/{event_id}", response_model=EventAdminOut)
async def replace_event(event_id: int, body: EventIn, session: Session) -> EventAdminOut:
    # The lock keeps a ticket from being issued for a tier while this save removes it.
    event = await _load(session, event_id, lock=True)
    await _check_unique(session, body, own_id=event.id)
    await _check_sold_tiers_stay(session, event.id, body)
    event.lineup.clear()
    event.tickets.clear()
    await session.flush()
    _apply(event, body)
    await _save(session)
    session.expire_all()
    return to_admin(await _load(session, event_id))
