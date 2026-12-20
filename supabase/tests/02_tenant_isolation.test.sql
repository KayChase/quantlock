-- Proves a client user can only see their own organization's data.
begin;
select * from no_plan();

-- ---------------------------------------------------------------- fixtures (as superuser)
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-00000000000a', 'admin@consultant.test'),
  ('00000000-0000-0000-0000-0000000000a1', 'owner@school-a.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'viewer@town-b.test');
update public.profiles set is_platform_admin = true where id = '00000000-0000-0000-0000-00000000000a';

insert into public.organizations (id, name) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'School A'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'Town B');
insert into public.org_members (org_id, user_id, role) values
  ('aaaaaaaa-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', 'client_owner'),
  ('bbbbbbbb-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', 'client_viewer');

-- One row per org in every org-scoped table that has data in Phase 3.
insert into public.domains (id, org_id, hostname, approval) values
  ('d0000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000000', 'school-a.test', 'approved'),
  ('d0000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000000', 'town-b.test', 'approved');
insert into public.targets (id, org_id, domain_id, hostname, port, protocol) values
  ('70000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-00000000000a', 'school-a.test', 443, 'https'),
  ('70000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000000', 'd0000000-0000-0000-0000-00000000000b', 'town-b.test', 443, 'https');
insert into public.scan_jobs (id, org_id, kind, status) values
  ('10000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000000', 'org_full', 'succeeded'),
  ('10000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000000', 'org_full', 'succeeded');
insert into public.scan_results (id, job_id, org_id, target_id, hostname, port, protocol, status, scanner_version, openssl_version) values
  ('20000000-0000-0000-0000-00000000000a', '10000000-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000000', '70000000-0000-0000-0000-00000000000a', 'school-a.test', 443, 'https', 'ok', 't', 't'),
  ('20000000-0000-0000-0000-00000000000b', '10000000-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000000', '70000000-0000-0000-0000-00000000000b', 'town-b.test', 443, 'https', 'ok', 't', 't');
insert into public.scan_evidence (result_id, check_name, raw_output) values
  ('20000000-0000-0000-0000-00000000000a', 'x', 'raw a'),
  ('20000000-0000-0000-0000-00000000000b', 'x', 'raw b');
insert into public.findings (org_id, result_id, check_key, priority, summary) values
  ('aaaaaaaa-0000-0000-0000-000000000000', '20000000-0000-0000-0000-00000000000a', 'k', 'monitor', 'a'),
  ('bbbbbbbb-0000-0000-0000-000000000000', '20000000-0000-0000-0000-00000000000b', 'k', 'monitor', 'b');
insert into public.questionnaire_answers (org_id, question_key, answer) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'q', '"a"'), ('bbbbbbbb-0000-0000-0000-000000000000', 'q', '"b"');
insert into public.scores (org_id, score, breakdown, weights_version) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 50, '{}', 'v'), ('bbbbbbbb-0000-0000-0000-000000000000', 60, '{}', 'v');
insert into public.roadmap_items (org_id, rule_key, title, why, owner, effort, priority) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'r', 't', 'w', 'you', 'moderate', 'monitor'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'r', 't', 'w', 'you', 'moderate', 'monitor');
insert into public.vendors (org_id, name) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'A vendor'), ('bbbbbbbb-0000-0000-0000-000000000000', 'B vendor');
insert into public.reports (org_id, status) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'published'), ('aaaaaaaa-0000-0000-0000-000000000000', 'draft'),
  ('bbbbbbbb-0000-0000-0000-000000000000', 'published');
insert into public.alerts (org_id, kind) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'unreachable'), ('bbbbbbbb-0000-0000-0000-000000000000', 'unreachable');
insert into public.attestations (org_id, user_id, statement_version, statement_text, domains_snapshot) values
  ('bbbbbbbb-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', 'v1', 'x', '{town-b.test}');
insert into public.audit_log (actor_id, org_id, action) values
  ('00000000-0000-0000-0000-00000000000a', 'bbbbbbbb-0000-0000-0000-000000000000', 'test');

-- ---------------------------------------------------------------- as client A (owner of School A)
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);

-- The core guarantee, checked generically: for EVERY public table with an org_id
-- column, client A sees no row belonging to any other org. New tables are covered
-- automatically.
create temp table leak_check (tbl text, foreign_rows int, own_rows int) on commit drop;
do $$
declare t text; f int; o int;
begin
  for t in
    select c.table_name from information_schema.columns c
    join information_schema.tables tb using (table_schema, table_name)
    where c.table_schema = 'public' and c.column_name = 'org_id' and tb.table_type in ('BASE TABLE', 'VIEW')
  loop
    execute format('select count(*) filter (where org_id is distinct from %L), count(*) filter (where org_id = %L) from public.%I',
                   'aaaaaaaa-0000-0000-0000-000000000000', 'aaaaaaaa-0000-0000-0000-000000000000', t) into f, o;
    insert into leak_check values (t, f, o);
  end loop;
end $$;

-- Exact list, so adding an org-scoped table forces a conscious update here.
select is((select array_agg(tbl order by tbl) from leak_check),
          array['alerts','attestations','audit_log','domains','findings','latest_target_results',
                'notification_prefs','org_members','questionnaire_answers','reports',
                'roadmap_items','scan_jobs','scan_results','scores',
                'targets','vendors'],
          'leak check covered every org-scoped table and view');
select is((select coalesce(sum(foreign_rows), 0)::int from leak_check), 0,
          'client A sees zero rows from any other organization, in every org-scoped table');
select is((select string_agg(tbl, ',' order by tbl) from leak_check where foreign_rows > 0), null,
          'no table leaks (lists any offender)');

select results_eq('select name from public.organizations', $$ values ('School A') $$,
                  'client A sees only their own organization');
select is((select count(*)::int from public.domains), 1, 'client A sees only their own domain');
select is((select count(*)::int from public.latest_target_results), 1, 'latest results view respects RLS');
select is((select count(*)::int from public.reports), 1, 'client A sees only the published report, not the draft');
select is_empty('select * from public.scan_evidence', 'clients cannot read raw evidence');
select is_empty('select * from public.audit_log', 'clients cannot read the audit log');
select is((select count(*)::int from public.org_members), 1, 'client A sees only their own membership');
select is((select count(*)::int from public.profiles), 1, 'client A sees only their own profile');

-- Writes clients must not be able to do.
select throws_ok($$ insert into public.domains (org_id, hostname) values ('aaaaaaaa-0000-0000-0000-000000000000', 'evil.test') $$,
                 '42501', null, 'client cannot add domains, even to their own org');
select lives_ok($$ update public.domains set approval = 'approved' where org_id = 'bbbbbbbb-0000-0000-0000-000000000000' $$,
                'update on another org runs but...');
select throws_ok($$ insert into public.scan_jobs (org_id, kind) values ('aaaaaaaa-0000-0000-0000-000000000000', 'org_full') $$,
                 '42501', null, 'client cannot queue scans');
select throws_ok($$ update public.profiles set is_platform_admin = true where id = auth.uid() $$,
                 '42501', null, 'client cannot make themselves a platform admin');
select lives_ok($$ update public.profiles set full_name = 'Pat' where id = auth.uid() $$,
                'client can update their own name');
select throws_ok($$ insert into public.org_members (org_id, user_id) values ('bbbbbbbb-0000-0000-0000-000000000000', auth.uid()) $$,
                 '42501', null, 'client cannot join another organization');
select throws_ok($$ select * from public.claim_scan_job('w', '{org_full}') $$,
                 '42501', null, 'clients cannot claim queue jobs');

-- Attestation rules.
select lives_ok($$ insert into public.attestations (org_id, user_id, statement_version, statement_text, domains_snapshot)
                   values ('aaaaaaaa-0000-0000-0000-000000000000', auth.uid(), 'v1', 'I am authorized', '{school-a.test}') $$,
                'owner can attest for their own org');
select throws_ok($$ insert into public.attestations (org_id, user_id, statement_version, statement_text, domains_snapshot)
                    values ('bbbbbbbb-0000-0000-0000-000000000000', auth.uid(), 'v1', 'x', '{town-b.test}') $$,
                 '42501', null, 'client cannot attest for another org');
select throws_ok($$ insert into public.attestations (org_id, user_id, statement_version, statement_text, domains_snapshot)
                    values ('aaaaaaaa-0000-0000-0000-000000000000', '00000000-0000-0000-0000-00000000000a', 'v1', 'x', '{school-a.test}') $$,
                 '42501', null, 'client cannot attest in someone else''s name');
select is(public.unattested_domains('aaaaaaaa-0000-0000-0000-000000000000'), '{}'::text[],
          'all approved domains are now attested');

-- Audit log: append only as yourself.
select lives_ok($$ insert into public.audit_log (actor_id, action) values (auth.uid(), 'viewed') $$, 'client can log own actions');
select throws_ok($$ insert into public.audit_log (actor_id, action) values ('00000000-0000-0000-0000-00000000000a', 'spoof') $$,
                 '42501', null, 'client cannot log actions as someone else');
reset role;

select is((select approval::text from public.domains where id = 'd0000000-0000-0000-0000-00000000000b'), 'approved',
          '...it changed nothing: Town B data was invisible to client A');
select is((select is_platform_admin from public.profiles where id = '00000000-0000-0000-0000-0000000000a1'), false,
          'client A is still not an admin');

-- ---------------------------------------------------------------- as client B (viewer of Town B)
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000b1","role":"authenticated"}', true);
select results_eq('select name from public.organizations', $$ values ('Town B') $$, 'client B sees only Town B');
select throws_ok($$ insert into public.attestations (org_id, user_id, statement_version, statement_text, domains_snapshot)
                    values ('bbbbbbbb-0000-0000-0000-000000000000', auth.uid(), 'v1', 'x', '{town-b.test}') $$,
                 '42501', null, 'viewers cannot attest; only owners can');
reset role;

-- ---------------------------------------------------------------- as the platform admin
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);
select is((select count(*)::int from public.organizations
           where id in ('aaaaaaaa-0000-0000-0000-000000000000', 'bbbbbbbb-0000-0000-0000-000000000000')),
          2, 'admin sees every organization');
select is((select count(*)::int from public.scan_evidence
           where result_id in ('20000000-0000-0000-0000-00000000000a', '20000000-0000-0000-0000-00000000000b')),
          2, 'admin can read raw evidence for every org');
select is((select count(*)::int from public.reports
           where org_id in ('aaaaaaaa-0000-0000-0000-000000000000', 'bbbbbbbb-0000-0000-0000-000000000000')),
          3, 'admin sees draft reports');
select lives_ok($$ insert into public.domains (org_id, hostname) values ('bbbbbbbb-0000-0000-0000-000000000000', 'new.town-b.test') $$,
                'admin can add domains');
select isnt_empty('select * from public.audit_log', 'admin can read the audit log');
reset role;

-- ---------------------------------------------------------------- anonymous visitors
set local role anon;
-- Since the privilege hardening migration, anon can't even query (42501), not just see zero rows.
select throws_ok('select * from public.organizations', '42501', null, 'anon cannot query organizations');
select throws_ok('select * from public.domains', '42501', null, 'anon cannot query domains');
select throws_ok('select * from public.latest_target_results', '42501', null, 'anon cannot query results');
reset role;

select * from finish();
rollback;
