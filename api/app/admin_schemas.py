"""Request and response bodies of the admin API (camelCase like the public one)."""

from datetime import timedelta
from typing import Annotated, Literal

from pydantic import (
    AwareDatetime,
    BaseModel,
    Field,
    StringConstraints,
    field_validator,
    model_validator,
)

from app.models import Event
from app.schemas import PublicModel

Text = Annotated[str, StringConstraints(strip_whitespace=True)]


def _text(max_length: int, min_length: int = 1) -> type[str]:
    return Annotated[  # type: ignore[return-value]
        str, StringConstraints(strip_whitespace=True, min_length=min_length, max_length=max_length)
    ]


class LoginIn(BaseModel):
    email: str = Field(max_length=254)
    # The cap keeps a huge body from becoming expensive hashing work.
    password: str = Field(min_length=1, max_length=1024)


class SessionOut(PublicModel):
    token: str
    expires_at: AwareDatetime


class MeOut(PublicModel):
    email: str
    role: str


class VenueAdminOut(PublicModel):
    id: int
    name: str
    address: str
    shelter: str


class VenueIn(PublicModel):
    name: _text(120)
    address: _text(240)
    # Where guests go during an air raid alert; may stay empty.
    shelter: _text(2000, min_length=0) = ""


class LineupSlotIn(PublicModel):
    time: Annotated[str, StringConstraints(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")]
    artist: _text(120)
    style: _text(60)


class TicketTierIn(PublicModel):
    name: _text(80)
    price_uah: int = Field(ge=0, le=1_000_000)
    status: Literal["available", "low", "soldOut", "soon"]
    note: _text(160) | None = None
    # How many own tickets can be issued; empty means no limit.
    capacity: int | None = Field(default=None, ge=0, le=100_000)

    @field_validator("note", mode="before")
    @classmethod
    def empty_note_is_none(cls, value: object) -> object:
        return None if isinstance(value, str) and not value.strip() else value


class EventIn(PublicModel):
    slug: Annotated[str, StringConstraints(max_length=80, pattern=r"^[a-z0-9]+(-[a-z0-9]+)*$")]
    title: _text(120)
    summary: _text(4000)
    tone: Literal["cobalt", "ember", "lime", "pink"]
    route_number: int = Field(ge=1, le=100_000)
    genres: Annotated[list[_text(40)], Field(max_length=8)] = []
    starts_at: AwareDatetime
    ends_at: AwareDatetime
    venue_id: Annotated[int, Field(ge=1, le=2_147_483_647)]
    min_age: int = Field(ge=0, le=99)
    dress_code: _text(1000, min_length=0) = ""
    ticket_url: Annotated[str, StringConstraints(max_length=500, pattern=r"^https://")] | None = (
        None
    )
    status: Literal["draft", "published", "cancelled"]
    lineup: Annotated[list[LineupSlotIn], Field(max_length=30)] = []
    tickets: Annotated[list[TicketTierIn], Field(max_length=10)] = []

    @field_validator("ticket_url", mode="before")
    @classmethod
    def empty_link_is_none(cls, value: object) -> object:
        return None if isinstance(value, str) and not value.strip() else value

    @model_validator(mode="after")
    def tier_names_are_unique(self) -> "EventIn":
        # Issued tickets find their tier by name.
        names = [tier.name for tier in self.tickets]
        if len(set(names)) != len(names):
            raise ValueError("ticket tier names must be unique within the event")
        return self

    @model_validator(mode="after")
    def party_is_shorter_than_a_day(self) -> "EventIn":
        # Same rule as the duration_valid check in the database, reported before it is hit.
        if not self.starts_at < self.ends_at < self.starts_at + timedelta(hours=24):
            raise ValueError("endsAt must be after startsAt and less than 24 hours later")
        return self


class EventAdminOut(EventIn):
    id: int


class EventSummaryOut(PublicModel):
    id: int
    slug: str
    title: str
    tone: str
    route_number: int
    status: str
    starts_at: AwareDatetime
    ends_at: AwareDatetime
    venue_name: str
    # Valid tickets (online and by hand), their total capacity (None when a tier is unlimited
    # or there are no tiers), guests already inside and paid online revenue.
    sold: int
    capacity: int | None
    checked_in: int
    revenue_uah: int
    refund_needed: int


class OverviewOut(PublicModel):
    tickets_sold: int
    checked_in: int
    revenue_uah: int
    refunded_uah: int
    open_reservations: int
    # Paid online but no ticket could be issued: the money must be returned by hand.
    refund_needed: int
    draft_events: int
    upcoming_events: int


def to_admin(event: Event) -> EventAdminOut:
    """Needs `lineup` and `tickets` loaded."""
    return EventAdminOut(
        id=event.id,
        slug=event.slug,
        title=event.title,
        summary=event.summary,
        tone=event.tone,  # type: ignore[arg-type]  # DB check constraint limits the values
        route_number=event.route_number,
        genres=event.genres,
        starts_at=event.starts_at,
        ends_at=event.ends_at,
        venue_id=event.venue_id,
        min_age=event.min_age,
        dress_code=event.dress_code,
        ticket_url=event.ticket_url,
        status=event.status,  # type: ignore[arg-type]
        lineup=[
            LineupSlotIn(time=slot.time.strftime("%H:%M"), artist=slot.artist, style=slot.style)
            for slot in event.lineup
        ],
        tickets=[
            TicketTierIn(
                name=tier.name,
                price_uah=tier.price_uah,
                status=tier.status,  # type: ignore[arg-type]
                note=tier.note,
                capacity=tier.capacity,
            )
            for tier in event.tickets
        ],
    )
