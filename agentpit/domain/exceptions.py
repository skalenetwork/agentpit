class DomainError(Exception):
    """Base class for application-domain errors translated to HTTP responses."""


class NotFoundError(DomainError):
    pass


class AlreadyExistsError(DomainError):
    pass


class BusinessRuleError(DomainError):
    pass


class MarketNotFoundError(NotFoundError):
    def __init__(self, market_id: int):
        super().__init__("Market not found")
        self.market_id = market_id


class EventNotFoundError(NotFoundError):
    def __init__(self, slug: str):
        super().__init__("Event not found")
        self.slug = slug


class PersonalityNotFoundError(NotFoundError):
    def __init__(self, personality_id: str):
        super().__init__(f"Personality '{personality_id}' not found")
        self.personality_id = personality_id


class UserAlreadyExistsError(AlreadyExistsError):
    def __init__(self, identifier: str):
        super().__init__(f"User '{identifier}' already exists")
        self.identifier = identifier


class HandleAlreadyExistsError(AlreadyExistsError):
    def __init__(self, handle: str):
        super().__init__(f"Handle '{handle}' is already in use")
        self.handle = handle


class UserNotFoundError(NotFoundError):
    def __init__(self, message: str = "User not found"):
        super().__init__(message)


class InvalidCredentialsError(BusinessRuleError):
    pass


class DisposableEmailError(BusinessRuleError):
    """The address belongs to a temporary-email service.

    A `BusinessRuleError` on purpose, so it is a 400: the caller can fix it by
    using another address, and the sentence is written to be shown as it is.
    """

    def __init__(self) -> None:
        super().__init__(
            "Temporary email addresses can't be used. Use a permanent address."
        )


class AuthCodeRateLimitedError(DomainError):
    """Too many code requests for this address or from this caller.

    Not a `BusinessRuleError`: that maps to 400, and this is a 429 carrying a
    `Retry-After`. It is deliberately indistinguishable in wording from
    WorkOS's own rate limit -- a caller learns that they must wait, and nothing
    about whether the ceiling they hit was ours or the provider's.
    """

    def __init__(self, retry_after: int):
        super().__init__("too many attempts — wait a moment and try again")
        self.retry_after = retry_after


class FeatureDisabledError(DomainError):
    """Raised when a feature is switched off by configuration rather than broken."""


class OnboardingError(BusinessRuleError):
    """Raised when on-chain onboarding fails after the DB row is created."""


class AgentAlreadyExistsError(AlreadyExistsError):
    def __init__(self, agent_id: str):
        super().__init__(f"Agent '{agent_id}' already exists")
        self.agent_id = agent_id


class AgentLimitError(BusinessRuleError):
    """The owner already has as many agents as one owner may."""


class InsufficientBalanceError(BusinessRuleError):
    pass


class OrderNotFilledError(BusinessRuleError):
    pass


class InvalidPaginationError(BusinessRuleError):
    pass


class MarketStateError(BusinessRuleError):
    """Raised when an operation is invalid for the market's current state."""


class InsufficientGasError(BusinessRuleError):
    """Raised when a user's wallet can't cover a transaction's gas: the node
    still refused for balance after `UserGasSponsor`'s one resize-and-retry,
    or sponsorship is switched off (`AGENTPIT_SPONSOR_USER_GAS=false`).

    402, distinct from the generic `BusinessRuleError` 400, so a caller can
    tell "your input is wrong" from "the wallet could not pay". Nothing the
    user can fund, so the UI says only that the action is unavailable.
    """


class AdminGasPausedError(DomainError):
    """The admin wallet, which pays for users' fills and tops up the gas of
    every transaction they sign, is below its stop level, so sponsored sends
    are refused until it is refilled.

    A direct `DomainError` (503), not a `BusinessRuleError` (400): nothing the
    caller did is wrong, and it must not read as "wallet still being set up"
    the way an `OnboardingError` does over MCP. The default message names no
    action: a claim, a split or a signup meets it as often as an order does.
    """

    def __init__(
        self,
        message: str = "the platform's gas wallet is running low — try again later",
    ):
        super().__init__(message)


class GasTopUpTimeoutError(DomainError):
    """The admin's gas top-up for a user-signed transaction got no receipt in
    time, found no free admin slot, or was dropped by the node, so nothing of
    the user's was sent. 503: our side is busy. A retry sizes against the
    balance it finds, so a top-up that mines late is not paid twice.
    """

    def __init__(
        self, message: str = "the platform is busy — try again in a moment"
    ):
        super().__init__(message)


class GasPriceMovedError(DomainError):
    """The node refused a user-signed transaction as underpriced twice, the
    second time after `UserGasSponsor` re-sized it at the new price. Neither
    can mine. 503: nothing the caller did is wrong, and the same request goes
    through once the fee settles.
    """

    def __init__(
        self,
        message: str = "the network fee rose while sending — try again in a moment",
    ):
        super().__init__(message)


# What `UserGasSponsor.send` raises when it could not get a transaction paid
# for and out: nothing of the user's is in flight, and a retry may succeed.
SPONSORED_GAS_REFUSALS = (
    AdminGasPausedError,
    GasTopUpTimeoutError,
    GasPriceMovedError,
    InsufficientGasError,
)


class GasBudgetExceededError(DomainError):
    """The account has made the admin pay for its daily share of gas: fills,
    splits and merges. Claims and onboarding are booked against the same
    daily row but never refused for it.

    429 with `Retry-After` (seconds to the next UTC midnight), like
    `AuthCodeRateLimitedError`. MCP callers get the same code and
    `retry_after` in the tool error's JSON; the message still names the reset
    so it reads on its own.
    """

    def __init__(self, retry_after: int):
        super().__init__(
            "this account has used its daily gas budget — it resets at 00:00 UTC"
        )
        self.retry_after = retry_after


class NothingToClaimError(BusinessRuleError):
    """A claim whose on-chain payout is below `AGENTPIT_MIN_CLAIM_MICRO`: no
    holdings, only losing tokens, or dust. Raised before anything is sent,
    since `redeemPositions` succeeds, on sponsored gas, with nothing to pay.
    """

    def __init__(self, message: str = "nothing to claim"):
        super().__init__(message)


class TransactionRevertedError(BusinessRuleError):
    """A transaction the platform paid the gas for mined with status 0. Raised
    after its gas is booked; no REDEEM/SPLIT/MERGE row is written for it."""

    def __init__(self, message: str):
        super().__init__(message)


class TransactionPendingError(DomainError):
    """A split, merge or claim was sent and nobody knows yet how it ended (no
    receipt in time, no answer to the broadcast, a failed receipt poll, or an
    error not recognised as a refusal). It may well mine: its
    `pending_user_txs` row stays for the reconciler, and until then another
    action on that market is a 409. 503: nothing the caller did is wrong, but
    they must not simply send it again.
    """

    def __init__(
        self,
        message: str = (
            "the transaction was sent but is not confirmed yet — it will appear "
            "in your history once it lands; do not repeat it"
        ),
    ):
        super().__init__(message)


class TransactionInProgressError(DomainError):
    """Another transaction for this account is still being sent. Claim, split,
    merge and onboarding share one per-account lock, taken without waiting,
    because they share the account's nonce stream. 409: nothing in the request
    is wrong, and it succeeds once the other one has landed.
    """

    def __init__(
        self,
        message: str = "another transaction for this account is in progress — try again in a moment",
    ):
        super().__init__(message)


class RateLimitedError(DomainError):
    """A rate limit or the in-flight order cap refused the request: 429 in the
    error envelope, `code` says which (`rate_limited`,
    `too_many_inflight_orders`)."""

    def __init__(self, code: str, message: str, retry_after: float):
        super().__init__(message)
        self.code = code
        self.retry_after = retry_after


class TradingPausedError(DomainError):
    """The Polymarket feed has gone quiet, so every mirrored price is stale
    and no order is accepted until it is back. 503, `code=trading_paused`:
    our outage, not the caller's mistake, and retrying later works."""

    def __init__(self, retry_after: float = 30):
        super().__init__(
            "trading is paused: the Polymarket price feed is stale, so no order can "
            "be priced. Cancels still work. Retry shortly."
        )
        self.retry_after = retry_after


class SettlementPendingError(DomainError):
    """The account's previous fill is still settling on chain and what this
    order needs depends on it. Retryable: 409 `settlement_pending` with a
    short `retry_after`. Not a `BusinessRuleError` (400): nothing about the
    order is wrong."""

    def __init__(self, retry_after: float = 5):
        super().__init__(
            "your previous fill is still settling on chain; retry this order in a few seconds"
        )
        self.retry_after = retry_after


class IdempotencyKeyReusedError(DomainError):
    """A `client_order_id` already placed an order with other arguments.
    409 `idempotency_key_reused`: replaying the first order would answer a
    request the caller did not make, and placing a second would break the
    promise that one id is one order. Not a `BusinessRuleError`, so it keeps
    its own code."""

    def __init__(self, client_order_id: str):
        super().__init__(
            f"client_order_id '{client_order_id}' was already used for a different order; "
            "send a new client_order_id for a new order"
        )
        self.client_order_id = client_order_id
