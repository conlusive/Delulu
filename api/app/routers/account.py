import logging
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app.account import (
    FAILURE_WINDOW,
    InvalidCode,
    InvalidCredentials,
    TooManyAttempts,
    TooManyRequests,
    current_user,
    request_code,
    set_password,
    sign_in_with_password,
    sign_out,
    verify_code,
)
from app.account_schemas import (
    AccountOut,
    AccountSessionOut,
    CodeRequestIn,
    PasswordLoginIn,
    SetPasswordIn,
    VerifyIn,
)
from app.auth import bearer_token
from app.deps import get_mailer, get_session
from app.mailer import Mailer, MailError
from app.models import Event, Ticket, User
from app.ticket_schemas import MyTicketEventOut, MyTicketOut

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/account", tags=["account"])

Session = Annotated[AsyncSession, Depends(get_session)]


@router.post("/request-code", status_code=status.HTTP_204_NO_CONTENT)
async def post_request_code(
    body: CodeRequestIn, session: Session, mailer: Annotated[Mailer, Depends(get_mailer)]
) -> Response:
    try:
        await request_code(session, mailer, body.email)
    except TooManyRequests as error:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "Too many codes requested, try again later",
            headers={"Retry-After": str(int(error.retry_after.total_seconds()))},
        ) from None
    except MailError:
        logger.exception("Could not send a sign-in code")
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Mail is unavailable") from None
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/verify", response_model=AccountSessionOut)
async def post_verify(body: VerifyIn, session: Session) -> AccountSessionOut:
    try:
        token, expires_at = await verify_code(session, body.email, body.code)
    except InvalidCode:
        # One message for a wrong, expired, used or burned code.
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Wrong or expired code") from None
    return AccountSessionOut(token=token, expires_at=expires_at)


@router.post("/set-password", response_model=AccountSessionOut)
async def post_set_password(body: SetPasswordIn, session: Session) -> AccountSessionOut:
    """Registration and password reset: an email code proves the address, then sets the password."""
    try:
        token, expires_at = await set_password(session, body.email, body.code, body.password)
    except InvalidCode:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Wrong or expired code") from None
    return AccountSessionOut(token=token, expires_at=expires_at)


@router.post("/login", response_model=AccountSessionOut)
async def post_login(body: PasswordLoginIn, session: Session) -> AccountSessionOut:
    try:
        token, expires_at = await sign_in_with_password(session, body.email, body.password)
    except InvalidCredentials:
        # One message for an unknown email, an account without a password and a wrong password.
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Wrong email or password") from None
    except TooManyAttempts:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "Too many attempts, try again later",
            headers={"Retry-After": str(int(FAILURE_WINDOW.total_seconds()))},
        ) from None
    return AccountSessionOut(token=token, expires_at=expires_at)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(
    token: Annotated[str, Depends(bearer_token)],
    _: Annotated[User, Depends(current_user)],
    session: Session,
) -> Response:
    await sign_out(session, token)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/me", response_model=AccountOut)
async def me(user: Annotated[User, Depends(current_user)]) -> AccountOut:
    return AccountOut(email=user.email)


@router.get("/tickets", response_model=list[MyTicketOut])
async def my_tickets(
    user: Annotated[User, Depends(current_user)], session: Session
) -> list[MyTicketOut]:
    """Tickets issued to the signed-in address, soonest event first."""
    rows = await session.scalars(
        select(Ticket)
        .join(Event, Ticket.event_id == Event.id)
        .where(Ticket.email == user.email)
        .options(joinedload(Ticket.event).joinedload(Event.venue))
        .order_by(Event.starts_at, Ticket.id)
    )
    now = datetime.now(UTC)
    return [
        MyTicketOut(
            code=t.code,
            status=t.status,  # type: ignore[arg-type]  # DB check constraint limits the values
            tier_name=t.tier_name,
            price_uah=t.price_uah,
            event=MyTicketEventOut(
                slug=t.event.slug,
                title=t.event.title,
                tone=t.event.tone,
                starts_at=t.event.starts_at,
                ends_at=t.event.ends_at,
                venue_name=t.event.venue.name,
                cancelled=t.event.status == "cancelled",
            ),
            ended=t.event.ends_at <= now,
        )
        for t in rows
    ]
