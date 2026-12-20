-- Everything is free: remove payments entirely, and the free check's email form.
--
-- Monitoring (scheduled rescans, alerts, digests, weekly subdomain discovery) used
-- to need a paid subscription. It now turns on for any organization that has
-- verified at least one domain. Rescans still only touch verified domains
-- (enqueue_due_rescans and the worker both check), so the rule "we only keep
-- scanning sites the owner has proven they control" is unchanged.

create or replace function public.monitoring_active(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.domains d where d.org_id = p_org and d.verified_at is not null);
$$;

drop table if exists public.purchases;
drop table if exists public.stripe_events;
drop table if exists public.subscriptions;

alter table public.organizations drop column if exists plan;
alter table public.organizations drop column if exists stripe_customer_id;

-- The free check no longer asks for an email: every visitor sees the full
-- results. Remove the collected emails and consent records rather than keeping
-- personal data we no longer use.
alter table public.free_checks drop column if exists email;
alter table public.free_checks drop column if exists marketing_consent;
alter table public.free_checks drop column if exists unlocked_at;
alter table public.free_checks drop column if exists consent_text_version;
