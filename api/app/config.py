from functools import lru_cache

from pydantic import SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy.engine import make_url


class Settings(BaseSettings):
    """Configuration from environment variables (and a local .env for development)."""

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: str
    # Sign-in codes are sent through Resend. Without a key the codes are printed to the server
    # log, and only when the database is local (see deps.get_mailer).
    resend_api_key: str | None = None
    # A sender on a domain verified in Resend, e.g. "Name <login@example.com>".
    mail_from: str | None = None
    # Registration proves the address with an emailed code. Off, a guest registers with just an
    # email and a password: only for testing, while mail is not set up (it also hides the code
    # endpoints). Turn it on before real sales, since tickets are looked up by email.
    require_email_verification: bool = True
    # WayForPay merchant data. Online sales stay off until all five values are set.
    wayforpay_merchant_account: str | None = None
    wayforpay_secret_key: SecretStr | None = None
    # The domain registered for the merchant account, e.g. "example.com" (no scheme).
    wayforpay_merchant_domain: str | None = None
    # A secret shared with the website server. Once set, the API refuses requests without it
    # (except the payment callback and /health), so only the site can call the API.
    internal_api_key: SecretStr | None = None
    # Where the buyer returns to, and where the provider posts its payment callbacks.
    public_site_url: str | None = None
    public_api_url: str | None = None

    @model_validator(mode="after")
    def no_sales_without_verified_emails(self) -> "Settings":
        """Tickets are found by email: registering without proof of the address while money
        is taken would let anyone read another person's tickets, so that mix never starts."""
        if not self.require_email_verification and self.payments_enabled:
            raise ValueError(
                "REQUIRE_EMAIL_VERIFICATION=false cannot be used while online payments are enabled"
            )
        return self

    @model_validator(mode="after")
    def no_sales_with_an_open_api(self) -> "Settings":
        """Per-client limits trust the address the site forwards, which only the internal key
        makes safe, so selling online without the key never starts."""
        has_key = self.internal_api_key and self.internal_api_key.get_secret_value()
        if self.payments_enabled and not has_key:
            raise ValueError("INTERNAL_API_KEY is required while online payments are enabled")
        return self

    @property
    def payments_enabled(self) -> bool:
        return all(
            (
                self.wayforpay_merchant_account,
                self.wayforpay_secret_key and self.wayforpay_secret_key.get_secret_value(),
                self.wayforpay_merchant_domain,
                self.public_site_url,
                self.public_api_url,
            )
        )


@lru_cache
def get_settings() -> Settings:
    return Settings()  # type: ignore[call-arg]  # required fields come from the environment


_LOCAL_HOSTS = {"localhost", "127.0.0.1", "::1"}


def is_local_database(url: str) -> bool:
    """True only for localhost TCP or a unix socket directory; the single guard for scripts."""
    parsed = make_url(url)
    # asyncpg also takes host/hostaddr from the query string, which would hide a remote server.
    extra = {key: parsed.query.get(key) for key in ("host", "hostaddr") if key in parsed.query}
    if parsed.host is not None:
        return parsed.host in _LOCAL_HOSTS and not extra
    return not extra or (set(extra) == {"host"} and str(extra["host"]).startswith("/"))
