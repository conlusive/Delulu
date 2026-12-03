"""Sending the sign-in code by email. Routes depend on the `Mailer` protocol, never on a vendor."""

import logging
from typing import Protocol

import httpx

logger = logging.getLogger(__name__)

RESEND_URL = "https://api.resend.com/emails"
SEND_TIMEOUT_SECONDS = 8


class MailError(Exception):
    """The code could not be delivered. The message is for logs, never for the guest."""


class Mailer(Protocol):
    async def send_login_code(self, to: str, code: str, idempotency_key: str) -> None: ...

    async def send_tickets(
        self,
        to: str,
        event_title: str,
        ticket_urls: list[str],
        account_url: str,
        idempotency_key: str,
    ) -> None: ...


class ResendMailer:
    def __init__(
        self, api_key: str, sender: str, transport: httpx.AsyncBaseTransport | None = None
    ) -> None:
        self._api_key = api_key
        self._sender = sender
        self._transport = transport  # tests only

    async def send_login_code(self, to: str, code: str, idempotency_key: str) -> None:
        await self._send(
            {
                "from": self._sender,
                "to": [to],
                "subject": f"Код входу: {code}",
                "text": (
                    f"Ваш код входу: {code}\n\n"
                    "Він діє 10 хвилин. Якщо ви його не запитували, просто проігноруйте цей лист."
                ),
            },
            idempotency_key,
        )

    async def send_tickets(
        self,
        to: str,
        event_title: str,
        ticket_urls: list[str],
        account_url: str,
        idempotency_key: str,
    ) -> None:
        links = "\n".join(f"{number}. {url}" for number, url in enumerate(ticket_urls, start=1))
        await self._send(
            {
                "from": self._sender,
                "to": [to],
                "subject": f"Квитки: {event_title}",
                "text": (
                    f"Подія: {event_title}. Квитків: {len(ticket_urls)}.\n\n"
                    "Відкрийте посилання й покажіть QR-код на вході "
                    "(можна зберегти сторінку або зробити знімок екрана):\n"
                    f"{links}\n\n"
                    f"Усі ваші квитки також в акаунті: {account_url}"
                ),
            },
            idempotency_key,
        )

    async def _send(self, payload: dict[str, object], idempotency_key: str) -> None:
        try:
            async with httpx.AsyncClient(
                timeout=SEND_TIMEOUT_SECONDS, transport=self._transport
            ) as client:
                response = await client.post(
                    RESEND_URL,
                    json=payload,
                    # A retry of the same message can never produce a second email.
                    headers={
                        "Authorization": f"Bearer {self._api_key}",
                        "Idempotency-Key": idempotency_key,
                    },
                )
        except httpx.HTTPError as error:
            raise MailError("Resend is unreachable") from error
        if response.status_code >= 400:
            # The body names the cause (unverified domain, quota); it never contains a code.
            raise MailError(f"Resend answered {response.status_code}: {response.text[:300]}")


class ConsoleMailer:
    """Local development only: prints the code instead of sending it."""

    async def send_login_code(self, to: str, code: str, idempotency_key: str) -> None:
        logger.warning("Sign-in code for %s: %s (not emailed, local mode)", to, code)

    async def send_tickets(
        self,
        to: str,
        event_title: str,
        ticket_urls: list[str],
        account_url: str,
        idempotency_key: str,
    ) -> None:
        logger.warning(
            "Tickets for %s (%s x%d) not emailed, local mode: %s",
            to,
            event_title,
            len(ticket_urls),
            ", ".join(ticket_urls),
        )
