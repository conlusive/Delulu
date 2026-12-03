from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app.admin_schemas import OverviewOut
from app.auth import current_manager
from app.deps import get_session
from app.models import ORDER_STATUSES, Event, Order, Ticket
from app.order_schemas import AdminOrderOut, EventOrdersOut, OrderListOut, OrderStatus
from app.orders import NotPaid, OrderNotFound, mark_refunded, needs_refund
from app.tickets import CheckedIn, alive_order

router = APIRouter(prefix="/admin", tags=["admin"], dependencies=[Depends(current_manager)])

Session = Annotated[AsyncSession, Depends(get_session)]


def _out(order: Order) -> AdminOrderOut:
    return AdminOrderOut(
        id=order.id,
        event_id=order.event_id,
        event_title=order.event.title,
        reference=order.reference,
        email=order.email,
        tier_name=order.tier_name,
        quantity=order.quantity,
        amount_uah=order.amount_uah,
        status=order.status,  # type: ignore[arg-type]  # DB check constraint limits the values
        provider_status=order.provider_status,
        created_at=order.created_at,
        paid_at=order.paid_at,
        refunded_at=order.refunded_at,
        refund_requested_at=order.refund_requested_at,
    )


@router.get("/events/{event_id}/orders", response_model=EventOrdersOut)
async def list_orders(event_id: int, session: Session) -> EventOrdersOut:
    if await session.scalar(select(Event.id).where(Event.id == event_id)) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Event not found")
    orders = await session.scalars(
        select(Order)
        .where(Order.event_id == event_id)
        .options(joinedload(Order.event))
        .order_by(Order.id.desc())
    )
    return EventOrdersOut(orders=[_out(order) for order in orders])


@router.post("/orders/{order_id}/refunded", response_model=AdminOrderOut)
async def post_refunded(order_id: int, session: Session) -> AdminOrderOut:
    """Records that the money was returned in the provider's cabinet and cancels the tickets."""
    try:
        order = await mark_refunded(session, order_id)
    except OrderNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Order not found") from None
    except NotPaid:
        raise HTTPException(status.HTTP_409_CONFLICT, "The order was not paid") from None
    except CheckedIn:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "A guest already entered, undo the check-in first"
        ) from None
    await session.commit()
    await session.refresh(order, attribute_names=["event"])
    return _out(order)


MAX_LISTED_ORDERS = 500


def _like(text: str) -> str:
    """A search text as a LIKE pattern in which %, _ and the escape character are literal."""
    escaped = text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    return f"%{escaped}%"


@router.get("/orders", response_model=OrderListOut)
async def list_all_orders(
    session: Session,
    order_status: Annotated[OrderStatus | None, Query(alias="status")] = None,
    q: Annotated[str | None, Query(max_length=100)] = None,
    event_id: int | None = None,
    refund: bool = False,
) -> OrderListOut:
    """Orders of every event, newest first, filtered by status, event or an email/reference text."""
    query = select(Order).options(joinedload(Order.event)).order_by(Order.id.desc())
    if order_status is not None:
        query = query.where(Order.status == order_status)
    if event_id is not None:
        query = query.where(Order.event_id == event_id)
    if refund:
        query = query.where(needs_refund())
    text = (q or "").strip().lower()
    if text:
        pattern = _like(text)
        query = query.where(
            or_(Order.email.like(pattern, escape="\\"), Order.reference.like(pattern, escape="\\"))
        )
    rows = (await session.scalars(query.limit(MAX_LISTED_ORDERS + 1))).all()
    totals = dict(
        (await session.execute(select(Order.status, func.count()).group_by(Order.status))).all()
    )
    return OrderListOut(
        orders=[_out(order) for order in rows[:MAX_LISTED_ORDERS]],
        counts={name: totals.get(name, 0) for name in ORDER_STATUSES},  # type: ignore[misc]
        needs_refund=await session.scalar(
            select(func.count()).select_from(Order).where(needs_refund())
        )
        or 0,
        truncated=len(rows) > MAX_LISTED_ORDERS,
    )


@router.get("/overview", response_model=OverviewOut)
async def overview(session: Session) -> OverviewOut:
    now = datetime.now(UTC)
    tickets = (
        await session.execute(
            select(func.count(), func.count(Ticket.checked_in_at)).where(Ticket.status == "valid")
        )
    ).one()
    money = (
        await session.execute(
            select(
                func.coalesce(func.sum(Order.amount_uah).filter(Order.status == "paid"), 0),
                func.coalesce(func.sum(Order.amount_uah).filter(Order.status == "refunded"), 0),
            )
        )
    ).one()
    open_reservations = await session.scalar(
        select(func.count()).select_from(Order).where(alive_order(now))
    )
    refund_needed = await session.scalar(
        select(func.count()).select_from(Order).where(needs_refund())
    )
    drafts = await session.scalar(
        select(func.count()).select_from(Event).where(Event.status == "draft")
    )
    upcoming = await session.scalar(
        select(func.count())
        .select_from(Event)
        .where(Event.status == "published", Event.ends_at > now)
    )
    return OverviewOut(
        tickets_sold=tickets[0],
        checked_in=tickets[1],
        revenue_uah=int(money[0]),
        refunded_uah=int(money[1]),
        open_reservations=open_reservations or 0,
        refund_needed=refund_needed or 0,
        draft_events=drafts or 0,
        upcoming_events=upcoming or 0,
    )
