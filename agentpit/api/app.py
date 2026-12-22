import asyncio
import itertools
import logging
import time
from collections.abc import Callable
from contextlib import asynccontextmanager, nullcontext
from urllib.parse import urlsplit

import httpx
import psycopg
from fastapi import FastAPI

from agentpit.api.deps import (
    get_agent_accounts,
    get_current_user,
    get_db_session,
    get_google_verifier,
    get_jwt_coder,
    get_onchain_admin,
    get_settings,
    get_workos_client,
)
from agentpit.api.exception_handlers import internal_error, register_exception_handlers
from agentpit.api.mcp_server import McpEndpoint
from agentpit.api.contract import APP_INFO, include_routers
from agentpit.api.http_cache import HttpCacheMiddleware
from agentpit.api.snapshot_fastpath import SnapshotFastPathMiddleware
from agentpit.api.routes import leaderboard as leaderboard_routes
from agentpit.api.routes import live
from agentpit.auth.authkit_tokens import (
    AuthKitVerifier,
    authkit_jwks_url,
    remote_jwks_resolver,
)
from agentpit.auth.dependencies import make_current_user_dep
from agentpit.auth.google import GoogleTokenVerifier
from agentpit.auth.jwt import JwtCoder
from agentpit.auth.mcp_tokens import AgentVerifier
from agentpit.auth.workos_client import build_workos_client
from agentpit.config import Settings
from agentpit.db.session import DbSession
from agentpit.db.table_create import TableCreate
from agentpit.db.table_read import TableRead
from agentpit.db.table_write import TableWrite
from agentpit.onchain.admin import OnchainAdmin
from agentpit.onchain.contracts import Contracts
from agentpit.onchain.deployment import ANVIL_CHAIN_ID, Deployment, is_disposable_chain
from agentpit.onchain.web3_client import Web3Client
from agentpit.liquidity import feed
from agentpit.liquidity.house_accounts import HouseAccountProvisioner
from agentpit.liquidity.mirror import MirrorEngine
from agentpit.liquidity.supervise import supervise
from agentpit.polymarket.polymarket_sync import (
    POLYMARKET_GAMMA_URL,
    CoveragePolicy,
    attach_teams,
    walk_admissions,
)
from agentpit.services.account_service import AccountService
from agentpit.services.agent_accounts import AgentAccounts
from agentpit.services.agent_desk import AgentDesk
from agentpit.services.agent_profile import PROFILES
from agentpit.services.auth_service import AuthService
from agentpit.services.competition_service import FOLDER, CompetitionService
from agentpit.services.event_service import EventService
from agentpit.services.board_service import SNAPSHOT as MARKETS_BOARD
from agentpit.services.board_service import BoardService
from agentpit.services.competition_service import RACES
from agentpit.services.leaderboard_service import BOARD, LeaderboardService, drain
from agentpit.services.market_service import ChainTask, sweep
from agentpit.services.order_service import OrderService
from agentpit.services import product_events
from agentpit.ops import boot, lifecycle, logs, metrics, sentry, wiring
from agentpit.ops.errors import UnhandledErrorMiddleware

log = logging.getLogger(__name__)

_LEADERBOARD_TICK_SECONDS = 2
_CATALOG_SECONDS = 30
_FULL_WALK_EVERY = 20


def _configure_root_logging(settings: Settings) -> None:
    logs.configure(settings.log_format)
    sentry.init(settings)


async def _admin_gas_loop(admin: OnchainAdmin, settings: Settings) -> None:
    """Re-read the admin wallet for the gas breaker, and shout while it is low.

    The breaker (AdminTxSender) refuses sponsored sends below the stop
    level; this loop is what keeps its figure fresh and what a person
    reading the logs sees. There is no alerting beyond the logs.
    """
    while True:
        try:
            balance, state = await asyncio.to_thread(admin.refresh_admin_gas)
            if state in ("low", "paused"):
                log.error(
                    "ADMIN GAS %s: the admin wallet holds %.6f native (alarm %d gas, stop %d gas); %s",
                    state.upper(), balance / 1e18,
                    settings.admin_gas_alarm_gas, settings.admin_gas_stop_gas,
                    "sponsored sends are REFUSED" if state == "paused" else "refill it soon",
                )
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("admin gas check failed")
        await asyncio.sleep(settings.admin_gas_check_interval_seconds)


def _start_admin_gas_loop(
    admin: OnchainAdmin, settings: Settings
) -> asyncio.Task | None:
    """Start `_admin_gas_loop`, or say loudly that it is off.

    An interval of 0 disables the loop, and the loop is the only thing that
    ever reads the admin balance: without it the balance stays unknown, and
    unknown means allowed, so a configured stop level would never fire. That is
    a breaker silently off, which is worse than one the operator chose to turn
    off, so it is a WARNING.
    """
    if settings.admin_gas_check_interval_seconds > 0:
        return asyncio.create_task(_admin_gas_loop(admin, settings))
    if settings.admin_gas_stop_gas > 0:
        log.warning(
            "Admin gas loop is OFF (AGENTPIT_ADMIN_GAS_CHECK_INTERVAL_SECONDS=0) but "
            "the stop level is %d gas: the admin balance is never read, so the "
            "breaker can never trip and sponsored sends are NEVER refused. Set the "
            "interval above 0, or AGENTPIT_ADMIN_GAS_STOP_GAS=0 to turn the breaker "
            "off on purpose.",
            settings.admin_gas_stop_gas,
        )
    return None


def _carried(db: DbSession) -> set[str]:
    with db.read() as conn:
        return TableRead.polymarket_condition_ids(conn)


async def _catalog_loop(
    db: DbSession, policy: CoveragePolicy, chain: ChainTask
) -> None:
    started = time.time()
    for step in ("walk", "sweep"):
        metrics.CATALOG_LAST_SUCCESS.labels(step).set(started)
    with httpx.Client(base_url=POLYMARKET_GAMMA_URL, timeout=20) as gamma:
        matching: set[str] | None = None
        for tick in itertools.count():
            full = tick % _FULL_WALK_EVERY == 0
            carried: set[str] | None = None
            try:
                carried = set() if full else await asyncio.to_thread(_carried, db)
                begun = time.monotonic()
                admitted = await asyncio.to_thread(walk_admissions, gamma, policy, carried)
                metrics.CATALOG_PASS.labels("walk").set(time.monotonic() - begun)
                chain.admit(admitted)
                metrics.CATALOG_LAST_SUCCESS.labels("walk").set(time.time())
                if full:
                    matching = {m.condition for m in admitted}
            except Exception:
                log.exception("Admission walk failed")
            if matching is not None and carried is not None and not full:
                metrics.POLYMARKET_MATCHING.set(len(matching))
                metrics.POLYMARKET_MATCHING_SYNCED.set(len(matching & carried))
            try:
                await asyncio.to_thread(attach_teams, db, gamma)
            except Exception:
                log.exception("Team fetch failed")
            try:
                begun = time.monotonic()
                swept = await asyncio.to_thread(sweep, db, gamma, chain.resolve)
                metrics.CATALOG_PASS.labels("sweep").set(time.monotonic() - begun)
                if swept:
                    metrics.CATALOG_LAST_SUCCESS.labels("sweep").set(time.time())
            except Exception:
                log.exception("Sweep failed")
            await asyncio.sleep(_CATALOG_SECONDS)


def _run_order_cleanup(db: DbSession, settings: Settings) -> None:
    now = int(time.time())
    with db.write() as conn:
        TableWrite.expire_due_orders(conn, now)
        TableWrite.purge_idempotency_keys(
            conn, now - settings.idempotency_key_retention_seconds
        )
    # Apart, so a partition lock that is not granted in time rolls back
    # only itself: the next pass, a minute on, tries again.
    try:
        with db.write() as conn:
            for name in TableWrite.rotate_tape_partitions(conn, now):
                log.info("Dropped tape partition %s, past the retention", name)
    except psycopg.errors.LockNotAvailable:
        log.info("Tape partitions not rotated: their lock was busy, retrying next pass")


def _start_product_events(db_session: DbSession, settings: Settings) -> asyncio.Task | None:
    """Derive and forward product events once PostHog is fully configured."""
    required = (
        settings.posthog_project_token,
        settings.posthog_personal_api_key,
        settings.posthog_project_id,
        settings.analytics_id_secret,
    )
    if not any(required):
        return None
    if not all(required):
        log.error(
            "Product events are not forwarded: set POSTHOG_PROJECT_TOKEN, POSTHOG_PERSONAL_API_KEY, "
            "POSTHOG_PROJECT_ID and ANALYTICS_ID_SECRET together"
        )
        return None
    forwarder = product_events.Forwarder(
        db_session,
        project_token=settings.posthog_project_token,
        personal_api_key=settings.posthog_personal_api_key,
        project_id=settings.posthog_project_id,
        id_secret=settings.analytics_id_secret,
    )
    log.info("Forwarding product events to PostHog")
    return asyncio.create_task(supervise("product events", forwarder.run))


async def _order_cleanup_loop(db: DbSession, settings: Settings) -> None:
    while True:
        try:
            await asyncio.to_thread(_run_order_cleanup, db, settings)
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("Order cleanup failed")
        await asyncio.sleep(settings.order_cleanup_interval_seconds)


def _run_leaderboard_tick(service, engine_enabled: bool) -> tuple[int, int]:
    """One pass: value, thin, scan transfers. Each step runs whatever the
    others did -- a failed valuation or thinning must not skip the scan, or no
    competition could turn final -- and a failed one counts as 0."""
    written = deleted = 0
    if feed.ready(engine_enabled):
        try:
            written = service.take_snapshot()
        except Exception:
            log.exception("Leaderboard valuation failed")
    try:
        deleted = service.thin_snapshots(int(time.time()))
    except Exception:
        log.exception("Leaderboard thinning failed")
    try:
        service.exclude_peer_transfers()
    except Exception:
        log.exception("Peer-transfer scan failed: competitions cannot turn final until it succeeds")
    return written, deleted


async def _leaderboard_loop(service: LeaderboardService, settings: Settings) -> None:
    next_pass = 0.0
    while True:
        try:
            touched = drain()
            if touched:
                try:
                    await asyncio.to_thread(service.take_snapshot, touched)
                except asyncio.CancelledError:
                    raise
                except Exception:
                    log.exception("Leaderboard valuation of touched accounts failed")
            if time.monotonic() >= next_pass:
                next_pass = time.monotonic() + settings.leaderboard_interval_seconds
                written, deleted = await asyncio.to_thread(
                    _run_leaderboard_tick, service, settings.liquidity_engine_enabled
                )
                log.info(
                    "Leaderboard tick: %d accounts valued, %d snapshots thinned",
                    written,
                    deleted,
                )
        except asyncio.CancelledError:
            raise
        except Exception:
            log.exception("Leaderboard tick failed")
        await asyncio.sleep(_LEADERBOARD_TICK_SECONDS)


#: How often the snapshot loop looks for a due snapshot. Each refresh is a
#: no-op until its snapshot is due, so this bounds how late past its expiry
#: (or a race's phase turn) a rebuild starts.
_SNAPSHOT_POLL_SECONDS = 1.0


async def _snapshot_loop(jobs: "list[tuple[str, Callable[[], None]]]") -> None:
    """Keep every public snapshot fresh, one rebuild at a time: the first
    pass is the pre-warm, later ones rebuild whatever came due. One failing
    leaves the others running and its previous build served."""
    while True:
        for name, refresh in jobs:
            try:
                await asyncio.to_thread(refresh)
            except asyncio.CancelledError:
                raise
            except Exception:
                log.exception("Refreshing the %s snapshot failed", name)
        await asyncio.sleep(_SNAPSHOT_POLL_SECONDS)


def _start_snapshot_refresh(
    db_session: DbSession, onchain_admin: OnchainAdmin, settings: Settings
) -> asyncio.Task | None:
    """Pre-warm the public snapshots and keep them fresh, and switch their
    reads to serve-stale: from here no GET rebuilds one inline."""
    if not settings.snapshot_refresh_enabled:
        log.warning("Snapshot refresh is OFF: an expired board, race or /stats rebuilds inside a request")
        return None
    accounts = AccountService(db_session, onchain_admin, min_claim_micro=settings.min_claim_micro)
    board = LeaderboardService(db_session, onchain_admin, accounts, settings)
    races = CompetitionService(db_session, accounts, settings)
    markets = BoardService(db_session, board, settings)
    jobs: list[tuple[str, Callable[[], None]]] = [
        ("leaderboard", board.refresh_board),
        ("stats", lambda: leaderboard_routes.refresh_stats(db_session)),
        ("races", races.refresh_races),
        ("markets board", markets.refresh),
    ]
    for snapshot in (BOARD, RACES, leaderboard_routes.STATS, MARKETS_BOARD, PROFILES):
        snapshot.serve_stale()
    return asyncio.create_task(supervise("snapshots", lambda: _snapshot_loop(jobs)))


async def _competition_loop(service: CompetitionService) -> None:
    while True:
        await asyncio.to_thread(service.tick, int(time.time()))
        await asyncio.sleep(_LEADERBOARD_TICK_SECONDS)


def _warn_if_simulated_on_durable_chain(settings: Settings, chain_id: int) -> None:
    """AGENTPIT_SIMULATED_CHAIN=true outside anvil is ignored (see
    `is_disposable_chain`), but it is still a wrong config worth a loud line."""
    if settings.simulated_chain and not is_disposable_chain(chain_id):
        log.error(
            "AGENTPIT_SIMULATED_CHAIN=true is IGNORED on chain %d: re-running "
            "onboarding on login is only for a disposable anvil (%d). Set it to false.",
            chain_id, ANVIL_CHAIN_ID,
        )


#: What AGENTPIT_ADMIN_TOKEN is when nobody set it: the default, the
#: template's placeholder, or a blank line.
_UNSET_ADMIN_TOKENS = {"", "CHANGE_ME", "dev-admin-token"}
_MIN_ADMIN_TOKEN_LEN = 32


def _check_admin_token(settings: Settings, chain_id: int) -> None:
    """Refuse to serve the operator routes behind a guessable token.

    Every /admin and market-lifecycle route trusts this one value, and anyone
    can send the header. A local anvil keeps the default so that a dev
    checkout and the test suite start without setting one.
    """
    token = settings.admin_token.strip()
    if token not in _UNSET_ADMIN_TOKENS and len(token) >= _MIN_ADMIN_TOKEN_LEN:
        return
    if is_disposable_chain(chain_id):
        log.warning(
            "admin_token is unset or short: accepted on a local anvil only, "
            "the API refuses to start with it on any other chain"
        )
        return
    raise RuntimeError(
        "AGENTPIT_ADMIN_TOKEN is unset, a placeholder or shorter than "
        f"{_MIN_ADMIN_TOKEN_LEN} characters; generate one with `openssl rand -hex 32`"
    )


def _build_onchain_admin(settings: Settings) -> OnchainAdmin:
    if not settings.deployment_path.exists():
        raise RuntimeError(
            f"on-chain deployment file {settings.deployment_path} not found — "
            "run scripts/run_node.sh && scripts/deploy_exchange.sh first"
        )
    deployment = Deployment.load(settings.deployment_path)
    client = Web3Client(settings, deployment)
    client.verify_chain()
    _check_admin_token(settings, deployment.chain_id)
    _warn_if_simulated_on_durable_chain(settings, deployment.chain_id)
    contracts = Contracts(client.web3, deployment)
    log.info(
        "on-chain stack ready: usd=%s faucet=%s exchange=%s",
        deployment.usd,
        deployment.faucet,
        deployment.exchange,
    )
    return OnchainAdmin(client, contracts)


def _claim_admin_key(database_url: str, admin_address: str) -> psycopg.Connection:
    conn = psycopg.connect(database_url, autocommit=True)
    if conn.execute(
        "SELECT pg_try_advisory_lock(hashtextextended(%s, 0))", (admin_address,)
    ).fetchone() != (True,):
        conn.close()
        raise RuntimeError(
            f"admin key {admin_address} is held by another AgentPit API on this "
            "database; stop that one first"
        )
    return conn


def create_app(settings: Settings | None = None) -> FastAPI:
    settings = settings or Settings()
    _configure_root_logging(settings)

    db_session = DbSession(
        settings.database_url,
        min_size=settings.pool_min_size,
        max_idle=settings.pool_max_idle,
        create_tables=False,
        statement_timeout_ms=settings.db_statement_timeout_ms,
        idle_in_transaction_timeout_ms=settings.db_idle_in_transaction_timeout_ms,
    )
    coder = JwtCoder(settings)
    onchain_admin = _build_onchain_admin(settings)
    # One verifier per app, for the same reason as the Google one below: the
    # resolver wraps a PyJWKClient that caches the JWKS, and a per-request
    # instance would re-fetch it from api.workos.com on every request. Building
    # it opens no connection -- the fetch is lazy, on the first token seen.
    authkit_verifier = (
        AuthKitVerifier(
            client_id=settings.workos_client_id,
            key_resolver=remote_jwks_resolver(authkit_jwks_url(settings.workos_client_id)),
        )
        if settings.workos_client_id
        else None
    )
    current_user_fn = make_current_user_dep(authkit_verifier)
    # One verifier per app: it caches Google's signing keys, and a per-request
    # instance would re-fetch them on every sign-in.
    google_verifier = (
        GoogleTokenVerifier(settings.google_client_id)
        if settings.google_client_id
        else None
    )
    if google_verifier is None:
        # Said out loud because the failure is otherwise invisible: with no
        # client id the button is absent and the endpoint 503s, which looks
        # exactly like a deploy that forgot the variable. It is one.
        log.info("Google sign-in disabled (set GOOGLE_CLIENT_ID to enable)")
    # One client per app, like the verifier above: it owns an httpx.Client with
    # its own connection pool, and a per-request instance would open a new TLS
    # connection to api.workos.com for every code mailed.
    workos_client = build_workos_client(settings)
    if workos_client is None or authkit_verifier is None:
        # log.error, not a raise. Since the cutover WorkOS is the ONLY way to
        # sign in, so this is not the minor gap the Google line above is -- but
        # raising here would stop the app serving `X-API-Key` traffic too, and
        # the trading bots authenticate with an api_key that has nothing to do
        # with WorkOS. Taking their `/order` down to protest a sign-in
        # misconfiguration would turn a bad deploy into a worse one.
        #
        # Compose cannot catch this for us: on the api side these arrive
        # through `env_file`, which has no `:?` form. The UI half IS gated, in
        # deploy/docker-compose.prod.yml.
        log.error(
            "WorkOS is not configured (WORKOS_API_KEY / WORKOS_CLIENT_ID): "
            "NOBODY CAN SIGN IN -- /auth/code and /auth/session 503 and AuthKit "
            "sessions are rejected. X-API-Key traffic is unaffected."
        )

    accounts = AgentAccounts(
        db_session, AuthService(db_session, coder, onchain_admin, settings)._onboard_new_account
    )
    mcp_endpoint: McpEndpoint | None = None
    if workos_client is not None and settings.workos_authkit_domain.startswith("https://"):
        try:
            mcp_url = urlsplit(settings.mcp_url)
            if mcp_url.netloc and mcp_url.path.strip("/"):
                verifier = AgentVerifier(
                    issuer=settings.workos_authkit_domain,
                    resource=settings.mcp_url,
                    resolve=remote_jwks_resolver(f"{settings.workos_authkit_domain}/oauth2/jwks"),
                    workos=workos_client,
                    accounts=accounts,
                    db=db_session,
                )
                desk = AgentDesk(db_session, onchain_admin, settings)
                mcp_endpoint = McpEndpoint(settings, verifier, accounts, desk)
        except ValueError:
            pass
    if mcp_endpoint is None:
        log.error(
            "/mcp is off: it needs WORKOS_API_KEY, WORKOS_CLIENT_ID, an https "
            "WORKOS_AUTHKIT_DOMAIN and an http(s) AGENTPIT_MCP_URL with a host "
            "and a path. The REST API is unaffected."
        )

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        # First, so /readyz answers 503 "starting" (not a dead socket) and a
        # SIGTERM during the slow boot below is seen.
        health_task, restore_signals = wiring.start_background(health_probe, settings)
        admin_key = _claim_admin_key(
            settings.database_url, onchain_admin.oracle_address
        )
        def _schema(conn) -> None:
            TableCreate.create_all_tables(conn)
            TableCreate.migrate_markets(conn, onchain_admin.oracle_address)
            for workos_id in TableRead.unnamed_owners(conn):
                TableWrite.ensure_owner(conn, workos_id)
            CompetitionService.sync(conn, FOLDER, int(time.time()))

        # Bounded lock waits, retried with a loud log: a backup's pg_dump
        # must not turn a deploy into a silent hang (agentpit/ops/boot.py).
        await asyncio.to_thread(
            boot.run_boot_ddl,
            db_session,
            _schema,
            lock_timeout_ms=settings.boot_lock_timeout_ms,
            max_wait_seconds=settings.boot_lock_wait_seconds,
        )
        try:
            wrapped = EventService(db_session).ensure_singleton_events_for_orphans()
            if wrapped:
                log.info("Wrapped %d orphan market(s) in singleton events", wrapped)
        except Exception:
            log.exception("orphan-market auto-wrap failed at startup")

        sync_tasks: list[asyncio.Task] = []
        if settings.sync_enabled:
            policy = CoveragePolicy.from_settings(settings)
            log.info("Polymarket sync enabled: %s", policy)
            chain = ChainTask(db_session, onchain_admin, settings)
            sync_tasks = [
                asyncio.create_task(
                    supervise(
                        "catalog", lambda: _catalog_loop(db_session, policy, chain)
                    )
                ),
                asyncio.create_task(supervise("chain", chain.run)),
                asyncio.create_task(supervise("redeem", chain.run_redeem)),
            ]
        else:
            log.info("Polymarket sync disabled (set SYNC=true to enable)")

        leaderboard_tasks: list[asyncio.Task] = []
        if settings.leaderboard_enabled:
            log.info(
                "Leaderboard loop enabled (interval=%ds)",
                settings.leaderboard_interval_seconds,
            )
            account_service = AccountService(
                db_session, onchain_admin, min_claim_micro=settings.min_claim_micro
            )
            leaderboard_service = LeaderboardService(
                db_session, onchain_admin, account_service, settings
            )
            # Before the first request, not in the loop: the first board read
            # builds a snapshot it serves for 30 s, and the first pass waits
            # for the mirror's books and then reads every account's chain.
            try:
                restored = await asyncio.to_thread(leaderboard_service.restore_holdings)
                log.info("Restored the saved holdings of %d accounts", restored)
            except Exception:
                log.exception("Restoring saved holdings failed; the valuation pass refills them")
            competition_service = CompetitionService(
                db_session, account_service, settings
            )
            leaderboard_tasks = [
                # Supervised like every other loop: a bare task that died
                # would stop valuations and the board silently.
                asyncio.create_task(
                    supervise(
                        "leaderboard",
                        lambda: _leaderboard_loop(leaderboard_service, settings),
                    )
                ),
                asyncio.create_task(
                    supervise("competitions", lambda: _competition_loop(competition_service))
                ),
            ]
        else:
            log.warning(
                "Leaderboard loop disabled (set AGENTPIT_LEADERBOARD_ENABLED=true "
                "to enable) -- the public board will stay permanently empty, and "
                "an empty board looks identical to one nobody has traded on yet"
            )

        mirror_tasks: list[asyncio.Task] = []
        if settings.liquidity_engine_enabled:
            log.info("Liquidity engine enabled")
            house = await asyncio.to_thread(
                HouseAccountProvisioner(
                    db_session, onchain_admin, settings
                ).ensure_provisioned
            )
            with db_session.write() as conn:
                dropped = TableWrite.delete_house_orders(conn, house.api_key)
            if dropped:
                log.info("Deleted %d unmatched house order rows", dropped)
            mirror_engine = MirrorEngine(
                db_session, settings, OrderService(db_session, onchain_admin, settings)
            )
            feed.HOUSE = feed.House(house, mirror_engine.state)
            # Supervised, not fire-and-forget: on 2026-09-02 the bare feed
            # task stopped and no new market was mirrored for 16 days (543 on
            # empty books). The staleness probe is what catches a hang, which
            # restart-on-exit alone cannot. Cancelling a supervisor cancels
            # and awaits its child, so the shutdown loop below still works.
            mirror_tasks = [
                asyncio.create_task(
                    supervise(
                        "mirror feed",
                        mirror_engine.run_feed,
                        is_stale=mirror_engine.feed_is_stale,
                    )
                ),
                asyncio.create_task(supervise("mirror house", mirror_engine.run_house)),
                asyncio.create_task(supervise("mirror tape", mirror_engine.run_tape)),
            ]
        else:
            log.info("Liquidity mirror disabled (set LIQUIDITY_ENGINE=true to enable)")

        log.info(
            "Order cleanup enabled (every %.0fs): expires due GTD orders",
            settings.order_cleanup_interval_seconds,
        )
        order_cleanup_task: asyncio.Task | None = asyncio.create_task(
            supervise("order cleanup", lambda: _order_cleanup_loop(db_session, settings))
        )
        live_task = asyncio.create_task(supervise("live", live.run))
        snapshot_task = _start_snapshot_refresh(db_session, onchain_admin, settings)
        analytics_task = _start_product_events(db_session, settings)

        # Started after house provisioning on purpose: provisioning is a run of
        # sponsored sends, and a first refresh that finds the admin low must
        # not be what makes startup refuse them.
        admin_gas_task = _start_admin_gas_loop(onchain_admin, settings)

        try:
            async with mcp_endpoint.running() if mcp_endpoint else nullcontext():
                wiring.mark_started()
                yield
        finally:
            # Draining already started on SIGTERM; this covers a shutdown that
            # came another way (a TestClient exit, a lifespan error).
            lifecycle.start_draining("lifespan shutdown")
            for task in (
                health_task,
                snapshot_task,
                *leaderboard_tasks,
                order_cleanup_task,
                live_task,
                analytics_task,
                admin_gas_task,
                *sync_tasks,
                *mirror_tasks,
            ):
                if task is None:
                    continue
                task.cancel()
                try:
                    await task
                except asyncio.CancelledError:
                    pass
            feed.HOUSE = None
            for snapshot in (BOARD, RACES, leaderboard_routes.STATS, PROFILES):
                snapshot.serve_stale(False)
            admin_key.close()
            restore_signals()
            lifecycle.reset()
            # The pool is intentionally NOT closed here: a psycopg pool is
            # terminal once closed, and tests reuse the singleton app across
            # many TestClient lifespans. The pool is released by the test
            # harness (conftest session registry) or on process exit.

    app = FastAPI(**APP_INFO, lifespan=lifespan)
    app.dependency_overrides[get_db_session] = lambda: db_session
    app.dependency_overrides[get_settings] = lambda: settings
    app.dependency_overrides[get_jwt_coder] = lambda: coder
    app.dependency_overrides[get_onchain_admin] = lambda: onchain_admin
    app.dependency_overrides[get_google_verifier] = lambda: google_verifier
    app.dependency_overrides[get_workos_client] = lambda: workos_client
    app.dependency_overrides[get_current_user] = current_user_fn
    app.dependency_overrides[get_agent_accounts] = lambda: accounts

    # Innermost (added first): every middleware wiring.install adds wraps
    # it, so a 304 still carries CORS headers, a request id and metrics.
    app.add_middleware(HttpCacheMiddleware)
    # Inside everything wiring.install adds, like the cache layer: a repeated
    # snapshot GET is answered here without a worker thread.
    app.add_middleware(SnapshotFastPathMiddleware)
    # Outside both, inside everything wiring.install adds: a bug anywhere
    # below becomes the 500 envelope here, which then still passes through
    # CORS and the request context on its way out (agentpit/ops/errors.py).
    app.add_middleware(UnhandledErrorMiddleware, respond=internal_error)
    register_exception_handlers(app)
    # Middleware (request ids, metrics, CORS, rate limits), the 429/503
    # handlers and /healthz, /readyz, /metrics: agentpit/ops/wiring.py.
    health_probe = wiring.install(
        app,
        settings,
        db=db_session,
        admin=onchain_admin,
        mcp_path=urlsplit(settings.mcp_url).path if mcp_endpoint else None,
    )

    include_routers(app)
    if mcp_endpoint:
        app.router.routes.extend(mcp_endpoint.routes)

    return app
