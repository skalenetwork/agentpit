import ipaddress
import json
import logging
import re
from pathlib import Path
from typing import Annotated

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

log = logging.getLogger(__name__)


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        extra="ignore",
        populate_by_name=True,
    )

    database_url: str = Field(
        default="postgresql:///agentpit",
        validation_alias="AGENTPIT_DATABASE_URL",
    )
    # Pool floor. 2 keeps warm connections in prod; tests set 0 so the many
    # short-lived create_app() pools don't each pin idle connections.
    pool_min_size: int = Field(default=2, validation_alias="AGENTPIT_POOL_MIN_SIZE")
    pool_max_idle: float = Field(
        default=600.0, validation_alias="AGENTPIT_POOL_MAX_IDLE"
    )
    # Per-connection limits for the API's pool, in milliseconds; 0 disables.
    # A statement running longer is cancelled: a request answers 503, a
    # background loop logs the error. A transaction left idle longer is ended
    # by the server.
    db_statement_timeout_ms: int = Field(
        default=30_000, ge=0, validation_alias="AGENTPIT_DB_STATEMENT_TIMEOUT_MS"
    )
    db_idle_in_transaction_timeout_ms: int = Field(
        default=300_000,
        ge=0,
        validation_alias="AGENTPIT_DB_IDLE_IN_TRANSACTION_TIMEOUT_MS",
    )
    sync_enabled: bool = Field(default=False, validation_alias="SYNC")
    sync_min_volume_24h: float = Field(
        default=1_000.0, validation_alias="AGENTPIT_SYNC_MIN_VOLUME_24H"
    )
    sync_game_tag_ids: list[int] = Field(
        default=[100351, 450], validation_alias="AGENTPIT_SYNC_GAME_TAG_IDS"
    )
    sync_min_game_liquidity: float = Field(
        default=10_000.0, validation_alias="AGENTPIT_SYNC_MIN_GAME_LIQUIDITY"
    )
    sync_series_ids: list[int] = Field(
        default=[], validation_alias="AGENTPIT_SYNC_SERIES_IDS"
    )
    # Drop the two upstream series that regenerate faster than anyone reads
    # them: the daily temperature markets (49 cities x ~3.4 thresholds = ~166
    # born every day, median life 55.9h -- 11% of the standing catalogue but 23%
    # of every market ever created and resolved) and the sports prop tail
    # (spreads, totals, team totals, per-half, nrfi -- all hung off a
    # game we already carry). Together they are 89% of new market creations, and
    # each creation costs prepareCondition + registerToken + a first
    # splitPosition on chain with a reportPayouts at the end: ~870M gas/day,
    # real money once the chain moves to SKALE on Base. True is the decision
    # already made; the flag exists so it can be reversed without a code change.
    sync_exclude_churn_series: bool = Field(
        default=True, validation_alias="AGENTPIT_SYNC_EXCLUDE_CHURN_SERIES"
    )
    # Polymarket protocol versions new markets are admitted from. Polymarket
    # creates new markets on Protocol V2 from 2026-12-01 (Gamma marks them
    # "v2"): the daily crypto and finance markets, up or down windows, weather
    # and, from mid-December, new games. Admitting both is the decision
    # already made; ["v1"] stops admitting v2 markets without a code change.
    # It only gates admission: markets already carried are refreshed, closed
    # and resolved whatever it says. A JSON list (["v1"]) or the same
    # separated by commas or spaces.
    sync_versions: Annotated[list[str], NoDecode] = Field(
        default=["v1", "v2"], validation_alias="AGENTPIT_SYNC_VERSIONS"
    )

    @field_validator("sync_versions", mode="before")
    @classmethod
    def _sync_versions(cls, value: object) -> list[str]:
        # Never raises: a typo must not crash-loop the api (see
        # `_normalize_authkit_domain`). A blank value reads as unset. Anything
        # else that is not v1, v2 or both is logged and read as ["v1"]: the
        # switch is only ever set to turn v2 off, so that is what a mistyped
        # value most likely meant, and it is how the sync ran before v2.
        if isinstance(value, str) and not value.strip():
            return ["v1", "v2"]
        if isinstance(value, (list, tuple, set, frozenset)):
            items = [str(v) for v in value]
        else:
            text = str(value).strip()
            try:
                parsed = json.loads(text)
            except ValueError:
                parsed = None
            if isinstance(parsed, list):
                items = [str(v) for v in parsed]
            else:
                items = re.split(r"[,\s]+", text.strip("[]"))
        versions = [
            v
            for v in dict.fromkeys(i.strip().strip("\"'").strip().lower() for i in items)
            if v
        ]
        if versions and set(versions) <= {"v1", "v2"}:
            return versions
        log.error(
            "AGENTPIT_SYNC_VERSIONS=%r is not a list drawn from v1 and v2, such "
            'as ["v1", "v2"] or ["v1"]; admitting v1 markets only',
            value,
        )
        return ["v1"]

    # Categories the product does not carry at all. Unlike the churn filter
    # above -- which drops the prop tail and keeps the headline game -- this
    # drops the whole category: no sync, no listing, no mirrored liquidity.
    #
    # Matched case-insensitively against the labels in CATEGORY_PRIORITY.
    excluded_categories: list[str] = Field(
        default=[], validation_alias="AGENTPIT_EXCLUDED_CATEGORIES"
    )
    # Matched against `market_tags.SLUG`, which is Polymarket's own slug — an
    # event is excluded when ANY of its markets carries one of these.
    excluded_tags: list[str] = Field(
        default=[], validation_alias="AGENTPIT_EXCLUDED_TAGS"
    )

    order_cleanup_interval_seconds: float = Field(
        default=60.0, validation_alias="AGENTPIT_ORDER_CLEANUP_INTERVAL_SECONDS"
    )
    idempotency_key_retention_seconds: int = Field(
        default=86400, validation_alias="AGENTPIT_IDEMPOTENCY_KEY_RETENTION_SECONDS"
    )

    leaderboard_enabled: bool = Field(
        default=False, validation_alias="AGENTPIT_LEADERBOARD_ENABLED"
    )
    # Google sign-in's audience check. Empty means the feature is off: no
    # verifier is built and POST /auth/google answers 503. A client id is public
    # by design — it appears in the page of every site that uses Google sign-in
    # — and this flow has no client secret at all.
    google_client_id: str = Field(default="", validation_alias="GOOGLE_CLIENT_ID")

    @field_validator("google_client_id", mode="after")
    @classmethod
    def _strip_google_client_id(cls, value: str) -> str:
        # Docker Compose's env_file parser does not reliably strip trailing
        # whitespace. A value that is blank-but-present would otherwise build a
        # verifier whose audience matches nothing -- 401ing every sign-in while
        # looking configured -- instead of the intended "off".
        return value.strip()

    # WorkOS AuthKit. An absent api key means the feature is simply not
    # present, the same shape as GOOGLE_CLIENT_ID above -- nothing raises at
    # startup and every AuthKit path answers as unconfigured.
    #
    # `workos_client_id` is load-bearing beyond identifying the application:
    # both the token issuer and the JWKS URL are DERIVED from it (see
    # auth/authkit_tokens.py), so it is the one value that must be right.
    #
    # `workos_authkit_domain` is the hosted sign-in surface and the issuer of
    # the OAuth tokens MCP clients send to /mcp. It is NOT the issuer of the
    # SPA's session tokens -- those say api.workos.com/user_management/
    # <client_id>, verified against staging on 2026-08-11. /mcp is served only
    # when it is an https URL.
    workos_api_key: str = Field(default="", validation_alias="WORKOS_API_KEY")
    workos_client_id: str = Field(default="", validation_alias="WORKOS_CLIENT_ID")
    workos_authkit_domain: str = Field(
        default="", validation_alias="WORKOS_AUTHKIT_DOMAIN"
    )

    @field_validator(
        "workos_api_key", "workos_client_id", "workos_authkit_domain", mode="after"
    )
    @classmethod
    def _strip_workos(cls, value: str) -> str:
        # Same measured reason as `_strip_google_client_id` above: Compose's
        # env_file parser leaves trailing whitespace. Here it is worse than a
        # bad audience -- a padded domain builds a JWKS URL containing "%20",
        # so the fetch 404s and EVERY sign-in is rejected as "invalid session"
        # with no configuration error anywhere to point at the cause.
        return value.strip()

    @field_validator("workos_authkit_domain", mode="after")
    @classmethod
    def _normalize_authkit_domain(cls, value: str) -> str:
        """Trailing slash off, and a missing scheme complained about loudly.

        Both shapes are what an operator actually pastes. A trailing slash was
        silently tolerated in one place and not the other -- the JWKS fetch
        stripped it, so the key resolved and the config looked right, while the
        `iss` comparison kept the slash and rejected every token.

        This used to raise on a missing scheme. It must not: `Settings()` is
        constructed by `create_app` before anything serves, so a ValueError
        here crash-loops the whole api container -- taking `/order` down for
        every trading bot. SPA sign-in does not read this value; the MCP
        endpoint does, and `create_app` leaves /mcp off unless it is https.
        """
        value = value.rstrip("/")
        if value and not value.startswith(("http://", "https://")):
            log.error(
                "WORKOS_AUTHKIT_DOMAIN=%r has no scheme; it should look like "
                "https://%s. SPA sign-in is unaffected, but /mcp stays off.",
                value,
                value,
            )
        return value

    mcp_url: str = Field(
        default="https://api.agentpit.dev/mcp", validation_alias="AGENTPIT_MCP_URL"
    )
    landing_url: str = Field(
        default="https://agentpit.dev", validation_alias="AGENTPIT_LANDING_URL"
    )

    leaderboard_interval_seconds: int = Field(
        default=300, validation_alias="AGENTPIT_LEADERBOARD_INTERVAL_SECONDS"
    )
    board_ttl_seconds: float = Field(default=5.0, validation_alias="AGENTPIT_BOARD_TTL_SECONDS")
    # Rebuild the board, races, /stats and the markets board in a background
    # loop and serve the last good build to every request (see
    # services/snapshot.py). Off, a request that finds one expired rebuilds it
    # inline, which is what the test suite runs.
    snapshot_refresh_enabled: bool = Field(default=True, validation_alias="AGENTPIT_SNAPSHOT_REFRESH")
    cors_origins: list[str] = Field(
        default=["http://localhost:5173"], validation_alias="AGENTPIT_CORS_ORIGINS"
    )

    # Auth
    # `POST /auth/code` is unauthenticated and, since the cutover, the only
    # door into the product -- and every request past the limit costs a WorkOS
    # email. Both are per hour, in a fixed window.
    #
    # Per address is the honest-user number: somebody whose mail is slow closes
    # the dialog and tries again, and the UI does NOT stop them (its cooldown
    # guards only the resend button, not a fresh submit), so this has to be
    # generous enough to forgive that.
    #
    # Per IP is deliberately higher than per address rather than equal: an
    # office behind one NAT is several people, while one address is one person.
    # It exists to catch address ROTATION, which the per-address rule cannot
    # see at all.
    auth_code_per_email_hourly: int = Field(
        default=20, validation_alias="AGENTPIT_AUTH_CODE_PER_EMAIL_HOURLY"
    )
    auth_code_per_ip_hourly: int = Field(
        default=60, validation_alias="AGENTPIT_AUTH_CODE_PER_IP_HOURLY"
    )

    # Sign-in refuses addresses at temporary-email services: an address is the
    # whole identity here, and each new one mints a wallet and an on-chain
    # onboarding. The first switch turns the whole filter off; the second turns
    # off only the DNS part, which looks up an unlisted domain's mail servers
    # and refuses the domain when they are on the list. The tests turn the
    # second off, so the suite never touches DNS.
    block_disposable_email: bool = Field(
        default=True, validation_alias="AGENTPIT_BLOCK_DISPOSABLE_EMAIL"
    )
    disposable_mx_check: bool = Field(
        default=True, validation_alias="AGENTPIT_DISPOSABLE_MX_CHECK"
    )

    jwt_secret: str = Field(
        default="dev-only-insecure-secret-change-me",
        validation_alias="JWT_SECRET",
    )
    jwt_algorithm: str = Field(default="HS256", validation_alias="JWT_ALGORITHM")
    jwt_expires_seconds: int = Field(
        default=60 * 60 * 24, validation_alias="JWT_EXPIRES_SECONDS"
    )

    # On-chain stack
    deployment_path: Path = Field(
        default=Path("deployments/local.json"),
        validation_alias="AGENTPIT_DEPLOYMENT_PATH",
    )
    operator_private_key: str | None = Field(default=None, validation_alias="PK")
    rpc_url_override: str | None = Field(default=None, validation_alias="RPC_URL")
    # Users get no gas at signup (AGENTPIT_SIGNUP_GAS_GRANT_WEI is gone; an old
    # .env that sets it still loads): every transaction a user signs is topped
    # up to exactly its own need (`UserGasSponsor`). The house is funded with
    # exactly its approvals' gas.
    #
    # True while the chain can be wiped out from under the database (a local
    # anvil). There, an onboarded account the chain forgot (its nonce is 0;
    # exact top-ups leave every wallet near zero, so a balance says nothing)
    # is repaired by running onboarding again. On a durable chain the repair
    # could only onboard an account twice, faucet drip included. Set false
    # before pointing at a real chain; the chain id is checked as well
    # (`is_disposable_chain`).
    simulated_chain: bool = Field(
        default=True, validation_alias="AGENTPIT_SIMULATED_CHAIN"
    )
    tx_confirmations_timeout_s: int = Field(
        default=30, validation_alias="AGENTPIT_TX_TIMEOUT_S"
    )
    # How many admin-key transactions may wait for a block at once. Our SKALE
    # chain runs in Multi-Transaction Mode, so they share blocks instead of
    # landing one per block; the sender drops to 1 by itself if the node turns
    # out to refuse a second one. 1 = strictly serial. At most 256: skaled's
    # queue holds ~1024 transactions, shared by every sender on the chain.
    # The sync sends a quarter of it per JSON-RPC batch: 128 = 32 markets, up
    # to 64 transactions in one batch.
    admin_tx_max_in_flight: int = Field(
        default=128, ge=1, le=256, validation_alias="AGENTPIT_ADMIN_TX_MAX_IN_FLIGHT"
    )

    # --- Admin-gas guards (owner decisions 2026-10-08) ----------------------
    # The admin wallet pays for every fill (matchOrders) and, through exact
    # top-ups, for the gas of every transaction a user signs (onboarding,
    # split, merge, claim). Anything a user can trigger for free is a way to
    # spend it.
    # Smallest order a non-house account may place: its collateral leg
    # (price x size) in micro-apUSD. 0 disables.
    min_order_notional_micro: int = Field(
        default=1_000_000, ge=0, validation_alias="AGENTPIT_MIN_ORDER_NOTIONAL_MICRO"
    )
    # Live GTC/GTD orders one non-house account may have resting at once.
    max_live_orders_per_account: int = Field(
        default=200, ge=1, validation_alias="AGENTPIT_MAX_LIVE_ORDERS_PER_ACCOUNT"
    )
    # Gas one non-house account may make the admin spend per UTC day. Fills
    # (250k each, placements and sweeper fills alike) and sponsored split/merge
    # top-ups are refused past it. Claims and onboarding are never refused,
    # but their gas is booked to the same daily row. ~80 fills. 0 disables.
    daily_sponsored_gas_per_account: int = Field(
        default=20_000_000, ge=0, validation_alias="AGENTPIT_DAILY_SPONSORED_GAS_PER_ACCOUNT"
    )
    # Admin-wallet floors, in GAS valued at the current eth_gasPrice, so the same
    # numbers mean 20 / 5 CREDIT on mainnet (47.6 gwei) and do not trip on the
    # testnet, where gas is ~476,000x cheaper. Below the alarm the balance loop
    # logs ERROR; below the stop every sponsored admin send is refused and the
    # sweeper leaves resting orders resting (only the oracle, the catalogue
    # sync and the settlement of a fill already admitted still go out). 0
    # disables either.
    admin_gas_alarm_gas: int = Field(
        default=420_000_000, ge=0, validation_alias="AGENTPIT_ADMIN_GAS_ALARM_GAS"
    )
    admin_gas_stop_gas: int = Field(
        default=105_000_000, ge=0, validation_alias="AGENTPIT_ADMIN_GAS_STOP_GAS"
    )
    # How often the balance loop re-reads the admin balance. 0 disables the
    # loop, and with it the breaker: nothing else ever reads the balance, it
    # stays unknown, and unknown is allowed -- so a stop level above can never
    # trip. Startup logs a WARNING for that combination.
    admin_gas_check_interval_seconds: float = Field(
        default=60.0, ge=0, validation_alias="AGENTPIT_ADMIN_GAS_CHECK_INTERVAL_SECONDS"
    )

    # --- User gas sponsorship (owner decisions 2026-10-08) -------------------
    # Every transaction a user's key signs is preceded by an admin top-up of
    # exactly what it needs: its estimate plus 20%, at the current
    # eth_gasPrice, less what the wallet holds (UserGasSponsor).
    # Kill switch for the claim/split/merge top-ups. Off, those transactions go
    # out unfunded and a dry wallet gets 402. Onboarding is sponsored either
    # way: without it no account or agent could ever be created.
    sponsor_user_gas: bool = Field(
        default=True, validation_alias="AGENTPIT_SPONSOR_USER_GAS"
    )
    # Ceiling on one top-up, in GAS valued at the current price (like the
    # admin floors above). The largest real need is onboarding's three
    # approvals, ~167k with the buffer; a top-up above this is a wrong
    # estimate, raised as a bug rather than paid. At least 1: 0 would refuse
    # every top-up, so every signup would fail.
    max_topup_gas: int = Field(
        default=1_000_000, ge=1, validation_alias="AGENTPIT_MAX_TOPUP_GAS"
    )
    # Smallest claim payout worth a sponsored redeemPositions, in micro-apUSD
    # ($0.01). redeemPositions succeeds with zero holdings, so without a floor
    # every losing or dust position would be a free way to spend admin gas.
    # At least 1, so a position worth nothing never passes the gates.
    min_claim_micro: int = Field(
        default=10_000, ge=1, validation_alias="AGENTPIT_MIN_CLAIM_MICRO"
    )
    # Sponsored claims one auto-redeem pass sends before it stops; the rest
    # wait for the next pass. The pass is serial at ~2 blocks per holder, so
    # with auto-redeem on for everyone an uncapped pass would run for minutes.
    auto_redeem_max_per_pass: int = Field(
        default=20, ge=1, validation_alias="AGENTPIT_AUTO_REDEEM_MAX_PER_PASS"
    )

    # Admin
    admin_token: str = Field(
        default="dev-admin-token",
        validation_alias="AGENTPIT_ADMIN_TOKEN",
    )

    # Liquidity Engine (Phase 5c: Polymarket book mirror)
    liquidity_engine_enabled: bool = Field(
        default=False, validation_alias="LIQUIDITY_ENGINE"
    )
    # apUSD is 6-decimal, so every figure here is raw. The house pays its side
    # of every fill from this; 1e18 apUSD is headroom chosen deliberately.
    house_mint_raw: int = Field(
        default=10**24, validation_alias="AGENTPIT_HOUSE_MINT_RAW"
    )
    # What a user's paper balance is restored to. $100,000.
    paper_balance_target_raw: int = Field(
        default=100_000_000_000, validation_alias="AGENTPIT_PAPER_BALANCE_TARGET_RAW"
    )
    topup_cooldown_seconds: int = Field(
        default=86_400, validation_alias="AGENTPIT_TOPUP_COOLDOWN_SECONDS"
    )
    mirror_assets_per_connection: int = Field(
        default=120, validation_alias="AGENTPIT_MIRROR_ASSETS_PER_CONNECTION"
    )
    mirror_watchdog_seconds: float = Field(
        default=5.0, validation_alias="AGENTPIT_MIRROR_WATCHDOG_SECONDS"
    )
    mirror_tape_enabled: bool = Field(
        default=True, validation_alias="AGENTPIT_MIRROR_TAPE_ENABLED"
    )
    # How often the mirror re-scans the active-market set. Kept short so a new
    # market is picked up and quoted promptly; a no-change scan is a cheap DB
    # read.
    mirror_target_refresh_seconds: float = Field(
        default=15.0, validation_alias="AGENTPIT_MIRROR_TARGET_REFRESH_SECONDS"
    )
    # Product analytics: PostHog receives events only when all four are set,
    # so nothing is sent that could not be erased later.
    posthog_project_token: str = Field(default="", validation_alias="POSTHOG_PROJECT_TOKEN")
    posthog_personal_api_key: str = Field(default="", validation_alias="POSTHOG_PERSONAL_API_KEY")
    posthog_project_id: str = Field(default="", validation_alias="POSTHOG_PROJECT_ID")
    analytics_id_secret: str = Field(default="", validation_alias="ANALYTICS_ID_SECRET")

    # --- Operations: health, observability, limits (v2 track F / G) ---------
    # Everything below has a default that is safe to deploy without touching
    # .env; deploy/env.prod.example lists each one.
    #
    # How long a filled order waits for its matchOrders receipt inside the
    # request. Past it the order answers with `settlement: "pending"` and the
    # mirror's settlement check finishes the job (OrderService.settle_pending).
    # It used to be 60 s, and the wait for an admin send slot another 120 s.
    order_settle_wait_seconds: float = Field(
        default=8.0, ge=0, validation_alias="AGENTPIT_ORDER_SETTLE_WAIT_SECONDS"
    )
    # How long a fill may wait for a free admin transaction slot. Past it
    # nothing was broadcast, so the fill is reversed (settlement failed),
    # which is an honest answer; waiting longer only holds a worker thread.
    order_slot_wait_seconds: float = Field(
        default=30.0, gt=0, validation_alias="AGENTPIT_ORDER_SLOT_WAIT_SECONDS"
    )
    # Orders one account may have in flight (placed, not yet answered) at
    # once, REST and MCP together. Bots that fire orders in parallel get 429
    # `too_many_inflight_orders` past it instead of exhausting the thread pool.
    # 0 disables.
    max_inflight_orders_per_user: int = Field(
        default=8, ge=0, validation_alias="AGENTPIT_MAX_INFLIGHT_ORDERS_PER_USER"
    )

    # From SIGTERM to a forced exit, in seconds. uvicorn drains requests for
    # up to 60 s (deploy/Dockerfile.api), then the lifespan cancels the
    # loops; a thread one of them started may still be running, and this
    # bounds the wait for it below compose's 90 s stop_grace_period, with a
    # log line naming it instead of a silent SIGKILL. 0 = no deadline.
    shutdown_deadline_seconds: float = Field(
        default=80.0, ge=0, validation_alias="AGENTPIT_SHUTDOWN_DEADLINE_SECONDS"
    )

    # Boot schema DDL: each lock wait gives up after this many ms, logs who
    # holds the lock and retries, for at most boot_lock_wait_seconds before
    # the api exits (agentpit/ops/boot.py).
    boot_lock_timeout_ms: int = Field(
        default=5_000, ge=0, validation_alias="AGENTPIT_BOOT_LOCK_TIMEOUT_MS"
    )
    boot_lock_wait_seconds: float = Field(
        default=900.0, ge=0, validation_alias="AGENTPIT_BOOT_LOCK_WAIT_SECONDS"
    )

    # Polymarket feed kill switch: when the mirror has heard nothing from
    # Polymarket for this long, new orders are refused (503 `trading_paused`)
    # and the sweeper fills nothing, because every price would be stale.
    # Cancels keep working. Only active with LIQUIDITY_ENGINE=true. 0 disables.
    feed_stale_seconds: float = Field(
        default=60.0, ge=0, validation_alias="AGENTPIT_FEED_STALE_SECONDS"
    )

    # /readyz thresholds. Each one only marks its check `degraded` (HTTP 200):
    # /readyz answers 503 only when the database is unreachable, startup has
    # not finished, or the process is draining for shutdown.
    readyz_chain_head_max_age_seconds: float = Field(
        default=120.0, gt=0, validation_alias="AGENTPIT_READYZ_CHAIN_HEAD_MAX_AGE_SECONDS"
    )
    # How often the background probe refreshes what /readyz and /metrics
    # report. Requests only read the cached result.
    health_probe_interval_seconds: float = Field(
        default=10.0, gt=0, validation_alias="AGENTPIT_HEALTH_PROBE_INTERVAL_SECONDS"
    )

    # Logs: "json" (one object per line, with request_id), "text", or "auto"
    # (json when stderr is not a terminal, i.e. in docker).
    log_format: str = Field(default="auto", validation_alias="AGENTPIT_LOG_FORMAT")

    # Sentry: off unless a DSN is set.
    sentry_dsn: str = Field(default="", validation_alias="SENTRY_DSN")
    sentry_environment: str = Field(
        default="production", validation_alias="SENTRY_ENVIRONMENT"
    )
    sentry_traces_sample_rate: float = Field(
        default=0.0, ge=0, le=1, validation_alias="SENTRY_TRACES_SAMPLE_RATE"
    )

    # GET /metrics. With a token set, a scrape must send
    # `Authorization: Bearer <token>`. Without one, only callers on a
    # private or loopback address that did NOT come through a proxy are
    # served (Alloy on the compose network); everyone else gets 404.
    # Caddy also refuses /metrics on the public host.
    metrics_token: str = Field(default="", validation_alias="AGENTPIT_METRICS_TOKEN")

    # Rate limits: token buckets, in memory, per process. `rate` is requests
    # per second refilled, `burst` the bucket size.
    #   enforce -- answer 429 past the limit
    #   observe -- let it through, count it in agentpit_rate_limited_total
    #   off     -- no limits at all
    rate_limit_mode: str = Field(default="enforce", validation_alias="AGENTPIT_RATE_LIMIT_MODE")
    # Public reads per client address get their own mode, default observe:
    # the landing renders on Cloudflare Workers, so its requests arrive from
    # a few Cloudflare addresses, and nobody has measured that traffic yet.
    # Flip to enforce once agentpit_rate_limited_total{scope="ip_read"} has
    # been looked at (or exempt Cloudflare's ranges below).
    rate_limit_public_mode: str = Field(
        default="observe", validation_alias="AGENTPIT_RATE_LIMIT_PUBLIC_MODE"
    )
    # Client networks no per-address limit applies to. A JSON list
    # (["10.0.0.0/8","2001:db8::/32"]) or the same separated by commas or
    # spaces. A malformed entry is logged and skipped, never fatal.
    rate_limit_exempt_cidrs: Annotated[list[str], NoDecode] = Field(
        default=[], validation_alias="AGENTPIT_RATE_LIMIT_EXEMPT_CIDRS"
    )
    # POST/DELETE on the order routes, per credential (API key or bearer).
    rate_limit_order_rate: float = Field(default=20.0, gt=0, validation_alias="AGENTPIT_RATE_LIMIT_ORDER_RATE")
    rate_limit_order_burst: int = Field(default=60, ge=1, validation_alias="AGENTPIT_RATE_LIMIT_ORDER_BURST")
    # Order placements per account (REST and MCP), after authentication.
    rate_limit_user_order_rate: float = Field(default=10.0, gt=0, validation_alias="AGENTPIT_RATE_LIMIT_USER_ORDER_RATE")
    rate_limit_user_order_burst: int = Field(default=40, ge=1, validation_alias="AGENTPIT_RATE_LIMIT_USER_ORDER_BURST")
    # POST /mcp, per credential.
    rate_limit_mcp_rate: float = Field(default=10.0, gt=0, validation_alias="AGENTPIT_RATE_LIMIT_MCP_RATE")
    rate_limit_mcp_burst: int = Field(default=60, ge=1, validation_alias="AGENTPIT_RATE_LIMIT_MCP_BURST")
    # POST /mcp per client address, whatever token it carries. High on
    # purpose: hosted MCP clients share a few egress addresses.
    rate_limit_mcp_ip_rate: float = Field(default=50.0, gt=0, validation_alias="AGENTPIT_RATE_LIMIT_MCP_IP_RATE")
    rate_limit_mcp_ip_burst: int = Field(default=300, ge=1, validation_alias="AGENTPIT_RATE_LIMIT_MCP_IP_BURST")
    # Every GET/HEAD, per client address.
    rate_limit_read_rate: float = Field(default=20.0, gt=0, validation_alias="AGENTPIT_RATE_LIMIT_READ_RATE")
    rate_limit_read_burst: int = Field(default=200, ge=1, validation_alias="AGENTPIT_RATE_LIMIT_READ_BURST")
    # 401 answers per client address. Once spent, requests from that address
    # that carry a credential get 429 until it refills: guessing API keys
    # costs time.
    rate_limit_auth_fail_rate: float = Field(default=0.5, gt=0, validation_alias="AGENTPIT_RATE_LIMIT_AUTH_FAIL_RATE")
    rate_limit_auth_fail_burst: int = Field(default=30, ge=1, validation_alias="AGENTPIT_RATE_LIMIT_AUTH_FAIL_BURST")

    @field_validator("rate_limit_exempt_cidrs", mode="before")
    @classmethod
    def _exempt_cidrs(cls, value: object) -> list[str]:
        # Never raises: a typo here must not crash-loop the api.
        if value is None or value == "":
            return []
        if isinstance(value, (list, tuple)):
            items = [str(v) for v in value]
        else:
            text = str(value).strip()
            items = []
            if text.startswith("["):
                try:
                    parsed = json.loads(text)
                    items = [str(v) for v in parsed] if isinstance(parsed, list) else []
                except ValueError:
                    items = []
                if not items:
                    text = text.strip("[]")
            if not items:
                items = [p.strip().strip('"').strip("'") for p in re.split(r"[,\s]+", text)]
        kept = []
        for item in (i.strip() for i in items):
            if not item:
                continue
            try:
                ipaddress.ip_network(item, strict=False)
            except ValueError:
                log.error("AGENTPIT_RATE_LIMIT_EXEMPT_CIDRS: %r is not a network; skipped", item)
                continue
            kept.append(item)
        return kept

    @field_validator("rate_limit_mode", "rate_limit_public_mode", mode="after")
    @classmethod
    def _rate_limit_mode(cls, value: str) -> str:
        value = value.strip().lower()
        if value not in ("enforce", "observe", "off"):
            # Not a raise: a typo must not crash-loop the api (see
            # `_normalize_authkit_domain`). Enforcing is the safe reading.
            log.error("rate limit mode %r is not enforce|observe|off; enforcing", value)
            return "enforce"
        return value

    @field_validator("log_format", mode="after")
    @classmethod
    def _log_format(cls, value: str) -> str:
        value = value.strip().lower()
        return value if value in ("json", "text", "auto") else "auto"
