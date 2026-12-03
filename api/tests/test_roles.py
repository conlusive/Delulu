import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.create_admin import upsert_admin
from app.models import AdminUser
from app.security import hash_password
from tests.test_admin_api import PASSWORD, auth, login
from tests.test_tickets_api import issue, make_event

SCANNER = "door@example.test"


async def scanner_headers(client: AsyncClient, session: AsyncSession) -> dict[str, str]:
    session.add(AdminUser(email=SCANNER, password_hash=hash_password(PASSWORD), role="scanner"))
    await session.flush()
    response = await login(client, email=SCANNER)
    assert response.status_code == 200
    return {"Authorization": f"Bearer {response.json()['token']}"}


class TestRoleAccount:
    async def test_new_accounts_are_admins_by_default(self, session: AsyncSession):
        await upsert_admin(session, "boss@example.test", "long enough secret")
        user = await session.scalar(select(AdminUser))
        assert user is not None and user.role == "admin"

    async def test_a_scanner_can_be_created_and_keeps_its_role_on_reset(
        self, session: AsyncSession
    ):
        await upsert_admin(session, SCANNER, "long enough secret", role="scanner")
        await upsert_admin(session, SCANNER, "another long secret")
        user = await session.scalar(select(AdminUser))
        assert user is not None and user.role == "scanner"

    async def test_the_database_refuses_an_unknown_role(self, session: AsyncSession):
        session.add(AdminUser(email="x@example.test", password_hash="h", role="owner"))
        with pytest.raises(IntegrityError):
            await session.flush()

    async def test_me_tells_the_role(self, client: AsyncClient, session: AsyncSession):
        admin = await auth(client, session)
        assert (await client.get("/admin/me", headers=admin)).json() == {
            "email": "boss@example.test",
            "role": "admin",
        }
        scanner = await scanner_headers(client, session)
        assert (await client.get("/admin/me", headers=scanner)).json()["role"] == "scanner"


class TestScannerAccess:
    @pytest.mark.parametrize(
        ("method", "path"),
        [
            ("GET", "/admin/events"),
            ("GET", "/admin/venues"),
            ("GET", "/admin/overview"),
            ("GET", "/admin/orders"),
            ("GET", "/admin/events/1/tickets"),
            ("GET", "/admin/events/1/orders"),
            ("POST", "/admin/events/1/tickets"),
            ("POST", "/admin/tickets/1/cancel"),
            ("POST", "/admin/orders/1/refunded"),
        ],
    )
    async def test_a_scanner_cannot_reach_management(
        self, client: AsyncClient, session: AsyncSession, method: str, path: str
    ):
        scanner = await scanner_headers(client, session)
        response = await client.request(method, path, headers=scanner, json={})
        assert response.status_code == 403, path

    async def test_a_scanner_can_scan_and_see_the_count(
        self, client: AsyncClient, session: AsyncSession
    ):
        event = await make_event(session)
        admin = await auth(client, session)
        ticket = (await issue(client, admin, event)).json()
        scanner = await scanner_headers(client, session)

        entry = await client.get(f"/admin/events/{event.id}/entry", headers=scanner)
        assert entry.status_code == 200 and entry.json()["total"] == 1
        from tests.test_scan_api import code_of

        code = await code_of(session, ticket["id"])
        scan = await client.post(
            f"/admin/events/{event.id}/scan", headers=scanner, json={"code": code}
        )
        assert scan.json()["result"] == "ok"
        undo = await client.post(f"/admin/tickets/{ticket['id']}/undo-check-in", headers=scanner)
        assert undo.status_code == 200

    async def test_an_admin_still_reaches_everything(
        self, client: AsyncClient, session: AsyncSession
    ):
        admin = await auth(client, session)
        for path in ("/admin/events", "/admin/venues", "/admin/overview", "/admin/orders"):
            assert (await client.get(path, headers=admin)).status_code == 200, path
