"""Rate limits: the bucket arithmetic, the middleware on the real app, and
the per-account order admission."""
import threading

import pytest
from fastapi.testclient import TestClient

from agentpit.api.main import app
from agentpit.config import Settings
from agentpit.domain.exceptions import RateLimitedError
from agentpit.ops import metrics, ratelimit
from agentpit.ops.ratelimit import Buckets, RateLimits, order_admission


class _Clock:
    def __init__(self):
        self.t = 0.0

    def __call__(self):
        return self.t


def test_a_bucket_spends_its_burst_then_refills_at_its_rate():
    clock = _Clock()
    b = Buckets(rate=2.0, burst=3, clock=clock)
    assert [b.take("k") for _ in range(3)] == [0.0, 0.0, 0.0]
    assert b.take("k") == pytest.approx(0.5)  # one token at 2/s
    clock.t += 0.5
    assert b.take("k") == 0.0
    clock.t += 100
    assert [b.take("k") for _ in range(4)][-1] > 0  # never more than burst


def test_peek_spends_nothing():
    clock = _Clock()
    b = Buckets(rate=1.0, burst=1, clock=clock)
    assert b.peek("k") == 0.0
    assert b.take("k") == 0.0
    assert b.peek("k") == pytest.approx(1.0)
    assert b.peek("k") == pytest.approx(1.0)


def test_buckets_are_bounded_lru():
    b = Buckets(rate=1.0, burst=1, max_keys=3)
    for k in "abcd":
        b.take(k)
    assert len(b) == 3


def test_exempt_networks():
    limits = RateLimits(Settings(rate_limit_exempt_cidrs=["10.0.0.0/8", "bogus", "2001:db8::/32"]))
    assert limits.exempt_ip("10.1.2.3")
    assert limits.exempt_ip("2001:db8::1")
    assert not limits.exempt_ip("203.0.113.5")
    assert not limits.exempt_ip("testclient")


# --- the middleware on the real app -------------------------------------------


@pytest.fixture
def limits():
    """The app's own limits, with small buckets the test can exhaust."""
    real: RateLimits = app.state.rate_limits
    saved = (real.mode, real.public_mode, real.order, real.mcp, real.read, real.auth_fail,
             real.mcp_ip, real.mcp_unverified)
    yield real
    (real.mode, real.public_mode, real.order, real.mcp, real.read, real.auth_fail,
     real.mcp_ip, real.mcp_unverified) = saved


def test_order_routes_are_limited_per_credential_with_the_envelope(limits):
    limits.order = Buckets(rate=0.01, burst=2)
    with TestClient(app) as client:
        for _ in range(2):
            # an unknown key: the request reaches auth and is refused there
            assert client.post("/order", json={}, headers={"X-API-Key": "k1"}).status_code != 429
        r = client.post("/order", json={}, headers={"X-API-Key": "k1"})
        assert r.status_code == 429
        body = r.json()
        assert body["code"] == "rate_limited"
        assert body["message"] == body["detail"]
        assert isinstance(body["retry_after"], int) and body["retry_after"] >= 1
        assert r.headers["retry-after"] == str(body["retry_after"])
        assert r.headers["x-request-id"]
        # another key has its own bucket
        assert client.post("/order", json={}, headers={"X-API-Key": "k2"}).status_code != 429


def test_public_reads_in_observe_mode_are_counted_not_refused(limits):
    limits.read = Buckets(rate=0.01, burst=1)
    limits.public_mode = "observe"
    before = metrics.RATE_LIMITED.labels("ip_read", "observe")._value.get()
    with TestClient(app) as client:
        assert [client.get("/").status_code for _ in range(3)] == [200, 200, 200]
    assert metrics.RATE_LIMITED.labels("ip_read", "observe")._value.get() == before + 2


def test_public_reads_in_enforce_mode_are_refused(limits):
    limits.read = Buckets(rate=0.01, burst=1)
    limits.public_mode = "enforce"
    with TestClient(app) as client:
        assert client.get("/").status_code == 200
        r = client.get("/")
        assert r.status_code == 429 and r.json()["code"] == "rate_limited"
        # probes are never limited
        assert client.get("/healthz").status_code == 200


def test_an_exempt_address_is_not_limited(limits):
    limits.read = Buckets(rate=0.01, burst=1)
    limits.public_mode = "enforce"
    limits.exempt = ratelimit._networks(["127.0.0.0/8"])
    try:
        with TestClient(app, client=("127.0.0.1", 5000)) as client:
            assert [client.get("/").status_code for _ in range(3)] == [200, 200, 200]
    finally:
        limits.exempt = []


def test_repeated_401s_lock_out_credentialed_requests_from_that_address(limits):
    limits.auth_fail = Buckets(rate=0.01, burst=3)
    with TestClient(app) as client:
        for i in range(3):
            assert client.get("/me", headers={"X-API-Key": f"guess-{i}"}).status_code == 401
        r = client.get("/me", headers={"X-API-Key": "guess-again"})
        assert r.status_code == 429
        assert r.json()["code"] == "rate_limited"
        assert "failed authentications" in r.json()["message"]
        # unauthenticated public reads from the same address still work
        assert client.get("/").status_code == 200


def test_off_mode_limits_nothing(limits):
    limits.mode = limits.public_mode = "off"
    limits.order = Buckets(rate=0.01, burst=1)
    with TestClient(app) as client:
        codes = [client.post("/order", json={}, headers={"X-API-Key": "k"}).status_code for _ in range(3)]
    assert 429 not in codes


# --- order admission -----------------------------------------------------------


def test_the_inflight_cap_refuses_the_next_order_and_frees_its_slot():
    settings = Settings(max_inflight_orders_per_user=2)
    with order_admission("u1", settings), order_admission("u1", settings):
        assert ratelimit.inflight("u1") == 2
        with pytest.raises(RateLimitedError) as refused:
            with order_admission("u1", settings):
                pass
        assert refused.value.code == "too_many_inflight_orders"
        # another account is unaffected
        with order_admission("u2", settings):
            pass
    assert ratelimit.inflight("u1") == 0
    with order_admission("u1", settings):
        pass


def test_a_failing_order_still_releases_its_slot():
    settings = Settings(max_inflight_orders_per_user=1)
    with pytest.raises(ValueError):
        with order_admission("u3", settings):
            raise ValueError("boom")
    assert ratelimit.inflight("u3") == 0


def test_the_per_account_order_rate():
    ratelimit.install(None)
    try:
        settings = Settings(rate_limit_user_order_rate=0.01, rate_limit_user_order_burst=2)
        for _ in range(2):
            with order_admission("u4", settings):
                pass
        with pytest.raises(RateLimitedError) as refused:
            with order_admission("u4", settings):
                pass
        assert refused.value.code == "rate_limited" and refused.value.retry_after > 0
    finally:
        ratelimit.install(app.state.rate_limits)


def test_the_cap_holds_under_real_concurrency():
    settings = Settings(max_inflight_orders_per_user=3)
    gate = threading.Event()
    entered = threading.Semaphore(0)
    outcomes: list[str] = []
    lock = threading.Lock()

    def order():
        try:
            with order_admission("u5", settings):
                entered.release()
                gate.wait(5)
                result = "placed"
        except RateLimitedError:
            result = "refused"
            entered.release()
        with lock:
            outcomes.append(result)

    threads = [threading.Thread(target=order) for _ in range(8)]
    for t in threads:
        t.start()
    for _ in threads:
        entered.acquire(timeout=5)
    gate.set()
    for t in threads:
        t.join(5)
    assert sorted(outcomes) == ["placed"] * 3 + ["refused"] * 5
    assert ratelimit.inflight("u5") == 0


def test_401s_without_a_credential_do_not_count(limits):
    limits.auth_fail = Buckets(rate=0.01, burst=2)
    with TestClient(app) as client:
        for _ in range(5):
            assert client.get("/me").status_code == 401
        assert client.get("/me", headers={"X-API-Key": "a-guess"}).status_code == 401


def test_mcp_is_outside_the_401_limit(limits):
    limits.auth_fail = Buckets(rate=0.01, burst=1)
    mw = ratelimit.RateLimitMiddleware(app=None, limits=limits, mcp_path="/mcp")  # type: ignore[arg-type]
    sent: list[int] = []

    async def inner(scope, receive, send):
        await send({"type": "http.response.start", "status": 401, "headers": []})
        await send({"type": "http.response.body", "body": b""})

    async def send(message):
        if message["type"] == "http.response.start":
            sent.append(message["status"])

    mw.app = inner
    scope = {
        "type": "http", "path": "/mcp", "method": "POST", "client": ("203.0.113.7", 1),
        "headers": [(b"authorization", b"Bearer expired")],
    }
    import asyncio

    for _ in range(4):
        asyncio.run(mw(scope, None, send))
    assert sent == [401, 401, 401, 401]
    assert limits.auth_fail.peek("203.0.113.7") == 0.0


def test_a_junk_api_key_does_not_escape_the_read_limit(limits):
    limits.read = Buckets(rate=0.01, burst=1)
    limits.public_mode = "enforce"
    with TestClient(app) as client:
        assert client.get("/", headers={"X-API-Key": "junk-1"}).status_code == 200
        assert client.get("/", headers={"X-API-Key": "junk-2"}).status_code == 429


def test_wrong_operator_tokens_count_as_failed_authentications(limits):
    limits.auth_fail = Buckets(rate=0.01, burst=2)
    with TestClient(app) as client:
        for _ in range(2):
            r = client.post("/admin/mark_bot", json={"eth_address": "0x" + "1" * 40},
                            headers={"X-Admin-Token": "wrong"})
            assert r.status_code == 401
        r = client.post("/admin/mark_bot", json={"eth_address": "0x" + "1" * 40},
                        headers={"X-Admin-Token": "wrong"})
        assert r.status_code == 429


def test_a_client_that_is_the_proxy_itself_is_never_limited_per_address(limits, monkeypatch):
    monkeypatch.setenv("FORWARDED_ALLOW_IPS", "172.29.250.0/28")
    proxied = RateLimits(Settings())
    proxied.read = Buckets(rate=0.01, burst=1)
    proxied.public_mode = "enforce"
    assert proxied.unattributed("172.29.250.1") and not proxied.unattributed("203.0.113.1")
    app.state.rate_limits = proxied
    # the middleware holds its own reference: swap it for this test
    mw = next(m for m in app.user_middleware if m.cls is ratelimit.RateLimitMiddleware)
    saved = mw.kwargs["limits"]
    before = metrics.UNATTRIBUTED._value.get()
    try:
        app.middleware_stack = None  # rebuilt on the next request
        mw.kwargs["limits"] = proxied
        with TestClient(app, client=("172.29.250.1", 1)) as client:
            assert [client.get("/").status_code for _ in range(3)] == [200, 200, 200]
        with TestClient(app, client=("203.0.113.1", 1)) as client:
            assert [client.get("/").status_code for _ in range(2)] == [200, 429]
    finally:
        mw.kwargs["limits"] = saved
        app.state.rate_limits = saved
        app.middleware_stack = None
    assert metrics.UNATTRIBUTED._value.get() == before + 3


def _mcp_middleware(limits: RateLimits, accept: set[str]):
    """The limiter in front of a stand-in /mcp that accepts only `accept`."""
    import asyncio

    async def inner(scope, receive, send):
        auth = dict(scope["headers"]).get(b"authorization", b"").decode()
        status = 200 if auth.removeprefix("Bearer ") in accept else 401
        await send({"type": "http.response.start", "status": status, "headers": []})
        await send({"type": "http.response.body", "body": b""})

    mw = ratelimit.RateLimitMiddleware(app=inner, limits=limits, mcp_path="/mcp")

    def post(token: str, ip: str = "203.0.113.9") -> int:
        out: list[int] = []

        async def send(message):
            if message["type"] == "http.response.start":
                out.append(message["status"])

        scope = {"type": "http", "path": "/mcp", "method": "POST", "client": (ip, 1),
                 "headers": [(b"authorization", f"Bearer {token}".encode())]}
        asyncio.run(mw(scope, None, send))
        return out[0]

    return post


def test_fresh_random_mcp_tokens_still_hit_the_per_address_limit():
    limits = RateLimits(Settings(rate_limit_mcp_ip_rate=0.01, rate_limit_mcp_ip_burst=3))
    post = _mcp_middleware(limits, accept=set())
    codes = [post(f"random-{i}") for i in range(5)]
    assert codes == [401, 401, 401, 429, 429]
    # another address is unaffected
    assert post("random-x", ip="198.51.100.4") == 401


def test_a_flood_of_unverified_tokens_cannot_evict_a_verified_bucket():
    limits = RateLimits(Settings(rate_limit_mcp_rate=0.01, rate_limit_mcp_burst=2,
                                 rate_limit_mcp_ip_rate=1000, rate_limit_mcp_ip_burst=100000))
    limits.mcp_unverified = Buckets(rate=0.01, burst=2, max_keys=5)
    post = _mcp_middleware(limits, accept={"good"})
    assert post("good") == 200                       # accepted: promoted
    key = ratelimit.credential_key("good")
    assert key in limits.mcp and key not in limits.mcp_unverified
    for i in range(50):                              # far past the unverified store's size
        post(f"junk-{i}")
    assert key in limits.mcp
    assert post("good") == 200
    assert post("good") == 429                       # its own (spent) bucket survived, no fresh burst
