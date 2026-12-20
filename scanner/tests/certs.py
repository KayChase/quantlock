"""Generate throwaway certificates for tests."""

from datetime import UTC, datetime, timedelta
from pathlib import Path

from cryptography import x509
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec, ed25519, rsa
from cryptography.x509.oid import NameOID

KeyKind = str  # "ec256" | "rsa2048" | "rsa4096" | "ed25519"


def make_cert(
    kind: KeyKind = "ec256",
    sans: tuple[str, ...] = ("localhost",),
    days_valid: int = 30,
    expired: bool = False,
) -> tuple[str, str]:
    """Return (cert_pem, key_pem) for a self-signed cert."""
    if kind == "rsa2048":
        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    elif kind == "rsa4096":
        key = rsa.generate_private_key(public_exponent=65537, key_size=4096)
    elif kind == "ed25519":
        key = ed25519.Ed25519PrivateKey.generate()  # type: ignore[assignment]
    else:
        key = ec.generate_private_key(ec.SECP256R1())  # type: ignore[assignment]
    now = datetime.now(UTC)
    start, end = (
        (now - timedelta(days=60), now - timedelta(days=30))
        if expired
        else (now - timedelta(days=1), now + timedelta(days=days_valid))
    )
    name = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, sans[0] if sans else "test")])
    builder = (
        x509.CertificateBuilder()
        .subject_name(name)
        .issuer_name(name)
        .public_key(key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(start)
        .not_valid_after(end)
    )
    if sans:
        builder = builder.add_extension(
            x509.SubjectAlternativeName([x509.DNSName(s) for s in sans]), critical=False
        )
    algo = None if kind == "ed25519" else hashes.SHA256()
    cert = builder.sign(key, algo)  # type: ignore[arg-type]
    cert_pem = cert.public_bytes(serialization.Encoding.PEM).decode()
    key_pem = key.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
    ).decode()
    return cert_pem, key_pem


def write_cert(dirpath: Path, **kw: object) -> tuple[Path, Path]:
    cert_pem, key_pem = make_cert(**kw)  # type: ignore[arg-type]
    c, k = dirpath / "cert.pem", dirpath / "key.pem"
    c.write_text(cert_pem)
    k.write_text(key_pem)
    return c, k
