from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.admin_schemas import LoginIn, MeOut, SessionOut
from app.auth import (
    FAILURE_WINDOW,
    InvalidCredentials,
    TooManyAttempts,
    bearer_token,
    current_admin,
    sign_in,
    sign_out,
)
from app.deps import get_session
from app.models import AdminUser
from app.rate_limit import limit_by_client

router = APIRouter(prefix="/admin", tags=["admin"])

Session = Annotated[AsyncSession, Depends(get_session)]


@router.post(
    "/login",
    response_model=SessionOut,
    dependencies=[limit_by_client("admin-login", 20, timedelta(minutes=15))],
)
async def login(body: LoginIn, session: Session) -> SessionOut:
    try:
        token, expires_at = await sign_in(session, body.email, body.password)
    except InvalidCredentials:
        # One message for a wrong email and a wrong password.
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Wrong email or password") from None
    except TooManyAttempts:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "Too many failed attempts, try again later",
            headers={"Retry-After": str(int(FAILURE_WINDOW.total_seconds()))},
        ) from None
    return SessionOut(token=token, expires_at=expires_at)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(
    token: Annotated[str, Depends(bearer_token)],
    _: Annotated[AdminUser, Depends(current_admin)],
    session: Session,
) -> Response:
    await sign_out(session, token)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/me", response_model=MeOut)
async def me(admin: Annotated[AdminUser, Depends(current_admin)]) -> MeOut:
    return MeOut(email=admin.email, role=admin.role)
