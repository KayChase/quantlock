"""HTTP API for the dashboard. Reachable only from the web app on the internal
network, and every route except /livez needs the bench bearer token."""

from __future__ import annotations

import asyncio
import hmac
import secrets
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from typing import Annotated, Any

import aiohttp
from fastapi import Body, Depends, FastAPI, HTTPException, Query, Response, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from bench import __version__
from bench.config import Settings, get_settings
from bench.engine import BusyError, Engine, LimitError
from bench.guard import ENDPOINTS, TargetNotAllowedError, check_target
from bench.models import THINK_TIME_MS, BreakingPointConfig, LoadConfig, PqcConfig, PqcRun, TestRun
from bench.pqc import PqcBench, pqc_findings
from bench.report import render_html, snapshots_csv
from bench.store import Store

_bearer = HTTPBearer(auto_error=False)


def require_token(
    creds: Annotated[HTTPAuthorizationCredentials | None, Depends(_bearer)],
    settings: Annotated[Settings, Depends(get_settings)],
) -> None:
    if creds is None or not hmac.compare_digest(
        creds.credentials.encode(), settings.bench_api_token.encode()
    ):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Invalid or missing token")


class Lab:
    """Holds the engine, the PQC benchmark and the store. One activity at a time."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.store = Store(settings.data_dir)
        self.engine = Engine(settings, on_finish=self._saved_test)
        self.pqc: PqcRun | None = None
        self.pqc_task: asyncio.Task[None] | None = None
        self.pqc_bench: PqcBench | None = None

    async def _saved_test(self, run: TestRun) -> None:
        self.store.save_test(run)

    @property
    def pqc_busy(self) -> bool:
        return self.pqc_task is not None and not self.pqc_task.done()

    def start_pqc(self, cfg: PqcConfig) -> PqcRun:
        if self.pqc_busy or self.engine.busy:
            raise BusyError(
                "Another test is running. Stop it first, "
                "so the two don't skew each other's results."
            )
        run = PqcRun(
            id=datetime.now(UTC).strftime("%Y%m%d-%H%M%S-") + secrets.token_hex(3),
            status="running",
            config=cfg,
            started_at=datetime.now(UTC),
        )
        self.pqc = run
        self.pqc_bench = PqcBench(self.settings.openssl_bin)
        self.pqc_task = asyncio.create_task(self._run_pqc(run, self.pqc_bench))
        return run

    async def _run_pqc(self, run: PqcRun, bench: PqcBench) -> None:
        try:
            run.openssl_version = await bench.version()
            await bench.primitives(run.config.seconds_per_algorithm, run.primitives)
            await bench.handshakes(run.config.seconds_per_handshake_test, run.handshakes)
            run.status = "completed"
        except asyncio.CancelledError:
            run.status = "stopped"
            run.stop_reason = run.stop_reason or "Stopped by the operator."
        except Exception as exc:
            run.status = "failed"
            run.stop_reason = f"{type(exc).__name__}: {exc}"[:300]
        finally:
            run.findings, run.recommendations = pqc_findings(run)
            run.finished_at = datetime.now(UTC)
            self.store.save_pqc(run)

    def stop_pqc(self, reason: str) -> bool:
        if self.pqc_busy and self.pqc and self.pqc_bench and self.pqc_task:
            self.pqc.stop_reason = reason
            self.pqc_bench.kill_all()
            self.pqc_task.cancel()
            return True
        return False


LAB: Lab | None = None


def lab() -> Lab:
    if LAB is None:
        raise RuntimeError("bench service not started")
    return LAB


@asynccontextmanager
async def lifespan(_: FastAPI) -> AsyncIterator[None]:
    global LAB
    settings = get_settings()
    check_target(settings.bench_target_url, resolve=False)  # full DNS check happens per test
    LAB = Lab(settings)
    yield
    LAB.engine.stop("Service shutting down.")
    LAB.stop_pqc("Service shutting down.")


app = FastAPI(
    title="QuantLock bench", version=__version__, lifespan=lifespan, docs_url=None, redoc_url=None
)
Auth = [Depends(require_token)]


@app.get("/livez", include_in_schema=False)
async def livez() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/status", dependencies=Auth)
async def status_() -> dict[str, Any]:
    lb = lab()
    s = lb.settings
    target: dict[str, Any] = {"url": s.bench_target_url, "reachable": False}
    try:
        check_target(s.bench_target_url)
        async with (
            aiohttp.ClientSession() as session,
            session.get(
                s.bench_target_url.rstrip("/") + "/metrics", timeout=aiohttp.ClientTimeout(total=2)
            ) as r,
        ):
            target |= {"reachable": r.status == 200, "metrics": await r.json()}
    except (aiohttp.ClientError, TimeoutError, TargetNotAllowedError, ValueError) as exc:
        target["error"] = str(exc)[:200]
    run = lb.engine.run
    return {
        "version": __version__,
        "busy": lb.engine.busy or lb.pqc_busy,
        "current_test": {"id": run.id, "status": run.model.status, "kind": run.model.kind}
        if run and lb.engine.busy
        else None,
        "current_pqc": {"id": lb.pqc.id, "status": lb.pqc.status}
        if lb.pqc and lb.pqc_busy
        else None,
        "target": target,
        "endpoints": ENDPOINTS,
        "intensities": THINK_TIME_MS,
        "limits": {
            "max_vus": s.max_vus,
            "max_duration_s": s.max_duration_s,
            "max_rps": s.max_rps,
            "max_breaking_point_s": s.max_breaking_point_s,
            "max_timeout_s": s.request_timeout_s,
        },
    }


@app.post("/tests", dependencies=Auth, status_code=201)
async def start_test(
    cfg: Annotated[LoadConfig | BreakingPointConfig, Body(discriminator="mode")],
) -> TestRun:
    lb = lab()
    if lb.pqc_busy:
        raise HTTPException(
            409,
            "A PQC benchmark is running. Stop it first, "
            "so the two don't skew each other's results.",
        )
    try:
        return lb.engine.start(cfg)
    except BusyError as exc:
        raise HTTPException(409, str(exc)) from exc
    except (LimitError, TargetNotAllowedError) as exc:
        raise HTTPException(422, str(exc)) from exc


def _get_test(run_id: str) -> TestRun:
    lb = lab()
    if lb.engine.run and lb.engine.run.id == run_id:
        return lb.engine.run.model
    try:
        return lb.store.test(run_id)
    except KeyError as exc:
        raise HTTPException(404, "No such test") from exc


@app.get("/tests", dependencies=Auth)
async def list_tests() -> list[dict[str, Any]]:
    lb = lab()
    out = []
    for rid in lb.store.list_ids("tests"):
        try:
            r = lb.store.test(rid)
        except (KeyError, ValueError):
            continue
        a = r.analysis
        out.append(
            {
                "id": r.id,
                "kind": r.kind,
                "status": r.status,
                "started_at": r.started_at,
                "requests": r.totals.requests if r.totals else None,
                "rps_avg": r.totals.rps_avg if r.totals else None,
                "p95_ms": r.totals.p95_ms if r.totals else None,
                "error_pct": r.totals.error_pct if r.totals else None,
                "max_stable_rps": a.max_stable_capacity.rps
                if a and a.max_stable_capacity
                else None,
            }
        )
    return out


@app.get("/tests/{run_id}", dependencies=Auth)
async def get_test(run_id: str, since: Annotated[int, Query(ge=0)] = 0) -> dict[str, Any]:
    """Full run; with ?since=N only snapshots from second N on (for live polling)."""
    r = _get_test(run_id)
    data = r.model_dump(mode="json")
    if since:
        data["snapshots"] = [s for s in data["snapshots"] if s["t"] >= since]
    return data


@app.post("/tests/{run_id}/stop", dependencies=Auth)
async def stop_test(run_id: str) -> dict[str, bool]:
    lb = lab()
    if not (lb.engine.run and lb.engine.run.id == run_id):
        raise HTTPException(404, "That test isn't running")
    return {"stopping": lb.engine.stop()}


@app.post("/emergency-stop", dependencies=Auth)
async def emergency_stop() -> dict[str, bool]:
    lb = lab()
    return {
        "test_stopped": lb.engine.stop("Emergency stop."),
        "pqc_stopped": lb.stop_pqc("Emergency stop."),
    }


@app.post("/pqc", dependencies=Auth, status_code=201)
async def start_pqc(cfg: PqcConfig) -> PqcRun:
    try:
        return lab().start_pqc(cfg)
    except BusyError as exc:
        raise HTTPException(409, str(exc)) from exc


@app.get("/pqc", dependencies=Auth)
async def list_pqc() -> list[dict[str, Any]]:
    lb = lab()
    out = []
    for rid in lb.store.list_ids("pqc"):
        try:
            r = lb.store.pqc(rid)
        except (KeyError, ValueError):
            continue
        out.append(
            {
                "id": r.id,
                "status": r.status,
                "started_at": r.started_at,
                "handshakes": len([h for h in r.handshakes if h.available]),
            }
        )
    return out


def _get_pqc(run_id: str) -> PqcRun:
    lb = lab()
    if lb.pqc and lb.pqc.id == run_id:
        return lb.pqc
    try:
        return lb.store.pqc(run_id)
    except KeyError as exc:
        raise HTTPException(404, "No such PQC run") from exc


@app.get("/pqc/{run_id}", dependencies=Auth)
async def get_pqc(run_id: str) -> PqcRun:
    return _get_pqc(run_id)


@app.post("/pqc/{run_id}/stop", dependencies=Auth)
async def stop_pqc(run_id: str) -> dict[str, bool]:
    lb = lab()
    if not (lb.pqc and lb.pqc.id == run_id):
        raise HTTPException(404, "That benchmark isn't running")
    return {"stopping": lb.stop_pqc("Stopped by the operator.")}


@app.get("/report.html", dependencies=Auth)
async def report(test: str | None = None, pqc: str | None = None) -> Response:
    if not test and not pqc:
        raise HTTPException(422, "Choose a test, a PQC run, or both.")
    html = render_html(_get_test(test) if test else None, _get_pqc(pqc) if pqc else None)
    name = "-".join(x for x in ("bench", test, pqc) if x)
    return Response(
        html,
        media_type="text/html; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{name}.html"'},
    )


@app.get("/tests/{run_id}/snapshots.csv", dependencies=Auth)
async def csv_export(run_id: str) -> Response:
    r = _get_test(run_id)
    return Response(
        snapshots_csv(r.snapshots),
        media_type="text/csv",
        headers={"Content-Disposition": f'attachment; filename="bench-{run_id}.csv"'},
    )
