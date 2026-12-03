"""Request and response bodies for issuing, listing and showing tickets."""

from typing import Annotated, Literal

from pydantic import AwareDatetime, Field, StringConstraints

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
    # Empty for a ticket from a batch: it was made in advance and has no holder yet.
    email: str | None
    label: str | None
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
    email: str | None
    label: str | None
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


class DoorEventOut(PublicModel):
    id: int
    title: str
    starts_at: AwareDatetime
    venue_name: str


class ManifestTicketOut(PublicModel):
    # SHA-256 of the ticket code: enough to recognise a ticket offline, useless to forge one.
    h: str
    id: int
    tier: str
    state: Literal["valid", "cancelled"]
    used_at: AwareDatetime | None


class ManifestOut(PublicModel):
    generated_at: AwareDatetime
    tickets: list[ManifestTicketOut]


class BatchItemIn(PublicModel):
    code: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=64)]
    # Aware on purpose: a naive time would silently mean the server's zone.
    scanned_at: AwareDatetime


MAX_BATCH = 200


class BatchIn(PublicModel):
    items: Annotated[list[BatchItemIn], Field(min_length=1, max_length=MAX_BATCH)]


class BatchResultOut(PublicModel):
    result: Literal["ok", "already_used", "cancelled", "wrong_event", "unknown"]
    ticket: ScannedTicketOut | None


class BatchOut(PublicModel):
    results: list[BatchResultOut]
    checked_in: int
    total: int


class GuestOut(PublicModel):
    id: int
    email: str
    tier_name: str
    status: Literal["valid", "cancelled"]
    checked_in_at: AwareDatetime | None


class PublicTicketOut(PublicModel):
    """What the page behind a ticket link shows: the holder's email is never part of it."""

    status: Literal["valid", "cancelled"]
    tier_name: str
    price_uah: int
    used: bool
    ended: bool
    event: MyTicketEventOut


class ReportTierOut(PublicModel):
    name: str
    capacity: int | None
    sold_online: int
    sold_manual: int
    sold_batch: int
    entered: int
    revenue_uah: int


class EntryHourOut(PublicModel):
    hour: AwareDatetime
    count: int


class ReportOut(PublicModel):
    title: str
    starts_at: AwareDatetime
    ends_at: AwareDatetime
    tiers: list[ReportTierOut]
    sold_online: int
    sold_manual: int
    sold_batch: int
    sold: int
    entered: int
    no_show: int
    cancelled: int
    # Paid online and not returned. Tickets issued by hand are not takings.
    revenue_uah: int
    refunded_uah: int
    entries_by_hour: list[EntryHourOut]


class MakeBatchIn(PublicModel):
    tier_name: TierName
    # Says who the tickets are for, e.g. "Каса" or "Промоутер Олена".
    label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]
    quantity: Annotated[int, Field(ge=1, le=500)]
    # Generated once per form so a double click or a retry returns the same batch.
    create_key: Annotated[str, StringConstraints(min_length=8, max_length=64, pattern=r"^[\w-]+$")]


class TicketBatchOut(PublicModel):
    id: int
    tier_name: str
    label: str
    quantity: int
    created_at: AwareDatetime
    # Not cancelled, of which already used at the door, and cancelled.
    valid: int
    entered: int
    cancelled: int


class BatchTicketOut(PublicModel):
    id: int
    code: str
    status: Literal["valid", "cancelled"]
    checked_in_at: AwareDatetime | None


class TicketBatchDetailOut(TicketBatchOut):
    event_title: str
    tickets: list[BatchTicketOut]


class CancelledBatchOut(PublicModel):
    cancelled: int
