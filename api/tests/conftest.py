import asyncio
import os
from collections.abc import AsyncIterator
from pathlib import Path

import pytest
import pytest_asyncio
from alembic import command
from alembic.config import Config
from dotenv import dotenv_values
from httpx import ASGITransport, AsyncClient
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.config import Settings, get_settings, is_local_database
from app.db import make_engine
from app.deps import get_session
from app.main import app

ROOT = Path(__file__).resolve().parent.parent


def _test_database_url() -> str:
    url = os.environ.get("TEST_DATABASE_URL") or dotenv_values(ROOT / ".env").get(
        "TEST_DATABASE_URL"
    )
    if not url:
        raise pytest.UsageError("TEST_DATABASE_URL is not set (see .env.example).")
    name = make_url(url).database or ""
    # The fixtures drop and recreate every table: only a local database named for tests is allowed.
    if not (name.startswith("test_") or name.endswith("_test")):
        raise pytest.UsageError(
            f"Refusing database '{name}': its name must start with 'test_' or end with '_test'."
        )
    if not is_local_database(url):
        raise pytest.UsageError("Refusing to run tests on a non-local database.")
    return url


def _alembic_config(url: str) -> Config:
    config = Config(str(ROOT / "alembic.ini"))
    config.set_main_option("script_location", str(ROOT / "migrations"))
    # '%' must be doubled for the ini parser.
    config.set_main_option("sqlalchemy.url", url.replace("%", "%%"))
    return config


@pytest_asyncio.fixture(scope="session")
async def engine() -> AsyncIterator[AsyncEngine]:
    url = _test_database_url()
    config = _alembic_config(url)
    # env.py runs its own event loop, so migrate in a worker thread.
    await asyncio.to_thread(command.downgrade, config, "base")
    await asyncio.to_thread(command.upgrade, config, "head")
    engine = make_engine(url)
    yield engine
    await engine.dispose()


@pytest_asyncio.fixture
async def session(engine: AsyncEngine) -> AsyncIterator[AsyncSession]:
    """A session whose work is rolled back after each test."""
    async with engine.connect() as connection:
        transaction = await connection.begin()
        async with AsyncSession(
            bind=connection, expire_on_commit=False, join_transaction_mode="create_savepoint"
        ) as session:
            yield session
        await transaction.rollback()


def test_settings(**changes: str | None) -> Settings:
    """Fake merchant data: nothing here is a real key and nothing reads the developer's .env."""
    values: dict[str, str | None] = {
        "database_url": _test_database_url(),
        "wayforpay_merchant_account": "test_merchant",
        "wayforpay_secret_key": "fake-secret-for-tests",
        "wayforpay_merchant_domain": "shop.example.test",
        "public_site_url": "https://site.example.test",
        "public_api_url": "https://api.example.test",
        "internal_api_key": "example-internal-key-for-tests",
    }
    values.update(changes)
    return Settings(_env_file=None, **values)  # type: ignore[arg-type]


@pytest_asyncio.fixture
async def client(session: AsyncSession) -> AsyncIterator[AsyncClient]:
    """The app wired to the per-test session, so every request is rolled back with the test."""
    app.dependency_overrides[get_session] = lambda: session
    app.dependency_overrides[get_settings] = lambda: test_settings()
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        yield client
    app.dependency_overrides.clear()
