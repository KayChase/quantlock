import json
from pathlib import Path

import pytest

from app.checks import ct, mx

FIX = Path(__file__).parent / "fixtures" / "ct"


@pytest.mark.parametrize(
    ("host", "provider"),
    [
        ("aspmx.l.google.com", "Google Workspace"),
        ("ALT1.ASPMX.L.GOOGLE.COM.", "Google Workspace"),
        ("contoso-com.mail.protection.outlook.com", "Microsoft 365"),
        ("mx0a-001.pphosted.com", "Proofpoint"),
        ("us-smtp-inbound-1.mimecast.com", "Mimecast"),
        ("mail.example.org", None),
        ("evilgoogle.com", None),  # suffix match must respect label boundaries
    ],
)
def test_mx_provider(host: str, provider: str | None) -> None:
    assert mx.provider_for(host) == provider


def test_crtsh_fixture_parsing_drops_junk() -> None:
    names = ct.names_from_crtsh(json.loads((FIX / "crtsh_badssl.json").read_text()))
    assert any("?" in n for n in names)  # the raw feed really contains junk...
    kept = ct.filter_names("badssl.com", names)
    assert kept and all("?" not in n and n.endswith("badssl.com") for n in kept)  # ...we drop it


def test_certspotter_fixture_parsing() -> None:
    names = ct.names_from_certspotter(json.loads((FIX / "certspotter_badssl.json").read_text()))
    assert "revoked.badssl.com" in ct.filter_names("badssl.com", names)


def test_filter_names_scope_and_wildcards() -> None:
    names = [
        "*.badssl.com",
        "a.badssl.com",
        "A.BADSSL.COM",
        "badssl.com.evil.com",
        "notbadssl.com",
        "user@badssl.com",
        "x.y.badssl.com",
    ]
    assert ct.filter_names("badssl.com", names) == ["a.badssl.com", "badssl.com", "x.y.badssl.com"]


def test_one_source_down_is_reported_not_fatal(monkeypatch: pytest.MonkeyPatch) -> None:
    def slow(*_: object) -> list[str]:
        raise TimeoutError("slow")

    monkeypatch.setattr(ct, "_fetch_crtsh", slow)
    monkeypatch.setattr(ct, "_fetch_certspotter", lambda d, t, k: ["www.example.org"])
    r = ct.discover("example.org")
    assert r.subdomains == ["www.example.org"]
    assert r.sources_ok == ["certspotter"]
    assert "crt.sh" in r.sources_failed


def test_all_sources_down_raises_instead_of_reporting_none(monkeypatch: pytest.MonkeyPatch) -> None:
    def boom(*_: object) -> list[str]:
        raise TimeoutError("down")

    monkeypatch.setattr(ct, "_fetch_crtsh", boom)
    monkeypatch.setattr(ct, "_fetch_certspotter", boom)
    with pytest.raises(ct.DiscoveryUnavailableError):
        ct.discover("example.org")


def test_huge_san_lists_are_capped(monkeypatch: pytest.MonkeyPatch) -> None:
    many = [f"h{i}.example.org" for i in range(ct.MAX_SUBDOMAINS + 50)]
    monkeypatch.setattr(ct, "_fetch_crtsh", lambda d, t: many)
    monkeypatch.setattr(ct, "_fetch_certspotter", lambda d, t, k: [])
    r = ct.discover("example.org")
    assert len(r.subdomains) == ct.MAX_SUBDOMAINS
    assert r.truncated and r.total_found == ct.MAX_SUBDOMAINS + 50


def test_only_fixed_hosts_can_be_fetched() -> None:
    with pytest.raises(ValueError, match="unexpected URL"):
        ct._get_json("file:///etc/passwd", 1)
    with pytest.raises(ValueError, match="unexpected URL"):
        ct._get_json("https://169.254.169.254/latest/meta-data", 1)


def test_effective_roots_skips_names_under_other_listed_domains() -> None:
    from app.worker import effective_roots

    ds = [
        {"hostname": h}
        for h in [
            "badssl.com",
            "expired.badssl.com",
            "a.b.badssl.com",
            "example.com",
            "notbadssl.com",
        ]
    ]
    assert [d["hostname"] for d in effective_roots(ds)] == [
        "badssl.com",
        "example.com",
        "notbadssl.com",
    ]
