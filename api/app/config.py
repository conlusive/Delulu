from functools import lru_cache

from pydantic import SecretStr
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
    # WayForPay merchant data. Online sales stay off until all five values are set.
    wayforpay_merchant_account: str | None = None
    wayforpay_secret_key: SecretStr | None = None
    # The domain registered for the merchant account, e.g. "example.com" (no scheme).
    wayforpay_merchant_domain: str | None = None
    # Where the buyer returns to, and where the provider posts its payment callbacks.
    public_site_url: str | None = None
    public_api_url: str | None = None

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
