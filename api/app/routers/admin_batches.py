"""Ticket batches: tickets made in advance for an event, for a box office or a promoter."""

from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import current_manager
from app.deps import get_session
from app.models import AdminUser, Event, Ticket, TicketBatch
from app.ticket_schemas import (
    BatchTicketOut,
    CancelledBatchOut,
    MakeBatchIn,
    TicketBatchDetailOut,
    TicketBatchOut,
)
from app.tickets import (
    BatchNotFound,
    EventNotFound,
    KeyReused,
    NotOnSale,
    SoldOut,
    UnknownTier,
    cancel_batch,
    create_batch,
)

router = APIRouter(prefix="/admin", tags=["admin"], dependencies=[Depends(current_manager)])

Session = Annotated[AsyncSession, Depends(get_session)]
Admin = Annotated[AdminUser, Depends(current_manager)]


def _status(ticket: Ticket) -> str:
    return "cancelled" if ticket.status == "cancelled" else "valid"


def _out(batch: TicketBatch, tickets: list[Ticket]) -> TicketBatchOut:
    return TicketBatchOut(
        id=batch.id,
        tier_name=batch.tier_name,
        label=batch.label,
        quantity=batch.quantity,
        created_at=batch.created_at,
        valid=sum(t.status == "valid" for t in tickets),
        entered=sum(t.checked_in_at is not None for t in tickets),
        cancelled=sum(t.status == "cancelled" for t in tickets),
    )


async def _detail(session: AsyncSession, batch: TicketBatch) -> TicketBatchDetailOut:
    tickets = list(
        await session.scalars(select(Ticket).where(Ticket.batch_id == batch.id).order_by(Ticket.id))
    )
    title = await session.scalar(select(Event.title).where(Event.id == batch.event_id))
    return TicketBatchDetailOut(
        **_out(batch, tickets).model_dump(),
        event_title=title or "",
        tickets=[
            BatchTicketOut(
                id=t.id,
                code=t.code,
                status=_status(t),
                checked_in_at=t.checked_in_at,  # type: ignore[arg-type]
            )
            for t in tickets
        ],
    )


@router.get("/events/{event_id}/batches", response_model=list[TicketBatchOut])
async def list_batches(event_id: int, session: Session) -> list[TicketBatchOut]:
    if await session.scalar(select(Event.id).where(Event.id == event_id)) is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Event not found")
    batches = list(
        await session.scalars(
            select(TicketBatch)
            .where(TicketBatch.event_id == event_id)
            .order_by(TicketBatch.id.desc())
        )
    )
    # One grouped query instead of loading up to hundreds of tickets per batch.
    rows = await session.execute(
        select(
            Ticket.batch_id,
            func.count().filter(Ticket.status == "valid"),
            func.count().filter(Ticket.checked_in_at.is_not(None)),
            func.count().filter(Ticket.status == "cancelled"),
        )
        .where(Ticket.event_id == event_id, Ticket.batch_id.is_not(None))
        .group_by(Ticket.batch_id)
    )
    counts = {batch_id: (valid, entered, cancelled) for batch_id, valid, entered, cancelled in rows}
    result = []
    for batch in batches:
        valid, entered, cancelled = counts.get(batch.id, (0, 0, 0))
        result.append(
            TicketBatchOut(
                id=batch.id,
                tier_name=batch.tier_name,
                label=batch.label,
                quantity=batch.quantity,
                created_at=batch.created_at,
                valid=valid,
                entered=entered,
                cancelled=cancelled,
            )
        )
    return result


@router.post(
    "/events/{event_id}/batches",
    response_model=TicketBatchDetailOut,
    status_code=status.HTTP_201_CREATED,
)
async def post_batch(
    event_id: int, body: MakeBatchIn, response: Response, session: Session, admin: Admin
) -> TicketBatchDetailOut:
    try:
        batch, _, created = await create_batch(
            session,
            event_id=event_id,
            tier_name=body.tier_name,
            label=body.label,
            quantity=body.quantity,
            create_key=body.create_key,
            admin_id=admin.id,
        )
    except EventNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Event not found") from None
    except UnknownTier:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, "Unknown ticket tier") from None
    except NotOnSale:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "The event is cancelled or already over"
        ) from None
    except SoldOut:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "This tier does not have that many places left"
        ) from None
    except KeyReused:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "This request key was already used for another batch"
        ) from None
    await session.commit()
    if not created:
        response.status_code = status.HTTP_200_OK
    return await _detail(session, batch)


@router.get("/batches/{batch_id}", response_model=TicketBatchDetailOut)
async def get_batch(batch_id: int, session: Session) -> TicketBatchDetailOut:
    batch = await session.scalar(select(TicketBatch).where(TicketBatch.id == batch_id))
    if batch is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Batch not found")
    return await _detail(session, batch)


@router.post("/batches/{batch_id}/cancel", response_model=CancelledBatchOut)
async def post_cancel_batch(batch_id: int, session: Session) -> CancelledBatchOut:
    """Cancels the unused tickets of a batch, e.g. when the promoter returns the stack."""
    try:
        cancelled = await cancel_batch(session, batch_id)
    except BatchNotFound:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Batch not found") from None
    await session.commit()
    return CancelledBatchOut(cancelled=cancelled)
