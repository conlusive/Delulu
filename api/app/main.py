import os
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.config import get_settings
from app.db import make_engine, make_session_factory
from app.internal_key import InternalKeyMiddleware
from app.routers import (
    account,
    admin,
    admin_auth,
    admin_batches,
    admin_entry,
    admin_orders,
    admin_report,
    admin_tickets,
    events,
    orders,
    payments,
    tickets,
)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    engine = make_engine(get_settings().database_url)
    app.state.session_factory = make_session_factory(engine)
    try:
        yield
    finally:
        await engine.dispose()


# A public deployment hides the interactive docs and the schema of the admin endpoints.
_HIDE_DOCS = os.environ.get("DISABLE_API_DOCS") == "1"

app = FastAPI(
    title="Delulu API",
    lifespan=lifespan,
    docs_url=None if _HIDE_DOCS else "/docs",
    redoc_url=None if _HIDE_DOCS else "/redoc",
    openapi_url=None if _HIDE_DOCS else "/openapi.json",
)
# Read like the flag above, at import, so the guard is in place before the first request.
# config.Settings requires the same variable once online payments are on.
_INTERNAL_KEY = os.environ.get("INTERNAL_API_KEY", "")
if _INTERNAL_KEY:
    app.add_middleware(InternalKeyMiddleware, key=_INTERNAL_KEY)

app.include_router(events.router)
app.include_router(account.router)
app.include_router(admin_auth.router)
app.include_router(admin.router)
app.include_router(admin_tickets.router)
app.include_router(admin_entry.router)
app.include_router(admin_batches.router)
app.include_router(admin_orders.router)
app.include_router(admin_report.router)
app.include_router(orders.router)
app.include_router(payments.router)
app.include_router(tickets.router)


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}
