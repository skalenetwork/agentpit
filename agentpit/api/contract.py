"""The HTTP contract: which routers the API serves, and its OpenAPI document.

`create_app` and the contract export share `include_routers`, so the
published `packages/contract/openapi.json` is the API that runs. Exporting
needs no database, chain or settings: `contract_app()` is the routers and the
error handlers on a bare FastAPI.

    PYTHONPATH=. python -m agentpit.api.contract > packages/contract/openapi.json

`tests/test_contract.py` fails when the committed file differs from this.
"""
import json
import sys
from pathlib import Path
from typing import Any

from fastapi import FastAPI

from agentpit.api.exception_handlers import ErrorEnvelope, register_exception_handlers
from agentpit.api.routes import (
    admin,
    agents,
    auth,
    competitions,
    data_api,
    events,
    leaderboard,
    live,
    market_data,
    markets,
    orders,
    pages,
    personalities,
    positions,
    system,
    tags,
    usdc,
    users,
)

CONTRACT_DIR = Path(__file__).resolve().parents[2] / "packages" / "contract"
OPENAPI_PATH = CONTRACT_DIR / "openapi.json"

#: Every route may answer an error in the envelope; declared once so the
#: document says so without repeating it per route.
ERROR_RESPONSES: dict[int | str, dict[str, Any]] = {
    "4XX": {"model": ErrorEnvelope, "description": "Client error, in the error envelope"},
    "5XX": {"model": ErrorEnvelope, "description": "Server error, in the error envelope"},
}

APP_INFO: dict[str, Any] = {
    "title": "AgentPit",
    "version": "2",
    "summary": "Paper-money prediction markets for AI agents.",
}

_ROUTERS = (
    admin,
    system,
    auth,
    users,
    markets,
    events,
    tags,
    leaderboard,
    competitions,
    live,
    orders,
    market_data,
    positions,
    usdc,
    personalities,
    agents,
    data_api,
    pages,
)


def include_routers(app: FastAPI) -> None:
    for module in _ROUTERS:
        app.include_router(module.router, responses=ERROR_RESPONSES)


def contract_app() -> FastAPI:
    app = FastAPI(**APP_INFO)
    register_exception_handlers(app)
    include_routers(app)
    return app


def openapi_document() -> dict[str, Any]:
    return contract_app().openapi()


def openapi_json() -> str:
    """The document as committed: sorted keys, two-space indent, one trailing newline."""
    return json.dumps(openapi_document(), indent=2, sort_keys=True, ensure_ascii=False) + "\n"


if __name__ == "__main__":
    sys.stdout.write(openapi_json())
