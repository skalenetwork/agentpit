"""MCP tool errors answer what REST answers.

`describe()` and `status_of()` are held to the REST answer for every
DomainError there is, and `_Server.call_tool` is driven directly (no HTTP,
no database) through each way a tool call can fail: its answer, the level it
is logged at, and the metric it is counted under.
"""
import asyncio
import json
import logging
from typing import Annotated, Any

import psycopg.errors
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from mcp.server.mcpserver.exceptions import ToolError
from mcp.shared.exceptions import MCPError
from mcp.types import CallToolResult
from pydantic import BaseModel, Field

# Imported for their side effect: every module that defines a DomainError
# subclass is loaded before the subclasses are walked.
import agentpit.api.app  # noqa: F401
import agentpit.services.competition_service  # noqa: F401
from agentpit.api.errors import describe, status_of
from agentpit.api.exception_handlers import register_exception_handlers
from agentpit.api.mcp_server import SETTING_UP, _Server, _tool_errors
from agentpit.datastructures.competition import Competition
from agentpit.datastructures.place_order_request import PlaceOrderRequest
from agentpit.domain.exceptions import (
    AgentAlreadyExistsError,
    AgentLimitError,
    AuthCodeRateLimitedError,
    BusinessRuleError,
    DomainError,
    EventNotFoundError,
    GasBudgetExceededError,
    GasTopUpTimeoutError,
    HandleAlreadyExistsError,
    IdempotencyKeyReusedError,
    MarketNotFoundError,
    NotFoundError,
    OnboardingError,
    PersonalityNotFoundError,
    RateLimitedError,
    SettlementPendingError,
    TradingPausedError,
    TransactionRevertedError,
    UserAlreadyExistsError,
)
from agentpit.ops import metrics, wiring
from agentpit.services.competition_service import HoldingsError


def _subclasses(cls: type) -> list[type]:
    found = []
    for sub in cls.__subclasses__():
        found += [sub, *_subclasses(sub)]
    return found


# Test modules may define their own subclasses; only the app's count.
DOMAIN_ERRORS = sorted(
    {c for c in [DomainError, *_subclasses(DomainError)] if c.__module__.startswith("agentpit.")},
    key=lambda c: c.__name__,
)

# The ones whose constructor needs more than a message. The retry_after of the
# two raw-int classes is positive: their REST handler sends it as it is.
SAMPLES: dict[type, DomainError] = {
    MarketNotFoundError: MarketNotFoundError(7),
    EventNotFoundError: EventNotFoundError("ev-rain"),
    PersonalityNotFoundError: PersonalityNotFoundError("p-1"),
    UserAlreadyExistsError: UserAlreadyExistsError("someone"),
    HandleAlreadyExistsError: HandleAlreadyExistsError("Ziggy"),
    AgentAlreadyExistsError: AgentAlreadyExistsError("agent-1"),
    AuthCodeRateLimitedError: AuthCodeRateLimitedError(42),
    GasBudgetExceededError: GasBudgetExceededError(3600),
    TransactionRevertedError: TransactionRevertedError("0xabc reverted"),
    RateLimitedError: RateLimitedError("too_many_inflight_orders", "too many orders in flight", 2.5),
    TradingPausedError: TradingPausedError(12.2),
    SettlementPendingError: SettlementPendingError(),
    IdempotencyKeyReusedError: IdempotencyKeyReusedError("coid-1"),
    HoldingsError: HoldingsError(
        Competition(slug="october-test", title="October test", starts_at=1, ends_at=2, prizes=[]), []
    ),
}


def _sample(cls: type) -> DomainError:
    if cls in SAMPLES:
        return SAMPLES[cls]
    try:
        return cls("a sentence for the caller")
    except TypeError:
        try:
            return cls()
        except TypeError:
            pytest.fail(f"{cls.__name__} needs arguments: add a sample for it to SAMPLES")


def _rest_response(exc: Exception):
    """What the app answers when a route raises `exc`: the same handlers
    create_app installs."""
    app = FastAPI()
    register_exception_handlers(app)
    app.add_exception_handler(RateLimitedError, wiring._rate_limited)
    app.add_exception_handler(TradingPausedError, wiring._trading_paused)
    app.add_exception_handler(SettlementPendingError, wiring._settlement_pending)

    @app.get("/raises")
    def _raises():
        raise exc

    return TestClient(app, raise_server_exceptions=False).get("/raises")


def _rest(exc: Exception) -> dict[str, Any]:
    body = _rest_response(exc).json()
    return {"code": body["code"], "message": body["message"], "retry_after": body["retry_after"]}


def test_every_domain_error_of_the_app_is_sampled():
    assert HoldingsError in DOMAIN_ERRORS and IdempotencyKeyReusedError in DOMAIN_ERRORS
    assert all(isinstance(_sample(cls), cls) for cls in DOMAIN_ERRORS)


@pytest.mark.parametrize("cls", DOMAIN_ERRORS, ids=lambda c: c.__name__)
def test_describe_answers_what_rest_answers(cls: type):
    exc = _sample(cls)
    assert describe(exc) == _rest(exc)


@pytest.mark.parametrize("cls", DOMAIN_ERRORS, ids=lambda c: c.__name__)
def test_status_of_answers_rests_status(cls: type):
    exc = _sample(cls)
    assert status_of(exc) == _rest_response(exc).status_code


@pytest.mark.parametrize(
    "exc",
    [AgentLimitError(""), BusinessRuleError(""), NotFoundError(""), DomainError("")],
    ids=["agent-limit", "business-rule", "not-found", "unhandled"],
)
def test_an_empty_message_gets_rests_fallback_sentence(exc: DomainError):
    described = describe(exc)
    assert described == _rest(exc)
    assert described["message"]


def test_the_codes_clients_branch_on():
    assert describe(RateLimitedError("rate_limited", "slow down", 2.5)) == {
        "code": "rate_limited", "message": "slow down", "retry_after": 3,
    }
    assert describe(IdempotencyKeyReusedError("c-1"))["code"] == "idempotency_key_reused"
    assert describe(TradingPausedError())["retry_after"] == 30
    assert describe(GasBudgetExceededError(3600))["retry_after"] == 3600
    assert describe(DomainError("a bug's own words")) == {
        "code": "internal_error", "message": "Internal Server Error", "retry_after": None,
    }


# --- _Server.call_tool, driven directly ---------------------------------------


class _Out(BaseModel):
    ok: bool


def _server() -> _Server:
    server = _Server("t")

    @server.tool()
    def refuse(kind: str) -> str:
        with _tool_errors():
            raise {
                "rule": BusinessRuleError("that is not allowed"),
                "rate": RateLimitedError("rate_limited", "slow down", 2.5),
                "onboarding": OnboardingError("the chain said no at block 12"),
                "unhandled": DomainError("a bug's own words"),
                "paused": TradingPausedError(),
            }[kind]

    @server.tool()
    def top_up() -> str:
        with _tool_errors():
            try:
                raise TimeoutError("receipt for 0xabc not mined in 30 s")
            except TimeoutError as exc:
                raise GasTopUpTimeoutError() from exc

    @server.tool()
    def protocol() -> str:
        raise MCPError(-32602, "a JSON-RPC error, not a tool result")

    @server.tool()
    async def hang() -> str:
        await asyncio.sleep(60)
        return "never"

    @server.tool()
    def bounded(n: Annotated[int, Field(le=10)]) -> str:
        return str(n)

    @server.tool()
    def crash(kind: str) -> str:
        if kind == "timeout":
            raise psycopg.errors.QueryCanceled("canceling statement due to statement timeout")
        if kind == "model":
            # A bad internal model, not the caller's arguments.
            PlaceOrderRequest(token_id="1", side="BUY", price=2, size=1)  # type: ignore[arg-type]
        if kind == "domain":
            raise BusinessRuleError("raised outside _tool_errors")
        raise ZeroDivisionError("secret internals")

    @server.tool()
    def misshapen() -> Annotated[CallToolResult, _Out]:
        return CallToolResult(content=[], structured_content={"ok": "not a bool"})

    return server


def _ours(caplog) -> list[logging.LogRecord]:
    """The classifier's lines, and the bug boundary's that it reports crashes to."""
    return [r for r in caplog.records if r.name in ("agentpit.api.mcp_server", "agentpit.ops.errors")]


async def _call(name: str, arguments: dict[str, Any]) -> dict[str, Any]:
    result = await _server().call_tool(name, arguments)
    assert isinstance(result, CallToolResult)
    assert result.is_error is True and result.structured_content is None
    [block] = result.content
    assert block.type == "text"
    body = json.loads(block.text)
    assert set(body) == {"code", "message", "retry_after"}
    assert "Error executing tool" not in block.text
    return body


async def test_a_domain_error_carries_rests_code_and_wait():
    assert await _call("refuse", {"kind": "rule"}) == {
        "code": "bad_request", "message": "that is not allowed", "retry_after": None,
    }
    assert await _call("refuse", {"kind": "rate"}) == {
        "code": "rate_limited", "message": "slow down", "retry_after": 3,
    }


async def test_onboarding_says_setting_up_and_hides_the_chain_error():
    body = await _call("refuse", {"kind": "onboarding"})
    assert body == {"code": "setting_up", "message": SETTING_UP, "retry_after": 5}


async def test_bad_arguments_name_the_field_never_the_value(caplog):
    with caplog.at_level(logging.INFO, logger="agentpit.api.mcp_server"):
        body = await _call("bounded", {"n": 987654321})
    assert body["code"] == "validation_error"
    assert body["message"] == "n: Input should be less than or equal to 10"
    assert "987654321" not in caplog.text
    assert [r.levelno for r in _ours(caplog)] == [logging.INFO]


async def test_an_unknown_tool_is_not_found():
    body = await _call("nope", {})
    assert body["code"] == "not_found" and "nope" in body["message"]


@pytest.mark.parametrize("kind", ["crash", "model", "domain"])
async def test_a_crash_is_an_internal_error_logged_with_its_traceback(caplog, kind: str):
    with caplog.at_level(logging.INFO, logger="agentpit.api.mcp_server"):
        body = await _call("crash", {"kind": kind})
    assert body == {"code": "internal_error", "message": "Internal Server Error", "retry_after": None}
    [record] = [r for r in _ours(caplog) if r.levelno == logging.ERROR]
    assert record.boundary == "mcp"  # type: ignore[attr-defined]
    # The tool's own exception, never the SDK's "Error executing tool" wrapper.
    assert record.exc_info is not None and not isinstance(record.exc_info[1], ToolError)


async def test_a_reply_that_fails_its_output_model_is_our_bug_not_the_callers(caplog):
    with caplog.at_level(logging.INFO, logger="agentpit.api.mcp_server"):
        body = await _call("misshapen", {})
    assert body["code"] == "internal_error"
    assert any(r.levelno == logging.ERROR for r in _ours(caplog))


async def test_a_domain_error_rest_has_no_handler_for_is_logged_as_a_bug(caplog):
    crashes = metrics.UNHANDLED_ERRORS.labels("mcp")._value.get()
    with caplog.at_level(logging.INFO, logger="agentpit.api.mcp_server"):
        body = await _call("refuse", {"kind": "unhandled"})
    assert body == {"code": "internal_error", "message": "Internal Server Error", "retry_after": None}
    assert any(r.levelno == logging.ERROR and r.exc_info for r in _ours(caplog))
    # A bug at the mcp boundary, as REST's 500 for it is one at the http one.
    assert metrics.UNHANDLED_ERRORS.labels("mcp")._value.get() == crashes + 1


async def test_a_statement_timeout_is_db_timeout():
    assert await _call("crash", {"kind": "timeout"}) == {
        "code": "db_timeout", "message": "the database took too long to answer", "retry_after": None,
    }


# REST logs a refusal (4xx) at INFO and our own outage (503) at WARNING,
# naming what failed underneath; so does a tool. Neither has a traceback.
@pytest.mark.parametrize(
    ("name", "arguments", "level", "words"),
    [
        ("top_up", {}, logging.WARNING, "unavailable 'the platform is busy"),
        ("refuse", {"kind": "paused"}, logging.WARNING, "trading_paused"),
        ("refuse", {"kind": "rule"}, logging.INFO, "bad_request 'that is not allowed'"),
        ("refuse", {"kind": "rate"}, logging.INFO, "rate_limited 'slow down'"),
    ],
    ids=["outage", "kill-switch", "rule", "rate-limited"],
)
async def test_an_outage_is_a_warning_and_a_refusal_is_info(caplog, name, arguments, level, words):
    with caplog.at_level(logging.INFO, logger="agentpit.api.mcp_server"):
        await _call(name, arguments)
    [record] = _ours(caplog)
    assert record.levelno == level and record.exc_info is None
    assert words in record.getMessage()


async def test_an_outage_names_the_dependency_failure_under_it(caplog):
    with caplog.at_level(logging.INFO, logger="agentpit.api.mcp_server"):
        await _call("top_up", {})
    [record] = _ours(caplog)
    assert record.getMessage().endswith("caused by TimeoutError: receipt for 0xabc not mined in 30 s")


def _calls() -> dict[tuple[str, str], float]:
    """Every series of the tool-call counter, by (tool, code)."""
    [family] = metrics.MCP_TOOL_CALLS.collect()
    return {
        (s.labels["tool"], s.labels["code"]): s.value for s in family.samples if s.name.endswith("_total")
    }


def _timed(tool: str) -> float:
    [family] = metrics.MCP_TOOL_DURATION.collect()
    return next((s.value for s in family.samples if s.name.endswith("_count") and s.labels["tool"] == tool), 0.0)


@pytest.mark.parametrize(
    ("name", "arguments", "tool", "code"),
    [
        ("bounded", {"n": 3}, "bounded", "ok"),
        ("bounded", {"n": 987654321}, "bounded", "validation_error"),
        ("refuse", {"kind": "rule"}, "refuse", "bad_request"),
        ("refuse", {"kind": "onboarding"}, "refuse", "setting_up"),
        ("refuse", {"kind": "paused"}, "refuse", "trading_paused"),
        ("top_up", {}, "top_up", "unavailable"),
        ("crash", {"kind": "timeout"}, "crash", "db_timeout"),
        ("crash", {"kind": "crash"}, "crash", "internal_error"),
        ("nope", {}, "unknown", "not_found"),
    ],
    ids=["ok", "validation", "refused", "setting-up", "kill-switch", "outage", "db-timeout", "crash", "unknown-tool"],
)
async def test_each_call_is_counted_once_under_its_tool_and_code(name, arguments, tool, code):
    before, timed = _calls(), _timed(tool)
    await _server().call_tool(name, arguments)
    after = _calls()
    moved = {key: after[key] - before.get(key, 0.0) for key in after if after[key] != before.get(key, 0.0)}
    assert moved == {(tool, code): 1.0}
    assert _timed(tool) == timed + 1


async def test_a_protocol_error_is_still_raised_and_counted():
    before = _calls().get(("protocol", "protocol_error"), 0.0)
    with pytest.raises(MCPError):
        await _server().call_tool("protocol", {})
    assert _calls()[("protocol", "protocol_error")] == before + 1


async def test_a_cancelled_call_is_counted_as_cancelled_not_as_a_failure():
    before = _calls()
    call = asyncio.create_task(_server().call_tool("hang", {}))
    await asyncio.sleep(0.05)
    call.cancel()
    with pytest.raises(asyncio.CancelledError):
        await call
    after = _calls()
    assert {key: after[key] - before.get(key, 0.0) for key in after if after[key] != before.get(key, 0.0)} == {
        ("hang", "cancelled"): 1.0
    }


def test_every_registered_tool_has_its_series_from_the_start():
    """The alerts read these codes; a series born at 1 shows no increase."""
    calls = _calls()
    assert all((tool, code) in calls for tool in metrics.MCP_TOOLS for code in ("ok", *metrics.MCP_FAILURE_CODES))
