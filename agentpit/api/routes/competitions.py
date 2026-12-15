"""Prize competitions and their races, public."""
import time

import httpx
from fastapi import APIRouter, Request, Response

from agentpit.api.deps import CompetitionServiceDep, SettingsDep
from agentpit.api.og_card import race_card
from agentpit.api.snapshot_response import render, respond, snapshot_response
from agentpit.datastructures.competition import HOUR, RECAP, Line, Race, RaceEntries, Races
from agentpit.domain.exceptions import NotFoundError
from agentpit.services.competition_service import RaceBuild
from agentpit.services.snapshot import Built, Rendered

router = APIRouter(tags=["competitions"])


class RacesPage(Races):
    #: Unix second the races were built; also the `X-As-Of` header.
    asOf: int


@router.get("/competitions", response_model=RacesPage)
def list_competitions(request: Request, service: CompetitionServiceDep) -> Response:
    """Every competition, latest start first, with its first standings. A
    prize is whole US dollars in `usd` (`skl` is always 0, and removed on
    2027-01-01); place `i + 1` is `prizes[i]`, and no prizes is practice."""
    built = service.races_snapshot(int(time.time()))
    return respond(request, render_competitions(built), built.as_of, max_age=15)


def render_competitions(built: "Built[tuple[int, dict[str, RaceBuild]]]") -> Rendered:
    return render(
        built,
        "competitions",
        lambda races: RacesPage(competitions=[build.summary for build in races[1].values()], asOf=int(built.as_of)),
    )


def _with_agent(build: RaceBuild, agent: str | None) -> Race:
    entry = build.entries.get((agent or "").lower())
    if entry is None:
        return build.race
    race, address = build.race, entry.standing.address
    lines = race.series.lines
    if all(line.address != address for line in lines):
        lines = [*lines, Line(address=address, ranks=[*build.ranks.get(address, [None] * len(race.series.at)), entry.standing.rank])]
    return race.model_copy(update={"line": entry.line, "series": race.series.model_copy(update={"lines": lines})})


@router.get("/competitions/{slug}", response_model=Race)
def get_competition(request: Request, slug: str, service: CompetitionServiceDep, agent: str | None = None) -> Response:
    """One race, 404 when there is none. With `agent`, the address of an
    entrant in any letter case, `line` is that agent's sentence and the chart
    carries its line; any other agent is ignored. Money is a base-unit
    integer string; owners never appear. `X-As-Of` is when the race was built."""
    built = service.races_snapshot(int(time.time()))
    build = built.value[1].get(slug)
    if build is None:
        raise NotFoundError(f"There is no competition called {slug}.")
    # Keyed by the entrant, not the raw query: the key space stays the
    # entrants, whatever addresses callers send.
    entrant = (agent or "").lower() if (agent or "").lower() in build.entries else None
    return snapshot_response(
        request, built, ("competition", slug, entrant), lambda _: _with_agent(build, entrant), max_age=15
    )


@router.get("/competitions/{slug}/card.png")
def get_competition_card(slug: str, service: CompetitionServiceDep, settings: SettingsDep, final: bool = False) -> Response:
    """The race's share card, drawn once per UTC hour and once for good when
    final. An empty 404 when there is no such race, and with `final` until it
    is final."""
    now = int(time.time())
    build = service.races(now).get(slug)
    if build is None or final and not build.race.final:
        return Response(status_code=404)
    try:
        png = race_card(build.race, now - now % HOUR, settings.landing_url)
    except httpx.HTTPError:
        return Response(status_code=503, headers={"Cache-Control": "no-store"})
    if png is None:
        return Response(status_code=503, headers={"Cache-Control": "no-store", "Retry-After": "1"})
    return Response(png, media_type="image/png", headers={"Cache-Control": f"public, max-age={2_592_000 if build.race.final else 300}"})


@router.get("/agents/{address}/competitions", response_model=RaceEntries)
def get_agent_competitions(address: str, service: CompetitionServiceDep) -> RaceEntries:
    """The agent's entry in every race it is entered in, kept RECAP past the
    end, latest start first. Public, any letter case."""
    now = int(time.time())
    return RaceEntries(
        entries=[
            entry
            for build in service.races(now).values()
            if build.race.endsAt > now - RECAP and (entry := build.entries.get(address.lower())) is not None
        ]
    )
