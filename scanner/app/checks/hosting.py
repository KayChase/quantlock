"""Guess the hosting/CDN provider from CNAMEs, response headers and reverse DNS.

Used so the report can say "your host already supports PQC, turn it on" versus
"ask your host". It's a best guess and is always labeled as one.
"""

from __future__ import annotations

from typing import Literal

from app.models import HostingSignal

# (suffix, provider). Strongest signal: the customer pointed DNS at the provider.
CNAME_SUFFIXES: tuple[tuple[str, str], ...] = (
    ("cdn.cloudflare.net", "Cloudflare"),
    ("cloudfront.net", "AWS CloudFront"),
    ("elb.amazonaws.com", "AWS"),
    ("amazonaws.com", "AWS"),
    ("azurefd.net", "Azure Front Door"),
    ("azureedge.net", "Azure CDN"),
    ("azurewebsites.net", "Azure App Service"),
    ("trafficmanager.net", "Azure"),
    ("cloudapp.azure.com", "Azure"),
    ("fastly.net", "Fastly"),
    ("akamaiedge.net", "Akamai"),
    ("edgekey.net", "Akamai"),
    ("edgesuite.net", "Akamai"),
    ("vercel-dns.com", "Vercel"),
    ("netlify.app", "Netlify"),
    ("netlify.com", "Netlify"),
    ("github.io", "GitHub Pages"),
    ("ghs.googlehosted.com", "Google"),
    ("herokudns.com", "Heroku"),
    ("wpengine.com", "WP Engine"),
    ("kinsta.cloud", "Kinsta"),
    ("squarespace.com", "Squarespace"),
    ("wixdns.net", "Wix"),
    ("myshopify.com", "Shopify"),
    ("shops.myshopify.com", "Shopify"),
    ("wordpress.com", "WordPress.com"),
    ("godaddysites.com", "GoDaddy"),
    ("secureserver.net", "GoDaddy"),
)

PTR_SUFFIXES: tuple[tuple[str, str], ...] = (
    ("amazonaws.com", "AWS"),
    ("googleusercontent.com", "Google Cloud"),
    ("1e100.net", "Google"),
    ("cloudapp.azure.com", "Azure"),
    ("akamaitechnologies.com", "Akamai"),
    ("linodeusercontent.com", "Akamai/Linode"),
    ("your-server.de", "Hetzner"),
    ("secureserver.net", "GoDaddy"),
    ("bluehost.com", "Bluehost"),
    ("hostgator.com", "HostGator"),
    ("ovh.net", "OVHcloud"),
    ("dreamhost.com", "DreamHost"),
)


def _header_signals(headers: dict[str, str]) -> list[HostingSignal]:
    out: list[HostingSignal] = []
    server = headers.get("server", "").lower()
    via = headers.get("via", "").lower()

    def add(detail: str, provider: str) -> None:
        out.append(HostingSignal(source="header", detail=detail, provider=provider))

    if "cf-ray" in headers or server == "cloudflare":
        add("cf-ray / server: cloudflare", "Cloudflare")
    if "x-amz-cf-id" in headers or "cloudfront" in via:
        add("x-amz-cf-id / via: CloudFront", "AWS CloudFront")
    if server == "amazons3":
        add("server: AmazonS3", "AWS")
    if "x-azure-ref" in headers:
        add("x-azure-ref", "Azure Front Door")
    if "x-fastly-request-id" in headers or "fastly" in headers.get("x-served-by", "").lower():
        add("Fastly request headers", "Fastly")
    if server.startswith("akamai") or "akamai-grn" in headers:
        add("server/akamai headers", "Akamai")
    if "x-vercel-id" in headers or server == "vercel":
        add("x-vercel-id", "Vercel")
    if "x-nf-request-id" in headers or server == "netlify":
        add("x-nf-request-id", "Netlify")
    if "x-github-request-id" in headers and server == "github.com":
        add("x-github-request-id", "GitHub Pages")
    if server in ("google frontend", "gws", "gse") or "x-cloud-trace-context" in headers:
        add(f"server: {server or 'x-cloud-trace-context'}", "Google")
    if "x-wix-request-id" in headers:
        add("x-wix-request-id", "Wix")
    if server == "squarespace":
        add("server: Squarespace", "Squarespace")
    if "x-shopid" in headers or "x-shopify-stage" in headers:
        add("Shopify headers", "Shopify")
    if any(k.startswith("x-wpe-") for k in headers) or "wpe-backend" in headers:
        add("WP Engine headers", "WP Engine")
    if "x-kinsta-cache" in headers:
        add("x-kinsta-cache", "Kinsta")
    return out


def _suffix_signals(
    names: list[str],
    table: tuple[tuple[str, str], ...],
    source: Literal["cname", "ptr"],
) -> list[HostingSignal]:
    out = []
    for name in names:
        for suffix, provider in table:
            if name == suffix or name.endswith("." + suffix):
                out.append(HostingSignal(source=source, detail=name, provider=provider))
                break
    return out


def detect(
    cnames: list[str], headers: dict[str, str] | None, ptr_names: list[str]
) -> tuple[str | None, list[HostingSignal]]:
    signals = (
        _suffix_signals(cnames, CNAME_SUFFIXES, "cname")
        + _header_signals(headers or {})
        + _suffix_signals(ptr_names, PTR_SUFFIXES, "ptr")
    )
    # Header evidence describes who actually terminates TLS, which is what matters
    # for PQ guidance, so it outranks CNAME and PTR.
    for source in ("header", "cname", "ptr"):
        for s in signals:
            if s.source == source:
                return s.provider, signals
    return None, signals
