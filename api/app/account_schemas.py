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


class PasswordLoginIn(BaseModel):
    email: Email
    # Not trimmed: spaces may be part of a password. The length rules apply only when setting one.
    password: Annotated[str, StringConstraints(min_length=1, max_length=128)]


class SetPasswordIn(VerifyIn):
    password: Annotated[str, StringConstraints(min_length=10, max_length=128)]


class RegisterIn(BaseModel):
    email: Email
    password: Annotated[str, StringConstraints(min_length=10, max_length=128)]


class ChangePasswordIn(PublicModel):
    current_password: Annotated[str, StringConstraints(min_length=1, max_length=128)]
    new_password: Annotated[str, StringConstraints(min_length=10, max_length=128)]


class AccountConfigOut(PublicModel):
    # False while mail is not set up: guests then register and sign in with email and password only.
    email_verification: bool


class AccountSessionOut(PublicModel):
    token: str
    expires_at: AwareDatetime


class AccountOut(PublicModel):
    email: str
    has_password: bool
