import pytest

from app.checks import ciphers, hosting
from app.checks.http import parse_hsts


@pytest.mark.parametrize(
    ("name", "expected"),
    [
        ("ECDHE-RSA-AES128-GCM-SHA256", []),
        ("ECDHE-ECDSA-CHACHA20-POLY1305", []),
        ("ECDHE-RSA-AES128-SHA", ["cbc_mode"]),
        ("AES128-GCM-SHA256", ["no_forward_secrecy"]),
        ("AES256-SHA", ["no_forward_secrecy", "cbc_mode"]),
        ("DES-CBC3-SHA", ["insecure", "no_forward_secrecy", "cbc_mode"]),
        ("ECDHE-RSA-RC4-SHA", ["insecure", "cbc_mode"]),
        ("ADH-AES128-SHA", ["insecure", "no_forward_secrecy", "cbc_mode"]),
    ],
)
def test_cipher_classification(name: str, expected: list[str]) -> None:
    assert ciphers.classify(name) == expected


def test_cipher_families_partition() -> None:
    names = [
        "ECDHE-ECDSA-AES128-GCM-SHA256",
        "ECDHE-RSA-AES128-SHA",
        "DHE-RSA-AES256-SHA",
        "AES128-SHA",
        "PSK-AES128-CBC-SHA",
    ]
    fams = ciphers.families(names)
    assert fams == {
        "ecdhe_ecdsa": ["ECDHE-ECDSA-AES128-GCM-SHA256"],
        "ecdhe_rsa": ["ECDHE-RSA-AES128-SHA"],
        "dhe": ["DHE-RSA-AES256-SHA"],
        "static_rsa": ["AES128-SHA"],
        "other": ["PSK-AES128-CBC-SHA"],
    }
    assert sorted(c for f in fams.values() for c in f) == sorted(names)


def test_hsts_parsing() -> None:
    assert parse_hsts("max-age=31536000; includeSubDomains; preload") == (31536000, True, True)
    assert parse_hsts('max-age="600"') == (600, False, False)
    assert parse_hsts("includeSubDomains") == (None, True, False)


def test_hosting_headers_beat_cname_and_ptr() -> None:
    provider, signals = hosting.detect(
        ["www.example.com.cdn.cloudflare.net"],
        {"server": "cloudflare", "cf-ray": "x"},
        ["ec2-1-2-3-4.compute-1.amazonaws.com"],
    )
    assert provider == "Cloudflare"
    assert {s.source for s in signals} == {"cname", "header", "ptr"}


def test_hosting_cname_only() -> None:
    assert hosting.detect(["ext-cust.squarespace.com"], {}, [])[0] == "Squarespace"


def test_hosting_unknown_is_none_not_a_guess() -> None:
    assert hosting.detect([], {"server": "nginx"}, ["mail.example.net"]) == (None, [])


def test_suffix_match_requires_label_boundary() -> None:
    # "evilgithub.io" must not match "github.io"
    assert hosting.detect(["evilgithub.io"], {}, [])[0] is None
