"""Run `openssl s_client` against a pinned IP and parse what it reports.

We shell out because Python's ssl module cannot restrict a handshake to
specific key-exchange groups. The raw output is kept as evidence.

Parsing rules (derived from real output, see tests/fixtures/sclient):
* `Protocol: TLSv1.3` is printed even when the handshake FAILS, so it is ignored.
* Success = a `New, <version>, Cipher is <name>` line with a real cipher.
* `CONNECTED(` without success = the server refused what we offered.
* No `CONNECTED(` = network failure: we learned nothing about TLS.
* "no protocols/ciphers available" = OUR client config refused locally; that is
  a scanner bug, never evidence about the server.
"""

from __future__ import annotations

import re
import shlex
import subprocess
import time
from dataclasses import dataclass

from app.models import ProbeOutcome, TLSVersion
from app.net.guard import IPAddress

MAX_EVIDENCE_CHARS = 64_000

_NEW_RE = re.compile(r"^New, (TLSv1(?:\.[0-3])?|SSLv3|\(NONE\)), Cipher is (\S+)", re.M)
_GROUP_RE = re.compile(r"^Negotiated TLS1\.3 group: (\S+)", re.M)
_TEMP_KEY_RE = re.compile(r"^(?:Peer|Server) Temp Key: ([^\n]+)", re.M)
_VERIFY_RE = re.compile(r"Verify return code: (\d+) \(([^)]*)\)")
_CERT_RE = re.compile(r"-----BEGIN CERTIFICATE-----.+?-----END CERTIFICATE-----", re.S)
_LOCAL_ERRORS = ("no protocols available", "no ciphers available", "no cipher match")

_VERSION_NAMES: dict[str, TLSVersion] = {
    "TLSv1": "TLSv1.0",
    "TLSv1.0": "TLSv1.0",
    "TLSv1.1": "TLSv1.1",
    "TLSv1.2": "TLSv1.2",
    "TLSv1.3": "TLSv1.3",
}
# Map OpenSSL's "Temp Key" descriptions to IANA/OpenSSL group names.
_CURVE_NAMES = {"prime256v1": "secp256r1", "secp384r1": "secp384r1", "secp521r1": "secp521r1"}


@dataclass(frozen=True)
class Handshake:
    outcome: ProbeOutcome
    protocol: TLSVersion | None = None
    cipher: str | None = None
    group: str | None = None
    verify_code: int | None = None
    verify_message: str | None = None
    cert_pems: tuple[str, ...] = ()

    @property
    def accepted(self) -> bool:
        return self.outcome == "accepted"


def _group_from_temp_key(desc: str) -> str | None:
    # e.g. "X25519, 253 bits" | "ECDH, prime256v1, 256 bits" | "DH, 2048 bits"
    parts = [p.strip() for p in desc.split(",")]
    if not parts:
        return None
    if parts[0] in ("X25519", "X448"):
        return parts[0]
    if parts[0] == "ECDH" and len(parts) > 1:
        return _CURVE_NAMES.get(parts[1], parts[1])
    if parts[0] == "DH" and len(parts) > 1:
        return f"DH-{parts[1].split()[0]}"
    return parts[0]


def parse(output: str) -> Handshake:
    lowered = output.lower()
    connected = "CONNECTED(" in output
    m = _NEW_RE.search(output)
    success = bool(m and m.group(1) != "(NONE)" and m.group(2) != "(NONE)")

    if not success or m is None:
        if any(e in lowered for e in _LOCAL_ERRORS):
            return Handshake(outcome="local_error")
        return Handshake(outcome="rejected" if connected else "connection_failed")

    protocol = _VERSION_NAMES.get(m.group(1))
    group: str | None = None
    gm = _GROUP_RE.search(output)
    if gm and gm.group(1) != "<NULL>":
        group = gm.group(1)
    else:
        tk = _TEMP_KEY_RE.search(output)
        if tk:
            group = _group_from_temp_key(tk.group(1))

    verify_code = verify_msg = None
    vms = _VERIFY_RE.findall(output)
    if vms:
        # The last occurrence belongs to the completed session.
        verify_code, verify_msg = int(vms[-1][0]), vms[-1][1]

    return Handshake(
        outcome="accepted",
        protocol=protocol,
        cipher=m.group(2),
        group=group,
        verify_code=verify_code,
        verify_message=verify_msg,
        cert_pems=tuple(_CERT_RE.findall(output)),
    )


@dataclass(frozen=True)
class RawRun:
    command: str
    exit_code: int | None
    duration_ms: int
    output: str
    timed_out: bool


def _connect_arg(ip: IPAddress, port: int) -> str:
    return f"[{ip}]:{port}" if ip.version == 6 else f"{ip}:{port}"


def run(
    openssl_bin: str,
    ip: IPAddress,
    port: int,
    servername: str,
    extra_args: list[str],
    timeout_s: float,
    starttls: str | None = None,
) -> RawRun:
    argv = [
        openssl_bin,
        "s_client",
        "-connect",
        _connect_arg(ip, port),  # pinned IP: no second DNS lookup
        "-servername",
        servername,
        "-verify_hostname",
        servername,
        *(["-starttls", starttls] if starttls else []),
        *extra_args,
    ]
    start = time.monotonic()
    try:
        proc = subprocess.run(
            argv, input="", capture_output=True, text=True, timeout=timeout_s, errors="replace"
        )
        output, code, timed_out = proc.stdout + proc.stderr, proc.returncode, False
    except subprocess.TimeoutExpired as exc:

        def _s(b: bytes | str | None) -> str:
            return b.decode(errors="replace") if isinstance(b, bytes) else (b or "")

        output = _s(exc.stdout) + _s(exc.stderr) + f"\n[scanner] timed out after {timeout_s}s"
        code, timed_out = None, True
    return RawRun(
        command="openssl " + shlex.join(argv[1:]),
        exit_code=code,
        duration_ms=int((time.monotonic() - start) * 1000),
        output=output,
        timed_out=timed_out,
    )
