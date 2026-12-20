"""Parse certificates served in the handshake."""

from __future__ import annotations

from datetime import UTC, datetime

from cryptography import x509
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import dsa, ec, ed448, ed25519, rsa
from cryptography.x509.oid import ObjectIdentifier, SignatureAlgorithmOID

from app.models import CertInfo, KeyType

_SIG_NAMES: dict[ObjectIdentifier, str] = {
    oid: name.lower().replace("_with_", "-with-")
    for name, oid in vars(SignatureAlgorithmOID).items()
    if isinstance(oid, ObjectIdentifier) and not name.startswith("_")
}
_CURVE_ALIASES = {"secp256r1": "P-256", "secp384r1": "P-384", "secp521r1": "P-521"}


def parse_pem(pem: str, now: datetime | None = None) -> CertInfo:
    cert = x509.load_pem_x509_certificate(pem.encode())
    now = now or datetime.now(UTC)
    key = cert.public_key()

    key_size: int | None = None
    curve: str | None = None
    key_type: KeyType
    if isinstance(key, rsa.RSAPublicKey):
        key_type, key_size = "RSA", key.key_size
    elif isinstance(key, ec.EllipticCurvePublicKey):
        key_type, key_size = "EC", key.curve.key_size
        curve = _CURVE_ALIASES.get(key.curve.name, key.curve.name)
    elif isinstance(key, ed25519.Ed25519PublicKey):
        key_type, key_size = "Ed25519", 256
    elif isinstance(key, ed448.Ed448PublicKey):
        key_type, key_size = "Ed448", 456
    elif isinstance(key, dsa.DSAPublicKey):
        key_type, key_size = "DSA", key.key_size
    else:
        key_type = "other"

    try:
        san_ext = cert.extensions.get_extension_for_class(x509.SubjectAlternativeName)
        sans = san_ext.value.get_values_for_type(x509.DNSName)
    except x509.ExtensionNotFound:
        sans = []

    sig_oid = cert.signature_algorithm_oid
    not_after = cert.not_valid_after_utc
    return CertInfo(
        subject=cert.subject.rfc4514_string(),
        issuer=cert.issuer.rfc4514_string(),
        serial_hex=format(cert.serial_number, "x"),
        not_before=cert.not_valid_before_utc,
        not_after=not_after,
        days_until_expiry=(not_after - now).days,
        key_type=key_type,
        key_size=key_size,
        curve=curve,
        signature_algorithm=_SIG_NAMES.get(sig_oid, sig_oid.dotted_string),
        sans=sans,
        self_signed=cert.subject == cert.issuer,
        sha256_fingerprint=cert.fingerprint(hashes.SHA256()).hex(),
        # Every classical public-key algorithm in today's web PKI falls to Shor's
        # algorithm. "other" covers unknown/future (possibly PQ) key types.
        quantum_vulnerable=key_type != "other",
    )


def hostname_matches(hostname: str, sans: list[str]) -> bool:
    """RFC 6125 matching: exact, or a single left-most wildcard label."""
    host = hostname.lower().rstrip(".")
    for san in sans:
        pattern = san.lower().rstrip(".")
        if pattern == host:
            return True
        if pattern.startswith("*.") and "." in host:
            if host.split(".", 1)[1] == pattern[2:]:
                return True
    return False
