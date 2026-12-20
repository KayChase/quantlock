import ipaddress

import pytest

from app import verify


class PrivateResolver:
    def resolve(self, hostname: str):  # type: ignore[no-untyped-def]
        return [ipaddress.ip_address("10.0.0.5")], []


def test_expected_value_format() -> None:
    assert verify.expected_value("abc123") == "pqc-readiness-verification=abc123"


@pytest.mark.parametrize(
    "token", ["short", "has spaces in it!!!!", "x" * 200, "../../etc/passwd0000"]
)
def test_rejects_bad_tokens(token: str) -> None:
    r = verify.verify("example.org", token)
    assert not r.verified and r.detail == "Invalid token."


def test_rejects_bad_domains() -> None:
    assert not verify.verify("localhost", "a" * 32).verified


def test_txt_found(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(verify, "check_txt", lambda d, t: (True, "found"))
    r = verify.verify("example.org", "a" * 32)
    assert (r.verified, r.method) == (True, "dns_txt")


def test_falls_back_to_well_known(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(verify, "check_txt", lambda d, t: (False, "no txt."))
    monkeypatch.setattr(verify, "check_well_known", lambda d, t, r=None: (True, "file found"))
    r = verify.verify("example.org", "a" * 32)
    assert (r.verified, r.method) == (True, "well_known")


def test_neither_method_reports_both_reasons(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(verify, "check_txt", lambda d, t: (False, "No TXT record."))
    monkeypatch.setattr(verify, "check_well_known", lambda d, t, r=None: (False, "No file."))
    r = verify.verify("example.org", "a" * 32)
    assert not r.verified and "No TXT record." in r.detail and "No file." in r.detail


def test_well_known_check_uses_the_ssrf_guard() -> None:
    ok, detail = verify.check_well_known("internal.example.org", "a" * 32, PrivateResolver())  # type: ignore[arg-type]
    assert not ok and "non-public address" in detail
