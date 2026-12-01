from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Event
from app.seed import DEMO_EVENTS, seed


async def test_seed_adds_demo_events_once(session: AsyncSession) -> None:
    assert await seed(session) == len(DEMO_EVENTS)
    assert await seed(session) == 0
    assert await session.scalar(select(func.count()).select_from(Event)) == len(DEMO_EVENTS)


async def test_seed_keeps_edits_made_after_seeding(session: AsyncSession) -> None:
    await seed(session)
    slug = DEMO_EVENTS[0]["slug"]
    event = await session.scalar(select(Event).where(Event.slug == slug))
    assert event is not None
    event.title = "Змінено в адмінці"
    await session.flush()

    await seed(session)

    assert (
        await session.scalar(select(Event.title).where(Event.slug == slug)) == "Змінено в адмінці"
    )
