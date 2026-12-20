begin;
select * from no_plan();

insert into public.organizations (id, name) values ('aaaaaaaa-0000-0000-0000-000000000000', 'A');
insert into public.reports (id, org_id, status, exec_summary) values
  ('22222222-0000-0000-0000-000000000001', 'aaaaaaaa-0000-0000-0000-000000000000', 'draft', 'draft text');

select lives_ok($$ update public.reports set exec_summary = 'edited' where id = '22222222-0000-0000-0000-000000000001' $$,
                'drafts can be edited');
select lives_ok($$ update public.reports set status = 'published', published_at = now(), pdf_path = 'x.pdf'
                   where id = '22222222-0000-0000-0000-000000000001' $$, 'a draft can be published');
select throws_ok($$ update public.reports set exec_summary = 'rewrite history' where id = '22222222-0000-0000-0000-000000000001' $$,
                 '42501', null, 'published report text is frozen');
select throws_ok($$ update public.reports set status = 'draft' where id = '22222222-0000-0000-0000-000000000001' $$,
                 '42501', null, 'published reports cannot be un-published');
select lives_ok($$ update public.reports set sent_at = now(), sent_to = '{a@b.test}' where id = '22222222-0000-0000-0000-000000000001' $$,
                'delivery details can still be recorded');
select is((select public from storage.buckets where id = 'reports'), false, 'report PDFs live in a private bucket');
select is((select count(*)::int from pg_policies where schemaname = 'storage' and tablename = 'objects'
           and (qual ilike '%reports%' or with_check ilike '%reports%')), 0,
          'no storage policy grants users direct access to report PDFs');

select * from finish();
rollback;
