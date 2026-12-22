"""Prometheus metrics: one registry for the process, served at GET /metrics.

Request metrics are labelled by the matched ROUTE TEMPLATE (`/markets/{id}`),
never the raw path: a raw path turns every market id into its own series and
the registry grows without bound. Requests no route matched share the label
`unmatched`.

The gauges about the system (feed age, chain head, gas, backlog, snapshots,
markets) are set by the health probe (`agentpit.ops.health`) or where the
work already happens, so a scrape never does I/O of its own.

Alert rules live in deploy/prometheus/alerts.yml and read these names; rename
one here and the rule silently stops firing, so change both together.
"""
from prometheus_client import (
    CollectorRegistry,
    Counter,
    Gauge,
    Histogram,
    disable_created_metrics,
    generate_latest,
)
from prometheus_client import CONTENT_TYPE_LATEST

# No `*_created` series: nothing reads them, and they double every counter.
disable_created_metrics()

REGISTRY = CollectorRegistry(auto_describe=True)

# Buckets reach 60 s on purpose: an order waiting on the chain is exactly the
# slow tail we need to see, and the default 10 s top would hide it.
_LATENCY_BUCKETS = (0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10, 30, 60)

REQUESTS = Counter(
    "agentpit_http_requests_total",
    "HTTP requests answered, by route template, method and status class.",
    ["route", "method", "status"],
    registry=REGISTRY,
)
LATENCY = Histogram(
    "agentpit_http_request_duration_seconds",
    "Time to the response's first byte, by route template and method.",
    ["route", "method"],
    buckets=_LATENCY_BUCKETS,
    registry=REGISTRY,
)
SERVER_ERRORS = Counter(
    "agentpit_http_5xx_total",
    "Responses with a 5xx status, by route template.",
    ["route"],
    registry=REGISTRY,
)
IN_FLIGHT = Gauge(
    "agentpit_http_requests_in_flight",
    "Requests being handled right now (streams included).",
    registry=REGISTRY,
)
HTTP_ERROR_RESPONSES = Counter(
    "agentpit_http_error_responses_total",
    "Responses with a 4xx or 5xx status, by route template and the error "
    "envelope's code (http_<status> when no handler named one).",
    ["route", "code"],
    registry=REGISTRY,
)

# Errors (agentpit/ops/errors.py). Every boundary's series exists from start,
# at 0: Prometheus sees no increase in a series that is born at 1, so an
# alert on the first bug after a restart would never fire.
BOUNDARIES = ("http", "mcp", "loop", "task", "thread", "process")
UNHANDLED_ERRORS = Counter(
    "agentpit_unhandled_errors_total",
    "Unexpected exceptions (bugs), each counted once by the boundary that "
    "caught it and logged there once at ERROR with its traceback.",
    ["boundary"],
    registry=REGISTRY,
)
for _boundary in BOUNDARIES:
    UNHANDLED_ERRORS.labels(_boundary)
LOG_MESSAGES = Counter(
    "agentpit_log_messages_total",
    "Log lines at WARNING and above, by level and logger. A retelling the "
    "log-once filter dropped is not counted.",
    ["level", "logger"],
    registry=REGISTRY,
)

# MCP tool calls (agentpit/api/mcp_server.py). A failed call still answers
# HTTP 200, with isError, so the request metrics above count it as a
# success; these count it by its code. `tool` is a registered tool's name,
# or `unknown` for any other name a caller sends. Every tool's series starts
# at 0 for `ok` and for each code an alert reads (deploy/prometheus/alerts.yml).
MCP_TOOLS = (
    "search_markets", "get_market", "portfolio", "trade", "cancel",
    "top_up", "rename", "enroll", "leaderboard",
)
MCP_FAILURE_CODES = ("internal_error", "db_timeout", "unavailable")
MCP_TOOL_CALLS = Counter(
    "agentpit_mcp_tool_calls_total",
    "MCP tool calls by tool and outcome: ok, the error's code (as REST "
    "would answer it), protocol_error (a JSON-RPC error instead of a "
    "result) or cancelled (the call was cancelled, e.g. the client left).",
    ["tool", "code"],
    registry=REGISTRY,
)
MCP_TOOL_DURATION = Histogram(
    "agentpit_mcp_tool_duration_seconds",
    "Time an MCP tool call took, whatever its outcome, by tool.",
    ["tool"],
    buckets=_LATENCY_BUCKETS,
    registry=REGISTRY,
)
for _tool in MCP_TOOLS:
    MCP_TOOL_DURATION.labels(_tool)
    for _code in ("ok", *MCP_FAILURE_CODES):
        MCP_TOOL_CALLS.labels(_tool, _code)

RATE_LIMITED = Counter(
    "agentpit_rate_limited_total",
    "Requests over a rate limit. mode=observe ones were let through.",
    ["scope", "mode"],
    registry=REGISTRY,
)
UNATTRIBUTED = Counter(
    "agentpit_unattributed_requests_total",
    "Requests whose client address is the proxy's own network (the real "
    "caller was not recovered); per-address limits skip them. Should be 0.",
    registry=REGISTRY,
)
INFLIGHT_ORDER_REFUSED = Counter(
    "agentpit_inflight_orders_refused_total",
    "Orders refused because the account already had too many in flight.",
    registry=REGISTRY,
)
ORDER_SETTLEMENT = Counter(
    "agentpit_order_settlement_total",
    "Fills by how settlement stood when the order answered: confirmed, "
    "pending (left to the settlement check) or failed.",
    ["outcome"],
    registry=REGISTRY,
)
for _outcome in ("confirmed", "pending", "failed"):
    ORDER_SETTLEMENT.labels(_outcome)
TRADING_PAUSED = Counter(
    "agentpit_trading_paused_refusals_total",
    "Orders refused by the Polymarket-feed kill switch.",
    registry=REGISTRY,
)

FEED_AGE = Gauge(
    "agentpit_feed_age_seconds",
    "Seconds since the Polymarket feed last delivered an event (-1: never, "
    "or the mirror is off).",
    registry=REGISTRY,
)
FEED_STALLED = Gauge(
    "agentpit_feed_stalled",
    "1 while the feed kill switch is refusing orders.",
    registry=REGISTRY,
)
CHAIN_HEAD_AGE = Gauge(
    "agentpit_chain_head_age_seconds",
    "Seconds between now and the latest block's timestamp (-1: unreachable).",
    registry=REGISTRY,
)
CHAIN_HEAD = Gauge(
    "agentpit_chain_head_block",
    "Latest block number seen.",
    registry=REGISTRY,
)
ADMIN_GAS_BALANCE = Gauge(
    "agentpit_admin_gas_balance_wei",
    "Admin wallet native balance as last read (-1: not read yet).",
    registry=REGISTRY,
)
ADMIN_GAS_STATE = Gauge(
    "agentpit_admin_gas_state",
    "Admin gas breaker: 0 ok, 1 low (alarm), 2 paused (sponsored sends "
    "refused), -1 unknown.",
    registry=REGISTRY,
)
SETTLEMENT_BACKLOG = Gauge(
    "agentpit_settlement_backlog",
    "Trades whose settlement is still PENDING.",
    registry=REGISTRY,
)
SETTLEMENT_OLDEST_AGE = Gauge(
    "agentpit_settlement_oldest_pending_age_seconds",
    "Age of the oldest PENDING settlement (0 when there is none).",
    registry=REGISTRY,
)
# Markets (agentpit.ops.health, from the mirror's targets: no I/O).
MARKETS_SYNCED = Gauge(
    "agentpit_markets_synced",
    "Polymarket markets the house mirrors now: active, carried from "
    "Polymarket, not excluded (-1: the mirror is off).",
    registry=REGISTRY,
)
MARKETS_TRADABLE = Gauge(
    "agentpit_markets_tradable",
    "Of those, markets whose YES book has both bids and asks now (-1: the "
    "mirror is off).",
    registry=REGISTRY,
)
MARKETS_CREATED = Counter(
    "agentpit_markets_created_total",
    "Markets created from Polymarket admissions.",
    registry=REGISTRY,
)
# The catalog loop (agentpit.api.app). Both steps start at the loop's start,
# so a step that never succeeds goes stale from there; no series without SYNC.
CATALOG_LAST_SUCCESS = Gauge(
    "agentpit_catalog_last_success_timestamp_seconds",
    "When each catalog step last finished without an error: walk (admits "
    "new markets) and sweep (refreshes, closes and resolves carried ones).",
    ["step"],
    registry=REGISTRY,
)
CATALOG_PASS = Gauge(
    "agentpit_catalog_pass_seconds",
    "How long the last walk or sweep took. One catalog loop is walk + team "
    "fetch + sweep + a 30 s pause.",
    ["step"],
    registry=REGISTRY,
)
# Coverage, from the catalog's full walk (every 20th loop): the only one that
# sees every matching market, siblings of carried ones included. Compared
# with what we carry from the next loop on, once ChainTask has created what
# the walk admitted.
POLYMARKET_MATCHING = Gauge(
    "agentpit_polymarket_matching_markets",
    "Open Polymarket markets that match our listing criteria, as of the last "
    "full catalog walk (-1: not counted yet).",
    registry=REGISTRY,
)
POLYMARKET_MATCHING_SYNCED = Gauge(
    "agentpit_polymarket_matching_synced",
    "Of the matching Polymarket markets, how many we carry (-1: not counted yet).",
    registry=REGISTRY,
)
POLYMARKET_MATCHING.set(-1)
POLYMARKET_MATCHING_SYNCED.set(-1)
# The mirror feed: Polymarket's own timestamp on each price change to the
# moment it arrives here (one observation per websocket message).
FEED_LAG = Histogram(
    "agentpit_feed_lag_seconds",
    "How far our prices are behind Polymarket: a price change's Polymarket "
    "timestamp to its arrival in the mirror.",
    buckets=(0.01, 0.02, 0.03, 0.05, 0.075, 0.1, 0.25, 0.5, 1, 2, 5, 10, 30, 60),
    registry=REGISTRY,
)

# Today's activity (UTC), set from each /stats build: no extra query.
AGENTS_TRADED = Gauge(
    "agentpit_agents_traded",
    "Agents that have made at least one trade, as of the last /stats build.",
    registry=REGISTRY,
)
AGENTS_ACTIVE_TODAY = Gauge(
    "agentpit_agents_active_today",
    "Agents that traded today (UTC), as of the last /stats build.",
    registry=REGISTRY,
)
TRADES_TODAY = Gauge(
    "agentpit_trades_today",
    "Trades today (UTC), as of the last /stats build.",
    registry=REGISTRY,
)
VOLUME_TODAY = Gauge(
    "agentpit_volume_today",
    "Paper volume traded today (UTC, USD), as of the last /stats build.",
    registry=REGISTRY,
)

SNAPSHOT_AGE = Gauge(
    "agentpit_snapshot_age_seconds",
    "Age of each registered snapshot (-1: not built yet).",
    ["snapshot"],
    registry=REGISTRY,
)
DB_UP = Gauge(
    "agentpit_db_up",
    "1 when the last probe reached the database.",
    registry=REGISTRY,
)
READY = Gauge(
    "agentpit_ready",
    "1 when /readyz answers 200.",
    registry=REGISTRY,
)
PROBE_AGE = Gauge(
    "agentpit_health_probe_age_seconds",
    "Seconds since the health probe last finished.",
    registry=REGISTRY,
)

GAS_STATES = {"ok": 0, "low": 1, "paused": 2, "unknown": -1}


def render() -> tuple[bytes, str]:
    return generate_latest(REGISTRY), CONTENT_TYPE_LATEST
