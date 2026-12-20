-- Phase 5: report drafts, published PDFs, delivery.

alter table public.reports
  add column title text not null default 'Post-Quantum Readiness Report',
  add column generated_at timestamptz,       -- when the snapshot was taken
  add column pdf_sha256 text,                -- integrity check for the stored PDF
  add column sent_at timestamptz,
  add column sent_to text[];

create index on public.reports (org_id, created_at desc);

-- Published reports are a record of what the client received: their content is frozen.
-- Only delivery fields may change afterwards. To revise, create a new draft.
create or replace function public.reports_freeze_published() returns trigger
language plpgsql as $$
begin
  if old.status = 'published' and (
       new.status is distinct from old.status or new.title is distinct from old.title
    or new.exec_summary is distinct from old.exec_summary or new.notes is distinct from old.notes
    or new.snapshot is distinct from old.snapshot or new.pdf_path is distinct from old.pdf_path
    or new.pdf_sha256 is distinct from old.pdf_sha256 or new.published_at is distinct from old.published_at) then
    raise exception 'published reports cannot be edited; create a new draft' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger reports_freeze_published before update on public.reports
  for each row execute function public.reports_freeze_published();

-- Private bucket for PDFs. No storage policies: only server code (service role) reads or
-- writes, after checking the caller may see the report.
insert into storage.buckets (id, name, public) values ('reports', 'reports', false)
  on conflict (id) do nothing;
