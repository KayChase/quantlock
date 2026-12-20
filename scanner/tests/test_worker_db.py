"""Worker + queue tests against a real Postgres (local Supabase).

    TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres pytest -m db

The scanner, MX and CT lookups are faked, so these test OUR logic and SQL:
the attestation gate, target creation, result storage, the queue, discovery.
"""

from __future__ import annotations

import os
import uuid
from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Any

import psycopg
import pytest
from psycopg.rows import dict_row

from app.checks import ct, mx
from app.config import get_settings
from app.jobqueue import APP_NAME, PostgresQueue
from app.models import ScanResult
from app.store import Store
from app.worker import Worker

DB = os.environ.get("TEST_DATABASE_URL")
pytestmark = [pytest.mark.db, pytest.mark.skipif(not DB, reason="TEST_DATABASE_URL not set")]


class FakeScanner:
    def __init__(self, web_posture: str = "tls13_no_pq") -> None:
        self.calls: list[tuple[str, int, str]] = []
        self.web_posture = web_posture

    def scan(self, hostname: str, port: int, profile: str, protocol: str) -> ScanResult:
        self.calls.append((hostname, port, protocol))
        posture = "pq_ready" if protocol == "smtp" else self.web_posture
        r = ScanResult(
            hostname=hostname,
            port=port,
            protocol=protocol,  # type: ignore[arg-type]
            status="ok",
            posture=posture,  # type: ignore[arg-type]
            checked_at=datetime.now(UTC),
            duration_ms=1,
            scanner_version="test",
            openssl_version="test",
            connected_ip="192.0.2.1",
        )
        r.pq.supported = posture == "pq_ready"
        return r

    def smtp_egress_ok(self) -> bool:
        return True


@pytest.fixture
def db() -> Iterator[psycopg.Connection[dict[str, Any]]]:
    assert DB
    conn = psycopg.connect(DB, autocommit=True, row_factory=dict_row)
    # A running worker would race these tests for jobs and could really scan the
    # fictional test domains. Refuse to run alongside one.
    live = conn.execute(
        "select count(*) as n from pg_stat_activity where application_name = %s and pid <> pg_backend_pid()",
        (APP_NAME,),
    ).fetchone()
    if live and live["n"]:
        conn.close()
        pytest.skip(
            "A worker is connected to this database. Stop it first: docker compose stop worker"
        )
    yield conn
    conn.close()


@pytest.fixture
def org(db: psycopg.Connection[dict[str, Any]]) -> Iterator[uuid.UUID]:
    org_id = uuid.uuid4()
    db.execute(
        "insert into public.organizations (id, name) values (%s, 'Worker Test Org')", (org_id,)
    )
    yield org_id
    db.execute("delete from public.organizations where id = %s", (org_id,))  # cascades


@pytest.fixture
def worker(monkeypatch: pytest.MonkeyPatch) -> Iterator[tuple[Worker, FakeScanner]]:
    assert DB
    monkeypatch.setattr(mx, "lookup", lambda d: [mx.MXRecord(f"mx.{d}", 10, "Google Workspace")])
    fake = FakeScanner()
    q = PostgresQueue(DB, f"test-{uuid.uuid4()}", app_name="pqc-worker-test")
    w = Worker(get_settings(), q, Store(DB), fake)  # type: ignore[arg-type]
    yield w, fake
    q.close()


def add_domain(
    db: psycopg.Connection[dict[str, Any]],
    org: uuid.UUID,
    host: str,
    approval: str = "approved",
    parent: uuid.UUID | None = None,
) -> uuid.UUID:
    row = db.execute(
        "insert into public.domains (org_id, hostname, approval, parent_domain_id)"
        " values (%s, %s, %s, %s) returning id",
        (org, host, approval, parent),
    ).fetchone()
    assert row
    return uuid.UUID(str(row["id"]))


def attest(db: psycopg.Connection[dict[str, Any]], org: uuid.UUID, domains: list[str]) -> None:
    uid = uuid.uuid4()
    db.execute("insert into auth.users (id, email) values (%s, %s)", (uid, f"{uid}@test.invalid"))
    db.execute(
        "insert into public.attestations (org_id, user_id, statement_version, statement_text,"
        " domains_snapshot) values (%s, %s, 'v1', 'test', %s)",
        (org, uid, domains),
    )


def queue_job(db: psycopg.Connection[dict[str, Any]], org: uuid.UUID, kind: str) -> uuid.UUID:
    row = db.execute(
        "insert into public.scan_jobs (org_id, kind) values (%s, %s) returning id", (org, kind)
    ).fetchone()
    assert row
    return uuid.UUID(str(row["id"]))


def job(db: psycopg.Connection[dict[str, Any]], job_id: uuid.UUID) -> dict[str, Any]:
    row = db.execute("select * from public.scan_jobs where id = %s", (job_id,)).fetchone()
    assert row
    return row


def claim_ours(w: Worker, job_id: uuid.UUID, kinds: list[str] | None = None) -> Any:
    # Other queued jobs may exist in a dev database; claim until we get ours.
    for _ in range(50):
        j = w.queue.claim(kinds or ["org_full", "discovery"])
        if j is None:
            break
        if j.id == job_id:
            return j
        w.queue.fail(j.id, "skipped by test")
    pytest.fail("test job was not claimable")


def test_full_scan_refused_without_attestation(db, org, worker) -> None:  # type: ignore[no-untyped-def]
    w, fake = worker
    add_domain(db, org, "springfield-schools.org")
    jid = queue_job(db, org, "org_full")
    w.run_one(claim_ours(w, jid))
    j = job(db, jid)
    assert j["status"] == "failed"
    assert "authorization" in j["error"] and "springfield-schools.org" in j["error"]
    assert fake.calls == []  # nothing was contacted


def test_full_scan_scans_approved_domains_and_mx(db, org, worker) -> None:  # type: ignore[no-untyped-def]
    w, fake = worker
    root = add_domain(db, org, "springfield-schools.org")
    add_domain(db, org, "portal.springfield-schools.org", parent=root)
    add_domain(db, org, "pending.springfield-schools.org", approval="pending", parent=root)
    add_domain(db, org, "rejected.springfield-schools.org", approval="rejected", parent=root)
    attest(db, org, ["springfield-schools.org", "portal.springfield-schools.org"])
    jid = queue_job(db, org, "org_full")
    w.run_one(claim_ours(w, jid))

    j = job(db, jid)
    assert j["status"] == "succeeded", j["error"]
    scanned = sorted(fake.calls)
    assert scanned == [
        ("mx.springfield-schools.org", 25, "smtp"),
        ("portal.springfield-schools.org", 443, "https"),
        ("springfield-schools.org", 443, "https"),
    ]  # never pending/rejected
    assert j["summary"]["by_posture"] == {"tls13_no_pq": 2, "pq_ready": 1}
    rows = db.execute(
        "select hostname::text, posture, org_id from public.scan_results"
        " where job_id = %s order by hostname",
        (jid,),
    ).fetchall()
    assert [r["hostname"] for r in rows] == [
        "mx.springfield-schools.org",
        "portal.springfield-schools.org",
        "springfield-schools.org",
    ]
    assert all(r["org_id"] == org for r in rows)
    mx_target = db.execute(
        "select provider, role from public.targets where org_id = %s and protocol = 'smtp'", (org,)
    ).fetchone()
    assert mx_target == {"provider": "Google Workspace", "role": "mx"}


def test_new_domain_after_attestation_blocks_scan(db, org, worker) -> None:  # type: ignore[no-untyped-def]
    w, fake = worker
    add_domain(db, org, "springfield-schools.org")
    attest(db, org, ["springfield-schools.org"])
    add_domain(db, org, "newly-added-domain.org")  # approved later, not attested
    jid = queue_job(db, org, "org_full")
    w.run_one(claim_ours(w, jid))
    assert job(db, jid)["status"] == "failed"
    assert "newly-added-domain.org" in job(db, jid)["error"]
    assert fake.calls == []


def test_discovery_adds_pending_domains_only(db, org, worker, monkeypatch) -> None:  # type: ignore[no-untyped-def]
    w, fake = worker
    root = add_domain(db, org, "springfield-schools.org")
    monkeypatch.setattr(
        ct,
        "discover",
        lambda d, k=None: ct.DiscoveryResult(
            domain=d,
            subdomains=[
                "springfield-schools.org",
                "mail.springfield-schools.org",
                "www.springfield-schools.org",
            ],
            truncated=False,
            total_found=3,
            sources_ok=["certspotter"],
            sources_failed={},
        ),
    )
    jid = queue_job(db, org, "discovery")
    w.run_one(claim_ours(w, jid))
    assert job(db, jid)["status"] == "succeeded"
    rows = db.execute(
        "select hostname::text, approval::text, source::text, parent_domain_id"
        " from public.domains where org_id = %s and source = 'ct_discovered' order by 1",
        (org,),
    ).fetchall()
    assert [(r["hostname"], r["approval"]) for r in rows] == [
        ("mail.springfield-schools.org", "pending"),
        ("www.springfield-schools.org", "pending"),
    ]
    assert all(r["parent_domain_id"] == root for r in rows)
    assert fake.calls == []  # discovery never scans


def test_discovery_failure_is_reported_not_silent(db, org, worker, monkeypatch) -> None:  # type: ignore[no-untyped-def]
    w, _ = worker
    add_domain(db, org, "springfield-schools.org")

    def down(*_: object, **__: object) -> ct.DiscoveryResult:
        raise ct.DiscoveryUnavailableError("both down")

    monkeypatch.setattr(ct, "discover", down)
    jid = queue_job(db, org, "discovery")
    w.run_one(claim_ours(w, jid))
    j = job(db, jid)
    assert j["status"] == "failed"
    assert "unavailable" in j["error"]


def test_queue_claims_each_job_once(db, org) -> None:  # type: ignore[no-untyped-def]
    assert DB
    q1 = PostgresQueue(DB, "w1", app_name="pqc-worker-test")
    q2 = PostgresQueue(DB, "w2", app_name="pqc-worker-test")
    jid = queue_job(db, org, "discovery")
    claimed = []
    for q in (q1, q2, q1, q2):
        j = q.claim(["discovery"])
        while j is not None and j.id != jid:  # ignore other dev-db jobs
            q.fail(j.id, "skipped by test")
            j = q.claim(["discovery"])
        if j is not None:
            claimed.append(j.id)
    q1.close()
    q2.close()
    assert claimed == [jid]


def test_rescan_covers_only_verified_domains_and_their_mail(db, org, worker) -> None:  # type: ignore[no-untyped-def]
    w, fake = worker
    root = add_domain(db, org, "springfield-schools.org")
    add_domain(db, org, "portal.springfield-schools.org", parent=root)
    add_domain(db, org, "unverified-other.org")
    db.execute("update public.domains set verified_at = now() where id = %s", (root,))
    attest(
        db,
        org,
        ["springfield-schools.org", "portal.springfield-schools.org", "unverified-other.org"],
    )
    row = db.execute(
        "insert into public.scan_jobs (org_id, kind, params) values (%s, 'org_rescan', %s) returning id",
        (org, '{"verified_only": true}'),
    ).fetchone()
    assert row
    jid = uuid.UUID(str(row["id"]))
    w.run_one(claim_ours(w, jid, ["org_rescan"]))
    assert job(db, jid)["status"] == "succeeded", job(db, jid)["error"]
    hosts = sorted(h for h, _, _ in fake.calls)
    assert hosts == [
        "mx.springfield-schools.org",
        "portal.springfield-schools.org",
        "springfield-schools.org",
    ]
    assert "unverified-other.org" not in hosts


def test_regression_between_scans_raises_one_alert(db, org, monkeypatch) -> None:  # type: ignore[no-untyped-def]
    assert DB
    monkeypatch.setattr(mx, "lookup", lambda d: [])
    add_domain(db, org, "springfield-schools.org")
    attest(db, org, ["springfield-schools.org"])
    q = PostgresQueue(DB, "w-regress", app_name="pqc-worker-test")
    good = Worker(get_settings(), q, Store(DB), FakeScanner("pq_ready"))  # type: ignore[arg-type]
    bad = Worker(get_settings(), q, Store(DB), FakeScanner("legacy"))  # type: ignore[arg-type]
    first = queue_job(db, org, "org_full")
    good.run_one(claim_ours(good, first))
    second = queue_job(db, org, "org_full")
    bad.run_one(claim_ours(bad, second))
    q.close()
    alerts = db.execute(
        "select kind, severity, payload from public.alerts where org_id = %s", (org,)
    ).fetchall()
    assert [(a["kind"], a["severity"]) for a in alerts] == [("regressed", "critical")]
    assert "posture went from pq_ready to legacy" in alerts[0]["payload"]["reasons"]


def test_new_subdomains_alert_only_when_monitoring(db, org, worker, monkeypatch) -> None:  # type: ignore[no-untyped-def]
    """Monitoring is free; it turns on once the org verifies a domain."""
    w, _ = worker
    root = add_domain(db, org, "springfield-schools.org")
    names = iter([["a.springfield-schools.org"], ["b.springfield-schools.org"]])
    monkeypatch.setattr(
        ct,
        "discover",
        lambda d, k=None: ct.DiscoveryResult(
            domain=d,
            subdomains=next(names),
            truncated=False,
            total_found=1,
            sources_ok=["certspotter"],
            sources_failed={},
        ),
    )
    jid = queue_job(db, org, "discovery")
    w.run_one(claim_ours(w, jid))
    assert (
        db.execute("select count(*) as n from public.alerts where org_id = %s", (org,)).fetchone()[
            "n"
        ]
        == 0
    )
    db.execute("update public.domains set verified_at = now() where id = %s", (root,))
    jid = queue_job(db, org, "discovery")
    w.run_one(claim_ours(w, jid))
    a = db.execute("select kind, payload from public.alerts where org_id = %s", (org,)).fetchall()
    assert [x["kind"] for x in a] == ["new_subdomain"]
    assert a[0]["payload"]["names"] == ["b.springfield-schools.org"]


def test_scheduler_queues_rescan_and_discovery_for_monitored_orgs(db, org) -> None:  # type: ignore[no-untyped-def]
    assert DB
    root = add_domain(db, org, "springfield-schools.org")
    store = Store(DB)
    before = store.schedule()  # other dev-db orgs may also be due; only count ours below
    assert not db.execute(
        "select 1 from public.scan_jobs where org_id = %s and status = 'queued'", (org,)
    ).fetchall(), "no verified domain, nothing scheduled"
    db.execute("update public.domains set verified_at = now() where id = %s", (root,))
    store.schedule()
    store.schedule()  # idempotent
    kinds = sorted(
        r["kind"]
        for r in db.execute(
            "select kind from public.scan_jobs where org_id = %s and status = 'queued'", (org,)
        ).fetchall()
    )
    assert kinds == ["discovery", "org_rescan"], before
