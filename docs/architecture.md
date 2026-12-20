# Architecture

```
Browser ──► Next.js (Vercel) ──► Supabase (Postgres + Auth + RLS)
                 │                       ▲
                 │ bearer token          │ service role
                 ▼                       │
          Scanner API (FastAPI) ── Worker (polls scan_jobs)
                 │
                 └──► openssl s_client ──► target hosts (443, 25/STARTTLS, 22)
```

## Why these pieces

- **The openssl CLI, not Python's `ssl` module, for handshakes.** Python can't restrict a handshake to specific key-exchange groups, and sslyze's bundled OpenSSL predates ML-KEM. The CLI's output also doubles as raw evidence.
- **Postgres job queue.** `scan_jobs` is claimed with `FOR UPDATE SKIP LOCKED`. That means no extra infrastructure, and the table doubles as the scan log. Claiming lives behind one function so Redis can replace it later.
- **The browser never talks to the scanner.** Only Next.js server code calls it, using a shared bearer token.
- **One scanner image for the API and the worker,** so there's only one OpenSSL build to verify.

## Multi-tenancy

Every client-data table has `org_id` and Row Level Security enabled. Policies use
`is_org_member(org_id)` and `is_platform_admin()`, which are security-definer helpers that avoid
recursive policy checks. Phase 0 ships deny-by-default. Each later phase adds narrow policies
with pgTAP tests in `supabase/tests/`.

## Data flow for a scan (Phase 1+)

1. A web server action validates input, checks authorization/attestation, and inserts `scan_jobs`.
2. The worker claims the job, resolves DNS, rejects private/reserved IPs, and connects to the validated IP (SNI = hostname).
3. Results go to `scan_results` (parsed JSON, plus `scanner_version` and `openssl_version`), and raw output goes to `scan_evidence`.

## Public free check (Phase 2)

The free checker runs inside a Next.js server action, synchronously with the scanner's `quick`
profile, which takes about 1 to 15 seconds. Abuse controls, in order:

1. Honeypot form field, and hostname normalization (no IPs, ports or credentials).
2. Per-IP limits (5/hour, 20/day). IPs are HMAC-hashed with `APP_SECRET` for the rate-limit keys.
3. **Result reuse:** a host checked in the last 15 minutes is never re-scanned. The visitor gets
   their own result row pointing at the existing scan.
4. Per-target (6/hour) and global (500/hour) limits.
5. The scanner's own guard: SSRF refusal, one scan per host at a time, global concurrency cap.

The rate limiter is the Postgres function `rate_limit_hit()` (atomic upsert, fixed window). It
fails **closed**: if the database can't be reached, checks are refused.

Free-check data is read and written only by server code with the service role. The tables keep
RLS deny-all for browser clients. Result URLs use random UUIDs and are marked `noindex`.

**Trusting `x-forwarded-for`:** client IPs come from the first `x-forwarded-for` entry. That's
safe on Vercel, which overwrites the header. Any self-hosted deployment must put a proxy in front
that does the same, or per-IP limits can be bypassed.

## Tenancy, auth and the job queue (Phase 3)

- **Roles:** platform admin (`profiles.is_platform_admin`, granted only by SQL); client owner
  (can attest); client viewer (read-only). Sign-up is disabled; users join by invitation.
- **Admin pages run as the signed-in admin**, so RLS applies to them too. The service role is
  used only for system work: the free check, sending invitations, and the worker (direct
  Postgres connection).
- **RLS proof:** `supabase/tests/02_tenant_isolation.test.sql` finds every table with `org_id`
  and checks that a client sees zero rows from other organizations. Tables added later are
  covered automatically. Clients can't read raw evidence or the audit log.
- **Attestation gate:** `unattested_domains(org)` lists approved domains not covered by the
  latest attestation. Both the admin UI and the worker refuse a full scan while it's non-empty.
  Each attestation stores the user, time, IP, user agent, statement text and version, and the
  exact domain list.
- **Queue:** `claim_scan_job()` (`FOR UPDATE SKIP LOCKED`), `requeue_stale_jobs()` for crashed
  workers, and `NOTIFY scan_jobs` so idle workers wake instantly. The worker only talks to the
  `JobQueue` interface (`scanner/app/jobqueue.py`), so Redis can replace Postgres later.
- **Discovery** queries Cert Spotter and crt.sh in parallel, keeps only valid names under the
  root, caps at 500 per root, and adds them as *pending*. If both sources fail, the job says
  "unavailable", never "none found".
- **Audit log** is append-only and keeps entries after an organization or user is deleted.

## Reports (Phase 5)

```
admin editor ──► reports.snapshot (frozen JSON) ──► reportHtml() ──► POST scanner /render-pdf
                                                                      (WeasyPrint, data: URLs only)
                                     ◄── PDF ──┘
PDF ──► Supabase Storage "reports" (private, no user policies) ──► /reports/<id>/pdf
                                                                 (RLS check on `reports`, then the
                                                                  service role streams the file)
```

- **Why HTML → WeasyPrint:** one template serves the live preview and the PDF. WeasyPrint
  handles paged media (running footers, page counters, page breaks) and runs headless in
  Docker without a browser.
- **No `react-dom/server`:** Next.js forbids it in app code. Reports are built with a small
  `html` tagged template (`web/lib/report/html.ts`) that escapes every interpolated value
  unless it's an explicitly trusted constant.
- **Integrity:** each published PDF's SHA-256 is stored, and a database trigger refuses edits
  to a published report's content.

## Monitoring (Phase 6)

```
worker scheduler ──► enqueue_due_rescans() ──► org_rescan (verified domains only)
       │                                            │ per target: previous result vs new
       │                                            ▼
       └──► weekly discovery ──► new_subdomain   detect() ──► alerts (deduped)
                                                             │
Vercel Cron / compose cron ──► /api/cron/tick ──► emails (after the scan finishes), digests,
                                                  score history, purge
```

- **Free for everyone.** `monitoring_active()` is true for any org with at least one verified
  domain. There are no payments: the Stripe integration and its tables were removed in
  `20261128000000_everything_free.sql`.

- **Change detection is pure** (`scanner/app/changes.py`). It compares only what was actually
  observed. Expiring-certificate alerts dedupe per certificate fingerprint. Alerts are emailed
  only once the org has no scan running, so each scan produces one complete email.
