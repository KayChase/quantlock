"""PDF rendering. Needs Pango (present in the Docker image, not on macOS by default)."""

from __future__ import annotations

import threading
from http.server import BaseHTTPRequestHandler, HTTPServer
from typing import Any

import pytest

render = pytest.importorskip(
    "app.render", reason="WeasyPrint/Pango not available here", exc_type=OSError
)

TOKEN = "t" * 48


def test_renders_a_pdf() -> None:
    pdf, blocked = render.render_pdf("<h1>Report</h1><p>Hello</p>")
    assert pdf.startswith(b"%PDF-")
    assert blocked == []


def test_data_urls_still_work() -> None:
    svg = "data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='10' height='10'/>"
    _, blocked = render.render_pdf(f'<img src="{svg}">')
    assert blocked == []


def test_renderer_never_contacts_the_network_or_reads_files() -> None:
    hits: list[str] = []

    class H(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            hits.append(self.path)
            self.send_response(200)
            self.end_headers()

        def log_message(self, *a: Any) -> None:
            pass

    srv = HTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    port = srv.server_address[1]
    html = (
        f'<img src="http://127.0.0.1:{port}/img.png">'
        f'<link rel="stylesheet" href="http://127.0.0.1:{port}/x.css">'
        '<img src="file:///etc/passwd"><img src="http://169.254.169.254/latest/meta-data/">'
        f'<style>@import url("http://127.0.0.1:{port}/imp.css"); body{{background:url(http://127.0.0.1:{port}/bg)}}</style>'
    )
    try:
        pdf, blocked = render.render_pdf(html)
    finally:
        srv.shutdown()
    assert pdf.startswith(b"%PDF-")
    assert hits == [], f"renderer made requests: {hits}"
    assert any("file:///etc/passwd" in b for b in blocked)
    assert any("169.254.169.254" in b for b in blocked)


def test_oversized_html_refused() -> None:
    with pytest.raises(ValueError, match="too large"):
        render.render_pdf("x" * (render.MAX_HTML_BYTES + 1))


def test_endpoint_requires_token_and_returns_pdf() -> None:
    from fastapi.testclient import TestClient

    from app.api import app

    with TestClient(app) as c:
        assert c.post("/render-pdf", json={"html": "<p>x</p>"}).status_code == 401
        r = c.post(
            "/render-pdf", json={"html": "<p>x</p>"}, headers={"Authorization": f"Bearer {TOKEN}"}
        )
    assert r.status_code == 200
    assert r.headers["content-type"] == "application/pdf"
    assert r.content.startswith(b"%PDF-")
