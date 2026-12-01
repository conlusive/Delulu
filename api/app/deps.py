import logging
from collections.abc import AsyncIterator

from fastapi import HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import get_settings, is_local_database
from app.mailer import ConsoleMailer, Mailer, ResendMailer

logger = logging.getLogger(__name__)


async def get_session(request: Request) -> AsyncIterator[AsyncSession]:
    """One session per request; the engine lives on the app (see main.lifespan)."""
    async with request.app.state.session_factory() as session:
        yield session


def get_mailer() -> Mailer:
    settings = get_settings()
    if settings.resend_api_key:
        if settings.mail_from:
            return ResendMailer(settings.resend_api_key, settings.mail_from)
        logger.error("RESEND_API_KEY is set but MAIL_FROM is not")
    # Without a key codes only go to the log, and never on a database that could be real.
    elif is_local_database(settings.database_url):
        return ConsoleMailer()
    else:
        logger.error("RESEND_API_KEY is not set")
    raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Mail is unavailable")
