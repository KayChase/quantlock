"""End-to-end engine tests against real OpenSSL servers started on loopback.

These are deterministic and need no internet. They bypass the SSRF guard on
purpose (it would rightly refuse 127.0.0.1) by calling scan_resolved() with a
pre-built target; the guard has its own tests.
"""

from __future__ import annotations

import ipaddress
import subprocess
from collections.abc import Iterator
from pathlib import Path

import pytest

from app.config import get_settings
from app.engine import Scanner
from app.models import ScanResult
from app.net.guard import ResolvedTarget
from app.openssl import _free_port, _wait_listening
from tests.certs import write_cert

LOOPBACK = ipaddress.ip_address("127.0.0.1")


@pytest.fixture(scope="module")
def scanner() -> Scanner:
    s = get_settings().model_copy(update={"connect_timeout_s": 5.0})
    return Scanner(s)


class LocalServer:
    def __init__(self, openssl_bin: str, tmp: Path, args: list[str], **cert_kw: object) -> None:
        cert, key = write_cert(tmp, **cert_kw)
        self.port = _free_port()
        self.proc = subprocess.Popen(
            [
                openssl_bin,
                "s_server",
                "-accept",
                f"127.0.0.1:{self.port}",
                "-cert",
                str(cert),
                "-key",
                str(key),
                "-www",
                "-quiet",
                *args,
            ],
            stdin=subprocess.DEVNULL,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        import time

        _wait_listening(self.port, time.monotonic() + 10)

    def target(self) -> ResolvedTarget:
        return ResolvedTarget(
            hostname="localhost", port=self.port, addresses=(LOOPBACK,), connect_ip=LOOPBACK
        )

    def stop(self) -> None:
        self.proc.kill()
        self.proc.wait()


@pytest.fixture
def server(openssl_bin: str, tmp_path: Path) -> Iterator[object]:
    started: list[LocalServer] = []

    def start(args: list[str], **cert_kw: object) -> LocalServer:
        srv = LocalServer(openssl_bin, tmp_path, args, **cert_kw)
        started.append(srv)
        return srv

    yield start
    for srv in started:
        srv.stop()


def run(scanner: Scanner, srv: LocalServer, profile: str = "quick") -> ScanResult:
    return scanner.scan_resolved(srv.target(), lookup_ptr=False, profile=profile)  # type: ignore[arg-type]


def versions(r: ScanResult) -> dict[str, bool | None]:
    return {v.version: v.supported for v in r.tls_versions.results}


def test_pq_hybrid_server(scanner: Scanner, server) -> None:  # type: ignore[no-untyped-def]
    r = run(scanner, server(["-groups", "X25519MLKEM768:X25519"]))
    assert r.status == "ok"
    assert r.posture == "pq_ready"
    assert r.default_handshake.negotiated_group == "X25519MLKEM768"
    assert r.default_handshake.pq_negotiated is True
    assert r.pq.supported is True
    pq = {g.group: g.supported for g in r.pq.groups}
    assert pq == {"X25519MLKEM768": True, "SecP256r1MLKEM768": False, "SecP384r1MLKEM1024": False}
    assert versions(r)["TLSv1.3"] is True
    assert r.tls_versions.legacy_enabled is False


def test_tls13_without_pq(scanner: Scanner, server) -> None:  # type: ignore[no-untyped-def]
    r = run(scanner, server(["-groups", "X25519:secp256r1"]))
    assert r.posture == "tls13_no_pq"
    assert r.pq.supported is False
    assert r.default_handshake.negotiated_group == "X25519"
    assert r.default_handshake.pq_negotiated is False


def test_tls12_only_full_profile(scanner: Scanner, server) -> None:  # type: ignore[no-untyped-def]
    r = run(scanner, server(["-no_tls1_3"]), profile="full")
    assert r.posture == "legacy"
    assert versions(r) == {"TLSv1.0": False, "TLSv1.1": False, "TLSv1.2": True, "TLSv1.3": False}
    assert r.pq.supported is False
    assert r.default_handshake.protocol == "TLSv1.2"
    assert r.cipher_suites.state == "completed"
    assert r.cipher_suites.complete is True
    assert len(r.cipher_suites.tls12) > 0
    # Every reported suite has its own evidence trail.
    assert len(r.cipher_suites.evidence_ids) >= len(r.cipher_suites.tls12)


def test_quick_profile_marks_ciphers_not_checked(scanner: Scanner, server) -> None:  # type: ignore[no-untyped-def]
    r = run(scanner, server(["-no_tls1_3"]), profile="quick")
    assert r.cipher_suites.state == "not_checked"
    assert r.cipher_suites.tls12 == []
    assert r.cipher_suites.complete is None


def test_legacy_tls10_detected(scanner: Scanner, server) -> None:  # type: ignore[no-untyped-def]
    r = run(scanner, server(["-min_protocol", "TLSv1", "-cipher", "ALL:@SECLEVEL=0"]))
    assert versions(r)["TLSv1.0"] is True
    assert r.tls_versions.legacy_enabled is True


def test_certificate_details(scanner: Scanner, server) -> None:  # type: ignore[no-untyped-def]
    r = run(scanner, server([], kind="rsa2048", sans=("localhost",), days_valid=20))
    c = r.certificate
    assert c.state == "completed"
    assert c.leaf is not None
    assert (c.leaf.key_type, c.leaf.key_size) == ("RSA", 2048)
    assert c.hostname_match is True
    assert c.trusted is False  # self-signed
    assert c.verify_code == 18
    assert 18 <= c.leaf.days_until_expiry <= 20


def test_expired_cert(scanner: Scanner, server) -> None:  # type: ignore[no-untyped-def]
    r = run(scanner, server([], expired=True))
    assert r.certificate.trusted is False
    assert r.certificate.leaf is not None
    assert r.certificate.leaf.days_until_expiry < 0


def test_http_headers_read(scanner: Scanner, server) -> None:  # type: ignore[no-untyped-def]
    r = run(scanner, server([]))
    assert r.http.state == "completed"
    assert r.http.status_code == 200
    assert r.http.hsts is None


def test_unreachable_marks_everything_not_checked(scanner: Scanner) -> None:
    port = _free_port()  # nothing listening
    t = ResolvedTarget(hostname="localhost", port=port, addresses=(LOOPBACK,), connect_ip=LOOPBACK)
    r = scanner.scan_resolved(t, lookup_ptr=False)
    assert r.status == "unreachable"
    assert r.posture == "unreachable"
    for check in (r.pq, r.tls_versions, r.certificate, r.cipher_suites, r.http, r.hosting):
        assert check.state == "not_checked"
    assert r.pq.supported is None  # never a fabricated "no"
    assert len(r.evidence) == 1
    assert "attempt 2" in r.evidence[0].output  # retried exactly once


def test_every_evidence_reference_resolves(scanner: Scanner, server) -> None:  # type: ignore[no-untyped-def]
    r = run(scanner, server(["-groups", "X25519MLKEM768:X25519"]))
    ids = {e.id for e in r.evidence}
    refs = [
        r.default_handshake.evidence_id,
        r.certificate.evidence_id,
        r.http.evidence_id,
        *(v.evidence_id for v in r.tls_versions.results),
        *(g.evidence_id for g in r.pq.groups),
        *r.legacy_crypto.evidence_ids,
    ]
    assert r.legacy_crypto.evidence_ids
    # A modern OpenSSL server accepts none of the weak suites, and no SSL 3.0.
    assert r.legacy_crypto.state == "completed"
    assert r.legacy_crypto.ssl3_supported is False
    assert not any(f.supported for f in r.legacy_crypto.families)
    assert all(ref in ids for ref in refs)
    assert all(
        e.command.startswith(
            ("openssl s_client -connect 127.0.0.1:", "GET https://", "raw ClientHello version")
        )
        for e in r.evidence
    )


# ---------------------------------------------------------------- SMTP / STARTTLS


def _smtp_target(port: int) -> ResolvedTarget:
    return ResolvedTarget(
        hostname="localhost", port=port, addresses=(LOOPBACK,), connect_ip=LOOPBACK, protocol="smtp"
    )


def test_smtp_starttls_scan(scanner: Scanner, tmp_path: Path) -> None:
    import ssl

    from tests.smtp_stub import StartTLSServer

    cert, key = write_cert(tmp_path)
    srv = StartTLSServer(cert, key)
    try:
        r = scanner.scan_resolved(_smtp_target(srv.port), lookup_ptr=False, profile="quick")
    finally:
        srv.stop()
    assert r.status == "ok"
    assert r.protocol == "smtp"
    assert r.default_handshake.protocol == "TLSv1.3"
    assert r.certificate.leaf is not None and r.certificate.hostname_match is True
    assert r.http.state == "not_checked"  # no HTTP on a mail server
    assert all("-starttls smtp" in e.command for e in r.evidence)
    # Python's server offers whatever groups its OpenSSL defaults to (ML-KEM hybrid from 3.5).
    if ssl.OPENSSL_VERSION_INFO >= (3, 5):
        assert r.pq.supported is True
        assert r.posture == "pq_ready"


def test_smtp_server_without_starttls_is_no_tls(scanner: Scanner, tmp_path: Path) -> None:
    from tests.smtp_stub import StartTLSServer

    cert, key = write_cert(tmp_path)
    srv = StartTLSServer(cert, key, offer_starttls=False)
    try:
        r = scanner.scan_resolved(_smtp_target(srv.port), lookup_ptr=False, profile="quick")
    finally:
        srv.stop()
    # Plaintext-only mail is a real finding: connected, but no TLS at all.
    assert r.status == "no_tls"
    assert r.pq.supported is None or r.pq.supported is False


def test_smtp_blocked_egress_is_not_reported_as_unreachable(
    scanner: Scanner, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(scanner, "smtp_egress_ok", lambda: False)
    r = scanner.scan_resolved(_smtp_target(_free_port()), lookup_ptr=False)
    assert r.status == "error"
    assert r.posture == "not_checked"
    assert "port 25" in (r.status_detail or "")
