import json
import logging
import threading
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import Annotated

from fastapi import Depends, FastAPI, Header, HTTPException, Response, status
from pydantic import BaseModel, Field

from app import __version__
from app.auth import require_token
from app.config import get_settings
from app.engine import Scanner
from app.models import HealthResponse, ScanRequest, ScanResult
from app.net.guard import TargetError, normalize_hostname
from app.openssl import available_pq_groups, get_info

log = logging.getLogger("scanner.audit")
logging.basicConfig(level=logging.INFO, format="%(message)s")


class _Limits:
    """Global scan cap plus one-scan-at-a-time per hostname, so we never pile
    connections onto someone else's server."""

    def __init__(self, max_scans: int) -> None:
        self.global_slots = threading.BoundedSemaphore(max_scans)
        self._active: set[str] = set()
        self._lock = threading.Lock()

    def claim_host(self, host: str) -> bool:
        with self._lock:
            if host in self._active:
                return False
            self._active.add(host)
            return True

    def release_host(self, host: str) -> None:
        with self._lock:
            self._active.discard(host)


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    # Probe once at startup: the OpenSSL build can't change while we run, and a
    # handshake per /health call would be wasteful.
    s = get_settings()
    info = get_info(s.openssl_bin)
    groups = available_pq_groups(s.openssl_bin)
    app.state.health = HealthResponse(
        status="ok" if info.meets_minimum and groups else "degraded",
        scanner_version=__version__,
        openssl_version=info.version_string,
        openssl_meets_minimum=info.meets_minimum,
        pq_groups_available=groups,
    )
    app.state.scanner = Scanner(s)
    app.state.limits = _Limits(s.max_concurrent_scans)
    yield


app = FastAPI(
    title="PQC Scanner",
    version=__version__,
    lifespan=lifespan,
    # Docs would advertise the API surface publicly; keep them off.
    docs_url=None,
    redoc_url=None,
    openapi_url=None,
)


@app.get("/livez", include_in_schema=False)
def livez() -> dict[str, str]:
    """Unauthenticated liveness for the platform's health checker. Reveals nothing."""
    return {"status": "ok"}


@app.get("/health", response_model=HealthResponse, dependencies=[Depends(require_token)])
def health() -> HealthResponse:
    h: HealthResponse = app.state.health
    return h


@app.post("/scan", response_model=ScanResult, dependencies=[Depends(require_token)])
def scan(
    req: ScanRequest,
    x_requested_by: Annotated[str | None, Header(max_length=200)] = None,
) -> ScanResult:
    """Synchronous single-endpoint scan. Sync def: FastAPI runs it in a worker thread."""
    try:
        host = normalize_hostname(req.hostname)
    except TargetError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc

    limits: _Limits = app.state.limits
    if not limits.claim_host(host):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "A scan of this host is running.")
    try:
        if not limits.global_slots.acquire(timeout=30):
            raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Scanner is busy.")
        try:
            result: ScanResult = app.state.scanner.scan(host, req.port, req.profile)
        finally:
            limits.global_slots.release()
    finally:
        limits.release_host(host)

    # Audit trail: who asked to scan what, and when. The web app records the
    # durable copy in scan_jobs; this is the scanner-side record.
    log.info(
        json.dumps(
            {
                "event": "scan",
                "at": datetime.now(UTC).isoformat(),
                "requested_by": x_requested_by,
                "hostname": host,
                "port": req.port,
                "profile": req.profile,
                "status": result.status,
                "connected_ip": result.connected_ip,
                "duration_ms": result.duration_ms,
            }
        )
    )
    return result


class RenderRequest(BaseModel):
    html: str = Field(min_length=1, max_length=5 * 1024 * 1024)


_render_slots = threading.BoundedSemaphore(2)  # PDF rendering is CPU/memory heavy


@app.post("/render-pdf", dependencies=[Depends(require_token)], include_in_schema=False)
def render(req: RenderRequest) -> Response:
    """Render report HTML to PDF. External resources are refused (see app.render)."""
    from app.render import render_pdf  # heavy import; only load when used

    if not _render_slots.acquire(timeout=60):
        raise HTTPException(status.HTTP_503_SERVICE_UNAVAILABLE, "Renderer is busy.")
    try:
        pdf, blocked = render_pdf(req.html)
    except ValueError as exc:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(exc)) from exc
    finally:
        _render_slots.release()
    if blocked:
        log.warning(json.dumps({"event": "render_blocked_urls", "urls": blocked}))
    return Response(
        content=pdf,
        media_type="application/pdf",
        headers={"X-Blocked-Resources": str(len(blocked))},
    )


class VerifyRequest(BaseModel):
    hostname: str = Field(min_length=1, max_length=300)
    token: str = Field(min_length=16, max_length=128)


class VerifyResponse(BaseModel):
    verified: bool
    method: str | None
    detail: str


@app.post(
    "/verify-domain",
    response_model=VerifyResponse,
    dependencies=[Depends(require_token)],
    include_in_schema=False,
)
def verify_domain(req: VerifyRequest) -> VerifyResponse:
    from app.verify import verify

    r = verify(req.hostname, req.token)
    log.info(
        json.dumps(
            {
                "event": "verify_domain",
                "hostname": req.hostname,
                "verified": r.verified,
                "method": r.method,
            }
        )
    )
    return VerifyResponse(verified=r.verified, method=r.method, detail=r.detail)
