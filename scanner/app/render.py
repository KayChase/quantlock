"""HTML -> PDF for client reports (WeasyPrint).

The HTML comes from our web app, but it contains client-supplied text (org names,
vendor names, consultant notes). WeasyPrint's default fetcher would follow http(s),
ftp and file:// URLs, so a stray <img src="http://169.254.169.254/..."> or
<link href="file:///etc/passwd"> would turn the renderer into an SSRF / file-read
tool. We allow ONLY inline data: URLs; everything the report needs is embedded.
"""

from __future__ import annotations

from typing import Any

from weasyprint import HTML, URLFetcher

MAX_HTML_BYTES = 5 * 1024 * 1024


class BlockedResourceError(ValueError):
    pass


class DataOnlyFetcher(URLFetcher):  # type: ignore[misc]  # untyped base class
    def __init__(self) -> None:
        super().__init__(allowed_protocols=("data",), allow_redirects=False, timeout=1)
        self.blocked: list[str] = []

    def fetch(self, url: str, headers: Any = None) -> Any:
        if not url.startswith("data:"):
            self.blocked.append(url[:200])
            raise BlockedResourceError(f"external resources are disabled: {url[:80]}")
        return super().fetch(url, headers)


def render_pdf(html: str) -> tuple[bytes, list[str]]:
    """Return (pdf bytes, list of URLs that were refused)."""
    if len(html.encode()) > MAX_HTML_BYTES:
        raise ValueError("report HTML is too large")
    fetcher = DataOnlyFetcher()
    pdf = HTML(string=html, base_url=None, url_fetcher=fetcher).write_pdf()
    if pdf is None:
        raise RuntimeError("renderer produced no output")
    return pdf, fetcher.blocked
