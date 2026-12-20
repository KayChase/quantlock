-- The public audit-request inbox: only the consultant (platform admin) can see it.
begin;
select * from no_plan();

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'client@a.test'),
  ('00000000-0000-0000-0000-00000000ad01', 'admin@q.test');
update public.profiles set is_platform_admin = true where id = '00000000-0000-0000-0000-00000000ad01';
insert into public.audit_requests (org_name, sector, contact_name, contact_email) values
  ('Springfield Schools', 'school', 'Pat', 'pat@springfield.test');

select throws_ok($$ insert into public.audit_requests (org_name, sector, contact_name, contact_email)
                   values ('x', 'spaceships', 'y', 'z@z.test') $$, '23514', null, 'sector must be a known value');

-- signed-in client
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select is_empty('select * from public.audit_requests', 'clients cannot read audit requests');
select throws_ok($$ insert into public.audit_requests (org_name, sector, contact_name, contact_email)
                   values ('x', 'school', 'y', 'z@z.test') $$, '42501', null, 'clients cannot insert directly');
select is_empty($$ update public.audit_requests set status = 'closed' returning id $$, 'clients cannot change requests');
reset role;

-- admin
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000ad01","role":"authenticated"}', true);
select isnt_empty('select * from public.audit_requests', 'the admin can read audit requests');
select isnt_empty($$ update public.audit_requests set status = 'contacted' returning id $$, 'the admin can update status');
select is_empty($$ delete from public.audit_requests returning id $$, 'nobody deletes requests through the API (no delete policy)');
reset role;

-- anonymous visitors
set local role anon;
select throws_ok('select * from public.audit_requests', '42501', null, 'anon cannot query audit requests');
reset role;

select * from finish();
rollback;
