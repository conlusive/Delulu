"""Request and response bodies for issuing, listing and showing tickets."""

from typing import Annotated, Literal

from pydantic import AwareDatetime, StringConstraints

from app.account_schemas import Email
from app.schemas import PublicModel

TierName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]


class IssueTicketIn(PublicModel):
    email: Email
    tier_name: TierName
    # Generated once per form so a double click or a retry returns the same ticket.
    issue_key: Annotated[str, StringConstraints(min_length=8, max_length=64, pattern=r"^[\w-]+$")]


class AdminTicketOut(PublicModel):
    id: int
    email: str
    tier_name: str
    price_uah: int
    status: Literal["valid", "cancelled"]
    created_at: AwareDatetime
    cancelled_at: AwareDatetime | None
    checked_in_at: AwareDatetime | None


class TierSalesOut(PublicModel):
    name: str
    capacity: int | None
    sold: int


class EventTicketsOut(PublicModel):
    title: str
    tiers: list[TierSalesOut]
    tickets: list[AdminTicketOut]


class ScanIn(PublicModel):
    # Whatever the scanner read: trimmed here, compared as an opaque string.
    code: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)]


class ScannedTicketOut(PublicModel):
    id: int
    email: str
    tier_name: str
    checked_in_at: AwareDatetime | None


class ScanOut(PublicModel):
    result: Literal["ok", "already_used", "cancelled", "wrong_event", "unknown"]
    ticket: ScannedTicketOut | None
    checked_in: int
    total: int


class EntryOut(PublicModel):
    title: str
    checked_in: int
    total: int
    recent: list[ScannedTicketOut]


class MyTicketEventOut(PublicModel):
    slug: str
    title: str
    tone: str
    starts_at: AwareDatetime
    ends_at: AwareDatetime
    venue_name: str
    cancelled: bool


class MyTicketOut(PublicModel):
    code: str
    status: Literal["valid", "cancelled"]
    tier_name: str
    price_uah: int
    event: MyTicketEventOut
    ended: bool
    # none: nothing to do; can_request: the guest may ask; requested: waiting for the organizer.
    refund: Literal["none", "can_request", "requested"]
