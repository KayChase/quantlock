-- Phase 3: multi-tenancy, RLS policies, job queue.
--
-- Model:
--   * Platform admin (the consultant): profiles.is_platform_admin. Full access through RLS.
--   * Client users: rows in org_members. They can READ their own org's data and do a few
--     narrow writes (attestation; questionnaire and roadmap status come in Phase 4).
--   * The worker uses a direct Postgres connection (bypasses RLS) and only claims jobs.
-- Admin pages run as the signed-in admin (RLS applies); the service role is only used
-- for system work (worker, invites, free check), never as a shortcut for admin pages.

-- ---------------------------------------------------------------- schema additions
alter table public.domains
  add column discovered_at timestamptz,
  add column resolves boolean,
  add column notes text;

alter table public.targets
  add column provider text;  -- e.g. 'Google Workspace' for MX targets

alter table public.scan_results
  add column posture text;   -- denormalized from result->>'posture' for fast filtering

-- Domain list the attestation covers must be non-empty.
alter table public.attestations
  add constraint attestations_domains_nonempty check (cardinality(domains_snapshot) > 0);

-- ---------------------------------------------------------------- helpers
create or replace function public.org_role_of(target_org uuid) returns public.org_role
language sql stable security definer set search_path = '' as $$
  select m.role from public.org_members m where m.org_id = target_org and m.user_id = auth.uid();
$$;
revoke execute on function public.org_role_of(uuid) from anon, public;
grant execute on function public.is_platform_admin() to authenticated;
grant execute on function public.is_org_member(uuid) to authenticated;
grant execute on function public.org_role_of(uuid) to authenticated;

-- Approved domains not covered by the org's most recent attestation. A full scan
-- is refused while this returns anything.
create or replace function public.unattested_domains(target_org uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(d.hostname::text order by d.hostname), '{}')
  from public.domains d
  where d.org_id = target_org and d.approval = 'approved'
    and not exists (
      select 1 from public.attestations a
      where a.org_id = target_org
        and a.attested_at = (select max(attested_at) from public.attestations where org_id = target_org)
        and d.hostname::text = any (a.domains_snapshot)
    );
$$;
revoke execute on function public.unattested_domains(uuid) from anon, public;
grant execute on function public.unattested_domains(uuid) to authenticated;

-- ---------------------------------------------------------------- policies
-- Pattern: read = member of the org OR platform admin; write = platform admin.
-- (select fn()) wrappers let Postgres evaluate the function once per query, not per row.

create policy "orgs: members and admin read" on public.organizations for select to authenticated
  using ((select public.is_platform_admin()) or public.is_org_member(id));
create policy "orgs: admin writes" on public.organizations for all to authenticated
  using ((select public.is_platform_admin())) with check ((select public.is_platform_admin()));

create policy "profiles: admin reads all" on public.profiles for select to authenticated
  using ((select public.is_platform_admin()));
-- Users may change their own name only; is_platform_admin is not updatable by users.
revoke update on public.profiles from authenticated;
grant update (full_name) on public.profiles to authenticated;
create policy "profiles: update own" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "members: see own membership" on public.org_members for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_platform_admin()));
create policy "members: admin writes" on public.org_members for all to authenticated
  using ((select public.is_platform_admin())) with check ((select public.is_platform_admin()));

do $$
declare t text;
begin
  -- Org-scoped tables: members read, admin does everything.
  foreach t in array array[
    'domains', 'targets', 'scan_jobs', 'scan_results', 'findings', 'questionnaire_answers',
    'scores', 'roadmap_items', 'vendors', 'alerts', 'subscriptions'
  ] loop
    execute format(
      'create policy "%1$s: members and admin read" on public.%1$I for select to authenticated
         using ((select public.is_platform_admin()) or public.is_org_member(org_id))', t);
    execute format(
      'create policy "%1$s: admin writes" on public.%1$I for all to authenticated
         using ((select public.is_platform_admin())) with check ((select public.is_platform_admin()))', t);
  end loop;
end $$;

-- Reports: clients only ever see published reports.
create policy "reports: members read published" on public.reports for select to authenticated
  using ((select public.is_platform_admin())
         or (public.is_org_member(org_id) and status = 'published'));
create policy "reports: admin writes" on public.reports for all to authenticated
  using ((select public.is_platform_admin())) with check ((select public.is_platform_admin()));

-- Raw evidence: admin only (IT staff get it via the report appendix later).
create policy "evidence: admin read" on public.scan_evidence for select to authenticated
  using ((select public.is_platform_admin()));

-- Attestations: org owners attest for their own org, as themselves; nobody edits history.
create policy "attestations: members and admin read" on public.attestations for select to authenticated
  using ((select public.is_platform_admin()) or public.is_org_member(org_id));
create policy "attestations: owner inserts own" on public.attestations for insert to authenticated
  with check (user_id = (select auth.uid()) and public.org_role_of(org_id) = 'client_owner');

-- Audit log: admin reads; any signed-in user may append entries attributed to themselves.
create policy "audit: admin read" on public.audit_log for select to authenticated
  using ((select public.is_platform_admin()));
create policy "audit: append as self" on public.audit_log for insert to authenticated
  with check (actor_id = (select auth.uid()));

-- ---------------------------------------------------------------- latest result per target
create view public.latest_target_results with (security_invoker = true) as
select distinct on (r.target_id)
  r.target_id, r.org_id, r.id as result_id, r.hostname, r.port, r.protocol, r.status,
  r.posture, r.checked_at, r.result
from public.scan_results r
where r.target_id is not null
order by r.target_id, r.checked_at desc;

-- ---------------------------------------------------------------- job queue
-- claim_scan_job: atomically take the next due job. SKIP LOCKED lets several workers
-- run without double-claiming. Everything queue-specific lives in these functions,
-- so swapping in Redis later only means reimplementing them in the worker.
create or replace function public.claim_scan_job(p_worker text, p_kinds public.job_kind[])
returns setof public.scan_jobs
language plpgsql security definer set search_path = '' as $$
begin
  return query
  update public.scan_jobs j
     set status = 'running', locked_by = p_worker, locked_at = now(),
         started_at = coalesce(j.started_at, now()), attempts = j.attempts + 1
   where j.id = (
     select id from public.scan_jobs
      where status = 'queued' and run_after <= now() and kind = any (p_kinds)
      order by priority desc, run_after
      limit 1
      for update skip locked)
  returning j.*;
end $$;

-- Jobs whose worker died mid-run go back to the queue (or fail after 3 attempts).
create or replace function public.requeue_stale_jobs(p_older_than interval default '15 minutes')
returns integer
language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  update public.scan_jobs
     set status = case when attempts >= 3 then 'failed'::public.job_status else 'queued' end,
         error = case when attempts >= 3 then 'worker stopped responding 3 times' else error end,
         locked_by = null, locked_at = null
   where status = 'running' and kind <> 'free_check' and locked_at < now() - p_older_than;
  get diagnostics n = row_count;
  return n;
end $$;

revoke execute on function public.claim_scan_job(text, public.job_kind[]) from public, anon, authenticated;
revoke execute on function public.requeue_stale_jobs(interval) from public, anon, authenticated;
grant execute on function public.claim_scan_job(text, public.job_kind[]) to service_role;
grant execute on function public.requeue_stale_jobs(interval) to service_role;

-- Workers get notified instead of polling hot.
create or replace function public.notify_scan_job() returns trigger
language plpgsql as $$
begin
  perform pg_notify('scan_jobs', new.kind::text);
  return new;
end $$;
create trigger scan_jobs_notify after insert on public.scan_jobs
  for each row when (new.status = 'queued') execute function public.notify_scan_job();

-- ---------------------------------------------------------------- bootstrap
-- Make the first platform admin from the CLI:
--   select public.grant_platform_admin('you@example.com');
create or replace function public.grant_platform_admin(p_email text) returns void
language plpgsql security definer set search_path = '' as $$
declare uid uuid;
begin
  select id into uid from auth.users where lower(email) = lower(p_email);
  if uid is null then raise exception 'no user with email %', p_email; end if;
  update public.profiles set is_platform_admin = true where id = uid;
end $$;
revoke execute on function public.grant_platform_admin(text) from public, anon, authenticated, service_role;
