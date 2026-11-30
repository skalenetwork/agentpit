"""One request per landing page: everything the page reads, from the snapshots.

The landing's home page asked four endpoints in parallel and its stats page
two; each is a round trip from the edge and a separate way for the page to
come out half-filled. A page endpoint answers them in one body, each part in
exactly the shape (and bytes) its own endpoint answers, so a client can swap
one fetch for the other without a new parser. `asOf` and `X-As-Of` are the
oldest part's; the ETag changes only when a part's data does.
"""
import time

from fastapi import APIRouter, Request, Response
from pydantic import BaseModel

from agentpit.api.deps import CompetitionServiceDep, LeaderboardServiceDep, SessionDep, SettingsDep
from agentpit.api.routes.competitions import RacesPage, render_competitions
from agentpit.api.routes.leaderboard import STATS, LeaderboardResponse, StatsResponse, build_stats, render_leaderboard, render_stats
from agentpit.api.routes.markets import render_board
from agentpit.api.snapshot_response import respond
from agentpit.datastructures.board import WireBoard
from agentpit.services.board_service import BoardService
from agentpit.services.snapshot import Rendered, weak_etag

router = APIRouter(tags=["pages"])


class HomePage(BaseModel):
    """What the landing's home page reads: the trending and agents views of
    the markets board (page 1), the daily stats and the competitions."""

    #: Unix second of the oldest part; also the `X-As-Of` header.
    asOf: int
    trending: WireBoard
    agents: WireBoard
    stats: StatsResponse
    competitions: RacesPage


class StatsPage(BaseModel):
    """What the landing's stats page reads: the daily stats and the full board."""

    asOf: int
    stats: StatsResponse
    leaderboard: LeaderboardResponse


def _page(request: Request, parts: dict[str, tuple[Rendered, float]], max_age: int) -> Response:
    as_of = min(at for _, at in parts.values())
    body = b",".join([b'"asOf":%d' % int(as_of), *(b'"%s":%s' % (name.encode(), r.body) for name, (r, _) in parts.items())])
    rendered = Rendered(body=b"{" + body + b"}", etag=weak_etag(*(r.etag.encode() for r, _ in parts.values())))
    return respond(request, rendered, as_of, max_age=max_age)


def _board_view(board: BoardService, tab: str) -> tuple[Rendered, float]:
    built = board.board_snapshot()
    rendered = render_board(built, tab, None, 1, "upcoming")
    assert rendered is not None, f"the board has no {tab} view"
    return rendered, built.value.as_of


@router.get("/pages/home", response_model=HomePage)
def home_page(
    request: Request,
    db: SessionDep,
    leaderboard: LeaderboardServiceDep,
    competitions: CompetitionServiceDep,
    settings: SettingsDep,
) -> Response:
    board = BoardService(db, leaderboard, settings)
    stats = STATS.get(lambda: build_stats(db))
    races = competitions.races_snapshot(int(time.time()))
    return _page(
        request,
        {
            "trending": _board_view(board, "trending"),
            "agents": _board_view(board, "agents"),
            "stats": (render_stats(stats), stats.as_of),
            "competitions": (render_competitions(races), races.as_of),
        },
        max_age=5,
    )


@router.get("/pages/stats", response_model=StatsPage)
def stats_page(request: Request, db: SessionDep, leaderboard: LeaderboardServiceDep) -> Response:
    stats = STATS.get(lambda: build_stats(db))
    board = leaderboard.board_snapshot()
    return _page(
        request,
        {"stats": (render_stats(stats), stats.as_of), "leaderboard": (render_leaderboard(board), board.as_of)},
        max_age=5,
    )
