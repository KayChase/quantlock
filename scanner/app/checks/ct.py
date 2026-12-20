"""Subdomain discovery from Certificate Transparency logs.

Two sources, queried in parallel and merged:
* Cert Spotter (SSLMate): fast, current (unexpired) certificates.
* crt.sh: slow and often times out, but includes history.
If BOTH fail we raise, so callers report "discovery unavailable", never "no subdomains".
These are fixed, public endpoints, so no SSRF exposure from user input.
"""

from __future__ import annotations

import json
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass

from app.net.guard import TargetError, normalize_hostname

USER_AGENT = "PQC-Readiness-Scanner/1.0 (subdomain discovery)"
MAX_RESPONSE_BYTES = 20 * 1024 * 1024
# More than this is noise for a human approval list (e.g. one cert with 10,000 SANs).
MAX_SUBDOMAINS = 500


class DiscoveryUnavailableError(RuntimeError):
    pass


@dataclass(frozen=True)
class DiscoveryResult:
    domain: str
    subdomains: list[str]
    truncated: bool
    total_found: int
    sources_ok: list[str]
    sources_failed: dict[str, str]


def _get_json(url: str, timeout_s: float, headers: dict[str, str] | None = None) -> object:
    if not url.startswith(("https://crt.sh/", "https://api.certspotter.com/")):
        raise ValueError(f"refusing to fetch unexpected URL: {url}")
    req = urllib.request.Request(  # noqa: S310 (scheme and host checked above)
        url, headers={"User-Agent": USER_AGENT, **(headers or {})}
    )
    with urllib.request.urlopen(req, timeout=timeout_s) as resp:  # noqa: S310
        return json.loads(resp.read(MAX_RESPONSE_BYTES))


def names_from_crtsh(data: object) -> list[str]:
    out: list[str] = []
    if isinstance(data, list):
        for entry in data:
            if isinstance(entry, dict):
                for key in ("name_value", "common_name"):
                    val = entry.get(key)
                    if isinstance(val, str):
                        out.extend(val.split("\n"))
    return out


def names_from_certspotter(data: object) -> list[str]:
    out: list[str] = []
    if isinstance(data, list):
        for entry in data:
            if isinstance(entry, dict) and isinstance(entry.get("dns_names"), list):
                out.extend(n for n in entry["dns_names"] if isinstance(n, str))
    return out


def filter_names(domain: str, names: list[str]) -> list[str]:
    """Keep valid hostnames that are the domain or under it. Wildcards collapse to their base."""
    keep: set[str] = set()
    for raw in names:
        name = raw.strip().lower().removeprefix("*.")
        if not (name == domain or name.endswith("." + domain)):
            continue
        try:
            keep.add(normalize_hostname(name))
        except TargetError:
            continue  # junk like "?.example.com" or email addresses in CN
    return sorted(keep)


def _fetch_crtsh(domain: str, timeout_s: float) -> list[str]:
    q = urllib.parse.quote(f"%.{domain}")
    return names_from_crtsh(_get_json(f"https://crt.sh/?q={q}&output=json", timeout_s))


def _fetch_certspotter(domain: str, timeout_s: float, api_key: str | None) -> list[str]:
    names: list[str] = []
    after: str | None = None
    headers = {"Authorization": f"Bearer {api_key}"} if api_key else {}
    for _ in range(10):  # pagination cap
        params = {"domain": domain, "include_subdomains": "true", "expand": "dns_names"}
        if after:
            params["after"] = after
        data = _get_json(
            "https://api.certspotter.com/v1/issuances?" + urllib.parse.urlencode(params),
            timeout_s,
            headers,
        )
        page = data if isinstance(data, list) else []
        names.extend(names_from_certspotter(page))
        if len(page) < 100 or not isinstance(page[-1], dict):
            break
        after = str(page[-1].get("id"))
    return names


def discover(domain: str, certspotter_key: str | None = None) -> DiscoveryResult:
    domain = normalize_hostname(domain)
    sources = {
        "certspotter": lambda: _fetch_certspotter(domain, 20.0, certspotter_key),
        "crt.sh": lambda: _fetch_crtsh(domain, 45.0),
    }
    names: list[str] = []
    ok: list[str] = []
    failed: dict[str, str] = {}
    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = {name: pool.submit(fn) for name, fn in sources.items()}
        for name, fut in futures.items():
            try:
                names.extend(fut.result())
                ok.append(name)
            except Exception as exc:
                failed[name] = f"{type(exc).__name__}: {exc}"[:300]
    if not ok:
        raise DiscoveryUnavailableError(f"All CT sources failed: {failed}")
    found = filter_names(domain, names)
    return DiscoveryResult(
        domain=domain,
        subdomains=found[:MAX_SUBDOMAINS],
        truncated=len(found) > MAX_SUBDOMAINS,
        total_found=len(found),
        sources_ok=ok,
        sources_failed=failed,
    )
