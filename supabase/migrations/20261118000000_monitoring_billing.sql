-- Phase 6: monitoring (scheduled rescans, alerts, digests), ownership verification, billing.

-- ---------------------------------------------------------------- alerts
alter table public.alerts
  add column dedupe_key text,                 -- same alert never raised twice (e.g. one per cert)
  add column severity text not null default 'info' check (severity in ('good', 'info', 'warning', 'critical'));
create unique index alerts_dedupe_uniq on public.alerts (org_id, kind, dedupe_key) where dedupe_key is not null;

-- Members may mark their own org's alerts read, and change nothing else.
create policy "alerts: members mark read" on public.alerts for update to authenticated
  using (public.is_org_member(org_id)) with check (public.is_org_member(org_id));
create or replace function public.alerts_client_update_guard() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if public.is_platform_admin() or auth.uid() is null then return new; end if;
  if (new.org_id, new.kind, new.target_id, new.payload, new.emailed_at, new.created_at, new.dedupe_key, new.severity)
     is distinct from
     (old.org_id, old.kind, old.target_id, old.payload, old.emailed_at, old.created_at, old.dedupe_key, old.severity) then
    raise exception 'clients may only mark alerts as read' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger alerts_client_update_guard before update on public.alerts
  for each row execute function public.alerts_client_update_guard();

-- ---------------------------------------------------------------- notification preferences
create table public.notification_prefs (
  user_id uuid not null references auth.users (id) on delete cascade,
  org_id uuid not null references public.organizations (id) on delete cascade,
  alerts_immediate boolean not null default true,
  digest text not null default 'weekly' check (digest in ('weekly', 'monthly', 'off')),
  last_digest_at timestamptz,
  updated_at timestamptz not null default now(),
  primary key (user_id, org_id)
);
alter table public.notification_prefs enable row level security;
create policy "prefs: own rows" on public.notification_prefs for all to authenticated
  using (user_id = (select auth.uid()) and public.is_org_member(org_id))
  with check (user_id = (select auth.uid()) and public.is_org_member(org_id));
create policy "prefs: admin read" on public.notification_prefs for select to authenticated
  using ((select public.is_platform_admin()));

-- ---------------------------------------------------------------- monitoring schedule
alter table public.organizations
  add column monitoring_interval_days integer not null default 7 check (monitoring_interval_days between 1 and 90),
  add column last_monitoring_scan_at timestamptz;

alter table public.domains
  add column verified_by uuid references auth.users (id),   -- set when a consultant verifies out of band
  add column verification_checked_at timestamptz,
  add column verification_error text;

-- A domain is covered by monitoring if it, or a parent domain in the same org, is verified.
create or replace function public.domain_is_verified(p_org uuid, p_hostname text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.domains d
    where d.org_id = p_org and d.verified_at is not null and d.approval = 'approved'
      and (p_hostname = d.hostname::text or p_hostname like '%.' || d.hostname::text));
$$;
revoke execute on function public.domain_is_verified(uuid, text) from public, anon;
grant execute on function public.domain_is_verified(uuid, text) to authenticated, service_role;

-- Monitoring is on when the org has an active/trialing subscription.
create or replace function public.monitoring_active(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.subscriptions s
                 where s.org_id = p_org and s.plan = 'monitoring' and s.status in ('active', 'trialing'));
$$;
revoke execute on function public.monitoring_active(uuid) from public, anon;
grant execute on function public.monitoring_active(uuid) to authenticated, service_role;

-- Queue rescans for monitored orgs that are due. Idempotent: never queues a second one
-- while one is queued or running. Called by the worker's scheduler.
create or replace function public.enqueue_due_rescans() returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  insert into public.scan_jobs (org_id, kind, params)
  select o.id, 'org_rescan', jsonb_build_object('scheduled', true, 'verified_only', true)
  from public.organizations o
  where public.monitoring_active(o.id)
    and (o.last_monitoring_scan_at is null
         or o.last_monitoring_scan_at < now() - make_interval(days => o.monitoring_interval_days))
    and exists (select 1 from public.domains d where d.org_id = o.id and d.verified_at is not null)
    and not exists (select 1 from public.scan_jobs j where j.org_id = o.id
                    and j.kind in ('org_rescan', 'org_full') and j.status in ('queued', 'running'));
  get diagnostics n = row_count;
  update public.organizations o set last_monitoring_scan_at = now()
  where exists (select 1 from public.scan_jobs j where j.org_id = o.id and j.kind = 'org_rescan'
                and j.status = 'queued' and j.created_at > now() - interval '1 minute');
  return n;
end $$;
revoke execute on function public.enqueue_due_rescans() from public, anon, authenticated;
grant execute on function public.enqueue_due_rescans() to service_role;

-- ---------------------------------------------------------------- billing
alter table public.subscriptions add constraint subscriptions_org_uniq unique (org_id);
alter table public.subscriptions add column stripe_customer_id text, add column cancel_at_period_end boolean not null default false;

-- Webhook idempotency: every Stripe event is processed at most once.
create table public.stripe_events (
  id text primary key,          -- Stripe event id (evt_...)
  type text not null,
  org_id uuid,
  received_at timestamptz not null default now(),
  processed_at timestamptz
);
alter table public.stripe_events enable row level security;  -- service role only

create table public.purchases (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  kind text not null check (kind in ('audit')),
  stripe_checkout_session_id text unique not null,
  amount_total integer,
  currency text,
  paid_at timestamptz not null default now()
);
alter table public.purchases enable row level security;
create policy "purchases: members and admin read" on public.purchases for select to authenticated
  using ((select public.is_platform_admin()) or public.is_org_member(org_id));
