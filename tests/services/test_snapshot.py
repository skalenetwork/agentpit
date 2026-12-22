"""The snapshot primitive: single-flight builds, serve-stale reads, failures
that keep the last good build, and expiry. Builds block on Events so every
interleaving is forced, not slept into."""
import contextvars
import threading

import pytest

from agentpit.services import snapshot as snapshot_module
from agentpit.services.snapshot import Rendered, Snapshot, next_utc_midnight, snapshot_health

JOIN_S = 10


class _Builds:
    """A build function whose calls can be held open, counted and made to fail."""

    def __init__(self) -> None:
        self.calls = 0
        self.started = threading.Event()
        self.gate = threading.Event()
        self.gate.set()
        self.fail: Exception | None = None
        self._lock = threading.Lock()

    def hold(self) -> None:
        self.started.clear()
        self.gate.clear()

    def __call__(self) -> int:
        with self._lock:
            self.calls += 1
            n = self.calls
        self.started.set()
        assert self.gate.wait(JOIN_S)
        if self.fail is not None:
            raise self.fail
        return n


@pytest.fixture
def snap():
    made: list[Snapshot] = []

    def make(**kw) -> Snapshot[int]:
        s = Snapshot(f"test-{len(made)}", **{"max_age": 60.0, **kw})
        made.append(s)
        return s

    yield make
    for s in made:
        snapshot_module._REGISTRY.pop(s.name, None)


def _in_threads(n: int, fn) -> list:
    results: list = [None] * n
    barrier = threading.Barrier(n)

    def run(k: int) -> None:
        barrier.wait()
        results[k] = fn()

    threads = [threading.Thread(target=run, args=(k,)) for k in range(n)]
    for t in threads:
        t.start()
    for t in threads:
        t.join(JOIN_S)
        assert not t.is_alive()
    return results


def test_concurrent_cold_reads_build_once_and_share_it(snap):
    s, build = snap(), _Builds()
    build.hold()
    readers = threading.Thread(target=lambda: results.extend(_in_threads(8, lambda: s.get(build))))
    results: list = []
    readers.start()
    assert build.started.wait(JOIN_S)
    build.gate.set()
    readers.join(JOIN_S)
    assert build.calls == 1
    assert {id(r) for r in results} == {id(s.current)}
    assert all(r.value == 1 for r in results)


def test_inline_mode_rebuilds_an_expired_build_once_for_concurrent_readers(snap):
    s, build = snap(), _Builds()
    s.get(build)
    s.expire()
    results = _in_threads(8, lambda: s.get(build).value)
    assert (build.calls, set(results)) == (2, {2})


def test_serve_stale_reads_never_wait_for_a_rebuild(snap):
    s, build = snap(), _Builds()
    first = s.get(build)
    s.serve_stale()
    s.expire()
    build.hold()
    # Every reader returns the old build while the one rebuild is held open.
    results = _in_threads(8, lambda: s.get(build))
    assert build.started.wait(JOIN_S)
    assert all(r is first for r in results)
    assert build.calls == 2  # one background rebuild, not one per reader
    build.gate.set()
    s.settle()
    assert s.get(build).value == 2


def test_peek_serves_what_get_would_and_never_builds_in_the_caller(snap):
    s, build = snap(), _Builds()
    assert s.peek(build) is None, "cold: get would build here"
    first = s.get(build)

    def tracked() -> list:
        reads = snapshot_module.track_reads()
        assert s.peek(build) is first
        return reads

    reads = contextvars.copy_context().run(tracked)
    assert [(r.snapshot, r.version) for r in reads] == [(s, first.version)], "tracked like get"
    s.expire()
    assert s.peek(build) is None, "due inline: get would rebuild here"
    s.serve_stale()
    build.hold()
    assert s.peek(build) is first
    assert build.started.wait(JOIN_S)
    assert s.peek(build) is first
    assert build.calls == 2  # one background rebuild, however many peeks
    build.gate.set()
    s.settle()
    assert s.peek(build).value == 2


def test_serve_stale_still_builds_once_when_cold(snap):
    s, build = snap(), _Builds()
    s.serve_stale()
    results = _in_threads(4, lambda: s.get(build).value)
    assert (build.calls, set(results)) == (1, {1})


def test_a_failed_rebuild_keeps_the_last_good_build_and_reports_it(snap):
    s, build = snap(), _Builds()
    first = s.get(build)
    s.expire()
    build.fail = RuntimeError("database away")
    assert s.refresh(build) is first
    assert s.get(build) is first  # inline: the failed rebuild is not raised
    health = s.health()
    assert (health["warm"], health["last_error"]) == (True, "RuntimeError: database away")
    build.fail = None
    assert s.refresh(build).value == 4
    assert s.health()["last_error"] is None


def test_a_cold_read_whose_build_fails_raises(snap):
    s, build = snap(), _Builds()
    build.fail = RuntimeError("no")
    with pytest.raises(RuntimeError):
        s.get(build)
    assert s.health()["warm"] is False


def test_refresh_is_a_no_op_until_due_and_waits_for_a_rebuild_in_flight(snap):
    s, build = snap(), _Builds()
    s.refresh(build)
    s.refresh(build)
    assert build.calls == 1
    s.expire()
    build.hold()
    background = threading.Thread(target=s.refresh, args=(build,))
    background.start()
    assert build.started.wait(JOIN_S)
    waiting = threading.Thread(target=s.refresh, args=(build,))
    waiting.start()
    build.gate.set()
    background.join(JOIN_S)
    waiting.join(JOIN_S)
    assert build.calls == 2  # the second refresh found the first one's build fresh


def test_rebuild_after_a_write_starts_after_the_build_in_flight(snap):
    """A build that began before the write may have read before it: the
    writer's rebuild must be a new one, not that one."""
    s, build = snap(), _Builds()
    s.get(build)
    s.expire()
    build.hold()
    background = threading.Thread(target=s.refresh, args=(build,))
    background.start()
    assert build.started.wait(JOIN_S)
    written: list = []
    writer = threading.Thread(target=lambda: written.append(s.rebuild(build)))
    writer.start()
    build.gate.set()
    background.join(JOIN_S)
    writer.join(JOIN_S)
    assert (build.calls, written[0].value, s.current.value) == (3, 3, 3)


def test_expiry_honours_the_max_age_the_deadline_and_midnight(snap):
    s = snap(max_age=30.0, deadline=lambda v: 1_000_010.0, daily=True)
    s.get(lambda: 0, now=1_000_000.0)
    assert s.current.expires == 1_000_010.0
    assert s.get(lambda: 1, now=1_000_009.0).value == 0
    assert s.get(lambda: 2, now=1_000_010.0).value == 2
    late = snap(max_age=3600.0, daily=True)
    evening = next_utc_midnight(1_000_000.0) - 10
    late.get(lambda: 0, now=evening)
    assert late.current.expires == next_utc_midnight(1_000_000.0)
    assert late.get(lambda: 1, now=evening + 10).value == 1


def test_a_read_can_shorten_the_max_age(snap):
    s = snap(max_age=60.0)
    s.get(lambda: 0, now=100.0)
    assert s.get(lambda: 1, now=101.0, max_age=0).value == 1


def test_a_body_is_rendered_once_per_build_and_key(snap):
    s, made = snap(), []
    built = s.get(lambda: 7)

    def render(value: int) -> Rendered:
        made.append(value)
        return Rendered(body=str(value).encode(), etag='W/"x"')

    assert built.render("a", render) is built.render("a", render)
    built.render("b", render)
    assert made == [7, 7]


def test_health_lists_every_snapshot_and_marks_cold_and_stale(snap):
    s = snap(max_age=5.0)
    assert snapshot_health()[s.name]["warm"] is False
    s.get(lambda: 0, now=1_000.0)
    s.current.as_of = 1_000.0
    assert snapshot_health(now=1_001.0)[s.name] | {"build_ms": None} == {
        "warm": True,
        "age_s": 1.0,
        "as_of": 1_000,
        "max_age_s": 5.0,
        "build_ms": None,
        "stale": False,
        "serve_stale": False,
        "last_error": None,
    }
    assert snapshot_health(now=1_016.0)[s.name]["stale"] is True


def test_as_of_is_when_the_build_started_reading(snap, monkeypatch):
    clock = iter([100.0, 105.0])
    monkeypatch.setattr(snapshot_module.time, "time", lambda: next(clock, 105.0))
    s = snap()
    assert s.get(lambda: 0, now=100.0).as_of == 100.0


def test_a_kick_that_cannot_start_a_thread_releases_the_lock(snap, monkeypatch):
    s = snap()
    s.get(lambda: 0)
    s.serve_stale()
    s.expire()

    def refuse(self):
        raise RuntimeError("can't start new thread")

    monkeypatch.setattr(threading.Thread, "start", refuse)
    with pytest.raises(RuntimeError):
        s.get(lambda: 1)
    monkeypatch.undo()
    assert s.refresh(lambda: 2).value == 2


def test_a_snapshot_map_keeps_at_most_capacity_dropping_the_least_recently_read():
    from agentpit.services.snapshot import SnapshotMap

    m = SnapshotMap[str]("test_map_capacity", max_age=60.0, capacity=2)
    m.get("a", lambda: "A")
    m.get("b", lambda: "B")
    m.get("a", lambda: "A2")  # a is now the most recent
    m.get("c", lambda: "C")
    assert len(m) == 2
    assert m.get("a", lambda: "rebuilt").value == "A"
    assert m.get("b", lambda: "rebuilt").value == "rebuilt"


def test_a_snapshot_map_does_not_keep_a_key_whose_first_build_failed():
    from agentpit.services.snapshot import SnapshotMap

    m = SnapshotMap[str]("test_map_failure", max_age=60.0, capacity=8)

    def boom() -> str:
        raise LookupError("gone")

    with pytest.raises(LookupError):
        m.get("x", boom)
    assert len(m) == 0
    assert "test_map_failure:x" not in snapshot_health()


def test_a_snapshot_map_serves_stale_and_rebuilds_on_its_own_workers():
    import threading

    from agentpit.services.snapshot import SnapshotMap

    m = SnapshotMap[str]("test_map_stale", max_age=60.0, capacity=8, workers=1)
    m.get("k", lambda: "old", max_age=60.0)
    m.serve_stale()
    m.entry("k").expire()
    names: list[str] = []

    def build() -> str:
        names.append(threading.current_thread().name)
        return "new"

    assert m.get("k", build).value == "old"
    m.entry("k").settle()
    assert m.get("k", build).value == "new"
    assert names and names[0].startswith("test_map_stale-refresh")
