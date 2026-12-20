"""Breaking-point classification and findings. Pure functions over measurements.

How a step is classified (all relative to the first, lightest step = baseline):
  degraded  p95 latency >= degradation_factor x baseline, or error rate >= error_degraded_pct
  critical  p95 >= critical_factor x baseline, or p95 >= the latency SLO, or error rate
            >= error_critical_pct, or throughput fell below 90% of the best step so far
            even though load went up (the server is doing less work under more load)

Capacity points:
  first degradation      first step that is degraded or worse
  critical threshold     first critical step
  maximum stable capacity the last step before the first degradation
  maximum tested capacity the heaviest step actually run
Recovery: after load drops back to the starting level, the time until three
consecutive seconds have p95 within 1.5x baseline (+5 ms for timer noise) and no
failed requests.
"""

from __future__ import annotations

from collections.abc import Sequence

from bench.models import (
    Analysis,
    BreakingPointConfig,
    CapacityPoint,
    EndpointStat,
    Finding,
    Recovery,
    Snapshot,
    StepResult,
    TargetInfo,
    Totals,
)

THROUGHPUT_DROP = 0.9
RECOVERY_RUN = 3
GENERATOR_CPU_PCT = 90.0
GENERATOR_LAG_MS = 100.0


def classify_steps(steps: Sequence[StepResult], cfg: BreakingPointConfig) -> list[StepResult]:
    if not steps:
        return []
    baseline = steps[0].p95_ms
    best_rps = 0.0
    out: list[StepResult] = []
    for i, s in enumerate(steps):
        degraded: list[str] = []
        critical: list[str] = []
        if s.p95_ms is None:
            if s.requests:
                critical.append("no request succeeded")
        elif baseline:
            ratio = s.p95_ms / baseline
            if ratio >= cfg.critical_factor:
                critical.append(f"p95 latency {s.p95_ms:g} ms is {ratio:.1f}x the baseline")
            elif ratio >= cfg.degradation_factor:
                degraded.append(f"p95 latency {s.p95_ms:g} ms is {ratio:.1f}x the baseline")
        if s.p95_ms is not None and s.p95_ms >= cfg.latency_slo_ms:
            critical.append(
                f"p95 latency {s.p95_ms:g} ms is over the {cfg.latency_slo_ms:g} ms limit"
            )
        if s.error_pct >= cfg.error_critical_pct and s.error_pct > 0:
            critical.append(f"{s.error_pct:g}% of requests failed")
        elif s.error_pct >= cfg.error_degraded_pct and s.error_pct > 0:
            degraded.append(f"{s.error_pct:g}% of requests failed")
        if i > 0 and best_rps and s.rps < THROUGHPUT_DROP * best_rps:
            critical.append(
                f"throughput fell to {s.rps:g} req/s from a best of {best_rps:g} despite more load"
            )
        best_rps = max(best_rps, s.rps)
        zone = "critical" if critical else "degraded" if degraded else "stable"
        out.append(s.model_copy(update={"zone": zone, "reasons": critical or degraded}))
    return out


def _point(s: StepResult, reason: str | None = None) -> CapacityPoint:
    return CapacityPoint(
        vus=s.vus, rps=s.rps, p95_ms=s.p95_ms, error_pct=s.error_pct, reason=reason
    )


def measure_recovery(
    recovery: Sequence[Snapshot], baseline_p95: float | None, window_s: int
) -> Recovery:
    if not recovery:
        return Recovery(
            measured=False,
            recovered=False,
            seconds=None,
            window_s=window_s,
            note="The run stopped before the recovery phase.",
        )
    if not baseline_p95:
        return Recovery(
            measured=False,
            recovered=False,
            seconds=None,
            window_s=window_s,
            note="No baseline latency to compare against.",
        )
    limit = baseline_p95 * 1.5 + 5
    good = [s.failed == 0 and s.p95_ms is not None and s.p95_ms <= limit for s in recovery]
    for i in range(len(good) - RECOVERY_RUN + 1):
        if all(good[i : i + RECOVERY_RUN]):
            return Recovery(
                measured=True,
                recovered=True,
                seconds=float(i),
                window_s=window_s,
                note=f"Back to normal (p95 at or under {limit:.0f} ms, no errors) {i} s after load dropped.",
            )
    return Recovery(
        measured=True,
        recovered=False,
        seconds=None,
        window_s=window_s,
        note=f"Still slow or failing {len(recovery)} s after load dropped.",
    )


def throughput_plateau(steps: Sequence[StepResult]) -> StepResult | None:
    """First step after which two further load increases each added under 5% throughput."""
    for i in range(len(steps) - 2):
        a, b, c = steps[i], steps[i + 1], steps[i + 2]
        if a.rps and b.rps < a.rps * 1.05 and c.rps < a.rps * 1.05 and b.vus > a.vus:
            return a
    return None


def generator_saturated(snapshots: Sequence[Snapshot]) -> bool:
    busy = [
        s
        for s in snapshots
        if (s.engine_cpu_pct or 0) >= GENERATOR_CPU_PCT or (s.loop_lag_ms or 0) >= GENERATOR_LAG_MS
    ]
    return len(busy) >= max(3, len(snapshots) // 10)


def _findings(
    totals: Totals | None,
    endpoints: Sequence[EndpointStat],
    snapshots: Sequence[Snapshot],
    target: TargetInfo,
    at: StepResult | None,
    saturated: bool,
) -> tuple[list[Finding], list[str]]:
    findings: list[Finding] = []
    recs: list[str] = []
    errors = totals.errors if totals else {}
    total_err = sum(errors.values())

    if saturated:
        findings.append(
            Finding(
                severity="medium",
                title="The load generator was near its own limit",
                detail="The engine's CPU or event-loop lag was high for part of the run, so some of the slowdown may "
                "come from the generator rather than the server. Treat capacity numbers as a lower bound.",
            )
        )
        recs.append(
            "Re-run with a lower request rate, or give the bench engine more CPU, to confirm the server's limit."
        )

    busy = [s.target_cpu_pct for s in snapshots if s.target_cpu_pct is not None]
    peak_cpu = max(busy) if busy else None
    cpu_at = at.target_cpu_pct if at else None
    slowest = max(
        (e for e in endpoints if e.p95_ms is not None), key=lambda e: e.p95_ms or 0, default=None
    )

    if (cpu_at is not None and cpu_at >= 85) or (
        at is None and peak_cpu is not None and peak_cpu >= 85
    ):
        findings.append(
            Finding(
                severity="high",
                title="CPU is the bottleneck",
                detail=f"The test server's process reached {cpu_at or peak_cpu:.0f}% of a CPU core"
                + (
                    f" (container limit {target.cpu_limit_cores:g} cores)"
                    if target.cpu_limit_cores
                    else ""
                )
                + ". Its single event loop can't start new requests while CPU-heavy ones run.",
            )
        )
        recs.append(
            "Move CPU-heavy work off the request path (cache results, precompute, or use background jobs), "
            "or run several worker processes behind a load balancer."
        )
    if slowest and slowest.path == "/api/io" and (cpu_at or peak_cpu or 0) < 70:
        pool = target.config.get("io_pool")
        findings.append(
            Finding(
                severity="high",
                title="The database-style connection pool is saturated",
                detail=f"/api/io had the slowest p95 ({slowest.p95_ms:g} ms) while CPU stayed low, so requests were "
                f"waiting for one of the {pool} pooled connections rather than doing work.",
            )
        )
        recs.append(
            "Raise the connection pool size (and the database's own limit), add caching for repeated "
            "queries, or set a pool wait timeout so requests fail fast instead of piling up."
        )
    elif slowest and slowest.path == "/api/compute":
        findings.append(
            Finding(
                severity="medium",
                title="The CPU-heavy endpoint is the slowest",
                detail=f"/api/compute had the highest p95 ({slowest.p95_ms:g} ms). Because it runs on the event loop, "
                "it also delays every other endpoint while it runs.",
            )
        )

    if errors.get("http_503"):
        findings.append(
            Finding(
                severity="medium",
                title="The server shed load with 503 responses",
                detail=f"{errors['http_503']} requests were turned away by the server's in-flight limit "
                f"({target.config.get('max_in_flight')}). This is graceful: it protects the requests already "
                "being served instead of slowing everything down.",
            )
        )
        recs.append(
            "Alert on 503 rates before users notice, and size capacity so the in-flight limit is only hit "
            "in true emergencies."
        )
    if errors.get("timeout"):
        findings.append(
            Finding(
                severity="high",
                title="Requests timed out",
                detail=f"{errors['timeout']} requests waited longer than the timeout. Work was queuing faster than "
                "the server could finish it.",
            )
        )
        recs.append(
            "Add admission control (reject early with 503) and timeouts on downstream calls so a backlog "
            "can't build up behind slow requests."
        )
    if errors.get("connection"):
        findings.append(
            Finding(
                severity="high",
                title="Connections were refused or reset",
                detail=f"{errors['connection']} requests couldn't connect: the server's accept queue or file "
                "descriptors ran out.",
            )
        )
        recs.append(
            "Raise the listen backlog and open-file limits, and put a reverse proxy with connection "
            "limits in front of the app."
        )

    mem = [s.target_mem_bytes for s in snapshots if s.target_mem_bytes is not None]
    if mem and target.mem_limit_bytes and max(mem) >= 0.85 * target.mem_limit_bytes:
        findings.append(
            Finding(
                severity="high",
                title="Memory came close to the container limit",
                detail=f"Peak {max(mem) / 1e6:.0f} MB of {target.mem_limit_bytes / 1e6:.0f} MB. Past the limit the "
                "container is killed, not slowed.",
            )
        )
        recs.append(
            "Find what grows with load (buffers, caches, queued requests) and cap it, or raise the limit."
        )

    if totals and not total_err and not findings:
        findings.append(
            Finding(
                severity="info",
                title="No bottleneck reached",
                detail="Every request succeeded and no resource was near its limit at this load.",
            )
        )
    return findings, recs


def analyze_breaking_point(
    steps: Sequence[StepResult],
    recovery: Sequence[Snapshot],
    all_snapshots: Sequence[Snapshot],
    endpoints: Sequence[EndpointStat],
    totals: Totals | None,
    target: TargetInfo,
    cfg: BreakingPointConfig,
) -> Analysis:
    baseline = steps[0].p95_ms if steps else None
    first_deg = next((s for s in steps if s.zone != "stable"), None)
    first_crit = next((s for s in steps if s.zone == "critical"), None)
    stable_steps = [
        s for s in steps if s.zone == "stable" and (first_deg is None or s.index < first_deg.index)
    ]
    max_stable = stable_steps[-1] if stable_steps else None
    max_tested = steps[-1] if steps else None
    saturated = generator_saturated(all_snapshots)
    findings, recs = _findings(
        totals, endpoints, all_snapshots, target, first_crit or first_deg, saturated
    )
    rec = measure_recovery(recovery, baseline, cfg.recovery_s)

    plateau = throughput_plateau(steps)
    if plateau is not None:
        findings.insert(
            0,
            Finding(
                severity="medium",
                title="Throughput leveled off before latency limits were hit",
                detail=f"From {plateau.vus} users on, requests per second stayed around {plateau.rps:g} while latency kept "
                "climbing. The server was already at full capacity there; extra users only added waiting time.",
            ),
        )
    if max_stable:
        recs.insert(
            0,
            f"Plan normal peak traffic at or below about {0.7 * max_stable.rps:.0f} req/s (70% of the "
            f"maximum stable capacity of {max_stable.rps:g} req/s at {max_stable.vus} users), leaving "
            "headroom for spikes.",
        )
    if first_crit is None and max_tested is not None:
        findings.append(
            Finding(
                severity="info",
                title="No critical point within the tested range",
                detail=f"The heaviest step ({max_tested.vus} users, {max_tested.rps:g} req/s) was not critical. "
                "Raise the maximum users to find the real limit.",
            )
        )
    if rec.measured and not rec.recovered:
        findings.append(
            Finding(
                severity="high",
                title="The server didn't recover after load dropped",
                detail=rec.note + " A backlog or leaked resource kept it slow.",
            )
        )
        recs.append(
            "Check for unbounded queues, retries that pile up, or connections that are never released."
        )
    elif rec.recovered and (rec.seconds or 0) > 10:
        findings.append(Finding(severity="medium", title="Slow recovery", detail=rec.note))
        recs.append(
            "Shorten recovery with request timeouts and by dropping queued work clients have given up on."
        )

    return Analysis(
        baseline_p95_ms=baseline,
        first_degradation=_point(first_deg, "; ".join(first_deg.reasons)) if first_deg else None,
        critical_threshold=_point(first_crit, "; ".join(first_crit.reasons))
        if first_crit
        else None,
        max_stable_capacity=_point(max_stable) if max_stable else None,
        max_tested_capacity=_point(max_tested) if max_tested else None,
        recovery=rec,
        generator_saturated=saturated,
        findings=findings,
        recommendations=list(dict.fromkeys(recs)),
    )


def analyze_load(
    snapshots: Sequence[Snapshot],
    endpoints: Sequence[EndpointStat],
    totals: Totals | None,
    target: TargetInfo,
) -> Analysis:
    saturated = generator_saturated(snapshots)
    findings, recs = _findings(totals, endpoints, snapshots, target, None, saturated)
    return Analysis(
        baseline_p95_ms=None,
        first_degradation=None,
        critical_threshold=None,
        max_stable_capacity=None,
        max_tested_capacity=None,
        recovery=None,
        generator_saturated=saturated,
        findings=findings,
        recommendations=list(dict.fromkeys(recs)),
    )
