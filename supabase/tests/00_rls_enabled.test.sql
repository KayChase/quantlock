-- Run with: supabase test db
-- Guards against anyone adding a table and forgetting RLS.
begin;
select plan(6);

select is(
  (select count(*)::int from pg_tables
    where schemaname = 'public' and not rowsecurity),
  0,
  'every public table has row level security enabled'
);

select is(
  (select count(*)::int from information_schema.role_table_grants
    where grantee = 'anon' and table_schema = 'public'),
  0,
  'anon has no privileges on any public table or view'
);

select is(
  (select count(*)::int from information_schema.role_table_grants
    where grantee = 'authenticated' and table_schema = 'public'
      and privilege_type in ('TRUNCATE', 'TRIGGER', 'REFERENCES')),
  0,
  'signed-in users cannot TRUNCATE (which bypasses RLS) or add triggers/references'
);

select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.prosecdef
      and not exists (select 1 from unnest(coalesce(p.proconfig, '{}')) c where c like 'search_path=%')),
  0,
  'every SECURITY DEFINER function pins its search_path'
);

-- Anonymous visitors can't touch tables at all.
set local role anon;
select throws_ok('select * from public.organizations', '42501', null, 'anon cannot read organizations');
select throws_ok(
  $$ insert into public.organizations (name) values ('x') $$,
  '42501', null, 'anon cannot insert organizations'
);

select * from finish();
rollback;
