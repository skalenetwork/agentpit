import hmac
import threading
from collections.abc import Callable
from typing import Annotated, TypeVar

from fastapi import Depends, Header, HTTPException, Request, status

from agentpit.auth.disposable_email import DisposableEmailChecker, DnsMxResolver
from agentpit.auth.google import GoogleTokenVerifier
from agentpit.auth.jwt import JwtCoder
from agentpit.auth.workos_client import WorkOsClient
from agentpit.config import Settings
from agentpit.datastructures.user import User
from agentpit.db.session import DbSession
from agentpit.domain.exceptions import FeatureDisabledError
from agentpit.onchain.admin import OnchainAdmin
from agentpit.services.account_service import AccountService
from agentpit.services.agent_accounts import AgentAccounts
from agentpit.services.agent_desk import AgentDesk
from agentpit.services.agent_service import AgentService
from agentpit.services.auth_service import AuthService
from agentpit.services.authkit_service import AuthKitService
from agentpit.services.balance_service import BalanceService
from agentpit.services.competition_service import CompetitionService
from agentpit.services.event_service import EventService
from agentpit.services.gas_sponsor import UserGasSponsor
from agentpit.services.leaderboard_service import LeaderboardService
from agentpit.services.market_service import MarketService
from agentpit.services.order_service import OrderService
from agentpit.services.personality_service import PersonalityService
from agentpit.services.position_service import PositionService
from agentpit.services.trade_service import TradeService
from agentpit.services.usdc_service import UsdcService

T = TypeVar("T")


# --- placeholders overridden by the app factory ---------------------------


def get_db_session() -> DbSession:
    raise RuntimeError("get_db_session has not been overridden by the app factory")


def get_settings() -> Settings:
    raise RuntimeError("get_settings has not been overridden by the app factory")


def get_jwt_coder() -> JwtCoder:
    raise RuntimeError("get_jwt_coder has not been overridden by the app factory")


def get_onchain_admin() -> OnchainAdmin:
    raise RuntimeError("get_onchain_admin has not been overridden by the app factory")


def get_google_verifier() -> GoogleTokenVerifier | None:
    raise RuntimeError("get_google_verifier has not been overridden by the app factory")


def get_workos_client() -> WorkOsClient | None:
    raise RuntimeError("get_workos_client has not been overridden by the app factory")


def get_current_user() -> User:
    raise RuntimeError("get_current_user has not been overridden by the app factory")


def get_agent_accounts() -> AgentAccounts:
    raise RuntimeError("get_agent_accounts has not been overridden by the app factory")


# --- common annotated types ----------------------------------------------

SessionDep = Annotated[DbSession, Depends(get_db_session)]
SettingsDep = Annotated[Settings, Depends(get_settings)]
JwtCoderDep = Annotated[JwtCoder, Depends(get_jwt_coder)]
OnchainAdminDep = Annotated[OnchainAdmin, Depends(get_onchain_admin)]
GoogleVerifierDep = Annotated[
    GoogleTokenVerifier | None, Depends(get_google_verifier)
]
WorkOsClientDep = Annotated[WorkOsClient | None, Depends(get_workos_client)]
CurrentUserDep = Annotated[User, Depends(get_current_user)]
AgentAccountsDep = Annotated[AgentAccounts, Depends(get_agent_accounts)]


# --- auth guards -----------------------------------------------------------


def require_admin_token(
    settings: SettingsDep,
    x_admin_token: str | None = Header(default=None, alias="X-Admin-Token"),
) -> None:
    """Operator gate: X-Admin-Token header must match Settings.admin_token.

    An empty value on either side never matches, and the comparison takes the
    same time wherever the two differ.
    """
    expected = settings.admin_token
    if (
        not x_admin_token
        or not expected
        or not hmac.compare_digest(x_admin_token.encode(), expected.encode())
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="admin token missing or invalid",
        )


# --- service factories ---------------------------------------------------


def get_market_service(
    db: SessionDep, onchain: OnchainAdminDep, settings: SettingsDep
) -> MarketService:
    return MarketService(db, onchain, settings.excluded_categories, settings.excluded_tags)


def get_event_service(db: SessionDep, settings: SettingsDep) -> EventService:
    return EventService(db, settings.excluded_categories, settings.excluded_tags)


def get_usdc_service(db: SessionDep, onchain: OnchainAdminDep) -> UsdcService:
    return UsdcService(db, onchain)


def get_position_service(
    db: SessionDep, onchain: OnchainAdminDep, settings: SettingsDep
) -> PositionService:
    return PositionService(db, onchain, UserGasSponsor(db, onchain, settings))


def get_personality_service(db: SessionDep) -> PersonalityService:
    return PersonalityService(db)


def get_agent_service(db: SessionDep) -> AgentService:
    return AgentService(db)


def get_auth_service(
    db: SessionDep,
    coder: JwtCoderDep,
    onchain: OnchainAdminDep,
    settings: SettingsDep,
    google: GoogleVerifierDep,
) -> AuthService:
    return AuthService(db, coder, onchain, settings, google)


def get_order_service(
    db: SessionDep, onchain: OnchainAdminDep, settings: SettingsDep
) -> OrderService:
    return OrderService(db, onchain, settings)


def get_trade_service(db: SessionDep) -> TradeService:
    return TradeService(db)


def get_account_service(
    db: SessionDep, onchain: OnchainAdminDep, settings: SettingsDep
) -> AccountService:
    return AccountService(db, onchain, min_claim_micro=settings.min_claim_micro)


AccountServiceDep = Annotated[AccountService, Depends(get_account_service)]


def get_balance_service(
    db: SessionDep,
    onchain: OnchainAdminDep,
    settings: SettingsDep,
    accounts: AccountServiceDep,
) -> BalanceService:
    return BalanceService(db, onchain, settings, accounts)


def get_leaderboard_service(
    db: SessionDep,
    onchain: OnchainAdminDep,
    accounts: AccountServiceDep,
    settings: SettingsDep,
) -> LeaderboardService:
    return LeaderboardService(db, onchain, accounts, settings)


LeaderboardServiceDep = Annotated[
    LeaderboardService, Depends(get_leaderboard_service)
]


def get_competition_service(
    db: SessionDep,
    accounts: AccountServiceDep,
    settings: SettingsDep,
) -> CompetitionService:
    return CompetitionService(db, accounts, settings)


CompetitionServiceDep = Annotated[
    CompetitionService, Depends(get_competition_service)
]


def provided(request: Request, provider: Callable[[], T]) -> T:
    """What FastAPI injects for a no-argument provider: the app's override
    (the app factory's, or a test's), else the provider itself. For an async
    route: every sync dependency it declares is a hop onto a worker thread
    before it runs, and each hop waits its turn for the interpreter."""
    return request.app.dependency_overrides.get(provider, provider)()


def competition_service_of(request: Request) -> CompetitionService:
    """`get_competition_service` without a worker thread: the db, settings
    and onchain providers resolved by `provided` (an override of the service
    providers themselves is not consulted) and the services built in place,
    which does no I/O."""
    db, settings = provided(request, get_db_session), provided(request, get_settings)
    accounts = get_account_service(db, provided(request, get_onchain_admin), settings)
    return get_competition_service(db, accounts, settings)


def get_agent_desk(db: SessionDep, onchain: OnchainAdminDep, settings: SettingsDep) -> AgentDesk:
    """What an agent's MCP tools call, for a REST route that must answer as its tool does."""
    return AgentDesk(db, onchain, settings)


AgentDeskDep = Annotated[AgentDesk, Depends(get_agent_desk)]


BalanceServiceDep = Annotated[BalanceService, Depends(get_balance_service)]
MarketServiceDep = Annotated[MarketService, Depends(get_market_service)]
EventServiceDep = Annotated[EventService, Depends(get_event_service)]
UsdcServiceDep = Annotated[UsdcService, Depends(get_usdc_service)]
PositionServiceDep = Annotated[PositionService, Depends(get_position_service)]
PersonalityServiceDep = Annotated[PersonalityService, Depends(get_personality_service)]
AgentServiceDep = Annotated[AgentService, Depends(get_agent_service)]
AuthServiceDep = Annotated[AuthService, Depends(get_auth_service)]
OrderServiceDep = Annotated[OrderService, Depends(get_order_service)]
TradeServiceDep = Annotated[TradeService, Depends(get_trade_service)]


# The checkers made so far, one per setting combination, for the life of the
# process. `get_authkit_service` runs on every request, and the checker's MX
# cache is only worth anything if the same object answers the next one.
_disposable_checkers: dict[tuple[bool, bool], DisposableEmailChecker] = {}
_disposable_checkers_lock = threading.Lock()


def get_disposable_email_checker(
    settings: SettingsDep,
) -> DisposableEmailChecker | None:
    """The temporary-email filter, or None when `AGENTPIT_BLOCK_DISPOSABLE_EMAIL`
    is off. Its own dependency, not built inside `get_authkit_service`, so a
    test swaps it for a small offline checker."""
    if not settings.block_disposable_email:
        return None
    key = (settings.block_disposable_email, settings.disposable_mx_check)
    with _disposable_checkers_lock:
        checker = _disposable_checkers.get(key)
        if checker is None:
            checker = _disposable_checkers[key] = DisposableEmailChecker.standard(
                DnsMxResolver() if settings.disposable_mx_check else None
            )
        return checker


DisposableEmailCheckerDep = Annotated[
    DisposableEmailChecker | None, Depends(get_disposable_email_checker)
]


# Below `AuthServiceDep` because it depends on it, and these annotations are
# evaluated at def time.
def get_authkit_service(
    db: SessionDep,
    workos: WorkOsClientDep,
    auth: AuthServiceDep,
    settings: SettingsDep,
    disposable: DisposableEmailCheckerDep,
) -> AuthKitService:
    if workos is None:
        # No WORKOS_API_KEY: the same shape Google sign-in takes without a
        # client id (auth_service.py:85). Raised here rather than in each of
        # the three routes so none of them can forget it.
        raise FeatureDisabledError("email code sign-in is not configured")
    # `_onboard_new_account` is private to `AuthService` and reached anyway:
    # `AuthKitService` takes it as an argument precisely so the two services do
    # not import each other, and a second copy of that work here is the drift
    # `_onboard_new_account`'s own docstring exists to prevent. `_maybe_reonboard`
    # is reached the same way and for the same reason.
    return AuthKitService(
        db=db,
        workos=workos,
        onboard=auth._onboard_new_account,
        reonboard=auth._maybe_reonboard,
        per_email_hourly=settings.auth_code_per_email_hourly,
        per_ip_hourly=settings.auth_code_per_ip_hourly,
        disposable=disposable,
    )


AuthKitServiceDep = Annotated[AuthKitService, Depends(get_authkit_service)]


def get_owner(
    user: CurrentUserDep,
    x_api_key: str | None = Header(default=None, alias="X-API-Key"),
) -> str:
    if x_api_key is not None or user.workos_user_id is None or user.is_bot:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="sign in to the AgentPit dashboard to manage agents",
        )
    return user.workos_user_id


OwnerDep = Annotated[str, Depends(get_owner)]
