from typing import Any

from app.changes import detect


def result(**over: Any) -> dict[str, Any]:
    r: dict[str, Any] = {
        "status": "ok",
        "port": 443,
        "protocol": "https",
        "posture": "pq_ready",
        "pq": {"supported": True},
        "tls_versions": {
            "legacy_enabled": False,
            "results": [{"version": "TLSv1.3", "supported": True}],
        },
        "certificate": {
            "trusted": True,
            "leaf": {"days_until_expiry": 200, "sha256_fingerprint": "f1", "not_after": "x"},
        },
    }
    for k, v in over.items():
        r[k] = v
    return r


def kinds(prev: dict[str, Any] | None, new: dict[str, Any]) -> list[str]:
    return sorted(a.kind for a in detect("t1", "a.org", prev, new, "r2"))


def test_no_change_no_alert() -> None:
    assert kinds(result(), result()) == []


def test_first_scan_only_reports_expiring_certs() -> None:
    assert kinds(None, result(posture="legacy", pq={"supported": False})) == []
    assert kinds(
        None,
        result(
            certificate={
                "trusted": True,
                "leaf": {"days_until_expiry": 5, "sha256_fingerprint": "f"},
            }
        ),
    ) == ["cert_expiring"]


def test_becoming_pq_ready_is_celebrated() -> None:
    a = detect(
        "t1", "a.org", result(posture="tls13_no_pq", pq={"supported": False}), result(), "r2"
    )
    assert [(x.kind, x.severity) for x in a] == [("became_pq_ready", "good")]


def test_losing_pq_is_a_regression_with_reasons() -> None:
    a = detect(
        "t1", "a.org", result(), result(posture="tls13_no_pq", pq={"supported": False}), "r2"
    )
    assert [x.kind for x in a] == ["regressed"]
    assert "quantum-safe key exchange is no longer offered" in a[0].payload["reasons"]
    assert a[0].severity == "critical"


def test_legacy_tls_turned_back_on_is_a_regression() -> None:
    a = detect(
        "t1",
        "a.org",
        result(),
        result(
            tls_versions={
                "legacy_enabled": True,
                "results": [{"version": "TLSv1.3", "supported": True}],
            }
        ),
        "r2",
    )
    assert a[0].payload["reasons"] == ["TLS 1.0/1.1 was turned back on"]


def test_certificate_losing_trust_is_a_regression() -> None:
    a = detect("t1", "a.org", result(), result(certificate={"trusted": False, "leaf": None}), "r2")
    assert "the certificate is no longer trusted" in a[0].payload["reasons"]


def test_going_unreachable_alerts_once_and_says_nothing_else() -> None:
    assert kinds(
        result(), result(status="unreachable", posture="unreachable", pq={"supported": None})
    ) == ["unreachable"]


def test_unknowns_never_create_alerts() -> None:
    # PQ check inconclusive this time: not a regression, just unknown.
    assert kinds(result(), result(pq={"supported": None}, posture="pq_ready")) == []
    # Previously unreachable, now legacy: we never saw it working, so no "regression".
    assert (
        kinds(result(status="unreachable"), result(posture="legacy", pq={"supported": False})) == []
    )


def test_cert_expiry_dedupes_per_certificate_not_per_scan() -> None:
    soon = result(
        certificate={
            "trusted": True,
            "leaf": {"days_until_expiry": 20, "sha256_fingerprint": "abc"},
        }
    )
    k1 = detect("t1", "a.org", soon, soon, "r2")[0].dedupe_key
    k2 = detect("t1", "a.org", soon, soon, "r3")[0].dedupe_key
    assert k1 == k2 == "t1:cert:abc"


def test_expiring_within_a_week_is_critical() -> None:
    a = detect(
        "t1",
        "a.org",
        None,
        result(
            certificate={
                "trusted": True,
                "leaf": {"days_until_expiry": 3, "sha256_fingerprint": "z"},
            }
        ),
        "r",
    )
    assert a[0].severity == "critical"


def test_already_expired_or_untrusted_certs_are_not_expiring() -> None:
    expired = result(
        certificate={
            "trusted": False,
            "leaf": {"days_until_expiry": -4238, "sha256_fingerprint": "old"},
        }
    )
    assert kinds(None, expired) == []
    untrusted_soon = result(
        certificate={"trusted": False, "leaf": {"days_until_expiry": 10, "sha256_fingerprint": "u"}}
    )
    assert kinds(None, untrusted_soon) == []
    expires_today = result(
        certificate={"trusted": True, "leaf": {"days_until_expiry": 0, "sha256_fingerprint": "t"}}
    )
    assert kinds(None, expires_today) == ["cert_expiring"]
