import json
import logging
from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import Settings, get_settings
from app.deps import get_mailer, get_session
from app.mailer import Mailer
from app.models import Ticket
from app.orders import apply_callback, get_order
from app.payments import accept_response, callback_signature_valid
from app.tickets import ticket_url

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/payments", tags=["payments"])

Session = Annotated[AsyncSession, Depends(get_session)]
Config = Annotated[Settings, Depends(get_settings)]


def optional_mailer() -> Mailer | None:
    """The callback must succeed without mail: the tickets exist and show in the account anyway."""
    try:
        return get_mailer()
    except HTTPException:
        logger.exception("Mail is unavailable, tickets will not be emailed")
        return None


OptionalMailer = Annotated[Mailer | None, Depends(optional_mailer)]
MAX_BODY_BYTES = 16_384


async def _read_limited_body(request: Request) -> bytes:
    """Stops reading at the limit, so an oversized body never has to fit in memory."""
    declared = request.headers.get("content-length")
    if declared is not None and declared.isdigit() and int(declared) > MAX_BODY_BYTES:
        raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, "Body too large")
    body = bytearray()
    async for chunk in request.stream():
        body.extend(chunk)
        if len(body) > MAX_BODY_BYTES:
            raise HTTPException(status.HTTP_413_CONTENT_TOO_LARGE, "Body too large")
    return bytes(body)


@router.post("/wayforpay/callback")
async def post_wayforpay_callback(
    request: Request, session: Session, settings: Config, mailer: OptionalMailer
) -> dict[str, object]:
    """The provider reports the result of a payment. Only a correctly signed body is trusted;
    repeats (the provider retries for days) change nothing."""
    if not settings.payments_enabled or settings.wayforpay_secret_key is None:
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Online payment is not set up")
    secret = settings.wayforpay_secret_key.get_secret_value()

    raw = await _read_limited_body(request)
    try:
        # Numbers stay as the text the provider signed ("100.00" must not become 100.0).
        payload = json.loads(raw, parse_float=str, parse_int=str)
    except (ValueError, RecursionError):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid JSON") from None
    if not isinstance(payload, dict) or not callback_signature_valid(secret, payload):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Invalid signature")
    if payload.get("merchantAccount") != settings.wayforpay_merchant_account:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Unknown merchant")

    reference = str(payload.get("orderReference", ""))
    order = await get_order(session, reference, lock=True)
    if order is None:
        # Signed by our key but not ours to fulfil; accepting stops days of retries.
        logger.warning("Callback for an unknown order %s", reference[:40])
        return accept_response(secret, reference, datetime.now(UTC))

    issued = await apply_callback(
        session,
        order,
        status=str(payload.get("transactionStatus", "")),
        amount=str(payload.get("amount", "")),
        currency=str(payload.get("currency", "")),
    )
    event_title = order.event.title if issued else ""
    email, order_reference = order.email, order.reference
    codes = (
        list(
            await session.scalars(
                select(Ticket.code).where(Ticket.order_id == order.id).order_by(Ticket.id)
            )
        )
        if issued
        else []
    )
    await session.commit()

    if issued and mailer is not None:
        site = (settings.public_site_url or "").rstrip("/")
        await _send_tickets(
            mailer,
            email,
            event_title,
            [ticket_url(site, code) for code in codes],
            order_reference,
            f"{site}/account",
        )
    return accept_response(secret, reference, datetime.now(UTC))


async def _send_tickets(
    mailer: Mailer,
    email: str,
    event_title: str,
    ticket_urls: list[str],
    reference: str,
    account_url: str,
) -> None:
    """The tickets are in the account either way, so a mail failure is only logged."""
    try:
        await mailer.send_tickets(
            email, event_title, ticket_urls, account_url, f"tickets-{reference}"
        )
    except Exception:
        # The payment is already committed: nothing about the mail may fail the callback.
        logger.exception("Could not email the tickets of order %s", reference)
