"""The load engine: virtual users sending real HTTP requests to the local test server.

Model: each virtual user (VU) is a loop that sends one request, waits for the
response, optionally pauses (the intensity's "think time"), and repeats. An optional
token bucket caps the combined request rate. Every completed request is recorded
with its completion second, latency, outcome and endpoint; a monitor turns each
finished second into a Snapshot and polls the target's /metrics.

Safety: one run at a time, hard limits from Settings, a wall-clock cap, an automatic
stop if the generator itself falls behind, and stop()/emergency_stop() that cancel
every in-flight request immediately.
"""

from __future__ import annotations

import asyncio
import contextlib
import random
import secrets
import time
from collections import defaultdict
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime

import aiohttp
import psutil

from bench.analysis import analyze_breaking_point, analyze_load, classify_steps
from bench.config import Settings
from bench.guard import check_target
from bench.models import (
    THINK_TIME_MS,
    BreakingPointConfig,
    EndpointStat,
    LoadConfig,
    Snapshot,
    StepResult,
    TargetInfo,
    TestRun,
    Totals,
)
from bench.stats import Bucket, error_pct, merge, round2, summarize


class BusyError(RuntimeError):
    pass


class LimitError(ValueError):
    pass


class TokenBucket:
    """Caps the combined request rate. Starts empty so there's no initial burst."""

    def __init__(self, rate: float) -> None:
        self.rate = rate
        self.tokens = 0.0
        self.last = time.monotonic()
        self.lock = asyncio.Lock()

    async def acquire(self) -> None:
        async with self.lock:
            while True:
                now = time.monotonic()
                self.tokens = min(self.rate, self.tokens + (now - self.last) * self.rate)
                self.last = now
                if self.tokens >= 1:
                    self.tokens -= 1
                    return
                await asyncio.sleep((1 - self.tokens) / self.rate)


def check_limits(cfg: LoadConfig | BreakingPointConfig, s: Settings) -> None:
    """Reject (never clamp) anything over the hard limits."""
    if isinstance(cfg, LoadConfig):
        if cfg.vus > s.max_vus:
            raise LimitError(f"At most {s.max_vus} virtual users.")
        if cfg.duration_s > s.max_duration_s:
            raise LimitError(f"At most {s.max_duration_s} seconds per test.")
        if cfg.rate_limit_rps and cfg.rate_limit_rps > s.max_rps:
            raise LimitError(f"At most {s.max_rps} requests per second.")
    else:
        if cfg.max_vus > s.max_vus:
            raise LimitError(f"At most {s.max_vus} virtual users.")
        if cfg.planned_seconds() > s.max_breaking_point_s:
            raise LimitError(
                f"This plan would take {cfg.planned_seconds()} s; "
                f"the limit is {s.max_breaking_point_s} s. "
                "Use fewer or shorter steps."
            )
    if cfg.timeout_ms / 1000 > s.request_timeout_s:
        raise LimitError(f"Request timeout can be at most {s.request_timeout_s:g} s.")


class Run:
    """State of one load or breaking-point run while it executes."""

    def __init__(self, cfg: LoadConfig | BreakingPointConfig, settings: Settings) -> None:
        self.cfg = cfg
        self.settings = settings
        self.id = datetime.now(UTC).strftime("%Y%m%d-%H%M%S-") + secrets.token_hex(3)
        self.base = settings.bench_target_url.rstrip("/")
        self.target_vus = 0
        self.phase = "starting"
        # (time, phase, target VUs) at every change, so each second is labelled with
        # what was happening while it ran, not when the monitor got to it.
        self.timeline: list[tuple[float, str, int]] = [(0.0, "starting", 0)]
        self.stop_event = asyncio.Event()
        self.stop_reason: str | None = None
        self.started = time.monotonic()
        self.seconds: dict[int, Bucket] = defaultdict(Bucket)
        self.per_endpoint: dict[str, Bucket] = defaultdict(Bucket)
        self.active = 0
        self.model = TestRun(
            id=self.id,
            kind=cfg.mode,
            config=cfg,
            status="running",
            started_at=datetime.now(UTC),
            target=TargetInfo(url=self.base),
        )
        self.vu_tasks: list[asyncio.Task[None]] = []
        self.limiter = (
            TokenBucket(cfg.rate_limit_rps)
            if isinstance(cfg, LoadConfig) and cfg.rate_limit_rps
            else None
        )
        self.think_s = THINK_TIME_MS[cfg.intensity] / 1000
        paths = list(cfg.endpoints)
        weights = [cfg.endpoints[p] for p in paths]
        self.pick: Callable[[], str] = lambda: random.choices(paths, weights)[0]

    def now_t(self) -> float:
        return time.monotonic() - self.started

    def set_load(self, phase: str, vus: int) -> None:
        self.phase, self.target_vus = phase, vus
        self.timeline.append((self.now_t(), phase, vus))

    def state_at(self, sec: int) -> tuple[str, int]:
        """Phase and VUs in force for most of second `sec`."""
        phase, vus = "starting", 0
        for t, p, v in self.timeline:
            if t <= sec + 0.5:
                phase, vus = p, v
        return phase, vus

    def stop(self, reason: str) -> None:
        if not self.stop_event.is_set():
            self.stop_reason = reason
            self.stop_event.set()

    # ---------------------------------------------------------------- traffic
    async def vu(self, idx: int, session: aiohttp.ClientSession) -> None:
        timeout = aiohttp.ClientTimeout(total=self.cfg.timeout_ms / 1000)
        while not self.stop_event.is_set() and idx < self.target_vus:
            if self.limiter:
                await self.limiter.acquire()
                if self.stop_event.is_set():
                    return
            path = self.pick()
            start = time.monotonic()
            ok, err = False, None
            try:
                async with session.get(self.base + path, timeout=timeout) as resp:
                    await resp.read()
                    ok = resp.status < 400
                    err = None if ok else f"http_{resp.status}"
            except TimeoutError:
                err = "timeout"
            except aiohttp.ClientConnectionError:
                err = "connection"
            except aiohttp.ClientError:
                err = "client_error"
            end = time.monotonic()
            latency_ms = (end - start) * 1000
            sec = int(end - self.started)
            self.seconds[sec].add(latency_ms, ok, err)
            self.per_endpoint[path].add(latency_ms, ok, err)
            if self.think_s:
                await asyncio.sleep(self.think_s * random.uniform(0.8, 1.2))

    def scale(self, session: aiohttp.ClientSession) -> None:
        """Start VU tasks up to target_vus; extra VUs notice and exit on their own."""
        self.vu_tasks = [t for t in self.vu_tasks if not t.done()]
        while len(self.vu_tasks) < self.target_vus:
            self.vu_tasks.append(asyncio.create_task(self.vu(len(self.vu_tasks), session)))

    # ---------------------------------------------------------------- monitoring
    async def monitor(self, session: aiohttp.ClientSession) -> None:
        proc = psutil.Process()
        proc.cpu_percent(None)
        next_sec = 0
        lag_strikes = 0
        while not self.stop_event.is_set():
            # Wake just after second `next_sec` ends. How late we actually wake is the
            # event-loop lag: a busy generator wakes late.
            wake_at = self.started + next_sec + 1.05
            await asyncio.sleep(max(0.0, wake_at - time.monotonic()))
            lag_ms = max(0.0, (time.monotonic() - wake_at) * 1000)
            metrics = await self.poll_target(session)
            self.model.snapshots.append(
                self.snapshot(next_sec, metrics, proc.cpu_percent(None), lag_ms)
            )
            next_sec += 1
            lag_strikes = lag_strikes + 1 if lag_ms > self.settings.max_loop_lag_ms else 0
            if lag_strikes >= 5:
                self.stop(
                    "Stopped automatically: the load generator fell more than "
                    f"{self.settings.max_loop_lag_ms:g} ms behind for 5 seconds."
                )

    async def poll_target(self, session: aiohttp.ClientSession) -> dict[str, object]:
        try:
            async with session.get(
                self.base + "/metrics", timeout=aiohttp.ClientTimeout(total=0.8)
            ) as r:
                data: dict[str, object] = await r.json()
                return data
        except (aiohttp.ClientError, TimeoutError, ValueError):
            return {}

    def snapshot(
        self, sec: int, m: dict[str, object], engine_cpu: float, lag_ms: float
    ) -> Snapshot:
        b = self.seconds.get(sec, Bucket())
        s = summarize(b.latencies)

        def num(key: str) -> float | None:
            v = m.get(key)
            return float(v) if isinstance(v, int | float) else None

        mem = num("mem_bytes") or num("rss_bytes")
        in_flight = num("in_flight")
        phase, vus = self.state_at(sec)
        return Snapshot(
            t=sec,
            phase=phase,
            active_vus=vus,
            requests=b.requests,
            ok=b.ok,
            failed=b.failed,
            errors=dict(b.errors),
            rps=float(b.requests),
            p50_ms=s.p50,
            p95_ms=s.p95,
            p99_ms=s.p99,
            max_ms=s.max,
            mean_ms=s.mean,
            target_cpu_pct=num("cpu_percent"),
            target_mem_bytes=int(mem) if mem is not None else None,
            target_in_flight=int(in_flight) if in_flight is not None else None,
            engine_cpu_pct=round(engine_cpu, 1),
            loop_lag_ms=round(lag_ms, 1),
        )

    # ---------------------------------------------------------------- summaries
    def window(self, start_t: int, end_t: int) -> Bucket:
        return merge(self.seconds[s] for s in range(start_t, end_t) if s in self.seconds)

    def step_result(self, index: int, vus: int, start_t: int, end_t: int) -> StepResult:
        # Skip the first second of a step: VUs are still starting.
        b = self.window(min(start_t + 1, end_t - 1), end_t)
        s = summarize(b.latencies)
        secs = max(1, end_t - min(start_t + 1, end_t - 1))
        cpu = [
            x.target_cpu_pct
            for x in self.model.snapshots
            if start_t < x.t < end_t and x.target_cpu_pct is not None
        ]
        return StepResult(
            index=index,
            vus=vus,
            start_t=start_t,
            end_t=end_t,
            requests=b.requests,
            rps=round(b.requests / secs, 1),
            p50_ms=s.p50,
            p95_ms=s.p95,
            p99_ms=s.p99,
            error_pct=error_pct(b),
            target_cpu_pct=round2(sum(cpu) / len(cpu)) if cpu else None,
        )

    def finalize_totals(self) -> None:
        all_b = merge(self.seconds.values())
        s = summarize(all_b.latencies)
        span = max(1, len(self.model.snapshots))
        self.model.totals = Totals(
            requests=all_b.requests,
            ok=all_b.ok,
            failed=all_b.failed,
            error_pct=error_pct(all_b),
            rps_avg=round(all_b.requests / span, 1),
            rps_peak=max((x.rps for x in self.model.snapshots), default=0.0),
            p50_ms=s.p50,
            p95_ms=s.p95,
            p99_ms=s.p99,
            max_ms=s.max,
            errors=dict(all_b.errors),
        )
        self.model.endpoints = [
            EndpointStat(path=p, requests=b.requests, ok=b.ok, failed=b.failed, **_pcts(b))
            for p, b in sorted(self.per_endpoint.items())
        ]


def _pcts(b: Bucket) -> dict[str, float | None]:
    s = summarize(b.latencies)
    return {"p50_ms": s.p50, "p95_ms": s.p95, "p99_ms": s.p99}


class Engine:
    """Owns the single active run. All public methods are safe to call from the API."""

    def __init__(
        self, settings: Settings, on_finish: Callable[[TestRun], Awaitable[None]] | None = None
    ) -> None:
        self.settings = settings
        self.run: Run | None = None
        self.task: asyncio.Task[None] | None = None
        self.on_finish = on_finish

    @property
    def busy(self) -> bool:
        return self.task is not None and not self.task.done()

    def start(self, cfg: LoadConfig | BreakingPointConfig) -> TestRun:
        if self.busy:
            raise BusyError("A test is already running. Stop it first.")
        check_limits(cfg, self.settings)
        check_target(self.settings.bench_target_url)
        self.run = Run(cfg, self.settings)
        self.task = asyncio.create_task(self._execute(self.run))
        return self.run.model

    def stop(self, reason: str = "Stopped by the operator.") -> bool:
        if self.run and self.busy:
            self.run.stop(reason)
            return True
        return False

    async def _execute(self, run: Run) -> None:
        connector = aiohttp.TCPConnector(limit=self.settings.max_vus + 20, force_close=False)
        cap = (
            self.settings.max_duration_s
            if isinstance(run.cfg, LoadConfig)
            else self.settings.max_breaking_point_s
        )
        try:
            async with aiohttp.ClientSession(connector=connector) as session:
                run.model.target = await self._target_info(run, session)
                monitor = asyncio.create_task(run.monitor(session))
                try:
                    async with asyncio.timeout(cap + 30):
                        if isinstance(run.cfg, LoadConfig):
                            await self._load(run, run.cfg, session)
                        else:
                            await self._breaking_point(run, run.cfg, session)
                except TimeoutError:
                    run.stop("Stopped automatically: hit the wall-clock limit.")
                run.stop_event.set()
                for t in run.vu_tasks:
                    t.cancel()
                await asyncio.gather(*run.vu_tasks, return_exceptions=True)
                monitor.cancel()
                with contextlib.suppress(asyncio.CancelledError):
                    await monitor
            run.finalize_totals()
            self._analyze(run)
            run.model.status = "stopped" if run.stop_reason else "completed"
            run.model.stop_reason = run.stop_reason
        except Exception as exc:
            run.model.status = "failed"
            run.model.stop_reason = f"{type(exc).__name__}: {exc}"[:300]
        finally:
            run.model.finished_at = datetime.now(UTC)
            if self.on_finish:
                await self.on_finish(run.model)

    async def _target_info(self, run: Run, session: aiohttp.ClientSession) -> TargetInfo:
        m = await run.poll_target(session)
        if not m:
            raise RuntimeError(f"The test server at {run.base} isn't answering /metrics.")
        cfg = m.get("config")
        return TargetInfo(
            url=run.base,
            cpu_limit_cores=m.get("cpu_limit_cores")
            if isinstance(m.get("cpu_limit_cores"), int | float)
            else None,
            mem_limit_bytes=m.get("mem_limit_bytes")
            if isinstance(m.get("mem_limit_bytes"), int)
            else None,
            config=cfg if isinstance(cfg, dict) else {},
        )

    async def _wait(self, run: Run, seconds: float) -> bool:
        """Sleep, waking early on stop. Returns False if the run was stopped."""
        try:
            await asyncio.wait_for(run.stop_event.wait(), timeout=seconds)
            return False
        except TimeoutError:
            return True

    async def _load(self, run: Run, cfg: LoadConfig, session: aiohttp.ClientSession) -> None:
        if cfg.ramp_up_s:
            ticks = cfg.ramp_up_s * 10
            for i in range(1, ticks + 1):
                run.set_load("ramp-up", max(1, round(cfg.vus * i / ticks)))
                run.scale(session)
                if not await self._wait(run, 0.1):
                    return
        run.set_load("steady", cfg.vus)
        run.scale(session)
        await self._wait(run, cfg.duration_s - cfg.ramp_up_s)

    async def _breaking_point(
        self, run: Run, cfg: BreakingPointConfig, session: aiohttp.ClientSession
    ) -> None:
        criticals = 0
        for k in range(cfg.step_count()):
            vus = min(cfg.max_vus, cfg.start_vus + k * cfg.step_vus)
            run.set_load(f"step {k + 1}", vus)
            run.scale(session)
            start_t = int(run.now_t())
            if not await self._wait(run, cfg.step_duration_s):
                return
            # Let the monitor publish the step's last second before summarizing it.
            await asyncio.sleep(1.1)
            end_t = int(run.now_t()) - 1
            run.model.steps.append(run.step_result(k, vus, start_t, end_t))
            run.model.steps = classify_steps(run.model.steps, cfg)
            if run.model.steps[-1].zone == "critical":
                criticals += 1
                if criticals > cfg.stop_after_critical_steps:
                    break
        run.set_load("recovery", cfg.start_vus)
        run.scale(session)
        await self._wait(run, cfg.recovery_s)

    def _analyze(self, run: Run) -> None:
        m = run.model
        if isinstance(run.cfg, BreakingPointConfig):
            recovery = [s for s in m.snapshots if s.phase == "recovery"]
            m.analysis = analyze_breaking_point(
                m.steps, recovery, m.snapshots, m.endpoints, m.totals, m.target, run.cfg
            )
        else:
            m.analysis = analyze_load(m.snapshots, m.endpoints, m.totals, m.target)
