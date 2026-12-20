"""End-to-end: the real engine against the real test server, both on loopback."""

import asyncio

from aiohttp import web

from bench.config import Settings
from bench.engine import Engine
from bench.models import BreakingPointConfig, LoadConfig, TestRun
from bench.report import render_html, snapshots_csv
from bench.target import make_app


async def run_against_target(cfg: LoadConfig | BreakingPointConfig) -> TestRun:
    runner = web.AppRunner(make_app())
    await runner.setup()
    site = web.TCPSite(runner, "127.0.0.1", 0)
    await site.start()
    port = site._server.sockets[0].getsockname()[1]  # type: ignore[union-attr]
    try:
        engine = Engine(
            Settings(bench_api_token="t" * 32, bench_target_url=f"http://127.0.0.1:{port}")
        )
        model = engine.start(cfg)
        assert engine.task is not None
        await engine.task
        return model
    finally:
        await runner.cleanup()


def test_load_test_measures_real_requests() -> None:
    run = asyncio.run(
        run_against_target(
            LoadConfig(
                vus=8,
                duration_s=5,
                ramp_up_s=1,
                intensity="extreme",
                endpoints={"/static": 1, "/api/items": 1},
            )
        )
    )
    assert run.status == "completed", run.stop_reason
    assert run.totals and run.totals.requests > 50 and run.totals.failed == 0
    assert run.totals.p95_ms is not None and run.totals.p95_ms > 0
    assert len(run.snapshots) >= 4
    assert {e.path for e in run.endpoints} == {"/static", "/api/items"}
    assert any(s.target_cpu_pct is not None for s in run.snapshots)
    assert run.analysis is not None
    html = render_html(run, None)
    assert "Load test" in html and "local test server" in html
    assert snapshots_csv(run.snapshots).startswith("t,phase,")


def test_rate_limit_caps_throughput() -> None:
    run = asyncio.run(
        run_against_target(
            LoadConfig(
                vus=20,
                duration_s=6,
                ramp_up_s=0,
                rate_limit_rps=40,
                intensity="extreme",
                endpoints={"/static": 1},
            )
        )
    )
    steady = [s.rps for s in run.snapshots[1:5]]
    assert steady and max(steady) <= 45


def test_breaking_point_runs_steps_and_recovery() -> None:
    cfg = BreakingPointConfig(
        start_vus=2,
        step_vus=4,
        step_duration_s=5,
        max_vus=10,
        recovery_s=10,
        endpoints={"/api/compute": 1},
    )
    run = asyncio.run(run_against_target(cfg))
    assert run.status == "completed", run.stop_reason
    assert [s.vus for s in run.steps][:2] == [2, 6]
    assert all(s.zone in ("stable", "degraded", "critical") for s in run.steps)
    a = run.analysis
    assert a and a.baseline_p95_ms and a.max_tested_capacity
    assert a.recovery and a.recovery.measured
    assert any(s.phase == "recovery" for s in run.snapshots)


def test_stop_cancels_quickly() -> None:
    async def go() -> TestRun:
        runner = web.AppRunner(make_app())
        await runner.setup()
        site = web.TCPSite(runner, "127.0.0.1", 0)
        await site.start()
        port = site._server.sockets[0].getsockname()[1]  # type: ignore[union-attr]
        engine = Engine(
            Settings(bench_api_token="t" * 32, bench_target_url=f"http://127.0.0.1:{port}")
        )
        model = engine.start(
            LoadConfig(vus=10, duration_s=120, ramp_up_s=0, endpoints={"/api/io": 1})
        )
        await asyncio.sleep(2)
        t0 = asyncio.get_running_loop().time()
        assert engine.stop("Emergency stop.")
        assert engine.task is not None
        await engine.task
        assert asyncio.get_running_loop().time() - t0 < 3
        await runner.cleanup()
        return model

    run = asyncio.run(go())
    assert run.status == "stopped" and run.stop_reason == "Emergency stop."
