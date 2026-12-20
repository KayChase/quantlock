"""Live fixture tests against public hosts with known configurations.

Run with `pytest -m live`. CI skips these (`-m "not live"`) because they depend
on third parties. If a host changes its configuration, the failure says
"FIXTURE CHANGED" and how to confirm, instead of a confusing assertion error.
"""

from __future__ import annotations

from collections.abc import Callable

import pytest

from app.config import get_settings
from app.engine import Scanner
from app.models import ScanResult

pytestmark = pytest.mark.live

_cache: dict[tuple[str, int], ScanResult] = {}


@pytest.fixture(scope="module")
def scanner() -> Scanner:
    return Scanner(get_settings())


def scanned(scanner: Scanner, host: str, port: int = 443) -> ScanResult:
    key = (host, port)
    if key not in _cache:
        _cache[key] = scanner.scan(host, port, "quick")
    r = _cache[key]
    if r.status in ("unreachable", "error"):
        pytest.skip(f"Fixture host {host}:{port} unreachable from here ({r.status_detail})")
    return r


def expect(host: str, port: int, expectation: str, observed: object, ok: bool) -> None:
    if not ok:
        pytest.fail(
            f"FIXTURE CHANGED? {host}:{port} was expected to {expectation}, but the scanner "
            f"observed: {observed!r}.\nConfirm by hand with:\n"
            f"  scan {host} --port {port} --profile quick --evidence\n"
            "If the host really changed its configuration, update tests/test_live.py. "
            "If it didn't, this is a scanner bug.",
            pytrace=False,
        )


def _pq(r: ScanResult) -> object:
    return r.pq.supported


def _version(v: str) -> Callable[[ScanResult], object]:
    return lambda r: next(x.supported for x in r.tls_versions.results if x.version == v)


LIVE_CASES = [
    # host, port, what we expect, how to observe it, expected value
    ("cloudflare.com", 443, "support X25519MLKEM768 (Cloudflare enables PQ by default)", _pq, True),
    ("www.google.com", 443, "support X25519MLKEM768 (Google enabled PQ in 2024)", _pq, True),
    (
        "tls-v1-2.badssl.com",
        1012,
        "refuse TLS 1.3 (TLS 1.2-only test host)",
        _version("TLSv1.3"),
        False,
    ),
    ("tls-v1-2.badssl.com", 1012, "have no PQ support", _pq, False),
    ("tls-v1-0.badssl.com", 1010, "accept TLS 1.0 (legacy test host)", _version("TLSv1.0"), True),
    (
        "expired.badssl.com",
        443,
        "serve an untrusted (expired) certificate",
        lambda r: r.certificate.trusted,
        False,
    ),
    (
        "ecc256.badssl.com",
        443,
        "serve an ECDSA P-256 certificate",
        lambda r: r.certificate.leaf and r.certificate.leaf.curve,
        "P-256",
    ),
    (
        "rsa4096.badssl.com",
        443,
        "serve an RSA-4096 certificate",
        lambda r: r.certificate.leaf and (r.certificate.leaf.key_type, r.certificate.leaf.key_size),
        ("RSA", 4096),
    ),
    (
        "wrong.host.badssl.com",
        443,
        "serve a certificate for a different hostname",
        lambda r: r.certificate.hostname_match,
        False,
    ),
]


@pytest.mark.parametrize(
    ("host", "port", "expectation", "observe", "expected"),
    LIVE_CASES,
    ids=[f"{c[0]}:{c[1]}-{i}" for i, c in enumerate(LIVE_CASES)],
)
def test_live_fixture(
    scanner: Scanner,
    host: str,
    port: int,
    expectation: str,
    observe: Callable[[ScanResult], object],
    expected: object,
) -> None:
    r = scanned(scanner, host, port)
    observed = observe(r)
    expect(host, port, expectation, observed, observed == expected)
