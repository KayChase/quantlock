"""Compare a target's new scan with its previous one and decide what to tell the client.

Pure functions over result dicts (the stored JSON), so they're easy to test and can run
against history. Unknowns never produce alerts: we only report changes we actually saw.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

POSTURE_RANK = {"legacy": 1, "tls13_no_pq": 2, "pq_ready": 3}
REACHABLE = {"ok", "no_tls"}


@dataclass(frozen=True)
class AlertDraft:
    kind: str  # matches public.alert_kind
    severity: str  # good | info | warning | critical
    dedupe_key: str
    payload: dict[str, Any] = field(default_factory=dict)


def _tls13(r: dict[str, Any]) -> bool | None:
    for v in r.get("tls_versions", {}).get("results", []):
        if v.get("version") == "TLSv1.3":
            supported = v.get("supported")
            return supported if isinstance(supported, bool) else None
    return None


def detect(
    target_id: str,
    hostname: str,
    prev: dict[str, Any] | None,
    new: dict[str, Any],
    new_result_id: str,
) -> list[AlertDraft]:
    alerts: list[AlertDraft] = []
    base = {"hostname": hostname, "port": new.get("port"), "protocol": new.get("protocol")}

    # Certificate expiring: one alert per certificate, however many scans see it.
    # Only certificates that are still valid can be "expiring"; an already-expired or
    # untrusted certificate is a different problem (it's on the roadmap, not "N days left").
    cert = new.get("certificate") or {}
    leaf = cert.get("leaf")
    if (
        new.get("status") == "ok"
        and leaf
        and cert.get("trusted") is not False
        and 0 <= leaf.get("days_until_expiry", 999) < 30
    ):
        days = leaf["days_until_expiry"]
        alerts.append(
            AlertDraft(
                "cert_expiring",
                "critical" if days < 7 else "warning",
                f"{target_id}:cert:{leaf.get('sha256_fingerprint')}",
                {**base, "days_left": days, "not_after": leaf.get("not_after")},
            )
        )

    if prev is None:
        return alerts  # first scan: nothing to compare

    p_status, n_status = prev.get("status"), new.get("status")
    if p_status in REACHABLE and n_status == "unreachable":
        alerts.append(
            AlertDraft(
                "unreachable",
                "warning",
                f"{target_id}:unreachable:{new_result_id}",
                {**base, "detail": new.get("status_detail")},
            )
        )
        return alerts
    if p_status not in REACHABLE or n_status not in REACHABLE:
        return alerts  # can't compare security of something we couldn't see

    p_pq = (prev.get("pq") or {}).get("supported")
    n_pq = (new.get("pq") or {}).get("supported")
    if n_pq is True and p_pq is not True:
        alerts.append(
            AlertDraft("became_pq_ready", "good", f"{target_id}:pq_ready:{new_result_id}", base)
        )

    reasons: list[str] = []
    p_rank = POSTURE_RANK.get(prev.get("posture", ""))
    n_rank = POSTURE_RANK.get(new.get("posture", ""))
    if p_rank and n_rank and n_rank < p_rank:
        reasons.append(f"posture went from {prev['posture']} to {new['posture']}")
    if p_pq is True and n_pq is False:
        reasons.append("quantum-safe key exchange is no longer offered")
    if _tls13(prev) is True and _tls13(new) is False:
        reasons.append("TLS 1.3 is no longer offered")
    p_legacy = (prev.get("tls_versions") or {}).get("legacy_enabled")
    n_legacy = (new.get("tls_versions") or {}).get("legacy_enabled")
    if p_legacy is False and n_legacy is True:
        reasons.append("TLS 1.0/1.1 was turned back on")
    p_trust = (prev.get("certificate") or {}).get("trusted")
    n_trust = (new.get("certificate") or {}).get("trusted")
    if p_trust is True and n_trust is False:
        reasons.append("the certificate is no longer trusted")
    if p_status == "ok" and n_status == "no_tls":
        reasons.append("encryption is no longer offered at all")
    if reasons:
        # Dedupe the condition, not every scan that still sees it.
        alerts.append(
            AlertDraft(
                "regressed",
                "critical",
                f"{target_id}:regressed:{new_result_id}",
                {**base, "reasons": sorted(set(reasons))},
            )
        )
    return alerts
