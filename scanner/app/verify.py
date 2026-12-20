"""Domain ownership verification for monitoring.

The client proves control of a domain in one of two ways:
  DNS:  TXT record at  _pqc-readiness.<domain>  containing  pqc-readiness-verification=<token>
  HTTP: https://<domain>/.well-known/pqc-readiness.txt  containing the same string

Runs in the scanner because both checks reach out to client-controlled hosts: the
HTTP check goes through the same SSRF guard as scans (validated, pinned IP), verifies
the certificate (so the file really comes from that domain), and follows no redirects.
"""

from __future__ import annotations

import socket
import ssl
from dataclasses import dataclass

import dns.exception
import dns.resolver

from app.net.guard import Resolver, TargetError, normalize_hostname, resolve_target

TXT_LABEL = "_pqc-readiness"
WELL_KNOWN_PATH = "/.well-known/pqc-readiness.txt"
MAX_BODY = 8 * 1024


def expected_value(token: str) -> str:
    return f"pqc-readiness-verification={token}"


@dataclass(frozen=True)
class VerifyResult:
    verified: bool
    method: str | None  # "dns_txt" | "well_known"
    detail: str


def check_txt(domain: str, token: str, timeout_s: float = 5.0) -> tuple[bool, str]:
    r = dns.resolver.Resolver()
    r.lifetime = timeout_s
    name = f"{TXT_LABEL}.{domain}"
    try:
        answer = r.resolve(name, "TXT")
    except (dns.resolver.NXDOMAIN, dns.resolver.NoAnswer):
        return False, f"No TXT record at {name}."
    except dns.exception.DNSException as exc:
        return False, f"DNS lookup failed: {exc}"
    values = ["".join(part.decode(errors="replace") for part in rr.strings) for rr in answer]
    if any(v.strip() == expected_value(token) for v in values):
        return True, f"Found the TXT record at {name}."
    return False, f"TXT record at {name} doesn't contain the expected value."


def check_well_known(
    domain: str, token: str, resolver: Resolver | None = None, timeout_s: float = 8.0
) -> tuple[bool, str]:
    try:
        target = resolve_target(domain, 443, resolver)  # SSRF guard: public IPs only
    except TargetError as exc:
        return False, str(exc)
    ctx = ssl.create_default_context()  # certificate MUST be valid for the domain
    request = (
        f"GET {WELL_KNOWN_PATH} HTTP/1.1\r\nHost: {target.hostname}\r\n"
        "User-Agent: PQC-Readiness-Verifier/1.0\r\nConnection: close\r\n\r\n"
    ).encode()
    try:
        with socket.create_connection((str(target.connect_ip), 443), timeout=timeout_s) as raw:
            with ctx.wrap_socket(raw, server_hostname=target.hostname) as tls:
                tls.sendall(request)
                buf = b""
                while len(buf) < MAX_BODY + 4096:
                    chunk = tls.recv(4096)
                    if not chunk:
                        break
                    buf += chunk
    except (OSError, ssl.SSLError) as exc:
        return False, f"Couldn't fetch https://{domain}{WELL_KNOWN_PATH}: {exc}"
    head, _, body = buf.partition(b"\r\n\r\n")
    status = head.split(b"\r\n", 1)[0].decode(errors="replace")
    if " 200 " not in status + " ":
        return (
            False,
            f"https://{domain}{WELL_KNOWN_PATH} returned {status or 'nothing'} "
            "(redirects aren't followed).",
        )
    if expected_value(token) in body[:MAX_BODY].decode(errors="replace"):
        return True, f"Found the verification file at https://{domain}{WELL_KNOWN_PATH}."
    return False, "The verification file doesn't contain the expected value."


def verify(domain: str, token: str, resolver: Resolver | None = None) -> VerifyResult:
    try:
        host = normalize_hostname(domain)
    except TargetError as exc:
        return VerifyResult(False, None, str(exc))
    if not (16 <= len(token) <= 128) or not token.isalnum():
        return VerifyResult(False, None, "Invalid token.")
    ok, txt_detail = check_txt(host, token)
    if ok:
        return VerifyResult(True, "dns_txt", txt_detail)
    ok, web_detail = check_well_known(host, token, resolver)
    if ok:
        return VerifyResult(True, "well_known", web_detail)
    return VerifyResult(False, None, f"{txt_detail} {web_detail}")
