"""Every payload the bench service accepts or returns.

Honesty rule (same as the scanner): numbers are measurements or None. Anything the
service couldn't measure (for example container memory on a host without cgroup v2)
is None, never 0.
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from bench.guard import ENDPOINTS

Intensity = Literal["light", "moderate", "heavy", "extreme"]
# Pause between one virtual user's requests. "extreme" sends the next request as soon
# as the previous one returns.
THINK_TIME_MS: dict[str, int] = {"light": 1000, "moderate": 250, "heavy": 50, "extreme": 0}
Zone = Literal["stable", "degraded", "critical"]
RunStatus = Literal["running", "completed", "stopped", "failed"]


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid")


def _check_endpoints(weights: dict[str, int]) -> dict[str, int]:
    unknown = set(weights) - set(ENDPOINTS)
    if unknown:
        raise ValueError(
            f"Unknown endpoint(s): {', '.join(sorted(unknown))}. Allowed: {', '.join(ENDPOINTS)}"
        )
    if not any(w > 0 for w in weights.values()) or any(w < 0 or w > 100 for w in weights.values()):
        raise ValueError("Endpoint weights must be 0-100 with at least one above 0.")
    return {k: v for k, v in weights.items() if v > 0}


class LoadConfig(Model):
    mode: Literal["load"] = "load"
    vus: int = Field(default=20, ge=1, description="Virtual users (concurrent request loops)")
    duration_s: int = Field(default=30, ge=5)
    ramp_up_s: int = Field(default=5, ge=0, le=120)
    rate_limit_rps: int | None = Field(
        default=None, ge=1, description="Cap across all users; None = no cap"
    )
    intensity: Intensity = "heavy"
    endpoints: dict[str, int] = Field(
        default_factory=lambda: {"/static": 40, "/api/items": 40, "/api/compute": 10, "/api/io": 10}
    )
    timeout_ms: int = Field(default=5000, ge=100, le=10_000)

    @field_validator("endpoints")
    @classmethod
    def check_endpoints(cls, v: dict[str, int]) -> dict[str, int]:
        return _check_endpoints(v)

    @model_validator(mode="after")
    def _ramp(self) -> LoadConfig:
        if self.ramp_up_s >= self.duration_s:
            raise ValueError("Ramp-up must be shorter than the test duration.")
        return self


class BreakingPointConfig(Model):
    mode: Literal["breaking_point"] = "breaking_point"
    start_vus: int = Field(default=5, ge=1, le=100)
    step_vus: int = Field(default=10, ge=1, le=200)
    step_duration_s: int = Field(default=10, ge=5, le=60)
    max_vus: int = Field(default=150, ge=2)
    intensity: Intensity = "extreme"
    endpoints: dict[str, int] = Field(
        default_factory=lambda: {"/static": 30, "/api/items": 30, "/api/compute": 25, "/api/io": 15}
    )
    timeout_ms: int = Field(default=5000, ge=100, le=10_000)
    # How a step is classified, relative to the first (baseline) step.
    degradation_factor: float = Field(default=2.0, ge=1.1, le=20)
    critical_factor: float = Field(default=5.0, ge=1.2, le=50)
    latency_slo_ms: float = Field(default=1000, ge=10, le=10_000)
    error_degraded_pct: float = Field(default=1.0, ge=0, le=50)
    error_critical_pct: float = Field(default=5.0, ge=0, le=100)
    recovery_s: int = Field(default=30, ge=10, le=120)
    stop_after_critical_steps: int = Field(default=1, ge=0, le=5)

    @field_validator("endpoints")
    @classmethod
    def check_endpoints(cls, v: dict[str, int]) -> dict[str, int]:
        return _check_endpoints(v)

    @model_validator(mode="after")
    def _order(self) -> BreakingPointConfig:
        if self.max_vus <= self.start_vus:
            raise ValueError("Maximum virtual users must be above the starting number.")
        if self.critical_factor <= self.degradation_factor:
            raise ValueError("The critical factor must be larger than the degradation factor.")
        if self.error_critical_pct < self.error_degraded_pct:
            raise ValueError("The critical error rate must be at least the degraded error rate.")
        return self

    def step_count(self) -> int:
        return (self.max_vus - self.start_vus + self.step_vus - 1) // self.step_vus + 1

    def planned_seconds(self) -> int:
        return self.step_count() * self.step_duration_s + self.recovery_s


class Snapshot(Model):
    """One second of a run."""

    t: int = Field(description="Seconds since the run started")
    phase: str
    active_vus: int
    requests: int
    ok: int
    failed: int
    errors: dict[str, int] = {}
    rps: float
    p50_ms: float | None = None
    p95_ms: float | None = None
    p99_ms: float | None = None
    max_ms: float | None = None
    mean_ms: float | None = None
    target_cpu_pct: float | None = None
    target_mem_bytes: int | None = None
    target_in_flight: int | None = None
    engine_cpu_pct: float | None = None
    loop_lag_ms: float | None = None


class EndpointStat(Model):
    path: str
    requests: int
    ok: int
    failed: int
    p50_ms: float | None
    p95_ms: float | None
    p99_ms: float | None


class Totals(Model):
    requests: int
    ok: int
    failed: int
    error_pct: float
    rps_avg: float
    rps_peak: float
    p50_ms: float | None
    p95_ms: float | None
    p99_ms: float | None
    max_ms: float | None
    errors: dict[str, int] = {}


class StepResult(Model):
    index: int
    vus: int
    start_t: int
    end_t: int
    requests: int
    rps: float
    p50_ms: float | None
    p95_ms: float | None
    p99_ms: float | None
    error_pct: float
    target_cpu_pct: float | None
    zone: Zone = "stable"
    reasons: list[str] = []


class CapacityPoint(Model):
    vus: int
    rps: float
    p95_ms: float | None
    error_pct: float
    reason: str | None = None


class Recovery(Model):
    measured: bool
    recovered: bool
    seconds: float | None
    window_s: int
    note: str


class Finding(Model):
    severity: Literal["high", "medium", "low", "info"]
    title: str
    detail: str


class Analysis(Model):
    baseline_p95_ms: float | None
    first_degradation: CapacityPoint | None
    critical_threshold: CapacityPoint | None
    max_stable_capacity: CapacityPoint | None
    max_tested_capacity: CapacityPoint | None
    recovery: Recovery | None
    generator_saturated: bool
    findings: list[Finding]
    recommendations: list[str]


class TargetInfo(Model):
    url: str
    cpu_limit_cores: float | None = None
    mem_limit_bytes: int | None = None
    config: dict[str, float | int] = {}


class TestRun(Model):
    __test__ = False  # a data model, not a pytest test class

    id: str
    kind: Literal["load", "breaking_point"]
    config: LoadConfig | BreakingPointConfig
    status: RunStatus
    stop_reason: str | None = None
    started_at: datetime
    finished_at: datetime | None = None
    target: TargetInfo
    snapshots: list[Snapshot] = []
    steps: list[StepResult] = []
    endpoints: list[EndpointStat] = []
    totals: Totals | None = None
    analysis: Analysis | None = None


class Primitive(Model):
    algorithm: str
    family: Literal["classical", "post_quantum"]
    kind: Literal["key_exchange", "signature"]
    op: str
    ops_per_sec: float


class Handshake(Model):
    label: str
    group: str
    group_kind: Literal["classical", "hybrid", "post_quantum"]
    cert: str
    available: bool
    handshakes_per_sec: float | None = None
    mean_ms: float | None = None
    client_hello_bytes: int | None = Field(
        default=None, description="Bytes the client wrote during the handshake"
    )
    server_bytes: int | None = Field(
        default=None, description="Bytes the client read during the handshake"
    )
    negotiated_group: str | None = None
    signature_type: str | None = None
    error: str | None = None


class PqcConfig(Model):
    seconds_per_algorithm: int = Field(default=2, ge=1, le=10)
    seconds_per_handshake_test: int = Field(default=3, ge=1, le=15)


class PqcRun(Model):
    id: str
    status: RunStatus
    stop_reason: str | None = None
    config: PqcConfig
    started_at: datetime
    finished_at: datetime | None = None
    openssl_version: str | None = None
    primitives: list[Primitive] = []
    handshakes: list[Handshake] = []
    findings: list[Finding] = []
    recommendations: list[str] = []
