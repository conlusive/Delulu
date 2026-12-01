from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload, selectinload

from app.config import Settings, get_settings
from app.deps import get_session
from app.models import Event
from app.orders import taken_counts
from app.schemas import EventOut, to_public

router = APIRouter(prefix="/events", tags=["events"])

Session = Annotated[AsyncSession, Depends(get_session)]
Config = Annotated[Settings, Depends(get_settings)]

# Only published events are public; drafts and cancelled ones stay invisible.
_PUBLIC = select(Event).where(Event.status == "published")
_LOAD = (joinedload(Event.venue), selectinload(Event.lineup), selectinload(Event.tickets))


@router.get("", response_model=list[EventOut])
async def list_events(session: Session, settings: Config) -> list[EventOut]:
    rows = await session.scalars(_PUBLIC.options(*_LOAD).order_by(Event.starts_at))
    events = list(rows.unique())
    sold = await taken_counts(session, [event.id for event in events])
    return [to_public(event, sold, settings.payments_enabled) for event in events]


@router.get("/{slug}", response_model=EventOut)
async def get_event(
    slug: Annotated[str, Path(max_length=80)], session: Session, settings: Config
) -> EventOut:
    event = await session.scalar(_PUBLIC.where(Event.slug == slug).options(*_LOAD))
    if event is None:
        raise HTTPException(status_code=404, detail="Event not found")
    sold = await taken_counts(session, [event.id])
    return to_public(event, sold, settings.payments_enabled)
