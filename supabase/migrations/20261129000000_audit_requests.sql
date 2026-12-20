-- Public "request a free audit" form. Anyone can submit (through the server, with
-- the service role, after rate limiting); only platform admins can read or update.
create table public.audit_requests (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  org_name      text not null check (char_length(org_name) between 1 and 200),
  sector        text not null check (sector in ('school', 'local_government', 'healthcare',
                                                'legal', 'financial', 'other')),
  website       text check (char_length(website) <= 253),
  contact_name  text not null check (char_length(contact_name) between 1 and 120),
  contact_email citext not null check (char_length(contact_email) <= 254),
  role          text check (char_length(role) <= 120),
  message       text check (char_length(message) <= 2000),
  -- HMAC of the submitter's IP, for abuse investigation without storing the IP.
  ip_hash       text,
  status        text not null default 'new' check (status in ('new', 'contacted', 'closed')),
  handled_at    timestamptz,
  handled_by    uuid references auth.users (id) on delete set null
);

create index audit_requests_created_idx on public.audit_requests (created_at desc);

alter table public.audit_requests enable row level security;

create policy "audit requests: admin read" on public.audit_requests for select to authenticated
  using ((select public.is_platform_admin()));
create policy "audit requests: admin update" on public.audit_requests for update to authenticated
  using ((select public.is_platform_admin())) with check ((select public.is_platform_admin()));
-- No insert/delete policy: inserts come only from the server (service role).
