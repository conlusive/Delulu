from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict
from pydantic.alias_generators import to_camel

from app.models import Event
from app.orders import is_purchasable
from app.tickets import Sold, effective_status


class PublicModel(BaseModel):
    """Public JSON uses camelCase, the shape the website's `PartyEvent` type expects."""

    model_config = ConfigDict(alias_generator=to_camel, populate_by_name=True)


class VenueOut(PublicModel):
    name: str
    address: str


class LineupSlotOut(PublicModel):
    time: str  # "HH:MM" wall clock in Kyiv
    artist: str
    style: str


class TicketTierOut(PublicModel):
    name: str
    price_uah: int
    status: Literal["available", "low", "soldOut", "soon"]
    note: str | None = None
    # True when the site may sell this tier through its own checkout.
    purchasable: bool


class EventOut(PublicModel):
    slug: str
    tone: Literal["cobalt", "ember", "lime", "pink"]
    route_number: int
    title: str
    summary: str
    genres: list[str]
    starts_at: datetime
    ends_at: datetime
    venue: VenueOut
    min_age: int
    dress_code: str
    shelter: str
    lineup: list[LineupSlotOut]
    tickets: list[TicketTierOut]
    ticket_url: str | None


def to_public(event: Event, sold: Sold, payments_enabled: bool = False) -> EventOut:
    """Needs `venue`, `lineup` and `tickets` loaded.

    `sold` counts what is gone, reservations included (`orders.taken_counts`).
    """
    return EventOut(
        slug=event.slug,
        tone=event.tone,  # type: ignore[arg-type]  # the DB check constraint limits the values
        route_number=event.route_number,
        title=event.title,
        summary=event.summary,
        genres=event.genres,
        starts_at=event.starts_at,
        ends_at=event.ends_at,
        venue=VenueOut(name=event.venue.name, address=event.venue.address),
        min_age=event.min_age,
        dress_code=event.dress_code,
        shelter=event.venue.shelter,
        lineup=[
            LineupSlotOut(time=slot.time.strftime("%H:%M"), artist=slot.artist, style=slot.style)
            for slot in event.lineup
        ],
        tickets=[
            TicketTierOut(
                name=tier.name,
                price_uah=tier.price_uah,
                # The derived status is one of the same four values.
                status=effective_status(  # type: ignore[arg-type]
                    tier.status, tier.capacity, sold.get((event.id, tier.name), 0)
                ),
                note=tier.note,
                purchasable=is_purchasable(
                    tier, sold.get((event.id, tier.name), 0), payments_enabled
                ),
            )
            for tier in event.tickets
        ],
        ticket_url=event.ticket_url,
    )
