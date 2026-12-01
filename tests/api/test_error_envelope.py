"""Every JSON error carries the envelope beside the `detail` it always had:
a stable `code`, a one-sentence `message` and `retry_after` (seconds, or
null). Handlers of our own exceptions, FastAPI's HTTPException and
validation errors, and an unhandled bug all answer it."""
from fastapi import FastAPI, HTTPException, Query
from fastapi.testclient import TestClient

from agentpit.api.exception_handlers import ErrorEnvelope, register_exception_handlers
from agentpit.domain import exceptions as errors

SPENT = "this account has used its daily gas budget — it resets at 00:00 UTC"


def _app() -> TestClient:
    app = FastAPI()
    register_exception_handlers(app)

    @app.get("/limited")
    def _limited():
        raise errors.GasBudgetExceededError(retry_after=42)

    @app.get("/teapot")
    def _teapot():
        raise HTTPException(status_code=401, detail="who are you", headers={"WWW-Authenticate": "Bearer"})

    @app.get("/empty")
    def _empty():
        raise HTTPException(status_code=304)

    @app.get("/typed")
    def _typed(n: int = Query(ge=1)):
        return n

    @app.get("/bug")
    def _bug():
        raise ZeroDivisionError

    @app.get("/missing")
    def _missing():
        raise errors.NotFoundError("There is no such thing.")

    return TestClient(app, raise_server_exceptions=False)


def _envelope(r) -> dict:
    body = r.json()
    ErrorEnvelope.model_validate(body)
    return body


def test_a_rate_limit_says_how_long_to_wait_in_the_body_and_the_header():
    r = _app().get("/limited")
    assert (r.status_code, r.headers["retry-after"]) == (429, "42")
    assert _envelope(r) == {
        "detail": SPENT,
        "code": "rate_limited",
        "message": SPENT,
        "retry_after": 42,
    }


def test_an_http_exception_keeps_its_headers():
    r = _app().get("/teapot")
    assert (r.status_code, r.headers["www-authenticate"]) == (401, "Bearer")
    assert _envelope(r)["code"] == "unauthorized"


def test_a_status_without_a_body_stays_without_one():
    r = _app().get("/empty")
    assert (r.status_code, r.content) == (304, b"")


def test_a_validation_error_keeps_its_list_and_names_the_field():
    body = _envelope(_app().get("/typed?n=0"))
    assert isinstance(body["detail"], list)
    assert body["code"] == "validation_error"
    assert body["message"].startswith("query.n: ")


def test_an_unknown_route_and_a_missing_thing_are_not_found():
    client = _app()
    assert _envelope(client.get("/nowhere")) | {"detail": None} == {
        "detail": None, "code": "not_found", "message": "Not Found", "retry_after": None
    }
    assert _envelope(client.get("/missing"))["message"] == "There is no such thing."


def test_a_bug_is_an_enveloped_500():
    r = _app().get("/bug")
    assert r.status_code == 500
    assert _envelope(r)["code"] == "internal_error"
