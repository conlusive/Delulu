from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload, selectinload

from app.deps import get_session
from app.models import Event
from app.schemas import EventOut, to_public

router = APIRouter(prefix="/events", tags=["events"])

Session = Annotated[AsyncSession, Depends(get_session)]

# Only published events are public; drafts and cancelled ones stay invisible.
_PUBLIC = select(Event).where(Event.status == "published")
_LOAD = (joinedload(Event.venue), selectinload(Event.lineup), selectinload(Event.tickets))


@router.get("", response_model=list[EventOut])
async def list_events(session: Session) -> list[EventOut]:
    rows = await session.scalars(_PUBLIC.options(*_LOAD).order_by(Event.starts_at))
    return [to_public(event) for event in rows.unique()]


@router.get("/{slug}", response_model=EventOut)
async def get_event(slug: Annotated[str, Path(max_length=80)], session: Session) -> EventOut:
    event = await session.scalar(_PUBLIC.where(Event.slug == slug).options(*_LOAD))
    if event is None:
        raise HTTPException(status_code=404, detail="Event not found")
    return to_public(event)
