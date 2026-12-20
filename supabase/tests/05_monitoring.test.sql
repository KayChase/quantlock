begin;
select * from no_plan();

insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a1', 'owner@a.test'), ('00000000-0000-0000-0000-0000000000b1', 'b@b.test');
insert into public.organizations (id, name) values ('aaaaaaaa-0000-0000-0000-000000000000', 'A'), ('bbbbbbbb-0000-0000-0000-000000000000', 'B');
insert into public.org_members (org_id, user_id, role) values
  ('aaaaaaaa-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', 'client_owner'),
  ('bbbbbbbb-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', 'client_owner');
insert into public.domains (org_id, hostname, approval, verified_at) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'a-school.org', 'approved', now()),
  ('aaaaaaaa-0000-0000-0000-000000000000', 'unverified-a.org', 'approved', null);
insert into public.alerts (id, org_id, kind, dedupe_key) values
  ('33333333-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000000', 'regressed', 'k1');

-- verification coverage
select ok(public.domain_is_verified('aaaaaaaa-0000-0000-0000-000000000000', 'a-school.org'), 'verified domain is covered');
select ok(public.domain_is_verified('aaaaaaaa-0000-0000-0000-000000000000', 'portal.a-school.org'), 'subdomains of a verified domain are covered');
select ok(not public.domain_is_verified('aaaaaaaa-0000-0000-0000-000000000000', 'evil-a-school.org'), 'lookalike names are not covered');
select ok(not public.domain_is_verified('aaaaaaaa-0000-0000-0000-000000000000', 'unverified-a.org'), 'unverified domain is not covered');
select ok(not public.domain_is_verified('bbbbbbbb-0000-0000-0000-000000000000', 'a-school.org'), 'verification does not leak across orgs');

-- dedupe
select throws_ok($$ insert into public.alerts (org_id, kind, dedupe_key) values ('aaaaaaaa-0000-0000-0000-000000000000', 'regressed', 'k1') $$,
                 '23505', null, 'the same alert is never raised twice');

-- scheduler: monitoring is free and turns on with a verified domain; one job, never two
select ok(public.monitoring_active('aaaaaaaa-0000-0000-0000-000000000000'), 'an org with a verified domain is monitored, no payment needed');
select ok(not public.monitoring_active('bbbbbbbb-0000-0000-0000-000000000000'), 'an org with no verified domain is not monitored');
select is(public.enqueue_due_rescans(), 1, 'only the org with a verified domain gets a rescan');
select is(public.enqueue_due_rescans(), 0, 'never queues a second rescan while one is pending');

-- payments are gone entirely
select hasnt_table('public', 'subscriptions', 'no subscriptions table');
select hasnt_table('public', 'purchases', 'no purchases table');
select hasnt_table('public', 'stripe_events', 'no stripe_events table');
select hasnt_column('public', 'organizations', 'plan', 'organizations have no paid plan');
select hasnt_column('public', 'organizations', 'stripe_customer_id', 'organizations have no Stripe customer');

-- client permissions
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);
select lives_ok($$ update public.alerts set read_at = now() where id = '33333333-0000-0000-0000-00000000000a' $$, 'member can mark an alert read');
select throws_ok($$ update public.alerts set payload = '{"x":1}' where id = '33333333-0000-0000-0000-00000000000a' $$,
                 '42501', null, 'member cannot alter alert content');
select lives_ok($$ insert into public.notification_prefs (user_id, org_id, digest) values (auth.uid(), 'aaaaaaaa-0000-0000-0000-000000000000', 'monthly') $$,
                'member can set their own preferences');
select throws_ok($$ insert into public.notification_prefs (user_id, org_id) values ('00000000-0000-0000-0000-0000000000b1', 'aaaaaaaa-0000-0000-0000-000000000000') $$,
                 '42501', null, 'member cannot set someone else''s preferences');
select throws_ok($$ insert into public.notification_prefs (user_id, org_id) values (auth.uid(), 'bbbbbbbb-0000-0000-0000-000000000000') $$,
                 '42501', null, 'member cannot set preferences for an org they are not in');
select throws_ok($$ select public.enqueue_due_rescans() $$, '42501', null, 'clients cannot trigger the scheduler');
reset role;

select * from finish();
rollback;
