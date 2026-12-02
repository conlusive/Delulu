from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Path, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.account import normalize_email
from app.config import Settings, get_settings
from app.deps import get_session
from app.order_schemas import (
    CheckoutField,
    CheckoutOut,
    CreateOrderIn,
    OrderCreatedOut,
    OrderOut,
)
from app.orders import (
    NotPurchasable,
    ReservationsFull,
    TooManyOpenOrders,
    create_order,
    get_order,
    public_status,
)
from app.payments import PAY_URL, purchase_fields
from app.rate_limit import limit_by_client
from app.tickets import (
    EventNotFound,
    InvalidEmail,
    KeyReused,
    NotOnSale,
    SoldOut,
    UnknownTier,
)

router = APIRouter(prefix="/orders", tags=["orders"])

Session = Annotated[AsyncSession, Depends(get_session)]
Config = Annotated[Settings, Depends(get_settings)]
Reference = Annotated[str, Path(min_length=32, max_length=32, pattern=r"^[0-9a-f]+$")]
EMAIL_MAX_LENGTH = 254


def _require_payments(settings: Settings) -> None:
    if not settings.payments_enabled:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Online payment is not set up")


# One visitor placing orders in a loop could hold the whole stock in unpaid reservations.
ORDER_LIMIT = limit_by_client("order", 5, timedelta(minutes=15))


@router.post(
    "",
    response_model=OrderCreatedOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[ORDER_LIMIT],
)
async def post_order(
    body: CreateOrderIn, response: Response, session: Session, settings: Config
) -> OrderCreatedOut:
    _require_payments(settings)
    email = normalize_email(body.email)
    if len(email) > EMAIL_MAX_LENGTH:  # NFKC can expand characters past the length the body allowed
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Invalid email")
    try:
        order, created = await create_order(
            session,
            event_slug=body.event_slug,
            tier_name=body.tier_name,
            quantity=body.quantity,
            email=email,
            request_key=body.request_key,
        )
    except EventNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Event not found") from None
    except (InvalidEmail, UnknownTier, NotPurchasable):
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_CONTENT, "This ticket cannot be bought"
        ) from None
    except NotOnSale:
        raise HTTPException(status.HTTP_409_CONFLICT, "The event is not on sale") from None
    except SoldOut:
        raise HTTPException(status.HTTP_409_CONFLICT, "Not enough tickets left") from None
    except KeyReused:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "This request key was already used for another order"
        ) from None
    except ReservationsFull:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS, "Many buyers right now, try again in a few minutes"
        ) from None
    except TooManyOpenOrders:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS, "Too many unpaid orders, finish or wait for them"
        ) from None
    await session.commit()
    if not created:
        response.status_code = status.HTTP_200_OK
    return OrderCreatedOut(reference=order.reference, expires_at=order.expires_at)


@router.get("/{reference}", response_model=OrderOut)
async def get_order_status(reference: Reference, session: Session) -> OrderOut:
    order = await get_order(session, reference)
    if order is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Order not found")
    event = order.event
    return OrderOut(
        reference=order.reference,
        status=public_status(order, datetime.now(UTC)),  # type: ignore[arg-type]
        event_title=event.title,
        event_slug=event.slug,
        tier_name=order.tier_name,
        quantity=order.quantity,
        amount_uah=order.amount_uah,
        expires_at=order.expires_at,
    )


@router.get("/{reference}/checkout", response_model=CheckoutOut)
async def get_checkout(reference: Reference, session: Session, settings: Config) -> CheckoutOut:
    """The signed payment form of an order that can still be paid."""
    _require_payments(settings)
    order = await get_order(session, reference)
    now = datetime.now(UTC)
    if order is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Order not found")
    if public_status(order, now) != "pending":
        raise HTTPException(status.HTTP_409_CONFLICT, "The order can no longer be paid")
    event = order.event
    fields = purchase_fields(
        settings, order, event, remaining_seconds=int((order.expires_at - now).total_seconds())
    )
    return CheckoutOut(
        action=PAY_URL, fields=[CheckoutField(name=name, value=value) for name, value in fields]
    )
