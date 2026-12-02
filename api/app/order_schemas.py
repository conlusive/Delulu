"""Request and response bodies of the public checkout and the admin order list."""

from typing import Annotated, Literal

from pydantic import AwareDatetime, Field, StringConstraints

from app.account_schemas import Email
from app.models import MAX_ORDER_QUANTITY
from app.schemas import PublicModel
from app.ticket_schemas import TierName

OrderStatus = Literal["pending", "paid", "expired", "declined", "refund_needed", "refunded"]


class CreateOrderIn(PublicModel):
    event_slug: Annotated[str, StringConstraints(min_length=1, max_length=80)]
    tier_name: TierName
    quantity: Annotated[int, Field(ge=1, le=MAX_ORDER_QUANTITY)] = 1
    email: Email
    # Generated once per attempt so a double click returns the same order.
    request_key: Annotated[str, StringConstraints(min_length=8, max_length=64, pattern=r"^[\w-]+$")]


class OrderCreatedOut(PublicModel):
    reference: str
    expires_at: AwareDatetime


class OrderOut(PublicModel):
    reference: str
    status: OrderStatus
    event_title: str
    event_slug: str
    tier_name: str
    quantity: int
    amount_uah: int
    expires_at: AwareDatetime


class CheckoutField(PublicModel):
    name: str
    value: str


class CheckoutOut(PublicModel):
    action: str
    fields: list[CheckoutField]


class AdminOrderOut(PublicModel):
    id: int
    event_id: int
    event_title: str
    reference: str
    email: str
    tier_name: str
    quantity: int
    amount_uah: int
    status: OrderStatus
    provider_status: str | None
    created_at: AwareDatetime
    paid_at: AwareDatetime | None
    refunded_at: AwareDatetime | None
    refund_requested_at: AwareDatetime | None


class EventOrdersOut(PublicModel):
    orders: list[AdminOrderOut]


class OrderListOut(PublicModel):
    orders: list[AdminOrderOut]
    # Orders per status over the whole table (ignoring the filters), for the filter tabs.
    counts: dict[OrderStatus, int]
    # Orders waiting for a manual refund (a failed issue or a guest's request), all statuses.
    needs_refund: int
    # More orders matched than were returned.
    truncated: bool
