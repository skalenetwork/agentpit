"""Operations settings never crash-loop the api on an operator's typo."""
import logging

import pytest

from agentpit.config import Settings


@pytest.mark.parametrize(
    "raw",
    [
        '["10.0.0.0/8","2001:db8::/32"]',
        "10.0.0.0/8,2001:db8::/32",
        "10.0.0.0/8 2001:db8::/32",
        " 10.0.0.0/8 , 2001:db8::/32 ",
        "[10.0.0.0/8, 2001:db8::/32]",
    ],
)
def test_exempt_cidrs_accept_json_and_separated_lists(monkeypatch, raw):
    monkeypatch.setenv("AGENTPIT_RATE_LIMIT_EXEMPT_CIDRS", raw)
    assert Settings().rate_limit_exempt_cidrs == ["10.0.0.0/8", "2001:db8::/32"]


def test_a_bad_entry_is_logged_and_skipped(monkeypatch, caplog):
    monkeypatch.setenv("AGENTPIT_RATE_LIMIT_EXEMPT_CIDRS", "10.0.0.0/8,not-a-net,[")
    with caplog.at_level(logging.ERROR, logger="agentpit.config"):
        assert Settings().rate_limit_exempt_cidrs == ["10.0.0.0/8"]
    assert any("not-a-net" in r.getMessage() for r in caplog.records)


@pytest.mark.parametrize("raw", ["", "[]"])
def test_empty_means_none(monkeypatch, raw):
    monkeypatch.setenv("AGENTPIT_RATE_LIMIT_EXEMPT_CIDRS", raw)
    assert Settings().rate_limit_exempt_cidrs == []


def test_a_mistyped_mode_enforces_instead_of_crashing(monkeypatch):
    monkeypatch.setenv("AGENTPIT_RATE_LIMIT_MODE", "enforcee")
    assert Settings().rate_limit_mode == "enforce"
