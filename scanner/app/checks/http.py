"""Fetch response headers over HTTPS from the pinned IP (for HSTS and hosting hints)."""

from __future__ import annotations

import re
import socket
import ssl
import warnings
from dataclasses import dataclass

from app.net.guard import IPAddress

MAX_HEADER_BYTES = 64 * 1024
USER_AGENT = "PQC-Readiness-Scanner/1.0 (passive TLS assessment)"


@dataclass(frozen=True)
class HeaderResponse:
    status_code: int
    headers: dict[str, str]  # lower-cased names; repeated headers joined with ", "
    raw: str


def fetch_headers(ip: IPAddress, port: int, hostname: str, timeout_s: float) -> HeaderResponse:
    # We only read headers; certificate validity is assessed separately, so
    # don't let a bad cert stop us from seeing HSTS/CDN headers.
    ctx = ssl.create_default_context()
    ctx.check_hostname = False
    ctx.verify_mode = ssl.CERT_NONE
    with warnings.catch_warnings():
        # Deliberate: we must be able to read headers from legacy TLS 1.0 servers.
        warnings.simplefilter("ignore", DeprecationWarning)
        ctx.minimum_version = ssl.TLSVersion.TLSv1
    ctx.set_ciphers("ALL:@SECLEVEL=0")

    request = (
        f"GET / HTTP/1.1\r\nHost: {hostname}\r\nUser-Agent: {USER_AGENT}\r\n"
        "Accept: */*\r\nConnection: close\r\n\r\n"
    ).encode()
    with socket.create_connection((str(ip), port), timeout=timeout_s) as raw_sock:
        with ctx.wrap_socket(raw_sock, server_hostname=hostname) as tls:
            tls.sendall(request)
            buf = b""
            while b"\r\n\r\n" not in buf and len(buf) < MAX_HEADER_BYTES:
                chunk = tls.recv(4096)
                if not chunk:
                    break
                buf += chunk
    head = buf.split(b"\r\n\r\n", 1)[0].decode("iso-8859-1")
    lines = head.split("\r\n")
    m = re.match(r"HTTP/\d(?:\.\d)? (\d{3})", lines[0] if lines else "")
    if not m:
        raise ValueError("Server did not return an HTTP response")
    headers: dict[str, str] = {}
    for line in lines[1:]:
        if ":" in line:
            k, v = line.split(":", 1)
            k = k.strip().lower()
            headers[k] = f"{headers[k]}, {v.strip()}" if k in headers else v.strip()
    return HeaderResponse(status_code=int(m.group(1)), headers=headers, raw=head)


def parse_hsts(value: str) -> tuple[int | None, bool, bool]:
    directives = [d.strip().lower() for d in value.split(";")]
    max_age: int | None = None
    for d in directives:
        if d.startswith("max-age="):
            try:
                max_age = int(d.split("=", 1)[1].strip('"'))
            except ValueError:
                max_age = None
    return max_age, "includesubdomains" in directives, "preload" in directives
