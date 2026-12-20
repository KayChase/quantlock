"""MX lookup and email-provider detection."""

from __future__ import annotations

from dataclasses import dataclass

import dns.exception
import dns.resolver

# (suffix, provider). Lets the report give provider-specific guidance.
MX_PROVIDERS: tuple[tuple[str, str], ...] = (
    ("google.com", "Google Workspace"),
    ("googlemail.com", "Google Workspace"),
    ("mail.protection.outlook.com", "Microsoft 365"),
    ("pphosted.com", "Proofpoint"),
    ("ppe-hosted.com", "Proofpoint Essentials"),
    ("mimecast.com", "Mimecast"),
    ("mimecast.co.za", "Mimecast"),
    ("iphmx.com", "Cisco Secure Email"),
    ("barracudanetworks.com", "Barracuda"),
    ("messagingengine.com", "Fastmail"),
    ("zoho.com", "Zoho Mail"),
    ("zoho.eu", "Zoho Mail"),
    ("secureserver.net", "GoDaddy"),
    ("emailsrvr.com", "Rackspace Email"),
    ("icloud.com", "Apple iCloud Mail"),
    ("yahoodns.net", "Yahoo"),
    ("mailgun.org", "Mailgun"),
    ("sendgrid.net", "SendGrid"),
    ("amazonaws.com", "Amazon SES/WorkMail"),
    ("hostedemail.com", "Hosted email (OpenSRS)"),
    ("arsmtp.com", "AppRiver/Zix"),
    ("sophos.com", "Sophos Email"),
    ("trendmicro.com", "Trend Micro Email Security"),
    ("protonmail.ch", "Proton Mail"),
    ("cf-emailsecurity.net", "Cloudflare Email Security"),
)


@dataclass(frozen=True)
class MXRecord:
    host: str
    preference: int
    provider: str | None


class MXLookupError(RuntimeError):
    pass


def provider_for(host: str) -> str | None:
    h = host.lower().rstrip(".")
    for suffix, provider in MX_PROVIDERS:
        if h == suffix or h.endswith("." + suffix):
            return provider
    return None


def lookup(domain: str, timeout_s: float = 5.0) -> list[MXRecord]:
    """Return MX records sorted by preference. [] means the domain has no MX."""
    resolver = dns.resolver.Resolver()
    resolver.lifetime = timeout_s
    try:
        answer = resolver.resolve(domain, "MX")
    except (dns.resolver.NXDOMAIN, dns.resolver.NoAnswer):
        return []
    except dns.exception.DNSException as exc:
        raise MXLookupError(f"MX lookup for {domain} failed: {exc}") from exc
    records = []
    for r in answer:
        host = str(r.exchange).rstrip(".").lower()
        if not host:  # "null MX" (RFC 7505): domain explicitly accepts no mail
            continue
        records.append(
            MXRecord(host=host, preference=int(r.preference), provider=provider_for(host))
        )
    return sorted(records, key=lambda m: (m.preference, m.host))
