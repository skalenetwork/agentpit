"""deploy/Caddyfile sends exactly one HSTS header, the API's own value, on both TLS hosts.

The header is immediate rather than `?`-deferred so that Caddy's own answers
(a 413, a 502, a file_server error) carry it; a deferred one reaches only what
passes through the header handler. Immediate means the API's copy would come
out as a second line, so every reverse_proxy on those hosts drops it.
"""
from pathlib import Path

import pytest

from agentpit.ops.http import SECURITY_HEADERS

CADDYFILE = Path(__file__).resolve().parents[2] / "deploy" / "Caddyfile"
HSTS = dict(SECURITY_HEADERS)[b"strict-transport-security"].decode()
TLS_SITES = ("app.agentpit.dev", "api.agentpit.dev")
# Plain http: browsers ignore HSTS there.
PLAIN_SITES = ("http://23.88.62.130", ":8000")
DROP = "header_down -Strict-Transport-Security"


def _lines(text: str) -> list[str]:
    """Stripped lines without comments, so a comment naming a directive neither
    satisfies a check nor breaks one."""
    return [s for s in (line.strip() for line in text.splitlines()) if s and not s.startswith("#")]


def _depth(line: str) -> int:
    # Placeholders such as {path} open and close on one line.
    return line.count("{") - line.count("}")


def _body(lines: list[str], start: int) -> list[str]:
    """What the block opened on lines[start] holds, brace-matched."""
    depth = 0
    for i in range(start, len(lines)):
        depth += _depth(lines[i])
        if depth == 0:
            return lines[start + 1 : i]
    raise AssertionError(f"unclosed block: {lines[start]}")


def _site(lines: list[str], name: str) -> list[str] | None:
    for i, line in enumerate(lines):
        if line == f"{name} {{":
            return _body(lines, i)
    return None


def _top(body: list[str]) -> list[str]:
    """A block's own directives, not those of the blocks nested in it."""
    depth, out = 0, []
    for line in body:
        if depth == 0:
            out.append(line)
        depth += _depth(line)
    return out


def problems(text: str, value: str = HSTS) -> list[str]:
    lines = _lines(text)
    found: list[str] = []
    want = f'header Strict-Transport-Security "{value}"'
    snippet = _site(lines, "(hsts)")
    if snippet != [want]:
        found.append(f"(hsts) is not exactly {want!r}: {snippet}")
    found += [f"another HSTS line: {line}" for line in lines if "Strict-Transport-Security" in line and line not in (want, DROP)]
    for name in TLS_SITES:
        body = _site(lines, name)
        if body is None:
            found.append(f"no {name} block")
            continue
        if "import hsts" not in _top(body):
            found.append(f"{name} does not import hsts")
        for i, line in enumerate(body):
            if line.split()[0] == "reverse_proxy" and not (line.endswith("{") and DROP in _body(body, i)):
                found.append(f"{name}: {line!r} passes the API's own HSTS through as a second header")
    for name in PLAIN_SITES:
        body = _site(lines, name)
        if body is None:
            found.append(f"no {name} block")
        elif "import hsts" in body:
            found.append(f"{name} is plain http and imports hsts")
    return found


def test_the_caddyfile_sends_one_hsts_header_on_each_tls_host():
    assert problems(CADDYFILE.read_text()) == []


def test_the_value_is_the_apis_own_with_subdomains():
    assert HSTS == "max-age=63072000; includeSubDomains"


@pytest.mark.parametrize(
    ("old", "new"),
    [
        pytest.param('header Strict-Transport-Security "', 'header ?Strict-Transport-Security "', id="deferred"),
        pytest.param(f'"{HSTS}"', '"max-age=300"', id="another value"),
        pytest.param("api.agentpit.dev {\n\timport hsts\n", "api.agentpit.dev {\n", id="api without the import"),
        pytest.param("app.agentpit.dev {\n\timport hsts\n", "app.agentpit.dev {\n\t# import hsts\n", id="a commented import"),
        pytest.param(f"\treverse_proxy api:8000 {{\n\t\t{DROP}\n\t}}\n}}", "\treverse_proxy api:8000\n}", id="api proxy keeps the API's copy"),
        pytest.param(f"\t\treverse_proxy api:8000 {{\n\t\t\t{DROP}\n\t\t}}\n", "\t\treverse_proxy api:8000\n", id="app proxy keeps the API's copy"),
        pytest.param("http://23.88.62.130 {\n", "http://23.88.62.130 {\n\timport hsts\n", id="plain http imports it"),
        pytest.param("\tencode zstd gzip\n\n\troot * /srv\n", '\tencode zstd gzip\n\theader Strict-Transport-Security "max-age=1"\n\troot * /srv\n', id="a second header"),
    ],
)
def test_the_check_catches(old, new):
    text = CADDYFILE.read_text()
    assert text.count(old) == 1, f"the Caddyfile no longer holds {old!r}; update this case"
    assert problems(text.replace(old, new)) != []
