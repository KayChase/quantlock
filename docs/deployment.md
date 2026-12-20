# Deploying to production

This guide takes you from an empty set of accounts to a working production site.
Follow it top to bottom the first time. It takes about two hours, most of it
waiting for DNS and email-domain verification.

## What runs where

| Piece | Where | Why |
|---|---|---|
| Web app (`web/`) | **Vercel** (Pro plan) | Next.js host; also runs the cron that sends alert emails. |
| Database, sign-in, file storage | **Supabase** (hosted) | Postgres with Row Level Security, Auth, and the private `reports` bucket. |
| Scanner API + worker (`scanner/`) | **One small Linux server** running Docker | Needs raw TLS connections and a current OpenSSL, and runs long jobs. Serverless platforms can't do either. |
| Email | **Resend** | Report, alert and digest emails, plus Supabase's invite and password-reset emails over SMTP. |

```
browser ──► Vercel (web) ──HTTPS + bearer token──► Caddy ──► scanner   (your server)
                │                                              worker ──► Supabase Postgres
                └──────────────► Supabase (Auth, Postgres via RLS, Storage)
                                  Vercel Cron ──► /api/cron/tick
```

> **Why Vercel Pro and not Hobby:** Hobby is for personal, non-commercial projects
> (a business site counts as commercial even when everything on it is free), and it
> only runs cron jobs once a day. Alerts need the cron every 10 minutes.

## Before you start

You need:

- A domain, for example `example.com`. This guide uses `app.example.com` for the
  site and `scanner.example.com` for the scanner. Replace them with yours.
- Accounts on GitHub (the repo is already there), Vercel, Supabase and Resend. There
  are no payments, so no payment provider is needed.
- A Linux server (Ubuntu 24.04 or Debian 13, 2 vCPU / 2 GB RAM is plenty) from
  any provider, with a public IPv4 address.
- On your laptop: the Supabase CLI (already installed for local development) and `openssl`.

**About email-server checks:** many server providers block outgoing port 25 by
default. The scanner detects this and shows email-server checks as "Not checked"
rather than guessing. If you want those checks, pick a provider that allows port
25 or ask your provider to unblock it.

## 1. Generate secrets

Run this three times and keep each value in your password manager:

```bash
openssl rand -hex 32
```

- `SCANNER_API_TOKEN`: shared by the web app and the scanner.
- `APP_SECRET`: signs cookies and hashes IP addresses.
- `CRON_SECRET`: protects the cron endpoint.

Never paste these into chat, tickets or the repo. Each one goes into exactly
two places: your password manager and the host's environment settings.

## 2. Supabase

1. **Create a project** at supabase.com. Pick the region closest to your clients
   (for US clients, a US region). Save the database password it gives you.
2. **Apply the schema** from your laptop, in the repo folder:

   ```bash
   supabase link --project-ref YOUR_PROJECT_REF
   ```

   ```bash
   supabase db push
   ```

   This applies every file in `supabase/migrations`, including all Row Level
   Security policies. Run `supabase db push` again after future updates that add
   migrations.
3. **Copy keys** from Project Settings → API: the Project URL, the `anon` key and
   the `service_role` key. The service-role key bypasses all security rules:
   it only ever goes into Vercel's server-side environment, never anywhere else.
4. **Copy the worker's database connection string** from Connect → Session pooler
   (port 5432). Don't use the Transaction pooler (port 6543): the worker keeps a
   `LISTEN` connection open to hear about new jobs, and transaction pooling drops
   it. (If notifications are ever missed, the worker still checks every 30 seconds.)
5. **Auth settings** (Authentication in the dashboard). These mirror
   `supabase/config.toml`, which only applies to your local copy:
   - Sign In / Providers → Email: turn **off** "Allow new users to sign up".
     Clients join by invitation only.
   - Passwords: minimum length **12**, require lowercase, uppercase and digits.
   - URL Configuration: Site URL `https://app.example.com`; add
     `https://app.example.com/**` to Redirect URLs.
   - Emails → Templates: for **Invite user** and **Reset password**, paste the
     contents of `supabase/templates/invite.html` and `recovery.html`, with the
     subjects from `config.toml` ("You've been invited to your readiness portal",
     "Reset your password").
   - Emails → SMTP Settings: turn on custom SMTP with Resend's SMTP details (step 4).
     Supabase's built-in sender is only meant for testing and is heavily rate-limited.
6. **Backups:** the Pro plan includes daily backups. Point-in-time recovery is a
   paid Supabase add-on; consider it once real clients rely on the site.

## 3. Scanner server

1. **DNS:** add an `A` record `scanner.example.com` → your server's IPv4 address.
2. **Firewall:** allow inbound 22 (SSH), 80 and 443 only. Caddy needs 80 to get
   its HTTPS certificate.
3. **Install Docker** using Docker's official instructions for your distribution,
   then clone the repo (a read-only deploy key on the GitHub repo is the safest way).
4. **Create `.env.production`** in the repo root on the server (it's gitignored):

   ```bash
   SCANNER_API_TOKEN=...            # from step 1
   SCANNER_HOSTNAME=scanner.example.com
   WORKER_DATABASE_URL=postgresql://...   # Session pooler string from step 2.4
   CERTSPOTTER_API_KEY=             # optional
   ```

   Lock it down with `chmod 600 .env.production`.
5. **Start it:**

   ```bash
   cd deploy && docker compose --env-file ../.env.production up -d --build
   ```

   The scanner image build checks that its OpenSSL can really make a
   post-quantum handshake, and fails if it can't.
6. **Check it.** The first command should print `{"status":"ok"}`; the second
   needs the token and should print the OpenSSL version:

   ```bash
   curl https://scanner.example.com/livez
   ```

   ```bash
   curl -H "Authorization: Bearer $SCANNER_API_TOKEN" https://scanner.example.com/health
   ```

   Without the token, every endpoint except `/livez` answers 401. The scanner
   itself has no published port: only Caddy can reach it.

## 4. Resend (email)

1. Add and verify your domain (Resend shows the DNS records to add). Use a
   subdomain such as `mail.example.com` so it can't affect your main email.
2. Create an API key with "sending access" only.
3. Decide the sender, for example `Readiness Reports <reports@mail.example.com>`.
4. Use the same domain for Supabase's custom SMTP (step 2.5): host
   `smtp.resend.com`, username `resend`, password = an API key.

## 5. Vercel (web app)

1. **Import** the GitHub repo. Set **Root Directory** to `web`. Vercel detects Next.js.
2. **Environment variables** (Production). Every variable below is required
   unless marked optional:

   | Variable | Value |
   |---|---|
   | `NEXT_PUBLIC_SITE_URL` | `https://app.example.com` (no trailing slash) |
   | `NEXT_PUBLIC_PRODUCT_NAME` | `QuantLock` |
   | `NEXT_PUBLIC_CONTACT_EMAIL` | where clients reach you |
   | `NEXT_PUBLIC_BOOKING_URL` | optional scheduling link, offered after someone requests an audit |
   | `AUDIT_REQUEST_NOTIFY` | your email, for new audit requests (optional; falls back to `NEXT_PUBLIC_CONTACT_EMAIL`) |
   | `NEXT_PUBLIC_SUPABASE_URL` | from step 2.3 |
   | `NEXT_PUBLIC_SUPABASE_ANON_KEY` | from step 2.3 |
   | `SUPABASE_SERVICE_ROLE_KEY` | from step 2.3 (**sensitive**) |
   | `SCANNER_URL` | `https://scanner.example.com` |
   | `SCANNER_API_TOKEN` | from step 1 (**sensitive**) |
   | `APP_SECRET` | from step 1 (**sensitive**) |
   | `CRON_SECRET` | from step 1 (**sensitive**). Vercel sends it to the cron endpoint automatically. |
   | `EMAIL_FROM` | from step 4.3 |
   | `RESEND_API_KEY` | from step 4.2 (**sensitive**) |
   | `NEXT_PUBLIC_PLAUSIBLE_DOMAIN` | optional analytics, e.g. `app.example.com` |

   Don't set `MAILPIT_URL` in production. `NEXT_PUBLIC_*` values are built into
   the pages, so **redeploy after changing any of them**.
3. **Domain:** Settings → Domains → add `app.example.com` and follow the DNS
   instructions.
4. **Deploy.** `web/vercel.json` registers the cron (`/api/cron/tick` every 10
   minutes); confirm it under Settings → Cron Jobs.

## 6. Create your admin account

1. Supabase → Authentication → Users → **Invite user** with your own email.
2. Open the invite email, follow the link and set a password. You land on the
   client portal with "not linked to an organization yet". That's expected.
3. Supabase → SQL Editor:

   ```sql
   select public.grant_platform_admin('you@example.com');
   ```

4. Sign out and back in, then open `https://app.example.com/admin`.

## 7. Smoke test (do all of these before telling anyone the URL)

- [ ] `https://app.example.com/api/health` shows `{"web":"ok","scanner":"ok"}`.
- [ ] The home page free check works on a site you own, and the result page loads.
- [ ] Response headers on the home page include `Content-Security-Policy`,
      `Strict-Transport-Security` and `X-Frame-Options: DENY`.
- [ ] In the admin area, create a test organization with a domain you own, invite
      a second email address you control, and accept the invite.
- [ ] As that client: confirm the attestation, then as admin run a full scan.
      Results appear and the dashboard shows a score.
- [ ] Verify a domain you own (DNS TXT record) from the client's Settings page.
      The admin page then shows monitoring as "on" (free, no payment step).
- [ ] Generate, publish and email a report; the PDF downloads.
- [ ] Wait for the cron to run (up to 10 minutes) and check Vercel → Logs for a
      `200` from `/api/cron/tick`.
- [ ] Submit the "Request a free audit" form; it appears in Admin → Requests and
      the notification email arrives.
- [ ] Delete the test organization.

## Updating

- **Web:** push to `main`; Vercel deploys automatically once CI passes (enable
  "Require status checks" on the branch to enforce this).
- **Database:** `supabase db push` from your laptop *before* deploying code that
  needs the new migration.
- **Scanner:** on the server, `git pull` then
  `cd deploy && docker compose --env-file ../.env.production up -d --build`.
  Running jobs are retried: a job left "running" by a restart goes back on the
  queue automatically.
- **Dependencies:** Dependabot opens weekly pull requests. CI blocks any runtime
  dependency with a known high-severity vulnerability.

## Rolling back

- **Web:** Vercel → Deployments → pick the last good one → "Promote to Production".
- **Scanner:** `git checkout <last good commit>` on the server and rebuild.
- **Database:** migrations only move forward. Write a new migration that undoes
  the change; restore from backup only as a last resort.

## Rotating secrets

| Secret | How |
|---|---|
| `SCANNER_API_TOKEN` | Set the new value on the server and restart, then in Vercel and redeploy. Expect about a minute of failed scans in between. |
| `APP_SECRET` | Change it in Vercel and redeploy. Rate-limit counters start fresh. |
| `CRON_SECRET` | Change it in Vercel and redeploy. |
| Supabase service-role key | Rotate the JWT secret in Supabase (this signs everyone out), then update Vercel. |
| Resend key | Roll it in Resend's dashboard, then update Vercel. |

## Monitoring

- Point an uptime monitor (UptimeRobot, Better Stack, etc.) at
  `https://app.example.com/api/health`. It reports the web app and the scanner
  without revealing versions.
- Check Admin → Audit log weekly. Every admin action and domain verification is
  recorded there and can't be edited or deleted.
- Vercel and Supabase both keep logs. An error page shows the visitor a
  reference code that matches the Vercel log entry.
