-- Worker writes a short machine-readable summary of what each job did.
alter table public.scan_jobs add column summary jsonb;
