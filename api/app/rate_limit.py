"""Per-client limits on public actions, kept in the database so every serverless instance agrees.

The website server forwards the visitor's address in X-Client-IP; it is trusted because the API
only accepts requests that carry the shared internal key (see app.internal_key).
"""

import hashlib
import ipaddress
import secrets
from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import Depends, Header, HTTPException, status
from fastapi.params import Depends as DependsParam
from sqlalchemy import delete, func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.deps import get_session
from app.models import RateHit

UNKNOWN_CLIENT = "unknown"
# Rows older than this are of no use to any limit, so they are swept now and then.
KEEP = timedelta(days=1)


def client_key(raw: str | None) -> str:
    """A bucket per visitor: an IPv4 address, or the /64 network of an IPv6 one (a single
    household owns a whole /64, so per-address buckets would be free to dodge)."""
    if raw is None:
        return UNKNOWN_CLIENT
    try:
        address = ipaddress.ip_address(raw.strip())
    except ValueError:
        return UNKNOWN_CLIENT
    if isinstance(address, ipaddress.IPv6Address):
        return str(ipaddress.ip_network(f"{address}/64", strict=False))
    return str(address)


async def client_ip(x_client_ip: Annotated[str | None, Header()] = None) -> str:
    return client_key(x_client_ip)


ClientIp = Annotated[str, Depends(client_ip)]


async def hit(
    session: AsyncSession, kind: str, key: str, limit: int, window: timedelta
) -> bool:
    """Counts one request. Returns False, without counting it, when the client has already made
    `limit` requests of this kind within the window. Commits."""
    now = datetime.now(UTC)
    # Serialize per bucket until commit, or parallel requests all read the count before any
    # of them records one and overshoot the limit.
    digest = hashlib.sha256(f"{kind}:{key}".encode()).digest()
    lock_key = int.from_bytes(digest[:8], "big", signed=True)
    await session.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": lock_key})
    since = now - window
    await session.execute(
        delete(RateHit).where(
            RateHit.kind == kind, RateHit.key == key, RateHit.created_at < since
        )
    )
    used = await session.scalar(
        select(func.count())
        .select_from(RateHit)
        .where(RateHit.kind == kind, RateHit.key == key, RateHit.created_at >= since)
    )
    allowed = (used or 0) < limit
    if allowed:
        session.add(RateHit(kind=kind, key=key, created_at=now))
    if secrets.randbelow(100) == 0:
        await session.execute(delete(RateHit).where(RateHit.created_at < now - KEEP))
    await session.commit()
    return allowed


def limit_by_client(kind: str, limit: int, window: timedelta) -> DependsParam:
    """A route dependency: 429 once a client passes `limit` requests of this kind per window."""

    async def check(ip: ClientIp, session: Annotated[AsyncSession, Depends(get_session)]) -> None:
        if not await hit(session, kind, ip, limit, window):
            raise HTTPException(
                status.HTTP_429_TOO_MANY_REQUESTS,
                "Too many requests, try again later",
                headers={"Retry-After": str(int(window.total_seconds()))},
            )

    return Depends(check)
