"""Answering a public GET from a snapshot: one serialization per build, a weak
ETag, conditional 304s and the headers that say how fresh the answer is.

The ETag covers the body without its top-level `asOf`, so a rebuild that
changed nothing still matches a client's copy and answers 304; the 304 (like
every answer) carries `X-As-Of`, the unix second the data was built, so a
client can still tell how fresh it is.
"""
from collections.abc import Callable
from typing import Any, TypeVar

from fastapi import Request, Response
from pydantic import BaseModel

from agentpit.services.snapshot import Built, Rendered, weak_etag

T = TypeVar("T")

AS_OF_HEADER = "X-As-Of"


def render_model(model: BaseModel) -> Rendered:
    body = model.model_dump_json().encode()
    fields = type(model).model_fields
    stable = model.model_dump_json(exclude={"asOf"}).encode() if "asOf" in fields else body
    return Rendered(body=body, etag=weak_etag(stable))


def cache_control(max_age: int, stale_while_revalidate: int) -> str:
    return f"public, max-age={max_age}, stale-while-revalidate={stale_while_revalidate}"


def _matches(if_none_match: str | None, etag: str) -> bool:
    if not if_none_match:
        return False
    if if_none_match.strip() == "*":
        return True
    bare = etag.removeprefix("W/")
    return any(tag.strip().removeprefix("W/") == bare for tag in if_none_match.split(","))


def conditional(request: Request, rendered: Rendered, headers: dict[str, str]) -> Response:
    """200 with the body, or 304 when the client already holds it."""
    headers = {"ETag": rendered.etag, **headers}
    if request.method in ("GET", "HEAD") and _matches(request.headers.get("if-none-match"), rendered.etag):
        return Response(status_code=304, headers=headers)
    return Response(content=rendered.body, media_type="application/json", headers=headers)


def render(built: Built[T], key: Any, model: Callable[[T], BaseModel], *, cached: bool = True) -> Rendered:
    """`model(built.value)` serialized: once per build and `key` when
    `cached` (pass False for a key space callers control)."""

    def make(value: T) -> Rendered:
        return render_model(model(value))

    return built.render(key, make) if cached else make(built.value)


def respond(
    request: Request, rendered: Rendered, as_of: float, *, max_age: int, stale_while_revalidate: int = 60
) -> Response:
    return conditional(
        request,
        rendered,
        {
            "Cache-Control": cache_control(max_age, stale_while_revalidate),
            AS_OF_HEADER: str(int(as_of)),
        },
    )


def snapshot_response(
    request: Request,
    built: Built[T],
    key: Any,
    model: Callable[[T], BaseModel],
    *,
    max_age: int,
    stale_while_revalidate: int = 60,
    cached: bool = True,
) -> Response:
    """The response for `model(built.value)`, serialized once per build and
    `key` (pass `cached=False` for a key space callers control)."""
    return respond(
        request,
        render(built, key, model, cached=cached),
        built.as_of,
        max_age=max_age,
        stale_while_revalidate=stale_while_revalidate,
    )
