"""packages/contract is what the API serves.

The committed openapi.json must be exactly what the code generates (run
`PYTHONPATH=. python -m agentpit.api.contract > packages/contract/openapi.json`
after changing a route or a model), the app must serve the same routes, and
every golden fixture must validate against its endpoint's response model.
"""
import json
from functools import cache
from pathlib import Path
from typing import Any

import pytest
from jsonschema import Draft202012Validator

from agentpit.api.contract import CONTRACT_DIR, OPENAPI_PATH, openapi_document, openapi_json

FIXTURES = CONTRACT_DIR / "fixtures"

#: The route each fixture is an answer of, as the OpenAPI document names it.
ROUTES: dict[str, str] = {
    "leaderboard": "/leaderboard",
    "stats": "/stats",
    "competitions": "/competitions",
    "competition": "/competitions/{slug}",
    "markets-board": "/markets/board",
    "events": "/events",
    "agent": "/agents/{address}",
    "me-agents": "/me/agents",
    "pages-home": "/pages/home",
    "pages-stats": "/pages/stats",
}
REQUIRED_STATES = {
    "leaderboard": {"normal", "empty", "stale", "error"},
    "stats": {"normal", "empty", "stale", "error"},
    "competitions": {"normal", "empty", "stale", "error"},
    "competition": {"normal", "stale", "error"},
    "markets-board": {"normal", "empty", "stale", "error"},
    "events": {"normal", "empty", "error"},
    "agent": {"normal", "error"},
    "me-agents": {"normal", "empty", "error"},
    "pages-home": {"normal", "error"},
    "pages-stats": {"normal", "error"},
}


def test_the_committed_openapi_is_what_the_code_generates():
    committed = OPENAPI_PATH.read_text()
    assert committed == openapi_json(), (
        "packages/contract/openapi.json is out of date: run "
        "`PYTHONPATH=. python -m agentpit.api.contract > packages/contract/openapi.json`"
    )


def test_the_app_serves_the_contracts_routes():
    from agentpit.api.main import app

    served = {(p, m) for p, ops in app.openapi()["paths"].items() for m in ops}
    published = {(p, m) for p, ops in openapi_document()["paths"].items() for m in ops}
    assert served == published


def test_every_route_documents_the_error_envelope():
    doc = openapi_document()
    assert "ErrorEnvelope" in doc["components"]["schemas"]
    missing = [
        f"{m.upper()} {p}" for p, ops in doc["paths"].items() for m, op in ops.items() if "4XX" not in op["responses"]
    ]
    assert missing == []


def _fixtures() -> list[Path]:
    return sorted(FIXTURES.glob("*.json"))


def test_every_endpoint_has_its_states():
    found: dict[str, set[str]] = {}
    for path in _fixtures():
        name, state, _ = path.name.split(".")
        found.setdefault(name, set()).add(state)
    assert found == REQUIRED_STATES


@cache
def _committed() -> dict[str, Any]:
    return json.loads(OPENAPI_PATH.read_text())


def _validator(schema: dict[str, Any]) -> Draft202012Validator:
    """`schema` checked with the committed document's components in reach of its $refs."""
    return Draft202012Validator({**schema, "components": _committed()["components"]})


@pytest.mark.parametrize("path", _fixtures(), ids=lambda p: p.stem)
def test_a_fixture_matches_the_published_schema(path: Path):
    """Validated against the committed openapi.json -- what clients build
    against -- so a model change that breaks a fixture fails here."""
    name, state, _ = path.name.split(".")
    fixture = json.loads(path.read_text())
    assert set(fixture) == {"request", "status", "headers", "body"}
    body = fixture["body"]
    if state == "error":
        assert fixture["status"] >= 400
        _validator({"$ref": "#/components/schemas/ErrorEnvelope"}).validate(body)
        if body["retry_after"] is not None:
            assert fixture["headers"]["retry-after"] == str(body["retry_after"])
        return
    assert fixture["status"] == 200
    responses = _committed()["paths"][ROUTES[name]]["get"]["responses"]
    _validator(responses["200"]["content"]["application/json"]["schema"]).validate(body)
    if "x-as-of" in fixture["headers"] and isinstance(body, dict) and "asOf" in body:
        assert fixture["headers"]["x-as-of"] == str(body["asOf"])
