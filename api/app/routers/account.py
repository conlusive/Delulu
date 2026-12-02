import logging
from datetime import UTC, datetime, timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import joinedload

from app.account import (
    FAILURE_WINDOW,
    EmailTaken,
    InvalidCode,
    InvalidCredentials,
    TooManyAttempts,
    TooManyRegistrations,
    TooManyRequests,
    change_password,
    current_user,
    register_with_password,
    request_code,
    set_password,
    sign_in_with_password,
    sign_out,
    verify_code,
)
from app.account_schemas import (
    AccountConfigOut,
    AccountOut,
    AccountSessionOut,
    ChangePasswordIn,
    CodeRequestIn,
    PasswordLoginIn,
    RegisterIn,
    SetPasswordIn,
    VerifyIn,
)
from app.auth import bearer_token
from app.config import Settings, get_settings
from app.deps import get_mailer, get_session
from app.mailer import Mailer, MailError
from app.models import Event, Order, Ticket, User
from app.orders import RefundRefused, refund_state, request_refund
from app.rate_limit import limit_by_client
from app.ticket_schemas import MyTicketEventOut, MyTicketOut

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/account", tags=["account"])

# Per visitor (see app.rate_limit); the per-address and total limits in app.account stay as well.
REGISTER_LIMIT = limit_by_client("register", 10, timedelta(hours=1))
REQUEST_CODE_LIMIT = limit_by_client("request-code", 10, timedelta(hours=1))
CODE_CHECK_LIMIT = limit_by_client("code-check", 30, timedelta(minutes=15))
LOGIN_LIMIT = limit_by_client("guest-login", 30, timedelta(minutes=15))

Session = Annotated[AsyncSession, Depends(get_session)]


def _code_flow_enabled(settings: Annotated[Settings, Depends(get_settings)]) -> None:
    """The email-code endpoints exist only while codes can be sent (see the settings)."""
    if not settings.require_email_verification:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found")


CodeFlow = Depends(_code_flow_enabled)


@router.get("/config", response_model=AccountConfigOut)
async def get_config(settings: Annotated[Settings, Depends(get_settings)]) -> AccountConfigOut:
    return AccountConfigOut(email_verification=settings.require_email_verification)


@router.post(
    "/register",
    response_model=AccountSessionOut,
    status_code=status.HTTP_201_CREATED,
    dependencies=[REGISTER_LIMIT],
)
async def post_register(
    body: RegisterIn, session: Session, settings: Annotated[Settings, Depends(get_settings)]
) -> AccountSessionOut:
    """Registration by email and password alone, available only while verification is off."""
    if settings.require_email_verification:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Not found")
    try:
        token, expires_at = await register_with_password(session, body.email, body.password)
    except EmailTaken:
        raise HTTPException(status.HTTP_409_CONFLICT, "This email is already registered") from None
    except TooManyRegistrations:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "Too many sign-ups, try again later",
            headers={"Retry-After": "3600"},
        ) from None
    return AccountSessionOut(token=token, expires_at=expires_at)


@router.post(
    "/request-code",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[CodeFlow, REQUEST_CODE_LIMIT],
)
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


@router.post("/verify", response_model=AccountSessionOut, dependencies=[CodeFlow, CODE_CHECK_LIMIT])
async def post_verify(body: VerifyIn, session: Session) -> AccountSessionOut:
    try:
        token, expires_at = await verify_code(session, body.email, body.code)
    except InvalidCode:
        # One message for a wrong, expired, used or burned code.
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Wrong or expired code") from None
    return AccountSessionOut(token=token, expires_at=expires_at)


@router.post(
    "/set-password", response_model=AccountSessionOut, dependencies=[CodeFlow, CODE_CHECK_LIMIT]
)
async def post_set_password(body: SetPasswordIn, session: Session) -> AccountSessionOut:
    """Registration and password reset: an email code proves the address, then sets the password."""
    try:
        token, expires_at = await set_password(session, body.email, body.code, body.password)
    except InvalidCode:
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Wrong or expired code") from None
    return AccountSessionOut(token=token, expires_at=expires_at)


@router.post("/login", response_model=AccountSessionOut, dependencies=[LOGIN_LIMIT])
async def post_login(
    body: PasswordLoginIn, session: Session, settings: Annotated[Settings, Depends(get_settings)]
) -> AccountSessionOut:
    try:
        token, expires_at = await sign_in_with_password(
            session,
            body.email,
            body.password,
            require_verified=settings.require_email_verification,
        )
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


@router.post("/change-password", status_code=status.HTTP_204_NO_CONTENT)
async def post_change_password(
    body: ChangePasswordIn,
    token: Annotated[str, Depends(bearer_token)],
    user: Annotated[User, Depends(current_user)],
    session: Session,
    settings: Annotated[Settings, Depends(get_settings)],
) -> Response:
    try:
        await change_password(
            session,
            user,
            token,
            body.current_password,
            body.new_password,
            require_verified=settings.require_email_verification,
        )
    except InvalidCredentials:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "The current password is wrong") from None
    except TooManyAttempts:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "Too many attempts, try again later",
            headers={"Retry-After": str(int(FAILURE_WINDOW.total_seconds()))},
        ) from None
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/me", response_model=AccountOut)
async def me(user: Annotated[User, Depends(current_user)]) -> AccountOut:
    return AccountOut(email=user.email, has_password=user.password_hash is not None)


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
    tickets = list(rows)
    order_ids = {t.order_id for t in tickets if t.order_id is not None}
    used_orders = (
        set(
            await session.scalars(
                select(Ticket.order_id)
                .where(Ticket.order_id.in_(order_ids), Ticket.checked_in_at.is_not(None))
                .distinct()
            )
        )
        if order_ids
        else set()
    )
    orders = (
        {
            order.id: order
            for order in await session.scalars(select(Order).where(Order.id.in_(order_ids)))
        }
        if order_ids
        else {}
    )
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
            refund=refund_state(  # type: ignore[arg-type]  # one of the three literals
                t,
                orders.get(t.order_id) if t.order_id is not None else None,
                t.event,
                now,
                order_used=t.order_id in used_orders,
            ),
        )
        for t in tickets
    ]


@router.post("/tickets/{code}/refund-request", status_code=status.HTTP_204_NO_CONTENT)
async def post_refund_request(
    code: str, user: Annotated[User, Depends(current_user)], session: Session
) -> Response:
    """The guest asks for the money back; the organizer sees it in the admin and returns it."""
    ticket = await session.scalar(
        select(Ticket).where(Ticket.code == code, Ticket.email == user.email)
    )
    # Someone else's ticket looks the same as a missing one.
    if ticket is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, "Ticket not found")
    try:
        await request_refund(session, ticket.id)
    except RefundRefused:
        raise HTTPException(
            status.HTTP_409_CONFLICT, "This ticket can no longer be refunded here"
        ) from None
    await session.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
