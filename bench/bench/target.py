"""The dedicated local test server. The ONLY thing the load engine ever sends traffic to.

It runs in its own container with CPU and memory limits (docker-compose.yml), on an
internal Docker network with no route to the internet. Each endpoint stresses a
different resource, so breaking points have a real, explainable cause:

  /static          small fixed response          network + HTTP stack
  /api/items       JSON built per request        light CPU + serialization
  /api/compute     repeated SHA-256 hashing      CPU (saturates first)
  /api/io          simulated database call       a fixed-size connection pool
                                                 (queueing, like a real DB pool)
  /metrics         this server's own CPU, memory and cgroup throttling
  /healthz         liveness

Admission control: above MAX_IN_FLIGHT concurrent requests it answers 503 rather
than queueing forever, which is how well-behaved production servers fail.

Run:  python -m bench.target   (port 8200)
"""

from __future__ import annotations

import asyncio
import hashlib
import json
import os
import time
from collections.abc import Awaitable, Callable
from pathlib import Path

import psutil
from aiohttp import web

MAX_IN_FLIGHT = int(os.environ.get("TARGET_MAX_IN_FLIGHT", "400"))
IO_POOL_SIZE = int(os.environ.get("TARGET_IO_POOL", "16"))
IO_LATENCY_S = float(os.environ.get("TARGET_IO_LATENCY_S", "0.02"))
COMPUTE_ROUNDS = int(os.environ.get("TARGET_COMPUTE_ROUNDS", "3000"))

STATIC_BODY = b"<!doctype html><title>QuantLock test page</title>" + b"x" * 2048
CGROUP = Path("/sys/fs/cgroup")


class State:
    def __init__(self) -> None:
        self.in_flight = 0
        self.handled = 0
        self.rejected = 0
        self.io_pool = asyncio.Semaphore(IO_POOL_SIZE)
        self.proc = psutil.Process()
        self.proc.cpu_percent(None)  # prime the counter
        self.started = time.monotonic()


STATE = web.AppKey("state", State)


Handler = Callable[[web.Request], Awaitable[web.StreamResponse]]


@web.middleware
async def admission(request: web.Request, handler: Handler) -> web.StreamResponse:
    st = request.app[STATE]
    if request.path in ("/metrics", "/healthz"):
        return await handler(request)
    if st.in_flight >= MAX_IN_FLIGHT:
        st.rejected += 1
        return web.Response(status=503, text="overloaded", headers={"Retry-After": "1"})
    st.in_flight += 1
    try:
        resp = await handler(request)
        st.handled += 1
        return resp
    finally:
        st.in_flight -= 1


async def static(_: web.Request) -> web.Response:
    return web.Response(body=STATIC_BODY, content_type="text/html")


async def items(_: web.Request) -> web.Response:
    now = time.time()
    data = [{"id": i, "name": f"item-{i}", "score": (i * 7919) % 101, "ts": now} for i in range(60)]
    return web.Response(text=json.dumps({"items": data}), content_type="application/json")


async def compute(_: web.Request) -> web.Response:
    # Deliberately CPU-bound and on the event loop: like a slow template render or
    # an unindexed query in a single-process app, it blocks everything else.
    digest = b"quantlock"
    for _i in range(COMPUTE_ROUNDS):
        digest = hashlib.sha256(digest).digest()
    return web.json_response({"digest": digest.hex()[:16]})


async def io(request: web.Request) -> web.Response:
    st = request.app[STATE]
    queued_at = time.monotonic()
    async with st.io_pool:
        waited = time.monotonic() - queued_at
        await asyncio.sleep(IO_LATENCY_S)
    return web.json_response({"pool_wait_ms": round(waited * 1000, 2)})


def _read(path: Path) -> str | None:
    try:
        return path.read_text().strip()
    except OSError:
        return None


def cgroup_stats() -> dict[str, float | int | None]:
    """Container-level numbers from cgroup v2, if the host exposes them."""
    out: dict[str, float | int | None] = {
        "cpu_limit_cores": None,
        "mem_limit_bytes": None,
        "mem_bytes": None,
        "throttled_periods": None,
    }
    cpu_max = _read(CGROUP / "cpu.max")
    if cpu_max and not cpu_max.startswith("max"):
        quota, period = cpu_max.split()
        out["cpu_limit_cores"] = round(int(quota) / int(period), 2)
    mem_max = _read(CGROUP / "memory.max")
    if mem_max and mem_max != "max":
        out["mem_limit_bytes"] = int(mem_max)
    mem_cur = _read(CGROUP / "memory.current")
    if mem_cur:
        out["mem_bytes"] = int(mem_cur)
    stat = _read(CGROUP / "cpu.stat")
    if stat:
        for line in stat.splitlines():
            k, _, v = line.partition(" ")
            if k == "nr_throttled":
                out["throttled_periods"] = int(v)
    return out


async def metrics(request: web.Request) -> web.Response:
    st = request.app[STATE]
    return web.json_response(
        {
            "cpu_percent": st.proc.cpu_percent(None),  # since the previous /metrics call
            "rss_bytes": st.proc.memory_info().rss,
            "in_flight": st.in_flight,
            "handled": st.handled,
            "rejected": st.rejected,
            "uptime_s": round(time.monotonic() - st.started, 1),
            "config": {
                "max_in_flight": MAX_IN_FLIGHT,
                "io_pool": IO_POOL_SIZE,
                "io_latency_ms": IO_LATENCY_S * 1000,
                "compute_rounds": COMPUTE_ROUNDS,
            },
            **cgroup_stats(),
        }
    )


async def healthz(_: web.Request) -> web.Response:
    return web.json_response({"status": "ok"})


def make_app() -> web.Application:
    app = web.Application(middlewares=[admission])
    app[STATE] = State()
    app.add_routes(
        [
            web.get("/static", static),
            web.get("/api/items", items),
            web.get("/api/compute", compute),
            web.get("/api/io", io),
            web.get("/metrics", metrics),
            web.get("/healthz", healthz),
        ]
    )
    return app


if __name__ == "__main__":
    web.run_app(
        make_app(),
        host="0.0.0.0",  # noqa: S104 - container port, reachable only on the internal network
        port=int(os.environ.get("PORT", "8200")),
        access_log=None,
        backlog=2048,
    )
