begin;
select plan(7);

-- Limit of 2 per window: third hit refused.
select ok(public.rate_limit_hit('test:bucket', 3600, 2), 'first hit allowed');
select ok(public.rate_limit_hit('test:bucket', 3600, 2), 'second hit allowed');
select ok(not public.rate_limit_hit('test:bucket', 3600, 2), 'third hit refused');
select ok(public.rate_limit_hit('test:other', 3600, 2), 'buckets are independent');

-- Visitors can't call the limiter (or reset it) directly.
set local role anon;
select throws_ok($$ select public.rate_limit_hit('x', 60, 1) $$, '42501', null,
                 'anon cannot call rate_limit_hit');
select throws_ok($$ select public.purge_expired_free_checks() $$, '42501', null,
                 'anon cannot call purge');
reset role;

-- Purge removes expired checks only.
insert into public.free_checks (hostname, ip_hash, expires_at)
values ('old.example.com', 'h', now() - interval '1 day'),
       ('new.example.com', 'h', now() + interval '1 day');
select public.purge_expired_free_checks();
select results_eq(
  $$ select hostname::text from public.free_checks where hostname like '%.example.com' $$,
  $$ values ('new.example.com') $$,
  'purge removes only expired free checks'
);

select * from finish();
rollback;
