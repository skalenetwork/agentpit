"""Bounds for the paging numbers callers send.

Clamped, not refused: a request that worked before keeps working, one that
asked for more than these gets these (it was a 400 or a 500 before), and one
the services already refuse as nonsense -- a zero limit, a negative offset --
is still refused. Without them an `offset` past Postgres's
bigint range answered 500, and `/data/trades?limit=` had no ceiling at all.
"""

#: The largest page any list endpoint returns; the event and market services
#: refused anything above it with a 400 before the routes clamped.
MAX_LIMIT = 1000
#: Far beyond any table a page walks today, and far inside a bigint.
MAX_OFFSET = 1_000_000
#: Timestamps (`before`, `after`) a query can carry without overflowing.
MAX_TIMESTAMP = 2**62


def clamp(value: int, low: int, high: int) -> int:
    return max(low, min(value, high))


def limit(value: int, *, low: int | None = None, high: int = MAX_LIMIT) -> int:
    """At most `high`; at least `low` when given. Without `low` a value too
    small is left for the service to refuse (`/events?limit=0` stays a 400)."""
    return min(value, high) if low is None else clamp(value, low, high)


def offset(value: int) -> int:
    """At most MAX_OFFSET; a negative one is left for the service to refuse."""
    return min(value, MAX_OFFSET)


def timestamp(value: int | None) -> int | None:
    return None if value is None else clamp(value, -MAX_TIMESTAMP, MAX_TIMESTAMP)
