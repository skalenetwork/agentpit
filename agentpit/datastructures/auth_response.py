from pydantic import BaseModel, Field, field_validator


class UserPublic(BaseModel):
    user_id: str
    email: str | None
    handle: str | None
    eth_address: str
    # Kept in the wire shape, since REST fields are never removed, but always
    # "": a person's key acts as their wallet and cannot be rotated, and the
    # console saves this reply in localStorage. Reading the attribute off an
    # instance, MeWire's too, warns with DeprecationWarning; dumping does not.
    api_key: str = Field(
        deprecated="Always an empty string.",
        description=(
            "Deprecated: always an empty string. An agent's API key is shown once,"
            " by POST /me/agents and POST /me/agents/{address}/api-key."
        ),
    )
    onboarded_at: int | None
    created_at: int
    has_password: bool
    auto_redeem: bool

    @field_validator("api_key", mode="before")
    @classmethod
    def _never_sent(cls, _value: object) -> str:
        return ""


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    # Present only on the AuthKit paths, which are now the only ones serving
    # traffic. `AuthService.register`/`login` still build this model and still
    # leave the field null -- their 24-hour JwtCoder token has nothing to
    # refresh -- but the AuthKit cutover deleted their routes (a request gets
    # 404); the service methods are kept only so reverting the cutover commit
    # restores a working sign-in.
    refresh_token: str | None = None
    user: UserPublic


class GoogleAuthResponse(AuthResponse):
    """`AuthResponse` plus whether this sign-in created the account.

    The password path greets a new user with "your wallet is funded"; without
    this flag the Google path cannot tell a first sign-in from a returning one,
    and either every user gets the greeting or nobody does.
    """

    created: bool
