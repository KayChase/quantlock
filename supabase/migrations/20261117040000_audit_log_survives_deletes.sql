-- The audit log is append-only, so "on delete set null" foreign keys made it impossible
-- to delete an organization or user (the cascade tries to UPDATE audit rows). An audit
-- trail should outlive what it describes anyway: keep the IDs as plain values.
alter table public.audit_log drop constraint if exists audit_log_org_id_fkey;
alter table public.audit_log drop constraint if exists audit_log_actor_id_fkey;
