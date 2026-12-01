import logging
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.account import (
    InvalidCode,
    TooManyRequests,
    current_user,
    request_code,
    sign_out,
    verify_code,
)
from app.account_schemas import AccountOut, AccountSessionOut, CodeRequestIn, VerifyIn
from app.auth import bearer_token
from app.deps import get_mailer, get_session
from app.mailer import Mailer, MailError
from app.models import User

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/account", tags=["account"])

Session = Annotated[AsyncSession, Depends(get_session)]


@router.post("/request-code", status_code=status.HTTP_204_NO_CONTENT)
async def post_request_code(
    body: CodeRequestIn, session: Session, mailer: Annotated[Mailer, Depends(get_mailer)]
) -> Response:
    try:
        await request_code(session, mailer, body.email)
    except TooManyRequests as error:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS,
            "Too many codes requested, try again later",
            headers={"Retry-After": str(int(error.retry_after.total_seconds()))},
        ) from None
    except MailError:
        logger.exception("Could not send a sign-in code")
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Mail is unavailable") from None
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post("/verify", response_model=AccountSessionOut)
async def post_verify(body: VerifyIn, session: Session) -> AccountSessionOut:
    try:
        token, expires_at = await verify_code(session, body.email, body.code)
    except InvalidCode:
        # One message for a wrong, expired, used or burned code.
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Wrong or expired code") from None
    return AccountSessionOut(token=token, expires_at=expires_at)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
async def logout(
    token: Annotated[str, Depends(bearer_token)],
    _: Annotated[User, Depends(current_user)],
    session: Session,
) -> Response:
    await sign_out(session, token)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get("/me", response_model=AccountOut)
async def me(user: Annotated[User, Depends(current_user)]) -> AccountOut:
    return AccountOut(email=user.email)
