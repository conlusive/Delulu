"""Demo events for local development: python -m app.seed

Never overwrites an event that already exists (the admin may have edited it).
"""

import asyncio
from datetime import datetime, time
from typing import Any

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings, is_local_database
from app.db import make_engine, make_session_factory
from app.models import Event, LineupSlot, TicketTier, Venue

DEMO_VENUE = {
    "name": "Локація-приклад",
    "address": "Львів, адресу буде додано",
    "shelter": "Приклад: найближче укриття та відстань до нього.",
}

DEMO_EVENTS: list[dict[str, Any]] = [
    {
        "slug": "route-4-winter-heat",
        "tone": "ember",
        "route_number": 4,
        "title": "Зимова спека",
        "summary": "Хаус і диско посеред січня. Приходьте легко вдягненими під куртку.",
        "genres": ["house", "disco"],
        "starts_at": "2027-01-23T20:00:00+02:00",
        "ends_at": "2027-01-24T04:00:00+02:00",
        "dress_code": "Яскраве. Чим тепліші кольори, тим краще.",
        "lineup": [("20:00", "DJ Приклад 1", "disco"), ("23:00", "DJ Приклад 2", "house")],
        "tickets": [("Перша хвиля", 350, "soon", None)],
    },
    {
        "slug": "route-2-night-depot",
        "tone": "cobalt",
        "route_number": 2,
        "title": "Нічне депо",
        "summary": "Техно в індустріальному просторі. Один танцпол, світло і звук без зайвого.",
        "genres": ["techno"],
        "starts_at": "2026-12-12T19:00:00+02:00",
        "ends_at": "2026-12-13T03:00:00+02:00",
        "dress_code": "Зручне взуття та темний одяг. Фейс-контроль на вході.",
        "lineup": [
            ("19:00", "DJ Приклад 3", "warm-up"),
            ("21:30", "DJ Приклад 4", "techno"),
            ("00:30", "DJ Приклад 5", "hard techno"),
        ],
        "tickets": [
            ("Рання пташка", 250, "soldOut", None),
            ("Стандарт", 350, "low", None),
            ("На вході", 450, "soon", "Якщо залишаться місця"),
        ],
    },
    {
        "slug": "route-3-new-year",
        "tone": "pink",
        "route_number": 3,
        "title": "Остання зупинка року",
        "summary": "Новорічна ніч з трьома сетами та сніданком для тих, хто дотанцює.",
        "genres": ["house", "techno"],
        "starts_at": "2026-12-31T21:00:00+02:00",
        "ends_at": "2027-01-01T06:00:00+02:00",
        "dress_code": "Святкове на ваш смак.",
        "lineup": [
            ("21:00", "DJ Приклад 2", "house"),
            ("00:15", "DJ Приклад 4", "techno"),
            ("03:00", "DJ Приклад 1", "disco"),
        ],
        "tickets": [
            ("Стандарт", 600, "available", None),
            ("Столик на 4", 4000, "available", None),
        ],
    },
    {
        "slug": "route-1-opening",
        "tone": "lime",
        "route_number": 1,
        "title": "Відкриття маршруту",
        "summary": "Перша вечірка сезону.",
        "genres": ["house"],
        "starts_at": "2026-10-31T19:00:00+02:00",
        "ends_at": "2026-11-01T02:00:00+02:00",
        "dress_code": "Вільний.",
        "lineup": [("19:00", "DJ Приклад 1", "house")],
        "tickets": [("Стандарт", 300, "soldOut", None)],
    },
]


async def seed(session: AsyncSession) -> int:
    """Adds the demo events that are missing. Returns how many were added."""
    venue = await session.scalar(select(Venue).where(Venue.name == DEMO_VENUE["name"]))
    if venue is None:
        venue = Venue(**DEMO_VENUE)
        session.add(venue)
        await session.flush()

    added = 0
    for data in DEMO_EVENTS:
        if await session.scalar(select(Event.id).where(Event.slug == data["slug"])):
            continue
        session.add(
            Event(
                slug=data["slug"],
                tone=data["tone"],
                route_number=data["route_number"],
                title=data["title"],
                summary=data["summary"],
                genres=data["genres"],
                starts_at=datetime.fromisoformat(data["starts_at"]),
                ends_at=datetime.fromisoformat(data["ends_at"]),
                venue_id=venue.id,
                dress_code=data["dress_code"],
                status="published",
                lineup=[
                    LineupSlot(time=time.fromisoformat(at), artist=artist, style=style)
                    for at, artist, style in data["lineup"]
                ],
                tickets=[
                    TicketTier(position=i, name=name, price_uah=price, status=status, note=note)
                    for i, (name, price, status, note) in enumerate(data["tickets"], start=1)
                ],
            )
        )
        added += 1
    await session.flush()
    return added


async def _main() -> None:
    url = get_settings().database_url
    if not is_local_database(url):
        raise SystemExit("Refusing to seed a non-local database.")
    engine = make_engine(url)
    async with make_session_factory(engine)() as session, session.begin():
        added = await seed(session)
    await engine.dispose()
    print(f"Added {added} demo event(s).")


if __name__ == "__main__":
    asyncio.run(_main())
