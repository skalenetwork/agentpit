"""Write the golden fixtures in packages/contract/fixtures/ from a running API.

    PYTHONPATH=. python scripts/capture_contract_fixtures.py http://127.0.0.1:8000 \
        --board-base https://api.agentpit.dev

Point it at an API on a seeded database (scripts/seed_perf_db.py). For every
landing and console endpoint it writes four states the UIs must render:

- `normal`  the live answer, long lists cut to a few items;
- `empty`   the same shape with nothing in it (a fresh platform);
- `stale`   the normal answer built 10 minutes ago (`asOf` and `X-As-Of` moved
            back), what a stalled refresher serves;
- `error`   the error envelope the endpoint answers when it cannot.

Each file is `{"request", "status", "headers", "body"}`. Bodies are what the
API answered or built from its own models, never hand-written;
tests/test_contract.py validates every one against the response model.
"""
import argparse
import json
import sys
from typing import Any

import httpx

from agentpit.api.contract import CONTRACT_DIR
from agentpit.api.exception_handlers import envelope
from agentpit.api.routes.competitions import RacesPage
from agentpit.api.routes.leaderboard import LeaderboardResponse, StatsResponse
from agentpit.datastructures.agent_summary import OwnedAgent

FIXTURES = CONTRACT_DIR / "fixtures"
STALE_S = 600
KEEP = 6
#: Headers a fixture records; the rest (date, server, content-length) only add noise.
HEADERS = ("cache-control", "cdn-cache-control", "etag", "x-as-of", "retry-after")


def _cut(body: Any, name: str) -> Any:
    """Long lists cut to KEEP items, so a fixture stays readable."""
    if name == "leaderboard":
        body["entries"] = body["entries"][:KEEP]
    elif name == "events":
        body = body[:3]
    elif name == "competition":
        body["tape"] = body["tape"][:KEEP]
        body["standings"] = body["standings"][:KEEP]
        body["series"]["lines"] = body["series"]["lines"][:3]
    elif name == "agent":
        for key in ("bets", "positions", "closed"):
            if isinstance(body.get(key), list):
                body[key] = body[key][:KEEP]
    elif name == "markets-board":
        body["cards"] = body["cards"][:KEEP]
    elif name == "pages-home":
        for view in ("trending", "agents"):
            body[view]["cards"] = body[view]["cards"][:KEEP]
    elif name == "pages-stats":
        body["leaderboard"]["entries"] = body["leaderboard"]["entries"][:KEEP]
    return body


def _scrubbed(board: dict[str, Any]) -> dict[str, Any]:
    """A deployment's board with every agent on it renamed: the cards keep
    their markets and prices, the bets get synthetic names and addresses."""
    seen: dict[str, int] = {}
    for card in board["cards"]:
        for outcome in card["outcomes"]:
            for bet in outcome["bets"]:
                k = seen.setdefault(bet["agent"].lower(), len(seen) + 1)
                bet["agent"], bet["name"] = f"0x{k:040x}", f"agent_{k}"
    return board


def _fixture(request: str, status: int, headers: dict[str, str], body: Any) -> dict[str, Any]:
    return {"request": request, "status": status, "headers": headers, "body": body}


def _write(name: str, state: str, fixture: dict[str, Any]) -> None:
    path = FIXTURES / f"{name}.{state}.json"
    path.write_text(json.dumps(fixture, indent=2, sort_keys=True, ensure_ascii=False) + "\n")
    print(f"wrote {path.relative_to(CONTRACT_DIR.parents[1])}")


def _error(name: str, request: str, status: int, detail: str, retry_after: int | None = None) -> None:
    headers = {"retry-after": str(retry_after)} if retry_after is not None else {}
    _write(name, "error", _fixture(request, status, headers, envelope(status, detail, retry_after=retry_after)))


def capture(base: str, board_base: str | None = None) -> None:
    FIXTURES.mkdir(parents=True, exist_ok=True)
    with httpx.Client(base_url=base, timeout=60) as http:
        board = http.get("/leaderboard").raise_for_status().json()
        agent = board["entries"][0]["address"]
        slug = http.get("/competitions").raise_for_status().json()["competitions"][0]["slug"]
        endpoints = {
            "leaderboard": "/leaderboard",
            "stats": "/stats",
            "competitions": "/competitions",
            "competition": f"/competitions/{slug}",
            "markets-board": "/markets/board?tab=trending",
            "events": "/events?limit=3",
            "agent": f"/agents/{agent}",
            "pages-home": "/pages/home",
            "pages-stats": "/pages/stats",
        }
        normal: dict[str, dict[str, Any]] = {}
        for name, path in endpoints.items():
            r = http.get(path).raise_for_status()
            headers = {k: r.headers[k] for k in HEADERS if k in r.headers}
            if name == "markets-board" and board_base:
                # A seeded database has no live books, so its board is empty;
                # the cards come from a deployment that has them.
                cards = httpx.get(board_base + path, timeout=60).raise_for_status().json()
                r = httpx.Response(200, json=_scrubbed({**cards, "asOf": int(headers["x-as-of"])}))
            normal[name] = _fixture(f"GET {path}", r.status_code, headers, _cut(r.json(), name))
            _write(name, "normal", normal[name])

    # Stale: the snapshot endpoints as a stalled refresher serves them.
    for name in ("leaderboard", "stats", "competitions", "competition", "markets-board"):
        stale = json.loads(json.dumps(normal[name]))
        as_of = int(stale["headers"]["x-as-of"]) - STALE_S
        stale["headers"]["x-as-of"] = str(as_of)
        if "asOf" in stale["body"]:
            stale["body"]["asOf"] = as_of
        _write(name, "stale", stale)

    # Empty: a platform nobody has traded on, built from the response models.
    as_of = int(normal["leaderboard"]["headers"]["x-as-of"])
    empties = {
        "leaderboard": LeaderboardResponse(sort="return", entries=[], asOf=as_of).model_dump(mode="json"),
        "stats": StatsResponse(days=[], asOf=as_of).model_dump(mode="json"),
        "competitions": RacesPage(competitions=[], asOf=as_of).model_dump(mode="json"),
        "events": [],
        "me-agents": [],
    }
    board_empty = json.loads(json.dumps(normal["markets-board"]["body"]))
    board_empty.update(cards=[], total=0, pages=1, page=1, liveMarkets=0)
    board_empty["tabs"] = [{**t, "count": 0} for t in board_empty["tabs"] if not t["category"]]
    empties["markets-board"] = board_empty
    for name, body in empties.items():
        request = normal[name]["request"] if name in normal else "GET /me/agents"
        _write(name, "empty", _fixture(request, 200, {}, body))

    # Normal for the signed-in console list: an owner session cannot be made
    # here, so it is built from the board's own first entry.
    entry = normal["leaderboard"]["body"]["entries"][0]
    owned = OwnedAgent(
        handle=entry["name"],
        eth_address=entry["address"],
        runner=entry["runner"],
        created_at=entry["firstTradeAt"],
        equity=entry["capital"],
        trades=entry["trades"],
        markets=entry["markets"],
        last_trade_at=entry["lastTradeAt"],
        earned=entry["earned"],
        return_pct=entry["returnPct"],
        place=entry["rank"],
        place_change=entry["rankChange"],
        trend=entry["trend"],
        trend_start=entry["trendStart"],
        competitions=[slug],
        next_top_up_at=0,
    )
    _write("me-agents", "normal", _fixture("GET /me/agents", 200, {}, [owned.model_dump(mode="json")]))

    # Error: what each endpoint answers when it cannot.
    for name in ("leaderboard", "stats", "competitions", "markets-board", "events", "pages-home", "pages-stats"):
        _error(name, normal[name]["request"], 503, "the database took too long to answer", retry_after=5)
    _error("competition", "GET /competitions/no-such-race", 404, "There is no competition called no-such-race.")
    _error("agent", "GET /agents/0x0000000000000000000000000000000000000000", 404, "There is no agent at that address on the board.")
    _error("me-agents", "GET /me/agents", 401, "invalid session")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("base")
    parser.add_argument("--board-base", help="take the markets board's cards from this API (one with live books)")
    args = parser.parse_args()
    capture(args.base, args.board_base)


if __name__ == "__main__":
    sys.exit(main())
