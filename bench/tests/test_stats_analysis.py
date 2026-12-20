from bench.analysis import classify_steps, measure_recovery
from bench.models import BreakingPointConfig, Snapshot, StepResult
from bench.stats import Bucket, merge, percentile, summarize


def test_percentiles_are_nearest_rank_over_every_value() -> None:
    vals = list(range(1, 101))
    assert percentile(vals, 50) == 50
    assert percentile(vals, 95) == 95
    assert percentile(vals, 99) == 99
    assert percentile([], 95) is None
    s = summarize([5.0, 1.0, 3.0])
    assert (s.count, s.p50, s.max, s.mean) == (3, 3.0, 5.0, 3.0)


def test_failed_requests_count_but_dont_skew_latency() -> None:
    b = Bucket()
    b.add(10, True, None)
    b.add(9999, False, "timeout")
    assert (b.ok, b.failed, b.errors) == (1, 1, {"timeout": 1})
    assert list(b.latencies) == [10]
    m = merge([b, b])
    assert (m.requests, m.errors) == (4, {"timeout": 2})


def step(i: int, vus: int, rps: float, p95: float | None, err: float = 0.0) -> StepResult:
    return StepResult(
        index=i,
        vus=vus,
        start_t=i * 10,
        end_t=i * 10 + 10,
        requests=int(rps * 9),
        rps=rps,
        p50_ms=p95,
        p95_ms=p95,
        p99_ms=p95,
        error_pct=err,
        target_cpu_pct=50,
    )


CFG = BreakingPointConfig(start_vus=5, step_vus=10, max_vus=55)


def test_zones_follow_latency_errors_and_throughput() -> None:
    steps = classify_steps(
        [
            step(0, 5, 100, 10),  # baseline
            step(1, 15, 280, 15),  # 1.5x: stable
            step(2, 25, 400, 25),  # 2.5x: degraded
            step(3, 35, 420, 30, 2),  # errors 2%: degraded
            step(4, 45, 300, 40),  # throughput fell below 90% of best: critical
            step(5, 55, 410, 60),  # 6x baseline: critical
        ],
        CFG,
    )
    assert [s.zone for s in steps] == [
        "stable",
        "stable",
        "degraded",
        "degraded",
        "critical",
        "critical",
    ]
    assert "throughput fell" in steps[4].reasons[0]
    assert "6.0x the baseline" in steps[5].reasons[0]


def test_latency_slo_and_total_failure_are_critical() -> None:
    steps = classify_steps(
        [step(0, 5, 100, 10), step(1, 15, 300, 1200), step(2, 25, 0, None, 100)], CFG
    )
    assert [s.zone for s in steps] == ["stable", "critical", "critical"]


def snap(t: int, p95: float | None, failed: int = 0) -> Snapshot:
    return Snapshot(
        t=t,
        phase="recovery",
        active_vus=5,
        requests=10,
        ok=10 - failed,
        failed=failed,
        rps=10,
        p95_ms=p95,
    )


def test_recovery_needs_three_good_seconds_in_a_row() -> None:
    r = measure_recovery(
        [snap(0, 900), snap(1, 14), snap(2, 400), snap(3, 12), snap(4, 11), snap(5, 13)], 10, 30
    )
    assert r.recovered and r.seconds == 3.0
    never = measure_recovery([snap(i, 500) for i in range(10)], 10, 30)
    assert never.measured and not never.recovered
    errors = measure_recovery([snap(i, 10, failed=1) for i in range(10)], 10, 30)
    assert not errors.recovered


def test_throughput_plateau_is_found() -> None:
    from bench.analysis import throughput_plateau

    steps = [
        step(0, 5, 1000, 10),
        step(1, 15, 2900, 12),
        step(2, 25, 3300, 14),
        step(3, 35, 3350, 20),
        step(4, 45, 3340, 30),
    ]
    p = throughput_plateau(steps)
    assert p is not None and p.vus == 25
    assert throughput_plateau(steps[:3]) is None
