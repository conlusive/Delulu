"""Request and response bodies of the guest account API (camelCase like the rest)."""

from typing import Annotated

from pydantic import AwareDatetime, BaseModel, StringConstraints

from app.schemas import PublicModel

# Deliberately loose: the mail provider is the real judge of an address.
Email = Annotated[
    str,
    StringConstraints(strip_whitespace=True, max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$"),
]


class CodeRequestIn(BaseModel):
    email: Email


class VerifyIn(BaseModel):
    email: Email
    code: Annotated[str, StringConstraints(strip_whitespace=True, pattern=r"^\d{6}$")]


class AccountSessionOut(PublicModel):
    token: str
    expires_at: AwareDatetime


class AccountOut(PublicModel):
    email: str
