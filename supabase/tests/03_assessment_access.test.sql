-- What clients may and may not change in Phase 4 tables.
begin;
select * from no_plan();

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'owner@a.test'),
  ('00000000-0000-0000-0000-0000000000b1', 'viewer@b.test');
insert into public.organizations (id, name) values
  ('aaaaaaaa-0000-0000-0000-000000000000', 'A'), ('bbbbbbbb-0000-0000-0000-000000000000', 'B');
insert into public.org_members (org_id, user_id, role) values
  ('aaaaaaaa-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000a1', 'client_owner'),
  ('bbbbbbbb-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000b1', 'client_viewer');
insert into public.roadmap_items (id, org_id, rule_key, title, why, owner, effort, priority) values
  ('11111111-0000-0000-0000-00000000000a', 'aaaaaaaa-0000-0000-0000-000000000000', 'r', 'Title A', 'w', 'you', 'moderate', 'fix_now'),
  ('11111111-0000-0000-0000-00000000000b', 'bbbbbbbb-0000-0000-0000-000000000000', 'r', 'Title B', 'w', 'you', 'moderate', 'fix_now');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}', true);

select lives_ok($$ insert into public.questionnaire_answers (org_id, question_key, answer, updated_by)
                   values ('aaaaaaaa-0000-0000-0000-000000000000', 'vpn', '"yes"', auth.uid()) $$,
                'member can answer their own questionnaire');
select lives_ok($$ update public.questionnaire_answers set answer = '"no"', updated_by = auth.uid()
                   where org_id = 'aaaaaaaa-0000-0000-0000-000000000000' $$, 'member can change an answer');
select throws_ok($$ insert into public.questionnaire_answers (org_id, question_key, answer, updated_by)
                    values ('bbbbbbbb-0000-0000-0000-000000000000', 'vpn', '"yes"', auth.uid()) $$,
                 '42501', null, 'member cannot answer for another org');
select throws_ok($$ insert into public.questionnaire_answers (org_id, question_key, answer, updated_by)
                    values ('aaaaaaaa-0000-0000-0000-000000000000', 'x', '"y"', '00000000-0000-0000-0000-0000000000b1') $$,
                 '42501', null, 'member cannot record an answer in someone else''s name');

select lives_ok($$ insert into public.vendors (org_id, name, category) values ('aaaaaaaa-0000-0000-0000-000000000000', 'PowerSchool', 'student_information') $$,
                'member can add a vendor');
select lives_ok($$ update public.vendors set email_marked_sent_at = now() where org_id = 'aaaaaaaa-0000-0000-0000-000000000000' $$,
                'member can mark a vendor email as sent');
select throws_ok($$ insert into public.vendors (org_id, name) values ('bbbbbbbb-0000-0000-0000-000000000000', 'x') $$,
                 '42501', null, 'member cannot add vendors to another org');

select lives_ok($$ update public.roadmap_items set status = 'in_progress' where id = '11111111-0000-0000-0000-00000000000a' $$,
                'member can update roadmap status');
select throws_ok($$ update public.roadmap_items set title = 'Hacked' where id = '11111111-0000-0000-0000-00000000000a' $$,
                 '42501', null, 'member cannot edit roadmap wording');
select throws_ok($$ update public.roadmap_items set priority = 'monitor' where id = '11111111-0000-0000-0000-00000000000a' $$,
                 '42501', null, 'member cannot change roadmap priority');
select lives_ok($$ update public.roadmap_items set status = 'done' where id = '11111111-0000-0000-0000-00000000000b' $$,
                'update on another org runs but...');
select throws_ok($$ insert into public.scores (org_id, score, breakdown, weights_version, inputs_hash) values ('aaaaaaaa-0000-0000-0000-000000000000', 100, '{}', 'v', 'h') $$,
                 '42501', null, 'member cannot write their own score');
reset role;

select is((select status::text from public.roadmap_items where id = '11111111-0000-0000-0000-00000000000b'), 'not_started',
          '...it changed nothing in the other org');
select is((select status_updated_by from public.roadmap_items where id = '11111111-0000-0000-0000-00000000000a'),
          '00000000-0000-0000-0000-0000000000a1'::uuid, 'status change is attributed to the member automatically');
select isnt((select status_updated_at from public.roadmap_items where id = '11111111-0000-0000-0000-00000000000a'), null,
            'status change is timestamped');

select * from finish();
rollback;
