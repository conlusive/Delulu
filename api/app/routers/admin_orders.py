from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import current_admin
from app.deps import get_session
from app.models import Event, Order
from app.order_schemas import AdminOrderOut, EventOrdersOut
from app.orders import NotPaid, OrderNotFound, mark_refunded
from app.tickets import CheckedIn

router = APIRouter(prefix="/admin", tags=["admin"], dependencies=[Depends(current_admin)])

Session = Annotated[AsyncSession, Depends(get_session)]


def _out(order: Order) -> AdminOrderOut:
    return AdminOrderOut(
        id=order.id,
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
    )


@router.get("/events/{event_id}/orders", response_model=EventOrdersOut)
async def list_orders(event_id: int, session: Session) -> EventOrdersOut:
    if await session.scalar(select(Event.id).where(Event.id == event_id)) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Event not found")
    orders = await session.scalars(
        select(Order).where(Order.event_id == event_id).order_by(Order.id.desc())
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
    return _out(order)
