"""Pydantic models are the source of truth for every payload the scanner emits.

`python -m app.export_schema` writes them to shared/schema, and the web app
generates its TypeScript types from that file, so the two sides can't drift.

Honesty rule: every check has a `state`. A check that did not run is
`not_checked`; a check that ran but could not reach a conclusion is `error`.
A boolean "supported" field is `None` whenever we don't actually know.
"""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

SCHEMA_VERSION = "2"  # 2: adds legacy_crypto


class Model(BaseModel):
    # Fields with defaults are always present in output, so mark them required in
    # the serialization schema; otherwise TypeScript sees them as optional.
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)


CheckState = Literal["completed", "not_checked", "error"]
TLSVersion = Literal["TLSv1.0", "TLSv1.1", "TLSv1.2", "TLSv1.3"]
ScanStatus = Literal["ok", "unreachable", "blocked", "invalid", "no_tls", "error"]
Posture = Literal["pq_ready", "tls13_no_pq", "legacy", "unreachable", "not_checked"]
ProbeOutcome = Literal["accepted", "rejected", "connection_failed", "local_error"]
KeyType = Literal["RSA", "EC", "Ed25519", "Ed448", "DSA", "other"]


class HealthResponse(Model):
    status: Literal["ok", "degraded"]
    scanner_version: str
    openssl_version: str = Field(description="Full `openssl version` output")
    openssl_meets_minimum: bool
    pq_groups_available: list[str] = Field(
        description="PQ hybrid groups proven by a loopback handshake at startup"
    )


class Evidence(Model):
    id: str
    check: str
    command: str
    exit_code: int | None
    duration_ms: int
    output: str = Field(description="Raw tool output, possibly truncated")
    truncated: bool = False


class CheckBase(Model):
    state: CheckState = "not_checked"
    error: str | None = None


class TLSVersionResult(Model):
    version: TLSVersion
    supported: bool | None = Field(description="None when the probe was inconclusive")
    outcome: ProbeOutcome
    cipher: str | None = None
    evidence_id: str | None = None


class TLSVersionsCheck(CheckBase):
    results: list[TLSVersionResult] = []
    legacy_enabled: bool | None = Field(
        default=None, description="TLS 1.0 or 1.1 accepted by the server"
    )


class PQGroupResult(Model):
    group: str
    supported: bool | None
    outcome: ProbeOutcome
    evidence_id: str | None = None


class PQCheck(CheckBase):
    supported: bool | None = Field(
        default=None,
        description="True if any PQ hybrid group was accepted; None if inconclusive",
    )
    groups: list[PQGroupResult] = []


class DefaultHandshakeCheck(CheckBase):
    offered_groups: list[str] = []
    protocol: TLSVersion | None = None
    cipher: str | None = None
    negotiated_group: str | None = None
    pq_negotiated: bool | None = None
    evidence_id: str | None = None


class CertInfo(Model):
    subject: str
    issuer: str
    serial_hex: str
    not_before: datetime
    not_after: datetime
    days_until_expiry: int
    key_type: KeyType
    key_size: int | None = None
    curve: str | None = None
    signature_algorithm: str
    sans: list[str] = []
    self_signed: bool
    sha256_fingerprint: str
    quantum_vulnerable: bool = Field(
        description="Key algorithm can be broken by a large quantum computer (Shor)"
    )


class CertificateCheck(CheckBase):
    leaf: CertInfo | None = None
    chain: list[CertInfo] = Field(default=[], description="Leaf first, as served")
    trusted: bool | None = None
    verify_code: int | None = None
    verify_message: str | None = None
    hostname_match: bool | None = None
    evidence_id: str | None = None


class CipherSuite(Model):
    name: str
    weaknesses: list[Literal["insecure", "no_forward_secrecy", "cbc_mode"]] = []


class CipherSuitesCheck(CheckBase):
    tls12: list[CipherSuite] = Field(default=[], description="In the order discovered")
    complete: bool | None = Field(
        default=None, description="False if enumeration stopped at the probe cap"
    )
    has_insecure: bool | None = None
    evidence_ids: list[str] = []


WeakFamily = Literal["rc4", "3des", "des", "export", "null", "anon"]


class WeakCipherFamily(Model):
    family: WeakFamily
    supported: bool | None = Field(
        default=None, description="None if the probes couldn't reach a conclusion"
    )
    accepted: list[str] = Field(default=[], description="IANA names the server agreed to")
    offered: list[str] = []


class LegacyCryptoCheck(CheckBase):
    """Weak ciphers and SSL 3.0, probed with raw ClientHellos (see checks/rawhello.py)
    because our OpenSSL can't offer them."""

    families: list[WeakCipherFamily] = []
    ssl3_supported: bool | None = None
    evidence_ids: list[str] = []


class HTTPCheck(CheckBase):
    status_code: int | None = None
    location: str | None = None
    server_header: str | None = None
    hsts: str | None = Field(default=None, description="Raw Strict-Transport-Security value")
    hsts_max_age: int | None = None
    hsts_include_subdomains: bool | None = None
    hsts_preload: bool | None = None
    evidence_id: str | None = None


class HostingSignal(Model):
    source: Literal["cname", "header", "ptr", "mx"]
    detail: str
    provider: str


class HostingCheck(CheckBase):
    provider: str | None = Field(default=None, description="Best guess, or None if unknown")
    signals: list[HostingSignal] = []


class ScanResult(Model):
    schema_version: str = SCHEMA_VERSION
    hostname: str
    port: int
    protocol: Literal["https", "smtp"] = "https"
    status: ScanStatus
    status_detail: str | None = None
    posture: Posture = "not_checked"
    resolved_ips: list[str] = []
    connected_ip: str | None = None
    cname_chain: list[str] = []
    checked_at: datetime
    duration_ms: int
    scanner_version: str
    openssl_version: str

    default_handshake: DefaultHandshakeCheck = DefaultHandshakeCheck()
    pq: PQCheck = PQCheck()
    tls_versions: TLSVersionsCheck = TLSVersionsCheck()
    certificate: CertificateCheck = CertificateCheck()
    cipher_suites: CipherSuitesCheck = CipherSuitesCheck()
    legacy_crypto: LegacyCryptoCheck = LegacyCryptoCheck()
    http: HTTPCheck = HTTPCheck()
    hosting: HostingCheck = HostingCheck()

    evidence: list[Evidence] = []


class ScanRequest(Model):
    hostname: str = Field(min_length=1, max_length=300)
    port: int = Field(default=443, ge=1, le=65535)
    profile: Literal["quick", "full"] = Field(
        default="full",
        description="quick skips TLS 1.2 cipher enumeration (used by the public free check)",
    )
    protocol: Literal["https", "smtp"] = Field(
        default="https", description="smtp = STARTTLS on a mail server (normally port 25)"
    )
