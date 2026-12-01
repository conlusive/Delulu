from datetime import UTC, datetime, time, timedelta
from typing import Any

import pytest
from alembic.autogenerate import compare_metadata
from alembic.migration import MigrationContext
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession
from sqlalchemy.orm import selectinload

from app.models import AdminSession, AdminUser, Base, Event, LineupSlot, TicketTier, Venue

START = datetime(2027, 1, 23, 18, 0, tzinfo=UTC)


async def make_venue(session: AsyncSession) -> Venue:
    venue = Venue(name="Тестовий майданчик", address="Львів")
    session.add(venue)
    await session.flush()
    return venue


def make_event(venue: Venue, **overrides: Any) -> Event:
    fields: dict[str, Any] = {
        "slug": "night-one",
        "title": "Ніч перша",
        "summary": "Опис",
        "tone": "cobalt",
        "route_number": 1,
        "starts_at": START,
        "ends_at": START + timedelta(hours=8),
        "venue_id": venue.id,
    }
    return Event(**{**fields, **overrides})


async def test_event_keeps_lineup_and_tickets_in_order(session: AsyncSession) -> None:
    venue = await make_venue(session)
    event = make_event(
        venue,
        lineup=[
            LineupSlot(time=time(20, 0), artist="A", style="house"),
            LineupSlot(time=time(0, 30), artist="B", style="techno"),
        ],
        tickets=[
            TicketTier(position=2, name="Пізні", price_uah=450),
            TicketTier(position=1, name="Ранні", price_uah=250, status="available"),
        ],
    )
    session.add(event)
    await session.flush()

    loaded = await session.scalar(
        select(Event)
        .where(Event.id == event.id)
        .options(selectinload(Event.lineup), selectinload(Event.tickets))
        .execution_options(populate_existing=True)
    )
    assert loaded is not None
    assert [slot.artist for slot in loaded.lineup] == ["A", "B"]
    assert [tier.name for tier in loaded.tickets] == ["Ранні", "Пізні"]
    assert (loaded.status, loaded.min_age, loaded.genres) == ("draft", 18, [])


@pytest.mark.parametrize(
    "overrides",
    [
        pytest.param({"ends_at": START}, id="ends-when-it-starts"),
        pytest.param({"ends_at": START - timedelta(hours=1)}, id="ends-before-start"),
        pytest.param({"ends_at": START + timedelta(hours=24)}, id="lasts-a-full-day"),
        pytest.param({"slug": "Night One"}, id="slug-not-url-safe"),
        pytest.param({"slug": "-night"}, id="slug-starts-with-dash"),
        pytest.param({"tone": "green"}, id="unknown-tone"),
        pytest.param({"status": "archived"}, id="unknown-status"),
        pytest.param({"route_number": 0}, id="route-number-zero"),
        pytest.param({"min_age": 100}, id="age-out-of-range"),
        pytest.param({"ticket_url": "http://tickets.example.test/x"}, id="ticket-link-not-https"),
        pytest.param({"ticket_url": "javascript:alert(1)"}, id="ticket-link-script"),
    ],
)
async def test_event_rejects_invalid_values(
    session: AsyncSession, overrides: dict[str, Any]
) -> None:
    venue = await make_venue(session)
    session.add(make_event(venue, **overrides))
    with pytest.raises(IntegrityError):
        await session.flush()


async def test_event_accepts_https_link_and_just_under_a_day(session: AsyncSession) -> None:
    venue = await make_venue(session)
    session.add(
        make_event(
            venue,
            ends_at=START + timedelta(hours=23, minutes=59),
            ticket_url="https://tickets.example.test/x",
        )
    )
    await session.flush()


@pytest.mark.parametrize("duplicate", ["slug", "route_number"])
async def test_event_slug_and_route_number_are_unique(
    session: AsyncSession, duplicate: str
) -> None:
    venue = await make_venue(session)
    session.add(make_event(venue))
    await session.flush()
    other = {"slug": "night-two", "route_number": 2} | {
        duplicate: {"slug": "night-one", "route_number": 1}[duplicate]
    }
    session.add(make_event(venue, **other))
    with pytest.raises(IntegrityError):
        await session.flush()


@pytest.mark.parametrize(
    "tier",
    [
        pytest.param({"price_uah": -1}, id="negative-price"),
        pytest.param({"status": "maybe"}, id="unknown-status"),
        pytest.param({"position": 1}, id="repeated-position"),
    ],
)
async def test_ticket_tier_rejects_invalid_values(
    session: AsyncSession, tier: dict[str, Any]
) -> None:
    venue = await make_venue(session)
    event = make_event(venue, tickets=[TicketTier(position=1, name="Перший", price_uah=100)])
    session.add(event)
    await session.flush()
    session.add(
        TicketTier(
            **{"event_id": event.id, "position": 2, "name": "Другий", "price_uah": 100} | tier
        )
    )
    with pytest.raises(IntegrityError):
        await session.flush()


async def test_deleting_an_event_removes_its_lineup_and_tickets(session: AsyncSession) -> None:
    venue = await make_venue(session)
    event = make_event(
        venue,
        lineup=[LineupSlot(time=time(20, 0), artist="A", style="house")],
        tickets=[TicketTier(position=1, name="Ранні", price_uah=250)],
    )
    session.add(event)
    await session.flush()
    await session.delete(event)
    await session.flush()
    assert await session.scalar(select(LineupSlot.id)) is None
    assert await session.scalar(select(TicketTier.id)) is None


async def test_a_venue_with_events_cannot_be_deleted(session: AsyncSession) -> None:
    venue = await make_venue(session)
    session.add(make_event(venue))
    await session.flush()
    await session.delete(venue)
    with pytest.raises(IntegrityError):
        await session.flush()


async def test_admin_email_must_be_lowercase(session: AsyncSession) -> None:
    session.add(AdminUser(email="Owner@Example.test", password_hash="x"))
    with pytest.raises(IntegrityError):
        await session.flush()


async def test_admin_session_must_expire_after_it_is_created(session: AsyncSession) -> None:
    user = AdminUser(email="owner@example.test", password_hash="x")
    session.add(user)
    await session.flush()
    session.add(
        AdminSession(user_id=user.id, token_hash="a" * 64, created_at=START, expires_at=START)
    )
    with pytest.raises(IntegrityError):
        await session.flush()


async def test_migrations_match_the_models(engine: AsyncEngine) -> None:
    def diff(connection: Any) -> list[Any]:
        context = MigrationContext.configure(connection, opts={"compare_type": True})
        return compare_metadata(context, Base.metadata)

    async with engine.connect() as connection:
        assert await connection.run_sync(diff) == []
