from collections.abc import AsyncIterator
from datetime import UTC, datetime, time, timedelta

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.deps import get_session
from app.main import app
from app.models import Event, LineupSlot, TicketTier, Venue

START = datetime(2027, 1, 23, 18, 0, tzinfo=UTC)


@pytest.fixture
async def client(session: AsyncSession) -> AsyncIterator[AsyncClient]:
    app.dependency_overrides[get_session] = lambda: session
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        yield client
    app.dependency_overrides.clear()


async def add_event(session: AsyncSession, venue: Venue, number: int, **overrides: object) -> Event:
    fields: dict[str, object] = {
        "slug": f"night-{number}",
        "title": f"Ніч {number}",
        "summary": "Опис",
        "tone": "ember",
        "route_number": number,
        "starts_at": START + timedelta(days=number),
        "ends_at": START + timedelta(days=number, hours=8),
        "venue_id": venue.id,
        "status": "published",
    }
    event = Event(**{**fields, **overrides})
    session.add(event)
    await session.flush()
    return event


async def make_venue(session: AsyncSession) -> Venue:
    venue = Venue(name="Майданчик", address="Львів, вул. Тестова 1", shelter="Підвал поруч")
    session.add(venue)
    await session.flush()
    return venue


async def test_event_has_the_shape_the_website_expects(
    client: AsyncClient, session: AsyncSession
) -> None:
    venue = await make_venue(session)
    await add_event(
        session,
        venue,
        1,
        genres=["techno"],
        ticket_url="https://tickets.example.test/x",
        lineup=[LineupSlot(time=time(0, 30), artist="A", style="techno")],
        tickets=[TicketTier(position=1, name="Ранні", price_uah=250, status="soldOut", note="Все")],
    )

    response = await client.get("/events/night-1")

    assert response.status_code == 200
    assert response.json() == {
        "slug": "night-1",
        "tone": "ember",
        "routeNumber": 1,
        "title": "Ніч 1",
        "summary": "Опис",
        "genres": ["techno"],
        "startsAt": "2027-01-24T18:00:00Z",
        "endsAt": "2027-01-25T02:00:00Z",
        "venue": {"name": "Майданчик", "address": "Львів, вул. Тестова 1"},
        "minAge": 18,
        "dressCode": "",
        "shelter": "Підвал поруч",
        "lineup": [{"time": "00:30", "artist": "A", "style": "techno"}],
        "tickets": [{"name": "Ранні", "priceUah": 250, "status": "soldOut", "note": "Все"}],
        "ticketUrl": "https://tickets.example.test/x",
    }


async def test_list_is_sorted_by_start_and_hides_unpublished(
    client: AsyncClient, session: AsyncSession
) -> None:
    venue = await make_venue(session)
    await add_event(session, venue, 2)
    await add_event(session, venue, 1)
    await add_event(session, venue, 3, status="draft")
    await add_event(session, venue, 4, status="cancelled")

    response = await client.get("/events")

    assert response.status_code == 200
    assert [event["slug"] for event in response.json()] == ["night-1", "night-2"]


@pytest.mark.parametrize("status", ["draft", "cancelled"])
async def test_unpublished_event_is_not_found(
    client: AsyncClient, session: AsyncSession, status: str
) -> None:
    venue = await make_venue(session)
    await add_event(session, venue, 1, status=status)

    assert (await client.get("/events/night-1")).status_code == 404


async def test_unknown_slug_is_not_found(client: AsyncClient) -> None:
    assert (await client.get("/events/nope")).status_code == 404
    assert (await client.get("/events/" + "a" * 81)).status_code == 422


async def test_empty_list(client: AsyncClient) -> None:
    response = await client.get("/events")
    assert response.json() == []
