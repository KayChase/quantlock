-- Phase 2: public free checker.
-- Free-check data is only ever read and written by server code with the service
-- role. Tables stay deny-all for anon/authenticated users (RLS from migration 1).

-- Visitors unlock the full summary by giving an email; when and with what consent.
alter table public.free_checks
  add column unlocked_at timestamptz,
  add column consent_text_version text;

-- Cache lookup: "was this hostname checked in the last few minutes?"
create index free_checks_hostname_recent_idx on public.free_checks (hostname, created_at desc);
create index scan_jobs_kind_created_idx on public.scan_jobs (kind, created_at desc);

-- Fixed-window rate limiter. Atomic: concurrent requests can't both slip under the limit.
-- Returns true if this hit is allowed.
create or replace function public.rate_limit_hit(
  p_bucket text, p_window_seconds integer, p_max integer
) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_window timestamptz :=
    to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  v_hits integer;
begin
  if p_window_seconds <= 0 or p_max <= 0 or length(p_bucket) > 300 then
    raise exception 'invalid rate limit arguments';
  end if;
  insert into public.rate_limit_hits as r (bucket, window_start, hits)
  values (p_bucket, v_window, 1)
  on conflict (bucket, window_start) do update set hits = r.hits + 1
  returning r.hits into v_hits;
  return v_hits <= p_max;
end $$;

-- Remove expired free checks (and scans no longer referenced by any free check),
-- plus stale rate-limit windows. Call from a scheduled job (Phase 6).
create or replace function public.purge_expired_free_checks() returns integer
language plpgsql security definer set search_path = '' as $$
declare v_deleted integer;
begin
  delete from public.free_checks where expires_at < now();
  get diagnostics v_deleted = row_count;

  delete from public.scan_jobs j
  where j.kind = 'free_check'
    and j.created_at < now() - interval '30 days'
    and not exists (select 1 from public.free_checks f where f.job_id = j.id);

  delete from public.rate_limit_hits where window_start < now() - interval '2 days';
  return v_deleted;
end $$;

-- Only the server (service role) may call these.
revoke execute on function public.rate_limit_hit(text, integer, integer) from public, anon, authenticated;
revoke execute on function public.purge_expired_free_checks() from public, anon, authenticated;
grant execute on function public.rate_limit_hit(text, integer, integer) to service_role;
grant execute on function public.purge_expired_free_checks() to service_role;
