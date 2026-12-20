-- Defense in depth on top of RLS (Phase 7 security review).
--
-- 1. The anon role never reads or writes tables: the free checker runs on the
--    server with the service role, and every other page needs a signed-in user.
--    Supabase grants anon full table privileges by default and relies on RLS
--    alone; we remove the grants so a future policy mistake can't expose data
--    to the whole internet.
-- 2. TRUNCATE is NOT subject to RLS, and TRIGGER/REFERENCES are never needed by
--    clients. PostgREST doesn't expose them today; revoke them anyway.
-- Default privileges cover tables created by later migrations too.

revoke all on all tables in schema public from anon;
revoke all on all sequences in schema public from anon;
revoke truncate, references, trigger on all tables in schema public from authenticated;

alter default privileges for role postgres in schema public revoke all on tables from anon;
alter default privileges for role postgres in schema public revoke all on sequences from anon;
alter default privileges for role postgres in schema public revoke truncate, references, trigger on tables from authenticated;
