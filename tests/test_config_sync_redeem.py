import logging

import pytest

from agentpit.config import Settings


def _settings(monkeypatch, **env):
    for k in (
        "SYNC",
        "AGENTPIT_SYNC_MIN_VOLUME_24H",
        "AGENTPIT_SYNC_EXCLUDE_CHURN_SERIES",
        "AGENTPIT_SYNC_VERSIONS",
    ):
        monkeypatch.delenv(k, raising=False)
    for k, v in env.items():
        monkeypatch.setenv(k, v)
    return Settings(_env_file=None)


def test_new_knobs_defaults(monkeypatch):
    assert _settings(monkeypatch).sync_min_volume_24h == 1_000.0
    assert _settings(monkeypatch, AGENTPIT_SYNC_MIN_VOLUME_24H="2500").sync_min_volume_24h == 2_500.0


def test_churn_exclusion_is_on_by_default_and_reversible(monkeypatch):
    """The daily-temperature + sports-prop series are 89% of new creations, so
    the default is to drop them; the flag is there to switch it back without a
    code change."""
    assert _settings(monkeypatch).sync_exclude_churn_series is True
    off = _settings(monkeypatch, AGENTPIT_SYNC_EXCLUDE_CHURN_SERIES="false")
    assert off.sync_exclude_churn_series is False


def test_both_protocol_versions_are_admitted_by_default_and_v2_can_be_switched_off(
    monkeypatch,
):
    assert _settings(monkeypatch).sync_versions == ["v1", "v2"]
    assert _settings(monkeypatch, AGENTPIT_SYNC_VERSIONS="").sync_versions == ["v1", "v2"]
    v1 = _settings(monkeypatch, AGENTPIT_SYNC_VERSIONS='[" V1 ", "v1"]')
    assert v1.sync_versions == ["v1"]


@pytest.mark.parametrize(
    "value, versions",
    [
        ('["v1"]', ["v1"]),
        ("v1", ["v1"]),
        ('"v1"', ["v1"]),
        ("[v1]", ["v1"]),
        ("v1,v2", ["v1", "v2"]),
        ("v2 v1", ["v2", "v1"]),
    ],
)
def test_the_versions_switch_reads_the_ways_an_operator_types_it(
    monkeypatch, value, versions
):
    """`[v1]` is what `["v1"]` becomes once a shell strips the inner quotes."""
    assert _settings(monkeypatch, AGENTPIT_SYNC_VERSIONS=value).sync_versions == versions


@pytest.mark.parametrize("value", ["[]", '["v3"]', '["v1", "v3"]', '[""]', "null", "v1;v2"])
def test_a_versions_value_the_sync_cannot_read_admits_v1_only_and_says_so(
    monkeypatch, caplog, value
):
    """Settings() is built before the api serves, so raising here would take
    /order down with it. The switch is only set to turn v2 off, so v1 alone is
    the safe reading of a value it cannot read."""
    with caplog.at_level(logging.ERROR, logger="agentpit.config"):
        assert _settings(monkeypatch, AGENTPIT_SYNC_VERSIONS=value).sync_versions == ["v1"]
    assert "AGENTPIT_SYNC_VERSIONS" in caplog.text
