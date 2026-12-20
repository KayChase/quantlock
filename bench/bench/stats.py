"""Latency statistics. Pure functions over raw measurements (no sampling or
estimation): every percentile is computed from every request in the window."""

from __future__ import annotations

import math
from array import array
from collections.abc import Iterable, Sequence
from dataclasses import dataclass, field


def percentile(sorted_values: Sequence[float], q: float) -> float | None:
    """Nearest-rank percentile (q in 0-100) of an already sorted sequence."""
    if not sorted_values:
        return None
    if q <= 0:
        return float(sorted_values[0])
    rank = math.ceil(q / 100 * len(sorted_values))
    return float(sorted_values[min(rank, len(sorted_values)) - 1])


@dataclass(frozen=True)
class Summary:
    count: int
    p50: float | None
    p95: float | None
    p99: float | None
    max: float | None
    mean: float | None


def summarize(values: Iterable[float]) -> Summary:
    s = sorted(values)
    if not s:
        return Summary(0, None, None, None, None, None)
    return Summary(
        count=len(s),
        p50=round2(percentile(s, 50)),
        p95=round2(percentile(s, 95)),
        p99=round2(percentile(s, 99)),
        max=round2(s[-1]),
        mean=round2(sum(s) / len(s)),
    )


def round2(v: float | None) -> float | None:
    return None if v is None else round(v, 2)


@dataclass
class Bucket:
    """Everything that completed within one second (or one endpoint)."""

    latencies: array[float] = field(default_factory=lambda: array("f"))
    ok: int = 0
    failed: int = 0
    errors: dict[str, int] = field(default_factory=dict)

    def add(self, latency_ms: float, ok: bool, error: str | None) -> None:
        if ok:
            self.ok += 1
            self.latencies.append(latency_ms)
        else:
            self.failed += 1
            if error:
                self.errors[error] = self.errors.get(error, 0) + 1

    @property
    def requests(self) -> int:
        return self.ok + self.failed


def merge(buckets: Iterable[Bucket]) -> Bucket:
    out = Bucket()
    for b in buckets:
        out.latencies.extend(b.latencies)
        out.ok += b.ok
        out.failed += b.failed
        for k, v in b.errors.items():
            out.errors[k] = out.errors.get(k, 0) + v
    return out


def error_pct(b: Bucket) -> float:
    return round(100 * b.failed / b.requests, 2) if b.requests else 0.0
