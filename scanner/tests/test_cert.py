import pytest

from app.checks.cert import hostname_matches, parse_pem
from tests.certs import make_cert


@pytest.mark.parametrize(
    ("kind", "key_type", "size", "curve"),
    [
        ("ec256", "EC", 256, "P-256"),
        ("rsa2048", "RSA", 2048, None),
        ("ed25519", "Ed25519", 256, None),
    ],
)
def test_key_types(kind: str, key_type: str, size: int, curve: str | None) -> None:
    info = parse_pem(make_cert(kind)[0])
    assert (info.key_type, info.key_size, info.curve) == (key_type, size, curve)
    assert info.quantum_vulnerable  # every classical key falls to Shor's algorithm
    assert info.self_signed


def test_expiry_and_sans() -> None:
    info = parse_pem(make_cert(sans=("a.example.com", "b.example.com"), days_valid=10)[0])
    assert info.sans == ["a.example.com", "b.example.com"]
    assert 8 <= info.days_until_expiry <= 10
    assert parse_pem(make_cert(expired=True)[0]).days_until_expiry < 0


def test_signature_algorithm_named() -> None:
    assert parse_pem(make_cert("ec256")[0]).signature_algorithm == "ecdsa-with-sha256"
    assert parse_pem(make_cert("rsa2048")[0]).signature_algorithm == "rsa-with-sha256"


@pytest.mark.parametrize(
    ("host", "sans", "ok"),
    [
        ("example.com", ["example.com"], True),
        ("www.example.com", ["*.example.com"], True),
        ("a.b.example.com", ["*.example.com"], False),  # wildcard covers one label only
        ("example.com", ["*.example.com"], False),
        ("Example.COM", ["example.com"], True),
        ("other.com", ["example.com"], False),
    ],
)
def test_hostname_matching(host: str, sans: list[str], ok: bool) -> None:
    assert hostname_matches(host, sans) is ok
