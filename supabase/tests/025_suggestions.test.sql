-- Batch 7c: suggestions are private to their author and admins; only
-- verified residents with the current notice send them, at most 5 a day;
-- residents cannot change them; admins change only the status and the
-- reply ("answered" needs a reply); admin changes are audited, residents'
-- own suggestions are not; office staff see nothing.
begin;
create extension if not exists pgtap with schema extensions;

select plan(21);

insert into auth.users (id, email, raw_user_meta_data) values
  ('cb000000-0000-4000-8000-000000000001', 'sugg.a@example.test',
   '{"display_name":"Sugg A","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('cb000000-0000-4000-8000-000000000002', 'sugg.b@example.test',
   '{"display_name":"Sugg B","barangay_id":"9","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('cb000000-0000-4000-8000-000000000003', 'sugg.unverified@example.test',
   '{"display_name":"Sugg Unverified","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('cb000000-0000-4000-8000-000000000004', 'sugg.oldconsent@example.test',
   '{"display_name":"Sugg Old Consent","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}');
insert into auth.users (id, email, raw_app_meta_data) values
  ('cb000000-0000-4000-8000-000000000007', 'sugg.bfp@example.test', '{"cc_role":"office_staff","cc_office_id":"2"}'),
  ('cb000000-0000-4000-8000-000000000009', 'sugg.admin@example.test', '{"cc_role":"admin"}');
update public.profiles set verification_status = 'approved'
where id in ('cb000000-0000-4000-8000-000000000001', 'cb000000-0000-4000-8000-000000000002',
             'cb000000-0000-4000-8000-000000000004');
update public.profiles set consent_version = '2026-11-v2' where id = 'cb000000-0000-4000-8000-000000000004';

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', 'cb000000-0000-4000-8000-' || p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.send(p_message text) returns void language sql as $$
  insert into public.suggestions (category, message) values ('infrastructure', p_message)
$$;

select ok((select relrowsecurity from pg_class where oid = 'public.suggestions'::regclass), 'RLS is enabled on suggestions');

set local role authenticated;
select pg_temp.login('000000000001');
select lives_ok($$select pg_temp.send('TB Please add a streetlight near the chapel.')$$, 'a verified resident sends a suggestion');
select is(
  (select array[status::text, barangay_id::text, coalesce(reply, '-')] from public.suggestions where message like 'TB Please add%'),
  array['received', '6', '-'],
  'a new suggestion starts as received, with the sender''s barangay and no reply');
select lives_ok(
  $$insert into public.suggestions (category, message, status) values ('environment', 'TB Plant more trees along the road.', 'under_review')$$,
  'a resident''s status choice is ignored on sending');
select is((select status::text from public.suggestions where message like 'TB Plant more trees%'), 'received',
  'the status is forced back to received');
select throws_ok(
  $$insert into public.suggestions (user_id, category, message) values ('cb000000-0000-4000-8000-000000000002', 'other', 'TB Sent in another resident''s name.')$$,
  '42501', 'You can send suggestions only for yourself.', 'a resident cannot send for someone else');
select throws_ok($$select pg_temp.send('Too short')$$, '23514', null, 'a message under 10 characters is refused');
select lives_ok($$select pg_temp.send('TB Third suggestion today.'); select pg_temp.send('TB Fourth suggestion today.'); select pg_temp.send('TB Fifth suggestion today.')$$,
  'a resident sends up to 5 suggestions a day');
select throws_ok($$select pg_temp.send('TB Sixth suggestion today.')$$, '23514', 'You can send up to 5 suggestions a day.',
  'a 6th suggestion within 24 hours is refused');
update public.suggestions set reply = 'My own reply', status = 'under_review' where user_id = 'cb000000-0000-4000-8000-000000000001';
select is(
  (select count(*)::int from public.suggestions where reply is not null or status <> 'received'), 0,
  'a resident cannot set the status or the reply (no row is changed)');
select throws_ok(
  $$delete from public.suggestions where user_id = 'cb000000-0000-4000-8000-000000000001'$$,
  '42501', null, 'a resident cannot delete a suggestion');

-- The limit is a rolling 24 hours.
reset role;
update public.suggestions set created_at = now() - interval '25 hours' where user_id = 'cb000000-0000-4000-8000-000000000001';
set local role authenticated;
select pg_temp.login('000000000001');
select lives_ok($$select pg_temp.send('TB A new day, a new suggestion.')$$, 'suggestions older than 24 hours do not count');

select pg_temp.login('000000000002');
select is((select count(*)::int from public.suggestions), 0, 'a resident does not see other residents'' suggestions');
select pg_temp.login('000000000003');
select throws_ok($$select pg_temp.send('TB From an unverified resident.')$$, '42501', 'ID verification is required first.',
  'an unverified resident cannot send a suggestion');
select pg_temp.login('000000000004');
select throws_ok($$select pg_temp.send('TB With an old privacy notice.')$$, '42501', 'Accept the updated privacy notice first.',
  'a resident with an outdated privacy notice cannot send a suggestion');
select pg_temp.login('000000000007');
select is((select count(*)::int from public.suggestions), 0, 'office staff see no suggestions');

-------------------------------------------------------------------------------
-- Admins reply
-------------------------------------------------------------------------------
select pg_temp.login('000000000009');
select is((select count(*)::int from public.suggestions where message like 'TB %'), 6, 'admins read every suggestion');
select throws_ok(
  $$update public.suggestions set status = 'answered' where message like 'TB Please add%'$$,
  '23514', null, 'answered requires a reply');
select lives_ok(
  $$update public.suggestions set status = 'answered', reply = 'The Engineering Office will install it this month.' where message like 'TB Please add%'$$,
  'an admin answers with a reply');
select is(
  (select array[replied_by::text, (replied_at is not null)::text] from public.suggestions where message like 'TB Please add%'),
  array['cb000000-0000-4000-8000-000000000009', 'true'],
  'the reply records who answered and when');
select is(
  (select array_agg(action order by action) from public.audit_log where table_name = 'suggestions'
     and record_id in (select id::text from public.suggestions where message like 'TB %')),
  array['suggestions.update'],
  'only the admin change is in the audit log, not the residents'' suggestions');

select * from finish();
rollback;
