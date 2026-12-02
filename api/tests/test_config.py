import pytest

from app.config import is_local_database

SOCKET = "/var/run/postgresql"


@pytest.mark.parametrize(
    "url",
    [
        "postgresql+asyncpg://u:changeme@localhost:5432/db",
        "postgresql+asyncpg://u:changeme@127.0.0.1/db",
        f"postgresql+asyncpg://u@/db?host={SOCKET}",
    ],
)
def test_local_databases_are_accepted(url: str) -> None:
    assert is_local_database(url)


@pytest.mark.parametrize(
    "url",
    [
        "postgresql+asyncpg://u:changeme@db.example.com/db",
        "postgresql+asyncpg://u:changeme@localhost/db?host=db.example.com",
        "postgresql+asyncpg:///db?host=db.example.com",
        "postgresql+asyncpg:///db?hostaddr=10.0.0.5",
        f"postgresql+asyncpg://u@/db?host={SOCKET}&hostaddr=10.0.0.5",
    ],
)
def test_remote_databases_are_rejected(url: str) -> None:
    assert not is_local_database(url)


def test_unverified_sign_up_cannot_run_together_with_payments() -> None:
    from tests.conftest import test_settings

    with pytest.raises(ValueError, match="REQUIRE_EMAIL_VERIFICATION"):
        test_settings(require_email_verification=False)  # the helper enables fake payments
    quiet = test_settings(
        require_email_verification=False, wayforpay_merchant_account=None
    )
    assert quiet.payments_enabled is False
