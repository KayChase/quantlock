"""Input validation and SSRF protection.

Every scan target passes through here before any packet leaves the scanner:

1. Hostnames are normalized (case, trailing dot, IDNA) and strictly validated.
2. DNS is resolved once, here. If ANY returned address is non-public
   (private, loopback, link-local, CGNAT, cloud metadata, multicast,
   reserved...), the target is refused.
3. Callers connect to the exact IP we validated, never re-resolving the name,
   which defeats DNS-rebinding tricks.
"""

from __future__ import annotations

import ipaddress
import re
from dataclasses import dataclass, field
from typing import Literal
from urllib.parse import urlsplit

import dns.exception
import dns.resolver
import idna

IPAddress = ipaddress.IPv4Address | ipaddress.IPv6Address
Protocol = Literal["https", "smtp"]

_LABEL_RE = re.compile(r"^(?!-)[a-z0-9-]{1,63}(?<!-)$")
# Names that should never be scanned even if someone points public DNS at them.
_FORBIDDEN_SUFFIXES = (
    ".localhost",
    ".local",
    ".internal",
    ".lan",
    ".home",
    ".corp",
    ".intranet",
    ".private",
    ".test",
    ".invalid",
    ".example",
    ".onion",
    ".home.arpa",
)
# Explicit extras on top of `is_global`, for defense in depth and readability.
_EXTRA_BLOCKED_NETS = tuple(
    ipaddress.ip_network(n)
    for n in (
        "0.0.0.0/8",
        "10.0.0.0/8",
        "100.64.0.0/10",
        "127.0.0.0/8",
        "169.254.0.0/16",
        "172.16.0.0/12",
        "192.0.0.0/24",
        "192.168.0.0/16",
        "198.18.0.0/15",
        "224.0.0.0/4",
        "240.0.0.0/4",
        "::/128",
        "::1/128",
        "fc00::/7",
        "fe80::/10",
        "ff00::/8",
        "64:ff9b::/96",
        "2001:db8::/32",
    )
)


class TargetError(ValueError):
    """Input is not an acceptable scan target. Message is safe to show users."""


class BlockedTargetError(TargetError):
    """Target resolves to a non-public address (SSRF protection)."""


class ResolutionError(TargetError):
    """The hostname could not be resolved."""


def normalize_hostname(raw: str) -> str:
    """Return a lowercase ASCII (punycode) hostname, or raise TargetError.

    Accepts a pasted URL such as "https://Example.com/path" and keeps only the host.
    """
    value = raw.strip()
    if not value:
        raise TargetError("Enter a domain name.")
    if "://" in value:
        parts = urlsplit(value)
        # Credentials or a port inside a pasted URL are refused, not silently dropped.
        if "@" in parts.netloc or ":" in parts.netloc.rsplit("]", 1)[-1]:
            raise TargetError("Enter a domain name only, without a port or username.")
        value = parts.hostname or ""
    else:
        value = value.split("/", 1)[0]
    if "@" in value or ":" in value or "[" in value:
        raise TargetError("Enter a domain name only, without a port or username.")
    value = value.rstrip(".").lower()

    try:
        ipaddress.ip_address(value)
    except ValueError:
        pass
    else:
        raise TargetError("Enter a domain name, not an IP address.")

    try:
        ascii_host = idna.encode(value, uts46=True).decode("ascii")
    except idna.IDNAError as exc:
        raise TargetError("That doesn't look like a valid domain name.") from exc

    if len(ascii_host) > 253:
        raise TargetError("Domain name is too long.")
    labels = ascii_host.split(".")
    if len(labels) < 2 or not all(_LABEL_RE.match(label) for label in labels):
        raise TargetError("That doesn't look like a valid domain name.")
    if labels[-1].isdigit():
        raise TargetError("That doesn't look like a valid domain name.")
    if ascii_host == "localhost" or any(
        ascii_host.endswith(s) or ascii_host == s[1:] for s in _FORBIDDEN_SUFFIXES
    ):
        raise TargetError("That domain is reserved for private networks and can't be scanned.")
    return ascii_host


def validate_port(port: int) -> int:
    if not isinstance(port, int) or isinstance(port, bool) or not 1 <= port <= 65535:
        raise TargetError("Port must be a number between 1 and 65535.")
    return port


def is_public_ip(ip: IPAddress) -> bool:
    if isinstance(ip, ipaddress.IPv6Address):
        # IPv4 embedded in IPv6 (mapped / 6to4 / Teredo) is judged by the IPv4 inside.
        embedded = ip.ipv4_mapped or ip.sixtofour or (ip.teredo[1] if ip.teredo else None)
        if embedded is not None and not is_public_ip(embedded):
            return False
    if not ip.is_global or ip.is_multicast:
        return False
    return not any(ip in net for net in _EXTRA_BLOCKED_NETS if net.version == ip.version)


@dataclass(frozen=True)
class ResolvedTarget:
    hostname: str
    port: int
    addresses: tuple[IPAddress, ...]
    connect_ip: IPAddress
    cname_chain: tuple[str, ...] = field(default_factory=tuple)
    # Carried on the target so every probe (incl. cipher enumeration) uses STARTTLS for smtp.
    protocol: Protocol = "https"


class Resolver:
    """Thin wrapper over dnspython so tests can substitute fake answers."""

    def __init__(self, timeout_s: float = 5.0) -> None:
        self._r = dns.resolver.Resolver()
        self._r.lifetime = timeout_s

    def resolve(self, hostname: str) -> tuple[list[IPAddress], list[str]]:
        addrs: list[IPAddress] = []
        cnames: list[str] = []
        errors = 0
        for rdtype in ("A", "AAAA"):
            try:
                answer = self._r.resolve(hostname, rdtype)
            except (dns.resolver.NXDOMAIN, dns.resolver.NoAnswer, dns.resolver.NoNameservers):
                continue
            except dns.exception.Timeout:
                errors += 1
                continue
            for rrset in answer.response.answer:
                if rrset.rdtype == dns.rdatatype.CNAME:
                    cnames.extend(str(r.target).rstrip(".").lower() for r in rrset)
            addrs.extend(ipaddress.ip_address(r.to_text()) for r in answer)
        if not addrs and errors:
            raise ResolutionError("DNS lookup timed out.")
        return addrs, list(dict.fromkeys(cnames))


def resolve_target(hostname: str, port: int, resolver: Resolver | None = None) -> ResolvedTarget:
    host = normalize_hostname(hostname)
    validate_port(port)
    addrs, cnames = (resolver or Resolver()).resolve(host)
    if not addrs:
        raise ResolutionError(f"{host} has no DNS address records.")
    blocked = [str(a) for a in addrs if not is_public_ip(a)]
    if blocked:
        # Refuse outright instead of skipping bad records: a public name that
        # also points somewhere private is either misconfigured or an attack.
        raise BlockedTargetError(
            f"{host} resolves to a non-public address ({', '.join(blocked)}); refusing to scan."
        )
    # Prefer IPv4: many container hosts have no IPv6 egress.
    v4 = [a for a in addrs if a.version == 4]
    return ResolvedTarget(
        hostname=host,
        port=port,
        addresses=tuple(addrs),
        connect_ip=(v4 or addrs)[0],
        cname_chain=tuple(cnames),
    )
