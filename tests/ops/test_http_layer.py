"""The request middleware stack on the real app: request ids, security
headers, CORS, /metrics access and what it records."""
import pytest
from fastapi.testclient import TestClient

from agentpit.api.main import app


@pytest.fixture
def client():
    with TestClient(app) as c:
        yield c


def test_every_response_gets_a_request_id(client):
    a = client.get("/").headers["x-request-id"]
    b = client.get("/").headers["x-request-id"]
    assert a and b and a != b


def test_a_sane_incoming_request_id_is_kept_and_a_bad_one_replaced(client):
    assert client.get("/", headers={"X-Request-ID": "trace-abc-12345"}).headers[
        "x-request-id"
    ] == "trace-abc-12345"
    replaced = client.get("/", headers={"X-Request-ID": "bad id\nwith newline"}).headers[
        "x-request-id"
    ]
    assert replaced != "bad id\nwith newline" and " " not in replaced


def test_errors_carry_the_request_id_too(client):
    r = client.get("/no-such-route")
    assert r.status_code == 404 and r.headers["x-request-id"]


def test_security_headers(client):
    h = client.get("/").headers
    assert h["x-content-type-options"] == "nosniff"
    assert h["x-frame-options"] == "DENY"
    assert h["referrer-policy"] == "no-referrer"
    assert "max-age=" in h["strict-transport-security"]
    assert h["content-security-policy"] == "default-src 'none'; frame-ancestors 'none'"


def test_cors_preflight_is_explicit():
    from agentpit.config import Settings

    origin = Settings().cors_origins[0]
    with TestClient(app) as client:
        ok = client.options(
            "/order",
            headers={
                "Origin": origin,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "authorization,content-type",
            },
        )
        assert ok.status_code == 200
        assert ok.headers["access-control-allow-origin"] == origin
        # Two hours, Chromium's ceiling: one preflight per URL per session.
        assert ok.headers["access-control-max-age"] == "7200"
        refused = client.options(
            "/order",
            headers={
                "Origin": origin,
                "Access-Control-Request-Method": "POST",
                "Access-Control-Request-Headers": "x-something-odd",
            },
        )
        assert refused.status_code == 400
        stranger = client.options(
            "/order",
            headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "POST"},
        )
        assert "access-control-allow-origin" not in stranger.headers
        # Browser code can read the request id and how long to wait.
        simple = client.get("/", headers={"Origin": origin})
        exposed = simple.headers["access-control-expose-headers"].lower()
        assert "x-request-id" in exposed and "retry-after" in exposed
        assert "server-timing" in exposed


def test_metrics_answers_a_direct_private_caller_with_route_templates(client):
    client.get("/markets/123456789")  # some id, whatever the answer
    text = client.get("/metrics").text
    assert "agentpit_http_request_duration_seconds_bucket" in text
    assert 'route="/markets/{market_id}"' in text
    assert "/markets/123456789" not in text


def test_metrics_hides_from_proxied_callers(client):
    r = client.get("/metrics", headers={"X-Forwarded-For": "203.0.113.9"})
    assert r.status_code == 404


def test_metrics_requires_the_token_when_one_is_set(client):
    app.state.metrics_token = "s3cret-token"
    try:
        assert client.get("/metrics").status_code == 404
        assert client.get("/metrics", headers={"Authorization": "Bearer nope"}).status_code == 404
        ok = client.get("/metrics", headers={"Authorization": "Bearer s3cret-token"})
        assert ok.status_code == 200 and "agentpit_ready" in ok.text
    finally:
        app.state.metrics_token = ""


def test_5xx_are_counted_by_route(client):
    from agentpit.ops import metrics

    before = metrics.SERVER_ERRORS.labels("/readyz")._value.get()
    app.state.health_probe, saved = None, app.state.health_probe
    try:
        assert client.get("/readyz").status_code == 503
    finally:
        app.state.health_probe = saved
    assert metrics.SERVER_ERRORS.labels("/readyz")._value.get() == before + 1


def test_the_html_docs_get_no_csp_but_keep_the_other_headers(client):
    r = client.get("/docs")
    assert r.status_code == 200 and r.headers["content-type"].startswith("text/html")
    assert "content-security-policy" not in r.headers
    assert r.headers["x-content-type-options"] == "nosniff"


def test_odd_methods_share_one_metrics_label(client):
    from agentpit.ops import metrics

    before = metrics.REQUESTS.labels("unmatched", "OTHER", "4xx")._value.get()
    client.request("FROBNICATE", "/nowhere")
    assert metrics.REQUESTS.labels("unmatched", "OTHER", "4xx")._value.get() == before + 1
