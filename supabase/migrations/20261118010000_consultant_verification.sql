-- Consultants can mark a domain verified out of band (e.g. confirmed on a call or by
-- contract). Recorded with who did it; every use is in the audit log.
alter table public.domains drop constraint if exists domains_verification_method_check;
alter table public.domains add constraint domains_verification_method_check
  check (verification_method in ('dns_txt', 'well_known', 'consultant'));
