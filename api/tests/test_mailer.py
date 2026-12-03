import json

import httpx
import pytest
from fastapi import HTTPException

from app import deps
from app.config import Settings
from app.mailer import ConsoleMailer, MailError, ResendMailer

LOCAL = "postgresql+asyncpg://example:changeme@localhost:5432/db"
REMOTE = "postgresql+asyncpg://example:changeme@db.example.com:5432/db"


async def test_resend_request_has_the_expected_shape() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json={"id": "abc"})

    mailer = ResendMailer("re_secret", "Name <login@example.com>", httpx.MockTransport(handler))
    await mailer.send_login_code("guest@example.test", "123456", "login-code-7")

    request = seen[0]
    assert str(request.url) == "https://api.resend.com/emails"
    assert request.headers["Authorization"] == "Bearer re_secret"
    assert request.headers["Idempotency-Key"] == "login-code-7"
    body = json.loads(request.content)
    assert body["from"] == "Name <login@example.com>"
    assert body["to"] == ["guest@example.test"]
    assert "123456" in body["subject"] and "123456" in body["text"]


async def test_tickets_email_names_the_event_and_is_idempotent() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json={"id": "abc"})

    mailer = ResendMailer("re_secret", "Name <login@example.com>", httpx.MockTransport(handler))
    await mailer.send_tickets(
        "guest@example.test",
        "Ніч 1",
        ["https://site.example.test/t/aaa", "https://site.example.test/t/bbb"],
        "https://site.example.test/account",
        "tickets-ref1",
    )

    request = seen[0]
    assert request.headers["Idempotency-Key"] == "tickets-ref1"
    body = json.loads(request.content)
    assert body["to"] == ["guest@example.test"]
    assert "Ніч 1" in body["subject"]
    assert "https://site.example.test/account" in body["text"]
    assert "https://site.example.test/t/aaa" in body["text"]
    assert "https://site.example.test/t/bbb" in body["text"]
    assert "Квитків: 2" in body["text"]


async def test_resend_errors_become_mail_errors() -> None:
    refuse = httpx.MockTransport(lambda request: httpx.Response(403, text="domain not verified"))
    with pytest.raises(MailError, match="403"):
        await ResendMailer("k", "a@b.c", refuse).send_login_code("g@e.test", "123456", "k1")

    def unreachable(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("down")

    with pytest.raises(MailError):
        await ResendMailer("k", "a@b.c", httpx.MockTransport(unreachable)).send_login_code(
            "g@e.test", "123456", "k2"
        )


def _use(monkeypatch: pytest.MonkeyPatch, **values: str | None) -> None:
    settings = Settings(_env_file=None, **values)  # type: ignore[arg-type]
    monkeypatch.setattr(deps, "get_settings", lambda: settings)


def test_a_key_selects_resend(monkeypatch: pytest.MonkeyPatch) -> None:
    _use(monkeypatch, database_url=REMOTE, resend_api_key="k", mail_from="a@b.c")
    assert isinstance(deps.get_mailer(), ResendMailer)


def test_no_key_prints_codes_only_on_a_local_database(monkeypatch: pytest.MonkeyPatch) -> None:
    _use(monkeypatch, database_url=LOCAL)
    assert isinstance(deps.get_mailer(), ConsoleMailer)
    _use(monkeypatch, database_url=REMOTE)
    with pytest.raises(HTTPException) as error:
        deps.get_mailer()
    assert error.value.status_code == 503


def test_a_key_without_a_sender_is_refused(monkeypatch: pytest.MonkeyPatch) -> None:
    _use(monkeypatch, database_url=LOCAL, resend_api_key="k")
    with pytest.raises(HTTPException) as error:
        deps.get_mailer()
    assert error.value.status_code == 503
