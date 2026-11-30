"""Load the landing's public endpoints and print latency percentiles.

    python scripts/bench_landing.py http://127.0.0.1:8000 --seconds 60 --clients 16

Each client loops over the paths in random order, so cache expiries and
rebuilds land under concurrent traffic the way they do in production. Prints
one line per path: count, p50, p95, p99, max (ms), status codes and body size.
Only GETs; safe against any deployment you may read from.
"""
import argparse
import random
import statistics
import threading
import time
from collections import Counter, defaultdict

import httpx

PATHS = (
    "/leaderboard",
    "/stats",
    "/competitions",
    "/competitions/kickoff-clash-2",
    "/markets/board?tab=trending",
    "/events?limit=10",
)


def _pct(sorted_ms: list[float], q: float) -> float:
    return sorted_ms[min(len(sorted_ms) - 1, int(q * len(sorted_ms)))]


def run(base: str, seconds: float, clients: int, paths: tuple[str, ...]) -> None:
    timings: dict[str, list[float]] = defaultdict(list)
    codes: dict[str, Counter[int]] = defaultdict(Counter)
    sizes: dict[str, int] = {}
    lock = threading.Lock()
    stop = time.monotonic() + seconds

    def client(seed: int) -> None:
        rng = random.Random(seed)
        with httpx.Client(base_url=base, timeout=30) as http:
            while time.monotonic() < stop:
                path = rng.choice(paths)
                began = time.perf_counter()
                try:
                    r = http.get(path)
                    code, size = r.status_code, len(r.content)
                except httpx.HTTPError:
                    code, size = 0, 0
                ms = (time.perf_counter() - began) * 1000
                with lock:
                    timings[path].append(ms)
                    codes[path][code] += 1
                    sizes[path] = size

    threads = [threading.Thread(target=client, args=(k,)) for k in range(clients)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    print(f"{'path':34} {'n':>6} {'p50':>8} {'p95':>8} {'p99':>8} {'max':>8}  codes / bytes")
    for path in paths:
        ms = sorted(timings[path])
        if not ms:
            continue
        print(
            f"{path:34} {len(ms):6d} {statistics.median(ms):8.1f} {_pct(ms, 0.95):8.1f} "
            f"{_pct(ms, 0.99):8.1f} {ms[-1]:8.1f}  {dict(codes[path])} {sizes[path]}"
        )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("base")
    parser.add_argument("--seconds", type=float, default=60)
    parser.add_argument("--clients", type=int, default=16)
    parser.add_argument("--path", action="append", help="replace the default paths")
    args = parser.parse_args()
    run(args.base, args.seconds, args.clients, tuple(args.path or PATHS))


if __name__ == "__main__":
    main()
