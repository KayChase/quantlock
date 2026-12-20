-- Initial schema for the PQC readiness platform.
--
-- Security model:
--   * Every table that holds client data carries org_id and has RLS ENABLED.
--   * With RLS on and no policy, access is denied. Phase 0 ships deny-by-default;
--     each later phase adds the narrow policies it needs, with pgTAP tests.
--   * The scanner worker and Stripe webhooks use the service role, which bypasses RLS.

create extension if not exists citext;

-- ---------------------------------------------------------------- enums
create type public.org_role          as enum ('client_owner', 'client_viewer');
create type public.domain_source     as enum ('manual', 'ct_discovered');
create type public.approval_status   as enum ('pending', 'approved', 'rejected');
create type public.target_protocol   as enum ('https', 'smtp', 'ssh');
create type public.job_kind          as enum ('free_check', 'org_full', 'org_rescan', 'discovery');
create type public.job_status        as enum ('queued', 'running', 'succeeded', 'failed', 'cancelled');
create type public.result_status     as enum ('ok', 'unreachable', 'blocked', 'error');
create type public.finding_priority  as enum ('fix_now', 'plan_this_year', 'monitor', 'ask_vendor');
create type public.roadmap_owner     as enum ('you', 'it_company', 'hosting_provider', 'software_vendor');
create type public.roadmap_effort    as enum ('easy_toggle', 'moderate', 'project');
create type public.roadmap_status    as enum ('not_started', 'in_progress', 'done');
create type public.report_status     as enum ('draft', 'published');
create type public.alert_kind        as enum ('became_pq_ready', 'regressed', 'cert_expiring',
                                              'new_subdomain', 'unreachable');

-- ---------------------------------------------------------------- helpers
create or replace function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ---------------------------------------------------------------- tenancy
create table public.organizations (
  id                 uuid primary key default gen_random_uuid(),
  name               text not null check (length(name) between 1 and 200),
  sector             text check (sector in ('school', 'local_government', 'healthcare',
                                            'legal', 'financial', 'other')),
  plan               text not null default 'none' check (plan in ('none', 'audit', 'monitoring')),
  stripe_customer_id text unique,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create table public.profiles (
  id                uuid primary key references auth.users (id) on delete cascade,
  full_name         text,
  -- The consultant. Granted only via SQL/service role, never from the app UI.
  is_platform_admin boolean not null default false,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create table public.org_members (
  org_id     uuid not null references public.organizations (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  role       public.org_role not null default 'client_viewer',
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index on public.org_members (user_id);

-- security definer so policies can call these without recursive RLS checks.
create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select p.is_platform_admin from public.profiles p where p.id = auth.uid()), false);
$$;

create or replace function public.is_org_member(target_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.org_members m
    where m.org_id = target_org and m.user_id = auth.uid());
$$;

-- ---------------------------------------------------------------- assets
create table public.domains (
  id                   uuid primary key default gen_random_uuid(),
  org_id               uuid not null references public.organizations (id) on delete cascade,
  hostname             citext not null check (hostname ~ '^[a-z0-9.-]{1,253}$'),
  parent_domain_id     uuid references public.domains (id) on delete cascade,
  source               public.domain_source not null default 'manual',
  approval             public.approval_status not null default 'pending',
  approved_by          uuid references auth.users (id),
  approved_at          timestamptz,
  verification_token   text,
  verified_at          timestamptz,
  verification_method  text check (verification_method in ('dns_txt', 'well_known')),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (org_id, hostname)
);

create table public.targets (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations (id) on delete cascade,
  domain_id  uuid references public.domains (id) on delete cascade,
  hostname   citext not null check (hostname ~ '^[a-z0-9.-]{1,253}$'),
  port       integer not null check (port between 1 and 65535),
  protocol   public.target_protocol not null,
  -- e.g. 'mx' for mail servers discovered from MX records
  role       text,
  enabled    boolean not null default true,
  created_at timestamptz not null default now(),
  unique (org_id, hostname, port, protocol)
);

create table public.attestations (
  id                uuid primary key default gen_random_uuid(),
  org_id            uuid not null references public.organizations (id) on delete cascade,
  user_id           uuid not null references auth.users (id),
  statement_version text not null,
  statement_text    text not null,
  domains_snapshot  text[] not null,
  ip                inet,
  user_agent        text,
  attested_at       timestamptz not null default now()
);

-- ---------------------------------------------------------------- scanning
-- Postgres-backed queue. Workers claim jobs with FOR UPDATE SKIP LOCKED.
-- Doubles as the scan log: who requested what, against which target, when.
create table public.scan_jobs (
  id             uuid primary key default gen_random_uuid(),
  org_id         uuid references public.organizations (id) on delete cascade,
  kind           public.job_kind not null,
  status         public.job_status not null default 'queued',
  params         jsonb not null default '{}'::jsonb,
  requested_by   uuid references auth.users (id),
  requester_ip   inet,
  priority       smallint not null default 0,
  run_after      timestamptz not null default now(),
  attempts       smallint not null default 0,
  locked_by      text,
  locked_at      timestamptz,
  started_at     timestamptz,
  finished_at    timestamptz,
  error          text,
  created_at     timestamptz not null default now(),
  check (kind = 'free_check' or org_id is not null)
);
create index scan_jobs_claim_idx on public.scan_jobs (priority desc, run_after)
  where status = 'queued';

create table public.scan_results (
  id              uuid primary key default gen_random_uuid(),
  job_id          uuid not null references public.scan_jobs (id) on delete cascade,
  org_id          uuid references public.organizations (id) on delete cascade,
  target_id       uuid references public.targets (id) on delete set null,
  hostname        citext not null,
  port            integer not null,
  protocol        public.target_protocol not null,
  resolved_ip     inet,
  status          public.result_status not null,
  -- Shape defined by the scanner's Pydantic models (shared/schema).
  result          jsonb not null default '{}'::jsonb,
  checked_at      timestamptz not null default now(),
  scanner_version text not null,
  openssl_version text not null
);
create index on public.scan_results (org_id, checked_at desc);
create index on public.scan_results (target_id, checked_at desc);

-- Raw handshake output, kept apart because it's large and admin-only.
create table public.scan_evidence (
  id         uuid primary key default gen_random_uuid(),
  result_id  uuid not null references public.scan_results (id) on delete cascade,
  check_name text not null,
  command    text,
  raw_output text not null,
  created_at timestamptz not null default now()
);
create index on public.scan_evidence (result_id);

create table public.findings (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations (id) on delete cascade,
  result_id  uuid not null references public.scan_results (id) on delete cascade,
  check_key  text not null,
  priority   public.finding_priority not null,
  summary    text not null,
  created_at timestamptz not null default now()
);
create index on public.findings (org_id);

-- ---------------------------------------------------------------- public checker
create table public.free_checks (
  id                uuid primary key default gen_random_uuid(),
  hostname          citext not null,
  job_id            uuid references public.scan_jobs (id) on delete set null,
  -- Hashed so we can rate-limit without storing visitor IPs in the clear.
  ip_hash           text not null,
  grade             text check (grade in ('A', 'B', 'C', 'D', 'F')),
  email             citext,
  marketing_consent boolean not null default false,
  created_at        timestamptz not null default now(),
  expires_at        timestamptz not null default now() + interval '30 days'
);
create index on public.free_checks (expires_at);

create table public.rate_limit_hits (
  bucket       text not null,          -- e.g. 'free:ip:<hash>' or 'free:target:<host>'
  window_start timestamptz not null,
  hits         integer not null default 1,
  primary key (bucket, window_start)
);

-- ---------------------------------------------------------------- assessment
create table public.questionnaire_answers (
  org_id       uuid not null references public.organizations (id) on delete cascade,
  question_key text not null,
  answer       jsonb,
  is_unknown   boolean not null default false,  -- "I don't know" is a finding, not a skip
  updated_by   uuid references auth.users (id),
  updated_at   timestamptz not null default now(),
  primary key (org_id, question_key)
);

create table public.scores (
  id              uuid primary key default gen_random_uuid(),
  org_id          uuid not null references public.organizations (id) on delete cascade,
  score           numeric(5, 2) not null check (score between 0 and 100),
  breakdown       jsonb not null,
  weights_version text not null,
  computed_at     timestamptz not null default now()
);
create index on public.scores (org_id, computed_at desc);

create table public.roadmap_items (
  id               uuid primary key default gen_random_uuid(),
  org_id           uuid not null references public.organizations (id) on delete cascade,
  rule_key         text not null,
  title            text not null,
  why              text not null,
  owner            public.roadmap_owner not null,
  effort           public.roadmap_effort not null,
  technical_detail text,
  priority         public.finding_priority not null,
  sort_order       integer not null default 0,
  status           public.roadmap_status not null default 'not_started',
  status_updated_by uuid references auth.users (id),
  status_updated_at timestamptz,
  created_at       timestamptz not null default now(),
  unique (org_id, rule_key)
);

create table public.vendors (
  id                   uuid primary key default gen_random_uuid(),
  org_id               uuid not null references public.organizations (id) on delete cascade,
  name                 text not null,
  category             text,
  email_marked_sent_at timestamptz,
  created_at           timestamptz not null default now()
);

create table public.reports (
  id            uuid primary key default gen_random_uuid(),
  org_id        uuid not null references public.organizations (id) on delete cascade,
  status        public.report_status not null default 'draft',
  exec_summary  text,
  notes         text,
  -- Frozen copy of the data the report was built from, so old PDFs stay reproducible.
  snapshot      jsonb not null default '{}'::jsonb,
  pdf_path      text,
  created_by    uuid references auth.users (id),
  published_at  timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------- monitoring & billing
create table public.alerts (
  id         uuid primary key default gen_random_uuid(),
  org_id     uuid not null references public.organizations (id) on delete cascade,
  kind       public.alert_kind not null,
  target_id  uuid references public.targets (id) on delete set null,
  payload    jsonb not null default '{}'::jsonb,
  read_at    timestamptz,
  emailed_at timestamptz,
  created_at timestamptz not null default now()
);
create index on public.alerts (org_id, created_at desc);

create table public.subscriptions (
  id                     uuid primary key default gen_random_uuid(),
  org_id                 uuid not null references public.organizations (id) on delete cascade,
  stripe_subscription_id text unique,
  stripe_price_id        text,
  plan                   text not null,
  status                 text not null,
  current_period_end     timestamptz,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);

-- ---------------------------------------------------------------- audit
create table public.audit_log (
  id         bigint generated always as identity primary key,
  actor_id   uuid references auth.users (id),
  org_id     uuid references public.organizations (id) on delete set null,
  action     text not null,
  entity     text,
  entity_id  text,
  metadata   jsonb not null default '{}'::jsonb,
  ip         inet,
  created_at timestamptz not null default now()
);
create index on public.audit_log (org_id, created_at desc);

-- Append-only, even for the service role.
create or replace function public.audit_log_immutable() returns trigger
language plpgsql as $$
begin
  raise exception 'audit_log is append-only';
end $$;
create trigger audit_log_no_update before update or delete on public.audit_log
  for each row execute function public.audit_log_immutable();

-- ---------------------------------------------------------------- updated_at triggers
create trigger set_updated_at before update on public.organizations
  for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.domains
  for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.reports
  for each row execute function public.set_updated_at();
create trigger set_updated_at before update on public.subscriptions
  for each row execute function public.set_updated_at();

-- Create a profile row for every new auth user.
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, new.raw_user_meta_data ->> 'full_name');
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------- RLS: deny by default
do $$
declare t text;
begin
  foreach t in array array[
    'organizations', 'profiles', 'org_members', 'domains', 'targets', 'attestations',
    'scan_jobs', 'scan_results', 'scan_evidence', 'findings', 'free_checks',
    'rate_limit_hits', 'questionnaire_answers', 'scores', 'roadmap_items', 'vendors',
    'reports', 'alerts', 'subscriptions', 'audit_log'
  ] loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- The one policy Phase 0 needs: a signed-in user can read their own profile.
create policy "profiles: read own" on public.profiles
  for select to authenticated using (id = (select auth.uid()));

-- Helper functions must not be callable by anonymous visitors.
revoke execute on function public.is_platform_admin() from anon, public;
revoke execute on function public.is_org_member(uuid) from anon, public;
