"""Parser tests against REAL `openssl s_client` output captured from live hosts."""

from pathlib import Path

import pytest

from app.checks.sclient import parse

FIXTURES = Path(__file__).parent / "fixtures" / "sclient"


def load(name: str) -> str:
    return (FIXTURES / name).read_text()


def test_pq_success() -> None:
    hs = parse(load("pq_success.txt"))
    assert hs.outcome == "accepted"
    assert hs.protocol == "TLSv1.3"
    assert hs.group == "X25519MLKEM768"
    assert hs.verify_code == 0


def test_classic_tls13_group_from_temp_key() -> None:
    # OpenSSL prints no "Negotiated TLS1.3 group" line for X25519, only Temp Key.
    hs = parse(load("tls13_x25519_success.txt"))
    assert (hs.outcome, hs.protocol, hs.group) == ("accepted", "TLSv1.3", "X25519")


def test_tls12_with_chain() -> None:
    hs = parse(load("tls12_default_showcerts.txt"))
    assert (hs.protocol, hs.group) == ("TLSv1.2", "secp256r1")
    assert len(hs.cert_pems) == 3


def test_tls10_success_version_label() -> None:
    hs = parse(load("tls10_success.txt"))
    assert (hs.outcome, hs.protocol) == ("accepted", "TLSv1.0")


@pytest.mark.parametrize(
    "name", ["tls13_alert_on_tls12_server.txt", "pq_reset_on_tls12_server.txt"]
)
def test_server_refusal_is_rejected_not_unknown(name: str) -> None:
    # Both files contain "Protocol: TLSv1.3" despite failing; we must not trust it.
    hs = parse(load(name))
    assert hs.outcome == "rejected"
    assert hs.protocol is None


def test_local_config_refusal_is_not_blamed_on_server() -> None:
    assert parse(load("tls10_local_no_protocols.txt")).outcome == "local_error"


def test_connection_refused_is_inconclusive() -> None:
    assert parse(load("connect_refused.txt")).outcome == "connection_failed"


@pytest.mark.parametrize(
    ("name", "code", "msg"),
    [
        ("expired_cert.txt", 10, "certificate has expired"),
        ("wrong_host.txt", 62, "hostname mismatch"),
    ],
)
def test_verify_errors(name: str, code: int, msg: str) -> None:
    hs = parse(load(name))
    assert hs.accepted
    assert (hs.verify_code, hs.verify_message) == (code, msg)


def test_empty_output() -> None:
    assert parse("").outcome == "connection_failed"
