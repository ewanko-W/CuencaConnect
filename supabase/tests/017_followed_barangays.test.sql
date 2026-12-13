-- Batch 6: followed barangays. Any signed-in user (verified or not) may
-- follow up to 5 barangays besides their own, and sees and changes only
-- their own list.
begin;
create extension if not exists pgtap with schema extensions;

select plan(10);

insert into auth.users (id, email, raw_user_meta_data) values
  ('ab000000-0000-4000-8000-000000000001', 'follow.a@example.test',
   '{"display_name":"Follow A","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('ab000000-0000-4000-8000-000000000002', 'follow.b@example.test',
   '{"display_name":"Follow B","barangay_id":"9","consent_given":"true","consent_version":"2026-12-v3"}');

select ok((select relrowsecurity from pg_class where oid = 'public.followed_barangays'::regclass),
  'RLS is enabled on followed_barangays');
select col_is_pk('public', 'followed_barangays', array['user_id', 'barangay_id'], 'a barangay is followed once per user');

-- A is unverified (the default).
set local role authenticated;
set local request.jwt.claims to '{"sub":"ab000000-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok($$insert into public.followed_barangays (barangay_id) values (6)$$,
  '23514', 'You already receive alerts for your own barangay', 'a user cannot follow their own barangay');
select lives_ok($$insert into public.followed_barangays (barangay_id) values (1), (2), (3), (4), (5)$$,
  'an unverified user can follow five barangays');
select throws_ok($$insert into public.followed_barangays (barangay_id) values (7)$$,
  '23514', 'You can follow at most 5 barangays', 'a sixth barangay is rejected');
select is(public.my_alert_barangay_ids(), '{6,1,2,3,4,5}'::smallint[],
  'my_alert_barangay_ids lists the own barangay first, then the followed ones');
select throws_ok(
  $$insert into public.followed_barangays (user_id, barangay_id) values ('ab000000-0000-4000-8000-000000000002', 1)$$,
  '42501', null, 'a user cannot add rows for someone else');
select lives_ok($$delete from public.followed_barangays where barangay_id = 5$$, 'a user can unfollow a barangay');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub":"ab000000-0000-4000-8000-000000000002","role":"authenticated"}';
select is((select count(*)::int from public.followed_barangays), 0, 'users cannot see other people''s followed barangays');
delete from public.followed_barangays where user_id = 'ab000000-0000-4000-8000-000000000001';
reset role;
select is((select count(*)::int from public.followed_barangays where user_id = 'ab000000-0000-4000-8000-000000000001'),
  4, 'users cannot delete other people''s followed barangays');

select * from finish();
rollback;
