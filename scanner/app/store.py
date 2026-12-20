"""Database reads/writes the worker needs. Plain SQL, one place."""

from __future__ import annotations

import functools
import threading
from collections.abc import Callable
from typing import Any
from uuid import UUID

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

from app.models import ScanResult

_DB_STATUS = {
    "ok": "ok",
    "unreachable": "unreachable",
    "blocked": "blocked",
    "invalid": "error",
    "no_tls": "error",
    "error": "error",
}


def _serialized[F: Callable[..., Any]](fn: F) -> F:
    """One psycopg connection must not be used by several threads at once: their
    transactions interleave and one can be left open, blocking everyone. The
    worker scans targets in parallel, so every DB call takes the lock. DB work is
    milliseconds next to multi-second scans, so this costs nothing measurable."""

    @functools.wraps(fn)
    def wrapper(self: Store, *args: Any, **kwargs: Any) -> Any:
        with self._lock:
            return fn(self, *args, **kwargs)

    return wrapper  # type: ignore[return-value]


class Store:
    def __init__(self, database_url: str) -> None:
        self.conn = psycopg.connect(database_url, autocommit=True, row_factory=dict_row)
        self._lock = threading.Lock()

    @_serialized
    def unattested_domains(self, org_id: UUID) -> list[str]:
        row = self.conn.execute("select public.unattested_domains(%s) as d", (org_id,)).fetchone()
        return list(row["d"]) if row else []

    @_serialized
    def approved_domains(
        self, org_id: UUID, roots_only: bool = False, verified_only: bool = False
    ) -> list[dict[str, Any]]:
        sql = (
            "select id, hostname::text as hostname, parent_domain_id from public.domains "
            "where org_id = %s and approval = 'approved'"
        )
        if roots_only:
            sql += " and parent_domain_id is null"
        if verified_only:
            # Monitoring only covers domains whose ownership is verified (or their subdomains).
            sql += " and public.domain_is_verified(org_id, hostname::text)"
        return list(self.conn.execute(sql + " order by hostname", (org_id,)).fetchall())

    @_serialized
    def ensure_target(
        self,
        org_id: UUID,
        domain_id: UUID | None,
        hostname: str,
        port: int,
        protocol: str,
        role: str | None = None,
        provider: str | None = None,
    ) -> None:
        self.conn.execute(
            """insert into public.targets (org_id, domain_id, hostname, port, protocol, role, provider)
               values (%s, %s, %s, %s, %s, %s, %s)
               on conflict (org_id, hostname, port, protocol)
               do update set provider = coalesce(excluded.provider, public.targets.provider)""",
            (org_id, domain_id, hostname, port, protocol, role, provider),
        )

    @_serialized
    def enabled_targets(self, org_id: UUID) -> list[dict[str, Any]]:
        return list(
            self.conn.execute(
                """select t.id, t.domain_id, t.hostname::text as hostname, t.port, t.protocol::text as protocol
                 from public.targets t
                 left join public.domains d on d.id = t.domain_id
                where t.org_id = %s and t.enabled
                  and (t.role = 'mx' or d.approval = 'approved')
                order by t.protocol, t.hostname""",
                (org_id,),
            ).fetchall()
        )

    @_serialized
    def save_result(self, job_id: UUID, org_id: UUID, target_id: UUID, r: ScanResult) -> str:
        data = r.model_dump(mode="json")
        evidence = data.pop("evidence")
        with self.conn.transaction():
            row = self.conn.execute(
                """insert into public.scan_results (job_id, org_id, target_id, hostname, port, protocol,
                       resolved_ip, status, posture, result, checked_at, scanner_version, openssl_version)
                   values (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) returning id""",
                (
                    job_id,
                    org_id,
                    target_id,
                    r.hostname,
                    r.port,
                    r.protocol,
                    r.connected_ip,
                    _DB_STATUS[r.status],
                    r.posture,
                    Jsonb(data),
                    r.checked_at,
                    r.scanner_version,
                    r.openssl_version,
                ),
            ).fetchone()
            assert row is not None  # noqa: S101 (insert ... returning always yields a row)
            if evidence:
                with self.conn.cursor() as cur:
                    cur.executemany(
                        "insert into public.scan_evidence (result_id, check_name, command, raw_output)"
                        " values (%s, %s, %s, %s)",
                        [(row["id"], e["check"], e["command"], e["output"]) for e in evidence],
                    )
        return str(row["id"])

    @_serialized
    def previous_result(self, target_id: UUID) -> tuple[str, dict[str, Any]] | None:
        row = self.conn.execute(
            "select id, result from public.scan_results where target_id = %s"
            " order by checked_at desc limit 1",
            (target_id,),
        ).fetchone()
        return (str(row["id"]), row["result"]) if row else None

    @_serialized
    def insert_alerts(self, org_id: UUID, target_id: UUID | None, drafts: list[Any]) -> int:
        n = 0
        for a in drafts:
            cur = self.conn.execute(
                "insert into public.alerts (org_id, kind, target_id, payload, dedupe_key, severity)"
                " values (%s, %s, %s, %s, %s, %s) on conflict do nothing",
                (org_id, a.kind, target_id, Jsonb(a.payload), a.dedupe_key, a.severity),
            )
            n += cur.rowcount
        return n

    @_serialized
    def monitoring_active(self, org_id: UUID) -> bool:
        row = self.conn.execute("select public.monitoring_active(%s) as on", (org_id,)).fetchone()
        return bool(row and row["on"])

    @_serialized
    def schedule(self) -> dict[str, int]:
        """Queue due rescans, and weekly CT discovery for monitored orgs."""
        r = self.conn.execute("select public.enqueue_due_rescans() as n").fetchone()
        cur = self.conn.execute(
            """insert into public.scan_jobs (org_id, kind, params)
               select o.id, 'discovery', '{"scheduled": true}'::jsonb from public.organizations o
               where public.monitoring_active(o.id)
                 and not exists (select 1 from public.scan_jobs j where j.org_id = o.id and j.kind = 'discovery'
                                 and (j.status in ('queued', 'running') or j.created_at > now() - interval '7 days'))"""
        )
        return {"rescans": int(r["n"]) if r else 0, "discovery": cur.rowcount}

    @_serialized
    def set_domain_resolves(self, domain_id: UUID, resolves: bool) -> None:
        self.conn.execute(
            "update public.domains set resolves = %s where id = %s", (resolves, domain_id)
        )

    @_serialized
    def add_discovered(
        self, org_id: UUID, parent_id: UUID, names: list[str]
    ) -> tuple[int, list[str]]:
        """Insert as pending; return (count, the names that were actually new)."""
        if not names:
            return 0, []
        rows = self.conn.execute(
            """insert into public.domains (org_id, hostname, parent_domain_id, source, approval,
                                           discovered_at)
               select %s, n, %s, 'ct_discovered', 'pending', now() from unnest(%s::text[]) n
               on conflict (org_id, hostname) do nothing
               returning hostname::text as hostname""",
            (org_id, parent_id, names),
        ).fetchall()
        new = sorted(r["hostname"] for r in rows)
        return len(new), new

    @_serialized
    def audit(
        self,
        org_id: UUID | None,
        action: str,
        entity_id: str,
        metadata: dict[str, Any],
        actor_id: UUID | None = None,
    ) -> None:
        self.conn.execute(
            "insert into public.audit_log (actor_id, org_id, action, entity, entity_id, metadata)"
            " values (%s, %s, %s, 'scan_job', %s, %s)",
            (actor_id, org_id, action, entity_id, Jsonb(metadata)),
        )
