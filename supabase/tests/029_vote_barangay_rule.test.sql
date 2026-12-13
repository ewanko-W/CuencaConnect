-- Confirm and Dispute only in the voter's own and followed barangays
-- (migration 20261208000100). Withdrawing is always allowed; a vote cast
-- before unfollowing stays counted; the own-report and closed-report rules
-- are unchanged. The device location is never part of the rule.
begin;
create extension if not exists pgtap with schema extensions;

select plan(22);

-------------------------------------------------------------------------------
-- Fixtures: reporter R (Dita, 6); voters A (Dita), B (Ibabao, 9, follows
-- barangay 14), C (barangay 14).
-------------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('d1000000-0000-4000-8000-000000000001', 'vr.reporter@example.test',
   '{"display_name":"Rule Reporter","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('d1000000-0000-4000-8000-00000000000a', 'vr.a@example.test',
   '{"display_name":"Rule A","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('d1000000-0000-4000-8000-00000000000b', 'vr.b@example.test',
   '{"display_name":"Rule B","barangay_id":"9","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('d1000000-0000-4000-8000-00000000000c', 'vr.c@example.test',
   '{"display_name":"Rule C","barangay_id":"14","consent_given":"true","consent_version":"2026-12-v3"}');
update public.profiles set verification_status = 'approved' where id::text like 'd1000000-%';
insert into public.followed_barangays (user_id, barangay_id) values ('d1000000-0000-4000-8000-00000000000b', 14);

-- Open reports in barangays 6, 9, 14 and one without a barangay; a closed
-- report in barangay 6; a report by A in barangay 6.
insert into public.reports (id, client_uuid, reporter_id, description, lat, lng, barangay_id) values
  ('d2000000-0000-4000-8000-000000000006', gen_random_uuid(), 'd1000000-0000-4000-8000-000000000001', 'Flooded road in Dita.', 13.91, 121.05, 6),
  ('d2000000-0000-4000-8000-000000000009', gen_random_uuid(), 'd1000000-0000-4000-8000-000000000001', 'Pothole in Ibabao.', 13.91, 121.05, 9),
  ('d2000000-0000-4000-8000-000000000014', gen_random_uuid(), 'd1000000-0000-4000-8000-000000000001', 'Fallen tree in barangay 14.', 13.91, 121.05, 14),
  ('d2000000-0000-4000-8000-000000000000', gen_random_uuid(), 'd1000000-0000-4000-8000-000000000001', 'Report without a barangay.', 13.91, 121.05, null),
  ('d2000000-0000-4000-8000-0000000000c6', gen_random_uuid(), 'd1000000-0000-4000-8000-000000000001', 'Resolved report in Dita.', 13.91, 121.05, 6),
  ('d2000000-0000-4000-8000-0000000000a6', gen_random_uuid(), 'd1000000-0000-4000-8000-00000000000a', 'A''s own report in Dita.', 13.91, 121.05, 6);
insert into public.report_categories (report_id, category, position)
select id, 'road', 1 from public.reports where id::text like 'd2000000-%';
insert into public.report_routes (report_id, office_id, status)
values ('d2000000-0000-4000-8000-0000000000c6', (select min(id) from public.offices), 'resolved');
update public.reports set review_status = 'accepted' where id = 'd2000000-0000-4000-8000-0000000000c6';

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;

-------------------------------------------------------------------------------
-- The helper
-------------------------------------------------------------------------------
select is(public.user_barangay_ids('d1000000-0000-4000-8000-00000000000b'), array[9, 14]::smallint[],
  'user_barangay_ids returns the own barangay and the followed barangays');
select ok(not has_function_privilege('authenticated', 'public.user_barangay_ids(uuid)', 'execute'),
  'user_barangay_ids cannot be called by signed-in users (no looking up other people''s barangays)');
select ok(not has_function_privilege('anon', 'public.user_barangay_ids(uuid)', 'execute'),
  'user_barangay_ids cannot be called by anonymous visitors');
select is((select count(*)::int from pg_proc where proname = 'cast_vote' and pronargs = 2), 1,
  'cast_vote takes only the report and the vote (no device location)');

-------------------------------------------------------------------------------
-- Allowed in the own barangay and in a followed barangay
-------------------------------------------------------------------------------
select pg_temp.login('d1000000-0000-4000-8000-00000000000a');
select is((select my_vote::text from public.cast_vote('d2000000-0000-4000-8000-000000000006', 'confirm')), 'confirm',
  'a resident may confirm a report in their own barangay');
select is(public.my_alert_barangay_ids(), array[6]::smallint[], 'my_alert_barangay_ids still returns the caller''s barangays');

select pg_temp.login('d1000000-0000-4000-8000-00000000000b');
select is((select my_vote::text from public.cast_vote('d2000000-0000-4000-8000-000000000014', 'confirm')), 'confirm',
  'a resident may confirm a report in a barangay they follow');
select is((select my_vote::text from public.cast_vote('d2000000-0000-4000-8000-000000000009', 'dispute')), 'dispute',
  'a resident may dispute a report in their own barangay');

-------------------------------------------------------------------------------
-- Refused elsewhere
-------------------------------------------------------------------------------
select throws_ok(
  $$select * from public.cast_vote('d2000000-0000-4000-8000-000000000006', 'confirm')$$,
  '23514', 'You can confirm or dispute only reports in your barangay or the barangays you follow.',
  'a vote on a report in a barangay the resident neither lives in nor follows is refused');
select throws_ok(
  $$insert into public.report_votes (report_id, voter_id, vote)
    values ('d2000000-0000-4000-8000-000000000006', 'd1000000-0000-4000-8000-00000000000b', 'dispute')$$,
  '23514', 'You can confirm or dispute only reports in your barangay or the barangays you follow.',
  'a direct insert (not through cast_vote) is refused too');

select pg_temp.login('d1000000-0000-4000-8000-00000000000a');
select throws_ok(
  $$select * from public.cast_vote('d2000000-0000-4000-8000-000000000000', 'confirm')$$,
  '23514', 'You can confirm or dispute only reports in your barangay or the barangays you follow.',
  'a report without a barangay cannot be voted on');

-------------------------------------------------------------------------------
-- Unfollowing: the vote stays counted, but cannot be changed or cast again
-------------------------------------------------------------------------------
select pg_temp.login('d1000000-0000-4000-8000-00000000000b');
delete from public.followed_barangays where barangay_id = 14;
select is((select confirm_count from public.vote_counts('d2000000-0000-4000-8000-000000000014')), 1,
  'a vote cast before unfollowing stays counted');
select throws_ok(
  $$select * from public.cast_vote('d2000000-0000-4000-8000-000000000014', 'dispute')$$,
  '23514', 'You can confirm or dispute only reports in your barangay or the barangays you follow.',
  'after unfollowing, the vote cannot be changed');
select is((select confirm_count from public.withdraw_vote('d2000000-0000-4000-8000-000000000014')), 0,
  'after unfollowing, the vote can still be withdrawn');
select throws_ok(
  $$select * from public.cast_vote('d2000000-0000-4000-8000-000000000014', 'confirm')$$,
  '23514', 'You can confirm or dispute only reports in your barangay or the barangays you follow.',
  'after unfollowing, a new vote is refused');

-------------------------------------------------------------------------------
-- Withdrawing is always allowed
-------------------------------------------------------------------------------
select is((select my_vote::text from public.withdraw_vote('d2000000-0000-4000-8000-000000000009')), null,
  'a vote in the own barangay can be withdrawn');
select is((select count(*)::int from public.report_votes where voter_id = 'd1000000-0000-4000-8000-00000000000b'), 0,
  'the withdrawn votes are gone');

-------------------------------------------------------------------------------
-- Own-report and closed-report rules are unchanged
-------------------------------------------------------------------------------
select pg_temp.login('d1000000-0000-4000-8000-00000000000a');
select throws_ok(
  $$select * from public.cast_vote('d2000000-0000-4000-8000-0000000000a6', 'confirm')$$,
  '23514', 'You cannot vote on your own report',
  'voting on one''s own report is still refused with the same message');
select throws_ok(
  $$select * from public.cast_vote('d2000000-0000-4000-8000-0000000000c6', 'confirm')$$,
  '23514', 'Voting is closed for this report',
  'voting on a closed report in the own barangay is still refused with the same message');

select pg_temp.login('d1000000-0000-4000-8000-00000000000c');
select throws_ok(
  $$select * from public.cast_vote('d2000000-0000-4000-8000-0000000000c6', 'confirm')$$,
  '23514', 'Voting is closed for this report',
  'a closed report elsewhere reports that voting is closed (the existing checks run first)');
select is((select my_vote::text from public.cast_vote('d2000000-0000-4000-8000-000000000014', 'dispute')), 'dispute',
  'a resident of barangay 14 may still vote there');

reset role;
select is((select count(*)::int from public.report_votes v join public.reports r on r.id = v.report_id
           where v.report_id::text like 'd2000000-%'
             and not (r.barangay_id = any (public.user_barangay_ids(v.voter_id)))), 0,
  'every remaining vote is in the voter''s own or followed barangays');

select * from finish();
rollback;
