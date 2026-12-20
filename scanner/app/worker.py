"""Background worker: claims org scan and discovery jobs from the queue.

    python -m app.worker

Job kinds:
  discovery  - find subdomains of the org's approved root domains in CT logs and add
               them as *pending* domains. Nothing is scanned until the consultant approves.
  org_full / org_rescan - scan every approved domain (HTTPS 443) plus each root domain's
               MX servers (SMTP STARTTLS, port 25). Refused unless the client has attested
               to every approved domain.
"""

from __future__ import annotations

import logging
import os
import signal
import socket
import time
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from app.changes import AlertDraft, detect
from app.checks import ct, mx
from app.config import Settings, get_settings
from app.engine import Scanner
from app.jobqueue import Job, JobQueue, PostgresQueue
from app.net.guard import TargetError, normalize_hostname
from app.store import Store

log = logging.getLogger("scanner.worker")
KINDS = ["discovery", "org_full", "org_rescan"]


class JobRefusedError(Exception):
    """The job must not run (e.g. missing attestation). Not retried."""


class Worker:
    def __init__(self, settings: Settings, queue: JobQueue, store: Store, scanner: Scanner) -> None:
        self.s, self.queue, self.store, self.scanner = settings, queue, store, scanner
        self._stopping = False

    def stop(self, *_: object) -> None:
        log.info("shutdown requested; finishing current job")
        self._stopping = True

    def run_forever(self) -> None:
        last_sweep = 0.0
        while not self._stopping:
            if time.monotonic() - last_sweep > 60:
                if n := self.queue.requeue_stale():
                    log.warning("requeued %d stale jobs", n)
                queued = self.store.schedule()
                if any(queued.values()):
                    log.info("scheduler queued %s", queued)
                last_sweep = time.monotonic()
            job = self.queue.claim(KINDS)
            if job is None:
                self.queue.wait_for_work(timeout_s=30)
                continue
            self.run_one(job)

    def run_one(self, job: Job) -> None:
        log.info("job %s %s org=%s attempt=%d", job.id, job.kind, job.org_id, job.attempts)
        try:
            if job.org_id is None:
                raise JobRefusedError("job has no organization")
            summary = self.discovery(job) if job.kind == "discovery" else self.org_scan(job)
            self.queue.complete(job.id, summary)
            self.store.audit(job.org_id, f"job.{job.kind}.succeeded", str(job.id), summary)
        except JobRefusedError as exc:
            self.queue.fail(job.id, str(exc))
            self.store.audit(
                job.org_id, f"job.{job.kind}.refused", str(job.id), {"reason": str(exc)}
            )
        except Exception as exc:
            log.exception("job %s crashed", job.id)
            self.queue.fail(job.id, f"{type(exc).__name__}: {exc}")

    # ------------------------------------------------------------------ discovery
    def discovery(self, job: Job) -> dict[str, Any]:
        assert job.org_id is not None  # noqa: S101 (checked in run_one)
        roots = effective_roots(self.store.approved_domains(job.org_id))
        if not roots:
            raise JobRefusedError("No approved root domains to search.")
        per_domain: dict[str, Any] = {}

        def search(d: dict[str, Any]) -> tuple[dict[str, Any], Any]:
            try:
                return d, ct.discover(d["hostname"], self.s.certspotter_api_key)
            except ct.DiscoveryUnavailableError as exc:
                return d, exc

        # CT sources are slow (crt.sh can take ~40 s), so search roots in parallel.
        with ThreadPoolExecutor(max_workers=3) as pool:
            for d, res in pool.map(search, roots):
                if isinstance(res, Exception):
                    per_domain[d["hostname"]] = {"status": "unavailable", "error": str(res)[:300]}
                    continue
                names = [n for n in res.subdomains if n != d["hostname"]]
                added, new_names = self.store.add_discovered(job.org_id, d["id"], names)
                if new_names and self.store.monitoring_active(job.org_id):
                    self.store.insert_alerts(
                        job.org_id,
                        None,
                        [
                            AlertDraft(
                                "new_subdomain",
                                "info",
                                f"discovery:{job.id}:{d['hostname']}",
                                {
                                    "root": d["hostname"],
                                    "names": new_names[:25],
                                    "count": len(new_names),
                                },
                            )
                        ],
                    )
                per_domain[d["hostname"]] = {
                    "status": "ok",
                    "found": res.total_found,
                    "added": added,
                    "truncated": res.truncated,
                    "sources_ok": res.sources_ok,
                    "sources_failed": list(res.sources_failed),
                }
        if all(v["status"] == "unavailable" for v in per_domain.values()):
            # Fail loudly so the consultant sees "try again", not "no subdomains".
            raise RuntimeError(f"Certificate Transparency sources unavailable: {per_domain}")
        return {"domains": per_domain}

    # ------------------------------------------------------------------ org scan
    def org_scan(self, job: Job) -> dict[str, Any]:
        org = job.org_id
        assert org is not None  # noqa: S101
        missing = self.store.unattested_domains(org)
        if missing:
            raise JobRefusedError(
                "The client hasn't confirmed authorization for: "
                + ", ".join(missing[:10])
                + (" ..." if len(missing) > 10 else "")
            )
        verified_only = bool(job.params.get("verified_only"))
        domains = self.store.approved_domains(org, verified_only=verified_only)
        if not domains:
            raise JobRefusedError(
                "No verified domains to monitor."
                if verified_only
                else "No approved domains to scan."
            )

        mx_summary: dict[str, Any] = {}
        for d in domains:
            self.store.ensure_target(org, d["id"], d["hostname"], 443, "https")
        for d in effective_roots(domains):
            mx_summary[d["hostname"]] = self._ensure_mx_targets(org, d)

        targets = self.store.enabled_targets(org)
        if verified_only:
            # Websites of verified domains, and the mail servers of verified roots.
            allowed = {d["id"] for d in domains}
            targets = [t for t in targets if t["domain_id"] in allowed]
        with ThreadPoolExecutor(max_workers=self.s.job_target_concurrency) as pool:
            postures = list(pool.map(lambda t: self._scan_target(job, t), targets))

        return {"targets": len(targets), "by_posture": dict(Counter(postures)), "mx": mx_summary}

    def _ensure_mx_targets(self, org: Any, domain: dict[str, Any]) -> dict[str, Any]:
        try:
            records = mx.lookup(domain["hostname"])
        except mx.MXLookupError as exc:
            return {"status": "error", "error": str(exc)[:300]}
        hosts = []
        for rec in records[: self.s.max_mx_per_domain]:
            try:
                host = normalize_hostname(rec.host)
            except TargetError:
                continue
            self.store.ensure_target(org, domain["id"], host, 25, "smtp", "mx", rec.provider)
            hosts.append({"host": host, "provider": rec.provider})
        return {"status": "ok", "mx": hosts}

    def _scan_target(self, job: Job, t: dict[str, Any]) -> str:
        assert job.org_id is not None  # noqa: S101
        result = self.scanner.scan(t["hostname"], t["port"], "full", t["protocol"])
        prev = self.store.previous_result(t["id"])
        new_id = self.store.save_result(job.id, job.org_id, t["id"], result)
        drafts = detect(
            str(t["id"]),
            t["hostname"],
            prev[1] if prev else None,
            result.model_dump(mode="json"),
            new_id,
        )
        if drafts:
            self.store.insert_alerts(job.org_id, t["id"], drafts)
        if t["protocol"] == "https" and t["domain_id"] and result.status != "blocked":
            self.store.set_domain_resolves(
                t["domain_id"], result.status != "unreachable" or bool(result.resolved_ips)
            )
        log.info("scanned %s:%s %s -> %s", t["hostname"], t["port"], t["protocol"], result.posture)
        return result.posture


def effective_roots(domains: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Domains not under another domain in the list. A CT search or MX lookup for
    'district.org' already covers 'portal.district.org', even when the consultant
    typed both in by hand."""
    names = {d["hostname"] for d in domains}
    return [
        d
        for d in domains
        if not any(d["hostname"].endswith("." + other) for other in names if other != d["hostname"])
    ]


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    s = get_settings()
    if not s.database_url:
        raise SystemExit("DATABASE_URL is required for the worker")
    worker_id = f"{socket.gethostname()}:{os.getpid()}"
    queue = PostgresQueue(s.database_url, worker_id)
    w = Worker(s, queue, Store(s.database_url), Scanner(s))
    signal.signal(signal.SIGTERM, w.stop)
    signal.signal(signal.SIGINT, w.stop)
    log.info(
        "worker %s started (egress port 25: %s)",
        worker_id,
        "open" if w.scanner.smtp_egress_ok() else "BLOCKED - mail servers will be not_checked",
    )
    w.run_forever()


if __name__ == "__main__":
    main()
