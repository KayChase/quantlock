"""The reverse of the scanner's SSRF guard: load tests may ONLY reach private addresses.

Three layers keep this lab from ever generating traffic against someone else's site:
1. No API accepts a URL. The target comes from deployment config (BENCH_TARGET_URL),
   and requests may only choose among the fixed paths in ENDPOINTS.
2. That configured target must resolve exclusively to loopback or private addresses
   (checked at startup and again before every test).
3. In docker-compose.yml the engine and target share an `internal: true` network
   with no route to the internet at all.
"""

from __future__ import annotations

import ipaddress
import socket
from urllib.parse import urlsplit

# The only paths a test may request, and what each one stresses.
ENDPOINTS: dict[str, str] = {
    "/static": "Static page (network and HTTP stack)",
    "/api/items": "JSON API (light CPU and serialization)",
    "/api/compute": "CPU-heavy endpoint",
    "/api/io": "Database-style endpoint with a fixed connection pool",
}


class TargetNotAllowedError(RuntimeError):
    pass


def _is_private(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped:
        return _is_private(ip.ipv4_mapped)
    return ip.is_loopback or (ip.is_private and not ip.is_global)


def check_target(url: str, resolve: bool = True) -> tuple[str, int]:
    """Return (host, port) if the target is local/private; raise otherwise."""
    parts = urlsplit(url)
    if parts.scheme != "http":
        raise TargetNotAllowedError(
            "The test target must be a plain http:// URL on the internal network."
        )
    if parts.path not in ("", "/") or parts.query or parts.username or parts.password:
        raise TargetNotAllowedError(
            "The test target must be a bare origin like http://bench-target:8200."
        )
    host = parts.hostname
    if not host:
        raise TargetNotAllowedError("The test target has no host.")
    port = parts.port or 80
    try:
        literal = ipaddress.ip_address(host)
        addresses = [literal]
    except ValueError:
        if not resolve:
            return host, port
        try:
            infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
        except socket.gaierror as exc:
            raise TargetNotAllowedError(f"The test target {host} doesn't resolve: {exc}") from exc
        addresses = [ipaddress.ip_address(str(i[4][0])) for i in infos]
    public = [str(a) for a in addresses if not _is_private(a)]
    if not addresses or public:
        raise TargetNotAllowedError(
            f"Refusing to test {host}: it resolves to public address(es) {', '.join(public)}. "
            "This lab only tests its own local server."
        )
    return host, port
