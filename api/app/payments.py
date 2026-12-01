"""WayForPay protocol: request and callback signatures and the payment form.

Pure functions, no database. Every signature is HMAC-MD5 over the values joined with ";".
"""

import hashlib
import hmac
from collections.abc import Mapping, Sequence
from datetime import datetime

from app.config import Settings
from app.models import Event, Order

PAY_URL = "https://secure.wayforpay.com/pay"
CURRENCY = "UAH"
# Statuses in which the provider reports that money is held for the order.
APPROVED = "Approved"
REFUNDED = ("Refunded", "Voided")
FAILED = ("Declined", "Expired")


def sign(secret: str, parts: Sequence[str]) -> str:
    return hmac.new(secret.encode(), ";".join(parts).encode(), hashlib.md5).hexdigest()


def purchase_fields(
    settings: Settings, order: Order, event: Event, *, remaining_seconds: int
) -> list[tuple[str, str]]:
    """Fields of the form the buyer's browser posts to `PAY_URL`. Repeated names are expected."""
    if settings.wayforpay_secret_key is None:
        raise RuntimeError("Payments are not configured")  # callers check `payments_enabled`
    account = settings.wayforpay_merchant_account or ""
    domain = settings.wayforpay_merchant_domain or ""
    reference = order.reference
    order_date = str(int(order.created_at.timestamp()))
    amount = str(order.amount_uah)
    name = f"{event.title}: {order.tier_name}"
    count = str(order.quantity)
    price = str(order.price_uah)
    signature = sign(
        settings.wayforpay_secret_key.get_secret_value(),
        [account, domain, reference, order_date, amount, CURRENCY, name, count, price],
    )
    site = (settings.public_site_url or "").rstrip("/")
    api = (settings.public_api_url or "").rstrip("/")
    return [
        ("merchantAccount", account),
        ("merchantDomainName", domain),
        ("merchantTransactionSecureType", "AUTO"),
        ("merchantSignature", signature),
        ("orderReference", reference),
        ("orderDate", order_date),
        ("amount", amount),
        ("currency", CURRENCY),
        ("productName[]", name),
        ("productPrice[]", price),
        ("productCount[]", count),
        ("orderTimeout", str(max(remaining_seconds, 1))),
        ("returnUrl", f"{site}/checkout/{reference}/return"),
        ("serviceUrl", f"{api}/payments/wayforpay/callback"),
        ("language", "UA"),
    ]


def _text(value: object) -> str:
    return "" if value is None else str(value)


def callback_signature_valid(secret: str, payload: Mapping[str, object]) -> bool:
    """`payload` must keep numbers as the text the provider sent (see `routers.payments`)."""
    parts = [
        _text(payload.get(key))
        for key in (
            "merchantAccount",
            "orderReference",
            "amount",
            "currency",
            "authCode",
            "cardPan",
            "transactionStatus",
            "reasonCode",
        )
    ]
    given = _text(payload.get("merchantSignature"))
    return hmac.compare_digest(sign(secret, parts).encode(), given.encode())


def accept_response(secret: str, reference: str, now: datetime) -> dict[str, object]:
    """The answer that stops the provider from repeating a callback."""
    moment = int(now.timestamp())
    return {
        "orderReference": reference,
        "status": "accept",
        "time": moment,
        "signature": sign(secret, [reference, "accept", str(moment)]),
    }
