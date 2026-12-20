"""Job queue interface plus the Postgres implementation.

The worker only talks to `JobQueue`, so swapping Postgres for Redis later means
writing one new class. Postgres specifics (SKIP LOCKED claim, LISTEN/NOTIFY)
live entirely in `PostgresQueue` and the SQL functions it calls.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Protocol
from uuid import UUID

import psycopg
from psycopg.rows import dict_row
from psycopg.types.json import Jsonb

APP_NAME = "pqc-worker"


@dataclass(frozen=True)
class Job:
    id: UUID
    kind: str
    org_id: UUID | None
    params: dict[str, Any]
    requested_by: UUID | None
    attempts: int


class JobQueue(Protocol):
    def claim(self, kinds: list[str]) -> Job | None: ...
    def complete(self, job_id: UUID, summary: dict[str, Any]) -> None: ...
    def fail(self, job_id: UUID, error: str, summary: dict[str, Any] | None = None) -> None: ...
    def wait_for_work(self, timeout_s: float) -> None: ...
    def close(self) -> None: ...
    def requeue_stale(self) -> int: ...


class PostgresQueue:
    def __init__(self, database_url: str, worker_id: str, app_name: str = APP_NAME) -> None:
        self.worker_id = worker_id
        # application_name lets ops (and the DB tests) see which connections are workers.
        self.conn = psycopg.connect(
            database_url, autocommit=True, row_factory=dict_row, application_name=app_name
        )
        # Separate connection for LISTEN so notifications aren't mixed with queries.
        self.listen_conn = psycopg.connect(database_url, autocommit=True, application_name=app_name)
        self.listen_conn.execute("listen scan_jobs")

    def claim(self, kinds: list[str]) -> Job | None:
        row = self.conn.execute(
            "select * from public.claim_scan_job(%s, %s::public.job_kind[])",
            (self.worker_id, kinds),
        ).fetchone()
        if not row:
            return None
        return Job(
            id=row["id"],
            kind=row["kind"],
            org_id=row["org_id"],
            params=row["params"] or {},
            requested_by=row["requested_by"],
            attempts=row["attempts"],
        )

    def complete(self, job_id: UUID, summary: dict[str, Any]) -> None:
        self.conn.execute(
            "update public.scan_jobs set status = 'succeeded', finished_at = now(), summary = %s,"
            " locked_by = null where id = %s",
            (Jsonb(summary), job_id),
        )

    def fail(self, job_id: UUID, error: str, summary: dict[str, Any] | None = None) -> None:
        self.conn.execute(
            "update public.scan_jobs set status = 'failed', finished_at = now(), error = %s,"
            " summary = %s, locked_by = null where id = %s",
            (error[:2000], Jsonb(summary) if summary is not None else None, job_id),
        )

    def wait_for_work(self, timeout_s: float) -> None:
        # Returns on the first NOTIFY or after the timeout (a safety net for missed ones).
        for _ in self.listen_conn.notifies(timeout=timeout_s, stop_after=1):
            pass

    def close(self) -> None:
        self.conn.close()
        self.listen_conn.close()

    def requeue_stale(self) -> int:
        row = self.conn.execute("select public.requeue_stale_jobs() as n").fetchone()
        return int(row["n"]) if row else 0
