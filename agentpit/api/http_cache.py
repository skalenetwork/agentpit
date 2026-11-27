"""Caching headers for the GETs that are not served from a snapshot.

Public reads get a weak ETag of their body (answering 304 to a matching
`If-None-Match`), `Cache-Control: public, no-cache` (browsers revalidate,
cheaply) and `CDN-Cache-Control` with a lifetime and `stale-while-revalidate`,
so the edge can reuse an answer instead of asking again.
Reads that depend on who is asking get `private, no-store`, so nothing
between the API and the caller keeps one. A route that sets its own
`Cache-Control` (the snapshot endpoints, the share cards) is left alone, as
is everything that is not a 200 JSON answer to a GET or HEAD.

Pure ASGI: only a matched public read is buffered (to hash it); everything
else, the /live event stream included, passes straight through.
"""
import re
from collections.abc import Awaitable, Callable, MutableMapping
from typing import Any

from agentpit.api.snapshot_response import cache_headers
from agentpit.services.snapshot import weak_etag

Scope = MutableMapping[str, Any]
Message = MutableMapping[str, Any]
Receive = Callable[[], Awaitable[Message]]
Send = Callable[[Message], Awaitable[None]]
ASGIApp = Callable[[Scope, Receive, Send], Awaitable[None]]

#: (path pattern, max-age, stale-while-revalidate) for public reads.
PUBLIC: tuple[tuple[re.Pattern[str], int, int], ...] = tuple(
    (re.compile(pattern), max_age, swr)
    for pattern, max_age, swr in (
        (r"^/events(/[^/]+)?$", 5, 60),
        (r"^/markets(/stats|/\d+)?$", 5, 60),
        (r"^/tags$", 30, 300),
        (r"^/agents/[^/]+(/competitions)?$", 5, 60),
        (r"^/owners/[^/]+$", 5, 60),
    )
)
PRIVATE = re.compile(r"^/(me(/.*)?|data/.*|balance-allowance)$")
NO_STORE = "private, no-store"


def _rule(path: str) -> tuple[int, int] | None:
    for pattern, max_age, swr in PUBLIC:
        if pattern.match(path):
            return max_age, swr
    return None


def _header(headers: list[tuple[bytes, bytes]], name: bytes) -> bytes | None:
    return next((v for k, v in headers if k.lower() == name), None)


def _matches(if_none_match: str | None, etag: str) -> bool:
    if not if_none_match:
        return False
    bare = etag.removeprefix("W/")
    return if_none_match.strip() == "*" or any(t.strip().removeprefix("W/") == bare for t in if_none_match.split(","))


class HttpCacheMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["method"] not in ("GET", "HEAD"):
            await self.app(scope, receive, send)
            return
        path: str = scope["path"]
        if PRIVATE.match(path):
            await self.app(scope, receive, _private(send))
            return
        # HEAD has no body to hash, so its ETag could not match GET's.
        rule = _rule(path) if scope["method"] == "GET" else None
        if rule is None:
            await self.app(scope, receive, send)
            return
        await self._public(scope, receive, send, *rule)

    async def _public(self, scope: Scope, receive: Receive, send: Send, max_age: int, swr: int) -> None:
        start: Message | None = None
        chunks: list[bytes] = []
        passthrough = False

        async def capture(message: Message) -> None:
            nonlocal start, passthrough
            if message["type"] == "http.response.start":
                headers = list(message.get("headers", []))
                cacheable = (
                    message["status"] == 200
                    and (_header(headers, b"content-type") or b"").startswith(b"application/json")
                    and _header(headers, b"cache-control") is None
                    and _header(headers, b"etag") is None
                )
                if not cacheable:
                    passthrough = True
                    await send(message)
                    return
                start = message
                return
            if passthrough:
                await send(message)
                return
            chunks.append(message.get("body", b""))
            if message.get("more_body", False):
                return
            assert start is not None
            body = b"".join(chunks)
            etag = weak_etag(body)
            headers = [(k, v) for k, v in start.get("headers", []) if k.lower() != b"content-length"]
            headers += [(b"etag", etag.encode())]
            headers += [(k.lower().encode(), v.encode()) for k, v in cache_headers(max_age, swr).items()]
            request_headers: list[tuple[bytes, bytes]] = scope.get("headers", [])
            inm = _header(request_headers, b"if-none-match")
            if _matches(inm.decode("latin-1") if inm else None, etag):
                headers = [(k, v) for k, v in headers if k.lower() != b"content-type"]
                await send({"type": "http.response.start", "status": 304, "headers": headers})
                await send({"type": "http.response.body", "body": b""})
                return
            headers.append((b"content-length", str(len(body)).encode()))
            await send({**start, "headers": headers})
            await send({"type": "http.response.body", "body": body})

        await self.app(scope, receive, capture)


def _private(send: Send) -> Send:
    async def wrapped(message: Message) -> None:
        if message["type"] == "http.response.start":
            headers = list(message.get("headers", []))
            if _header(headers, b"cache-control") is None:
                headers.append((b"cache-control", NO_STORE.encode()))
                message = {**message, "headers": headers}
        await send(message)

    return wrapped
