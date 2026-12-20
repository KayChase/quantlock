# QuantLock: Post-Quantum Readiness Audits

**Live:** https://quantlock.vercel.app

_Public showcase copy of a private repository. Source shown for review; all rights reserved._

Monorepo for a PQC readiness platform for small organizations.

| Path | What |
|---|---|
| `web/` | Next.js 16 (App Router, TS strict, Tailwind v4, shadcn/ui): public site, client portal, admin |
| `scanner/` | Python 3.12 + FastAPI passive TLS scanner, Docker image with OpenSSL ≥ 3.5 |
| `shared/schema/` | JSON Schema exported from the scanner's Pydantic models; source of the web app's TS types |
| `supabase/` | Postgres migrations, RLS policies, pgTAP tests |
| `docs/` | Architecture, scoring, check reference, deployment |

## Prerequisites

- Docker: [OrbStack](https://orbstack.dev) or Docker Desktop
- Supabase CLI: `brew install supabase/tap/supabase`
- Node 24+, Python 3.12, and for running scanner tests outside Docker on macOS, `brew install openssl@3` (macOS's built-in `openssl` is LibreSSL and has no ML-KEM support)

## First-time setup

```bash
cp .env.example .env                    # then set SCANNER_API_TOKEN=$(openssl rand -hex 32)
supabase start                          # local Postgres/Auth/Studio; applies migrations
supabase status                         # copy the anon + service_role keys into .env
cp .env web/.env.local
```

## Run everything (Phase 0 acceptance)

```bash
docker compose up --build
```

- Hello page: http://localhost:3000. It shows scanner health, OpenSSL version and proven PQ groups.
- Scanner health: `curl -H "Authorization: Bearer $SCANNER_API_TOKEN" http://localhost:8000/health`
- Without the token, `/health` returns 401. `/livez` is the only unauthenticated endpoint.
- Supabase Studio: http://127.0.0.1:54323

The scanner image build **fails** unless OpenSSL ≥ 3.5 completes a real `X25519MLKEM768` handshake on loopback.

## Faster local development (no Docker for app code)

```bash
# scanner
cd scanner && python3.12 -m venv .venv && .venv/bin/pip install -e ".[dev]"
set -a; . ../.env; set +a
OPENSSL_BIN=/opt/homebrew/opt/openssl@3/bin/openssl .venv/bin/uvicorn app.api:app --port 8000 --reload

# web (another terminal)
cd web && npm install && npm run dev
```

## Scanning (Phase 1)

```bash
docker compose exec scanner scan example.com                  # full scan, JSON
docker compose exec scanner scan example.com --profile quick  # skips cipher enumeration
docker compose exec scanner scan example.com --evidence       # include raw handshake output
curl -X POST localhost:8000/scan -H "Authorization: Bearer $SCANNER_API_TOKEN" \
  -H 'content-type: application/json' -d '{"hostname":"example.com","profile":"quick"}'
```

See [docs/scanner-checks.md](docs/scanner-checks.md) for what each check does and how results are interpreted.

## Public free checker (Phase 2)

Open http://localhost:3000 and check a domain. Flow: landing page form → server action →
per-IP rate limits → reuse a result for the same host from the last 15 min, if any →
per-target and global limits → `scan_jobs` row (the scan log) → scanner `quick` profile →
result, evidence and letter grade stored → `/check/<id>`. Every visitor sees the full result:
the grade, each issue found with its severity, what it means, how to fix it, and the evidence.
No email or account is needed.

- Grade rules: `web/config/grading.ts` (shown verbatim on `/how-we-score`), logic in `web/lib/free-check/grade.ts`
- Limits: `web/config/limits.ts` (5 checks/hour and 20/day per visitor; each site scanned at most every 15 min)
- Contact email / booking link: `NEXT_PUBLIC_CONTACT_EMAIL`, `NEXT_PUBLIC_BOOKING_URL`
- Results expire after 30 days. `purge_expired_free_checks()` deletes them; it gets scheduled in Phase 6.

To reset your own rate limits locally:

```bash
docker exec $(docker ps -qf name=supabase_db) psql -U postgres -c "truncate rate_limit_hits"
```

## Clients, admin and scanning (Phase 3)

**First admin.** Create a user, then grant admin with SQL. Admin can never be granted through the API:

```bash
cd web && node --env-file=.env.local scripts/create-admin.mjs you@example.com 'a-strong-password'
docker exec $(docker ps -qf name=supabase_db) psql -U postgres -c "select public.grant_platform_admin('you@example.com')"
```

In production, run the `select public.grant_platform_admin(...)` line in the Supabase SQL editor.

**Flow:** `/admin` → New client → paste or upload domains → *Find subdomains* (queued; results
need your approval) → invite a client owner → the client signs in at `/login` and confirms
authorization → *Run full scan* (refused until every approved domain is authorized) → results
appear for you and in the client's `/portal`.

- The **worker** (`docker compose` service `worker`) runs discovery and full scans from the
  `scan_jobs` queue. Full scans cover HTTPS on every approved domain, plus SMTP STARTTLS on the
  root domains' MX hosts.
- Local email (invites, password resets) is caught by Mailpit at http://127.0.0.1:54324.
- Local dev admin/client credentials, if you created them, are in `.env` (gitignored).
- **Port 25:** the worker checks at startup whether it can reach a mail server. If your host
  blocks port 25, mail servers are reported as *not checked*, never *unreachable*.

## Questionnaire, score and roadmap (Phase 4)

- Clients fill in `/portal/questionnaire`, which has skip logic and "I don't know" on every
  question. The questions live in `web/config/questionnaire.ts`.
- Score weights live in `web/config/scoring.ts`, explained on `/how-we-score` and in
  [docs/scoring-methodology.md](docs/scoring-methodology.md).
- `/portal/roadmap` lists the grouped actions, and the client updates their status.
  `/portal/vendors` has ready-to-send vendor emails with copy and "mark as sent" buttons.
- The score and roadmap recompute whenever scan results or answers change. Each change becomes a
  history point in `scores`.

## Reports (Phase 5)

`/admin/orgs/<id>` → **New report draft** freezes the current score, roadmap, assets and
timeline. In the editor (`/admin/reports/<id>`):

1. Edit the auto-drafted executive summary and add your notes. A live preview sits alongside.
2. **Publish & generate PDF:** the web app renders the HTML, and the scanner service turns it
   into a PDF with WeasyPrint. The PDF goes to the private `reports` storage bucket with its
   SHA-256. Published reports are frozen (enforced in the database). To revise one, create a
   new draft.
3. **Send to client:** emails org members a sign-in link to `/portal/reports`. Attaching the
   PDF is opt-in.

- **Email:** set `RESEND_API_KEY` and `EMAIL_FROM` in production. Locally, `MAILPIT_URL` sends
  everything to Mailpit (http://127.0.0.1:54324).
- **Regulatory timeline:** `web/config/regulatory-timeline.ts`. Every milestone has a source
  link and a `lastVerified` date, and draft guidance is labeled as draft. NSA CNSA 2.0 dates
  are not included yet, because the source couldn't be verified automatically (see the
  comment in that file).
- **Renderer safety:** the PDF renderer refuses every URL except inline `data:` (no network,
  no `file://`), and report HTML escapes all client-supplied text.

## Monitoring (Phase 6)

Everything is free: there are no paid plans, no payments and no Stripe.

- **Monitoring** turns on automatically once an org has verified at least one domain. The worker's
  scheduler (every 60 s) queues a rescan when one is due (default every 7 days, adjustable per
  org in admin), plus a weekly CT discovery. Rescans cover only **verified** domains and their
  subdomains.
- **Domain verification:** in `/portal/settings`, the client adds a TXT record
  `_pqc-readiness.<domain>` = `pqc-readiness-verification=<token>`, or publishes
  `https://<domain>/.well-known/pqc-readiness.txt`. The scanner performs the check (SSRF-guarded).
  Consultants can mark a domain verified out of band; that's recorded with a note in the audit log.
- **Alerts:** these are change detection between consecutive scans: a site became quantum-safe,
  got worse, has a certificate expiring within 30 days, became unreachable, or a new subdomain
  appeared. Each alert is deduplicated, and unknowns never trigger one.
- **Email:** `/api/cron/tick` (Vercel Cron in `web/vercel.json`; the `cron` service locally)
  emails alerts once a scan has finished, sends weekly or monthly digests, records score
  history, and purges expired free checks. It requires `CRON_SECRET`.

## Launch prep (Phase 7)

- **Deploying:** follow [docs/deployment.md](docs/deployment.md) step by step (Vercel + Supabase + one small server for the scanner, with `deploy/compose.yml`).
- **Errors and loading:** every area has an error page with a reference code that matches the server logs, a not-found page and loading skeletons. Database errors show the error page, never an empty list.
- **SEO:** page titles and descriptions, Open Graph image, `robots.txt` and `sitemap.xml` (client areas are excluded).
- **Analytics (optional):** set `NEXT_PUBLIC_PLAUSIBLE_DOMAIN` to turn on cookie-free analytics on public pages only. Events are a fixed list with no personal data (`web/lib/analytics.ts`).

## Free audit requests, fix lists and attack paths

- **Request a free audit** (`/request-audit`): saved to `audit_requests` (admin-only under RLS) and shown in **Admin → Requests**, with an email to `AUDIT_REQUEST_NOTIFY` (or `NEXT_PUBLIC_CONTACT_EMAIL`). Rate-limited per IP with a honeypot; the visitor's address never receives email from the form.
- **Send to my IT person** on each result: copies or emails every fix as one numbered request (`web/lib/fix-list.ts`).
- **How an attacker would most likely try** on each result: findings mapped to realistic attack scenarios, ranked by how practical they are (`web/lib/attack-paths.ts`). It states plainly that phishing, stolen passwords and outdated software, which this check can't see, are the most common way in.

## Benchmark lab (local only)

Admin → **Benchmark lab** (`/admin/bench`): load tests, breaking-point analysis and post-quantum crypto benchmarks, with live charts, an emergency stop and a downloadable HTML report (plus CSV/JSON).

- Runs only against the project's own test server (`bench-target`, limited to 1 CPU and 256 MB). There is no way to enter a URL; the engine refuses public addresses; and both containers sit on an `internal` Docker network with no internet access.
- Start it with `docker compose up -d bench bench-target web` (needs `BENCH_API_TOKEN` in `.env`). It is not part of `deploy/compose.yml`, so production has no lab.
- Code: `bench/` (engine, analysis, PQC benchmark, report, test server); dashboard in `web/components/bench/`.

## Checks

```bash
# scanner
cd scanner && .venv/bin/ruff check . && .venv/bin/ruff format --check . && .venv/bin/mypy app
.venv/bin/pytest -m "not live"   # offline: unit + local OpenSSL fixture servers
.venv/bin/pytest -m live          # live public hosts; failures say FIXTURE CHANGED
docker compose stop worker        # db tests refuse to run alongside a worker
TEST_DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:54322/postgres .venv/bin/pytest -m db
docker compose start worker

# web
cd web && npm run lint && npm run typecheck && npm test && npm run build

# database RLS tests (requires `supabase start`)
supabase test db
```

## Generated types

After changing the database schema, regenerate `web/lib/types/database.ts` (CI fails if it's stale):

```bash
cd web && npm run gen:db
```

## Shared types

Scanner payloads are defined once, in `scanner/app/models.py`. After changing them:

```bash
cd scanner && .venv/bin/python -m app.export_schema && cd ../web && npm run gen:types
```

CI fails if `shared/schema` or `web/lib/types` are out of date.

## Security notes

- Never commit `.env` files. `SUPABASE_SERVICE_ROLE_KEY` bypasses Row Level Security, so it's server-only.
- Auth sign-up is disabled (`supabase/config.toml`). Clients join by invitation only.
- The scanner is bound to `127.0.0.1` locally. In production it has no public port; Caddy serves it over HTTPS and every endpoint except `/livez` needs the bearer token.

> This assessment is informational and does not guarantee security.
