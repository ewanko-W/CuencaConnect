-- Batch 7c: my_participation() returns only the caller's own counts.
begin;
create extension if not exists pgtap with schema extensions;

select plan(4);

insert into auth.users (id, email, raw_user_meta_data) values
  ('cc000000-0000-4000-8000-000000000001', 'part.a@example.test',
   '{"display_name":"Part A","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('cc000000-0000-4000-8000-000000000002', 'part.b@example.test',
   '{"display_name":"Part B","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('cc000000-0000-4000-8000-000000000003', 'part.new@example.test',
   '{"display_name":"Part New","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}');

-- Activity is written directly, without triggers, to set up the counts.
set local session_replication_role = replica;
insert into public.reports (id, client_uuid, reporter_id, description, lat, lng) values
  ('cc100000-0000-4000-8000-000000000001', 'cc110000-0000-4000-8000-000000000001', 'cc000000-0000-4000-8000-000000000001', 'First report by A.', 13.91, 121.05),
  ('cc100000-0000-4000-8000-000000000002', 'cc110000-0000-4000-8000-000000000002', 'cc000000-0000-4000-8000-000000000001', 'Second report by A.', 13.91, 121.05),
  ('cc100000-0000-4000-8000-000000000003', 'cc110000-0000-4000-8000-000000000003', 'cc000000-0000-4000-8000-000000000002', 'Report by B.', 13.91, 121.05);
insert into public.report_votes (report_id, voter_id, vote) values
  ('cc100000-0000-4000-8000-000000000003', 'cc000000-0000-4000-8000-000000000001', 'confirm'),
  ('cc100000-0000-4000-8000-000000000001', 'cc000000-0000-4000-8000-000000000002', 'confirm'),
  ('cc100000-0000-4000-8000-000000000002', 'cc000000-0000-4000-8000-000000000002', 'dispute');
insert into public.polls (id, question, opens_at, closes_at, is_published)
  values ('cc200000-0000-4000-8000-000000000001', 'TC A poll for counting', now() - interval '1 day', now() + interval '1 day', true);
insert into public.poll_options (id, poll_id, position, label) values
  ('cc300000-0000-4000-8000-000000000001', 'cc200000-0000-4000-8000-000000000001', 1, 'Yes'),
  ('cc300000-0000-4000-8000-000000000002', 'cc200000-0000-4000-8000-000000000001', 2, 'No');
insert into public.poll_votes (poll_id, option_id, voter_id) values
  ('cc200000-0000-4000-8000-000000000001', 'cc300000-0000-4000-8000-000000000001', 'cc000000-0000-4000-8000-000000000001');
insert into public.suggestions (user_id, category, message) values
  ('cc000000-0000-4000-8000-000000000002', 'other', 'A suggestion by B only.'),
  ('cc000000-0000-4000-8000-000000000002', 'other', 'Another suggestion by B.');
set local session_replication_role = origin;

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', 'cc000000-0000-4000-8000-' || p_user, 'role', 'authenticated')::text, true)
$$;

set local role authenticated;
select pg_temp.login('000000000001');
select results_eq($$select * from public.my_participation()$$, $$values (2, 1, 1, 0)$$,
  'A sees 2 reports, 1 confirmation, 1 poll answered, and no suggestions');
select pg_temp.login('000000000002');
select results_eq($$select * from public.my_participation()$$, $$values (1, 1, 0, 2)$$,
  'B sees only B''s own activity (a dispute is not a confirmation)');
select pg_temp.login('000000000003');
select results_eq($$select * from public.my_participation()$$, $$values (0, 0, 0, 0)$$, 'a new user sees zeros');

reset role;
set local role anon;
select throws_ok($$select * from public.my_participation()$$, '42501', null, 'anonymous visitors cannot call my_participation');

select * from finish();
rollback;
