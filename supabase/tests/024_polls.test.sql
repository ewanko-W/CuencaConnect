-- Batch 7c: polls are a secret ballot. One vote per resident per poll, only
-- when verified, with the current notice, while open, and in the poll's
-- barangays; votes cannot be changed or withdrawn; an option must belong to
-- the poll; results appear after voting or closing; admins see totals (also
-- per barangay, small groups merged) but never individual votes; a poll has
-- 2 to 6 options and is locked after its first vote (closing early is
-- allowed); admin changes are audited.
begin;
create extension if not exists pgtap with schema extensions;

select plan(57);

insert into auth.users (id, email, raw_user_meta_data) values
  ('ca000000-0000-4000-8000-000000000001', 'poll.a@example.test',
   '{"display_name":"Poll A","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('ca000000-0000-4000-8000-000000000002', 'poll.b@example.test',
   '{"display_name":"Poll B","barangay_id":"9","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('ca000000-0000-4000-8000-000000000003', 'poll.unverified@example.test',
   '{"display_name":"Poll Unverified","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('ca000000-0000-4000-8000-000000000004', 'poll.oldconsent@example.test',
   '{"display_name":"Poll Old Consent","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('ca000000-0000-4000-8000-000000000005', 'poll.c@example.test',
   '{"display_name":"Poll C","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('ca000000-0000-4000-8000-000000000006', 'poll.d@example.test',
   '{"display_name":"Poll D","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}');
insert into auth.users (id, email, raw_app_meta_data) values
  ('ca000000-0000-4000-8000-000000000007', 'poll.bfp@example.test', '{"cc_role":"office_staff","cc_office_id":"2"}'),
  ('ca000000-0000-4000-8000-000000000009', 'poll.admin@example.test', '{"cc_role":"admin"}');
update public.profiles set verification_status = 'approved'
where id in ('ca000000-0000-4000-8000-000000000001', 'ca000000-0000-4000-8000-000000000002',
             'ca000000-0000-4000-8000-000000000004', 'ca000000-0000-4000-8000-000000000005',
             'ca000000-0000-4000-8000-000000000006');
update public.profiles set consent_version = '2026-11-v2' where id = 'ca000000-0000-4000-8000-000000000004';

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', 'ca000000-0000-4000-8000-' || p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.visible() returns text[] language sql as $$
  select coalesce(array_agg(question order by question), '{}') from public.poll_list where question like 'TA %'
$$;
create function pg_temp.vote(p_poll text, p_option text) returns void language sql as $$
  insert into public.poll_votes (poll_id, option_id)
  values (('ca100000-0000-4000-8000-0000000000' || p_poll)::uuid, ('ca200000-0000-4000-8000-0000000000' || p_option)::uuid)
$$;

select ok(
  (select bool_and(relrowsecurity) from pg_class
   where oid in ('public.polls'::regclass, 'public.poll_options'::regclass, 'public.poll_votes'::regclass)),
  'RLS is enabled on every poll table');

-------------------------------------------------------------------------------
-- The admin writes polls (P1 all, P2 Dita only, P3 to be closed, P4
-- upcoming, P5 draft)
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('000000000009');
select lives_ok(
  $$insert into public.polls (id, question, target_barangay_ids, opens_at, closes_at, is_published) values
      ('ca100000-0000-4000-8000-000000000001', 'TA 1 Which day for the clean-up drive?', '{}', now() - interval '1 day', now() + interval '7 days', true),
      ('ca100000-0000-4000-8000-000000000002', 'TA 2 Dita: where should the new waiting shed go?', '{6}', now() - interval '1 day', now() + interval '7 days', true),
      ('ca100000-0000-4000-8000-000000000003', 'TA 3 Preferred time for the health caravan?', '{}', now() - interval '2 days', now() + interval '1 day', true),
      ('ca100000-0000-4000-8000-000000000004', 'TA 4 Next year''s fiesta theme?', '{}', now() + interval '1 day', now() + interval '8 days', true),
      ('ca100000-0000-4000-8000-000000000005', 'TA 5 Draft question for later', '{}', now(), now() + interval '8 days', false)$$,
  'an admin creates polls');
select lives_ok(
  $$insert into public.poll_options (id, poll_id, position, label) values
      ('ca200000-0000-4000-8000-000000000011', 'ca100000-0000-4000-8000-000000000001', 1, 'Saturday'),
      ('ca200000-0000-4000-8000-000000000012', 'ca100000-0000-4000-8000-000000000001', 2, 'Sunday'),
      ('ca200000-0000-4000-8000-000000000013', 'ca100000-0000-4000-8000-000000000001', 3, 'Either day'),
      ('ca200000-0000-4000-8000-000000000021', 'ca100000-0000-4000-8000-000000000002', 1, 'Near the chapel'),
      ('ca200000-0000-4000-8000-000000000022', 'ca100000-0000-4000-8000-000000000002', 2, 'Near the school'),
      ('ca200000-0000-4000-8000-000000000031', 'ca100000-0000-4000-8000-000000000003', 1, 'Morning'),
      ('ca200000-0000-4000-8000-000000000032', 'ca100000-0000-4000-8000-000000000003', 2, 'Afternoon'),
      ('ca200000-0000-4000-8000-000000000041', 'ca100000-0000-4000-8000-000000000004', 1, 'Coffee'),
      ('ca200000-0000-4000-8000-000000000042', 'ca100000-0000-4000-8000-000000000004', 2, 'Rice terraces'),
      ('ca200000-0000-4000-8000-000000000051', 'ca100000-0000-4000-8000-000000000005', 1, 'One'),
      ('ca200000-0000-4000-8000-000000000052', 'ca100000-0000-4000-8000-000000000005', 2, 'Two'),
      ('ca200000-0000-4000-8000-000000000053', 'ca100000-0000-4000-8000-000000000005', 3, 'Three'),
      ('ca200000-0000-4000-8000-000000000054', 'ca100000-0000-4000-8000-000000000005', 4, 'Four'),
      ('ca200000-0000-4000-8000-000000000055', 'ca100000-0000-4000-8000-000000000005', 5, 'Five'),
      ('ca200000-0000-4000-8000-000000000056', 'ca100000-0000-4000-8000-000000000005', 6, 'Six')$$,
  'an admin adds options');
select throws_ok(
  $$insert into public.poll_options (poll_id, position, label) values ('ca100000-0000-4000-8000-000000000005', 6, 'Seven')$$,
  '23514', 'A poll can have at most 6 options.', 'a 7th option is refused');
select throws_ok(
  $$insert into public.poll_options (poll_id, position, label) values ('ca100000-0000-4000-8000-000000000001', 4, 'saturday ')$$,
  '23505', null, 'two options of a poll cannot have the same label');
select throws_ok(
  $$insert into public.polls (question, opens_at, closes_at) values ('TA backwards dates', now(), now() - interval '1 day')$$,
  '23514', null, 'a poll cannot close before it opens');
select throws_ok(
  $$insert into public.polls (question, target_barangay_ids, closes_at) values ('TA unknown barangay', '{999}', now() + interval '1 day')$$,
  '23503', null, 'targets must be existing barangays');

-- A published poll needs 2 to 6 options (checked at commit).
insert into public.polls (id, question, closes_at, is_published)
values ('ca100000-0000-4000-8000-000000000006', 'TA 6 Only one option', now() + interval '1 day', true);
insert into public.poll_options (poll_id, position, label) values ('ca100000-0000-4000-8000-000000000006', 1, 'Yes');
select throws_ok(
  $$set constraints all immediate$$,
  '23514', 'A published poll needs 2 to 6 options.', 'a published poll with 1 option is refused at commit');
delete from public.polls where id = 'ca100000-0000-4000-8000-000000000006';

-- save_poll writes a poll and its options in one step.
select throws_ok(
  $$select public.save_poll(null, 'TA 7 Too few options', null, '{}', now(), now() + interval '1 day', true, array['Only'])$$,
  '23514', 'A poll needs 2 to 6 options.', 'save_poll refuses fewer than 2 options');
select throws_ok(
  $$select public.save_poll(null, 'TA 7 Duplicate options', null, '{}', now(), now() + interval '1 day', true, array['Yes', ' yes'])$$,
  '23514', 'Each option must be different.', 'save_poll refuses duplicate options');
select lives_ok(
  $$select public.save_poll(null, 'TA 7 Saved in one step', 'A description.', '{9,6}', now(), now() + interval '3 days', false,
      array['First', 'Second', 'Third'])$$,
  'save_poll creates a poll with its options');
select is(
  (select array[option_count::text, array_to_string(target_barangay_ids, ',')] from public.poll_list where question = 'TA 7 Saved in one step'),
  array['3', '6,9'],
  'the saved poll has 3 options and sorted targets');
select lives_ok(
  $$select public.save_poll((select id from public.polls where question = 'TA 7 Saved in one step'),
      'TA 7 Saved in one step', null, '{}', now(), now() + interval '3 days', false, array['Yes', 'No'])$$,
  'save_poll replaces the options of a poll without votes');
select is((select option_count from public.poll_list where question = 'TA 7 Saved in one step'), 2,
  'the options were replaced');
select ok(
  (select count(*) >= 3 from public.audit_log
   where actor_id = 'ca000000-0000-4000-8000-000000000009' and table_name in ('polls', 'poll_options')),
  'admin changes to polls and options are written to the audit log');

-------------------------------------------------------------------------------
-- Who reads poll questions
-------------------------------------------------------------------------------
select pg_temp.login('000000000001');
select is(pg_temp.visible(),
  array['TA 1 Which day for the clean-up drive?', 'TA 2 Dita: where should the new waiting shed go?',
        'TA 3 Preferred time for the health caravan?', 'TA 4 Next year''s fiesta theme?'],
  'a Dita resident sees published polls for all and for Dita, not drafts');
select pg_temp.login('000000000002');
select is(pg_temp.visible(),
  array['TA 1 Which day for the clean-up drive?', 'TA 3 Preferred time for the health caravan?', 'TA 4 Next year''s fiesta theme?'],
  'an Ibabao resident does not see the Dita-only poll');
select pg_temp.login('000000000003');
select is(cardinality(pg_temp.visible()), 4, 'an unverified resident may read poll questions');
select pg_temp.login('000000000007');
select is(cardinality(pg_temp.visible()), 4, 'office staff read every published poll');
select is(
  (select count(*)::int from public.poll_options where poll_id = 'ca100000-0000-4000-8000-000000000005'), 0,
  'options of a draft poll are hidden from non-admins');

-------------------------------------------------------------------------------
-- Voting
-------------------------------------------------------------------------------
select pg_temp.login('000000000001');
select lives_ok($$select pg_temp.vote('01', '11')$$, 'a verified resident votes');
select throws_ok($$select pg_temp.vote('01', '12')$$, '23505', null, 'a second vote on the same poll is refused');
select throws_ok(
  $$update public.poll_votes set option_id = 'ca200000-0000-4000-8000-000000000012' where poll_id = 'ca100000-0000-4000-8000-000000000001'$$,
  '42501', null, 'a vote cannot be changed');
select throws_ok(
  $$delete from public.poll_votes where poll_id = 'ca100000-0000-4000-8000-000000000001'$$,
  '42501', null, 'a vote cannot be withdrawn');
select throws_ok($$select pg_temp.vote('02', '11')$$, '23503', null, 'an option from another poll is rejected');
select throws_ok($$select pg_temp.vote('04', '41')$$, '23514', 'This poll is not open yet.', 'a vote before the poll opens is refused');
select throws_ok($$select pg_temp.vote('05', '51')$$, '23514', 'This poll is not open for voting.', 'a vote on an unpublished poll is refused');
select throws_ok(
  $$insert into public.poll_votes (poll_id, option_id, voter_id)
    values ('ca100000-0000-4000-8000-000000000002', 'ca200000-0000-4000-8000-000000000021', 'ca000000-0000-4000-8000-000000000005')$$,
  '42501', 'You can vote only for yourself.', 'a resident cannot vote for someone else');
select is(
  (select array[option_id::text, barangay_id::text] from public.poll_votes where poll_id = 'ca100000-0000-4000-8000-000000000001'),
  array['ca200000-0000-4000-8000-000000000011', '6'],
  'the resident reads their own vote; the barangay is copied from the profile');
select is((select my_option_id::text from public.poll_list where id = 'ca100000-0000-4000-8000-000000000001'),
  'ca200000-0000-4000-8000-000000000011', 'poll_list shows the resident''s own choice');

select pg_temp.login('000000000002');
select throws_ok($$select pg_temp.vote('02', '21')$$, '42501', 'This poll is not for your barangay.',
  'a resident outside the poll''s barangays is refused');
select is((select count(*)::int from public.poll_votes), 0, 'a resident cannot read other residents'' votes');
select pg_temp.login('000000000003');
select throws_ok($$select pg_temp.vote('01', '11')$$, '42501', 'ID verification is required first.', 'an unverified resident is refused');
select pg_temp.login('000000000004');
select throws_ok($$select pg_temp.vote('01', '11')$$, '42501', 'Accept the updated privacy notice first.',
  'a resident with an outdated privacy notice is refused');
select pg_temp.login('000000000007');
select throws_ok($$select pg_temp.vote('01', '11')$$, '42501', 'ID verification is required first.', 'office staff cannot vote');

-------------------------------------------------------------------------------
-- Results
-------------------------------------------------------------------------------
select pg_temp.login('000000000005');
select throws_ok($$select * from public.poll_results('ca100000-0000-4000-8000-000000000001')$$,
  '42501', 'Results appear after you vote or when the poll closes.', 'results are hidden before voting while the poll is open');
select lives_ok($$select pg_temp.vote('01', '12')$$, 'a second resident votes');
select pg_temp.login('000000000006');
select lives_ok($$select pg_temp.vote('01', '11')$$, 'a third resident votes');
select pg_temp.login('000000000002');
select lives_ok($$select pg_temp.vote('01', '11')$$, 'a resident of another barangay votes on a poll for all');
select throws_ok($$select * from public.poll_results('ca100000-0000-4000-8000-000000000002')$$,
  'P0002', 'This poll was not found.', 'results of a poll outside the resident''s barangays are not shown');
select pg_temp.login('000000000001');
select is(
  (select array_agg(votes::text || '/' || total::text order by position) from public.poll_results('ca100000-0000-4000-8000-000000000001')),
  array['3/4', '1/4', '0/4'],
  'after voting, a resident sees the totals per option');
select is((select vote_count from public.poll_list where id = 'ca100000-0000-4000-8000-000000000001'), null,
  'residents do not get the admin vote count');
select throws_ok($$select * from public.poll_results_by_barangay('ca100000-0000-4000-8000-000000000001')$$,
  '42501', 'Only admins can view results by barangay.', 'residents cannot see results by barangay');

-- P3: one vote, then the admin closes it early.
select lives_ok($$select pg_temp.vote('03', '31')$$, 'a resident votes on the poll that will close');
select pg_temp.login('000000000009');
select lives_ok($$select public.close_poll_now('ca100000-0000-4000-8000-000000000003')$$, 'an admin closes a poll with votes early');
select pg_temp.login('000000000005');
select throws_ok($$select pg_temp.vote('03', '32')$$, '23514', 'This poll is closed.', 'a vote after closing is refused');
select is(
  (select array_agg(votes::text order by position) from public.poll_results('ca100000-0000-4000-8000-000000000003')),
  array['1', '0'],
  'once a poll closes, a resident who did not vote sees the results');

-------------------------------------------------------------------------------
-- Admins: totals only, never individual votes; polls lock after votes
-------------------------------------------------------------------------------
select pg_temp.login('000000000009');
select is((select count(*)::int from public.poll_votes), 0, 'admins cannot read individual votes');
select is((select vote_count from public.poll_list where id = 'ca100000-0000-4000-8000-000000000001'), 4,
  'admins see the number of votes');
select is(
  (select array_agg(coalesce(barangay_name, '(grouped)') || ':' || votes order by barangay_name nulls last, option_id)
   from public.poll_results_by_barangay('ca100000-0000-4000-8000-000000000001')),
  array['Dita:2', 'Dita:1', '(grouped):1'],
  'admins see totals per barangay; a barangay with fewer than 3 votes is grouped');
select ok(
  not exists (select 1 from public.audit_log where table_name = 'poll_votes'),
  'votes are never written to the audit log');
select throws_ok(
  $$update public.polls set question = 'TA 1 Changed question' where id = 'ca100000-0000-4000-8000-000000000001'$$,
  '23514', 'This poll already has votes; it can no longer be changed.', 'the question is locked after the first vote');
select throws_ok(
  $$update public.poll_options set label = 'Saturday morning' where id = 'ca200000-0000-4000-8000-000000000011'$$,
  '23514', 'This poll already has votes; it can no longer be changed.', 'the options are locked after the first vote');
select throws_ok(
  $$update public.polls set closes_at = now() + interval '30 days' where id = 'ca100000-0000-4000-8000-000000000001'$$,
  '23514', 'This poll already has votes; it can no longer be changed.', 'a poll with votes cannot be extended');
select throws_ok(
  $$delete from public.polls where id = 'ca100000-0000-4000-8000-000000000001'$$,
  '23514', 'This poll already has votes; it can no longer be deleted.', 'a poll with votes cannot be deleted');

-------------------------------------------------------------------------------
-- Anonymous visitors
-------------------------------------------------------------------------------
reset role;
set local role anon;
select throws_ok($$select * from public.poll_list$$, '42501', null, 'anonymous visitors cannot list polls');
select throws_ok($$select * from public.poll_results('ca100000-0000-4000-8000-000000000001')$$, '42501', null,
  'anonymous visitors cannot read results');

select * from finish();
rollback;
