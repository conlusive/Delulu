"""The evening summary of one event: sales, entry and money."""

from collections import Counter
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import current_manager
from app.deps import get_session
from app.models import Event, Order, Ticket, TicketTier
from app.ticket_schemas import EntryHourOut, ReportOut, ReportTierOut

router = APIRouter(prefix="/admin", tags=["admin"], dependencies=[Depends(current_manager)])

Session = Annotated[AsyncSession, Depends(get_session)]


@router.get("/events/{event_id}/report", response_model=ReportOut)
async def get_report(event_id: int, session: Session) -> ReportOut:
    event = await session.scalar(select(Event).where(Event.id == event_id))
    if event is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Event not found")
    tickets = list(await session.scalars(select(Ticket).where(Ticket.event_id == event_id)))
    capacity_rows = await session.execute(
        select(TicketTier.name, TicketTier.capacity).where(TicketTier.event_id == event_id)
    )
    capacities = {name: capacity for name, capacity in capacity_rows}
    refunded = await session.scalar(
        select(func.coalesce(func.sum(Order.amount_uah), 0)).where(
            Order.event_id == event_id, Order.status == "refunded"
        )
    )

    valid = [t for t in tickets if t.status == "valid"]
    names = list(dict.fromkeys([*capacities, *(t.tier_name for t in tickets)]))
    tiers = []
    for name in names:
        mine = [t for t in valid if t.tier_name == name]
        online = [t for t in mine if t.order_id is not None]
        batch = [t for t in mine if t.batch_id is not None]
        tiers.append(
            ReportTierOut(
                name=name,
                capacity=capacities.get(name),
                sold_online=len(online),
                sold_manual=len(mine) - len(online) - len(batch),
                sold_batch=len(batch),
                entered=sum(t.checked_in_at is not None for t in mine),
                revenue_uah=sum(t.price_uah for t in online),
            )
        )
    hours = Counter(
        t.checked_in_at.replace(minute=0, second=0, microsecond=0)
        for t in valid
        if t.checked_in_at is not None
    )
    sold_online = sum(t.sold_online for t in tiers)
    sold_manual = sum(t.sold_manual for t in tiers)
    sold_batch = sum(t.sold_batch for t in tiers)
    entered = sum(t.entered for t in tiers)
    return ReportOut(
        title=event.title,
        starts_at=event.starts_at,
        ends_at=event.ends_at,
        tiers=tiers,
        sold_online=sold_online,
        sold_manual=sold_manual,
        sold_batch=sold_batch,
        sold=sold_online + sold_manual + sold_batch,
        entered=entered,
        no_show=sold_online + sold_manual + sold_batch - entered,
        cancelled=len(tickets) - len(valid),
        revenue_uah=sum(t.revenue_uah for t in tiers),
        refunded_uah=int(refunded or 0),
        entries_by_hour=[
            EntryHourOut(hour=hour, count=count) for hour, count in sorted(hours.items())
        ],
    )
