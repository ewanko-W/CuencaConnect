-- Batch 7a: Announcements and News. Residents (verified or not) read only
-- published posts for all barangays or their own barangay; office staff
-- read every published post; drafts and archived posts stay hidden; only
-- admins write; publication dates and pins are kept consistent; targets
-- must exist; every admin change is in the audit log; only admins upload
-- to the public civic-media bucket.
begin;
create extension if not exists pgtap with schema extensions;

select plan(24);

insert into auth.users (id, email, raw_user_meta_data) values
  ('c7000000-0000-4000-8000-000000000001', 'news.dita@example.test',
   '{"display_name":"News Dita","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('c7000000-0000-4000-8000-000000000002', 'news.ibabao@example.test',
   '{"display_name":"News Ibabao","barangay_id":"9","consent_given":"true","consent_version":"2026-12-v3"}');
insert into auth.users (id, email, raw_app_meta_data) values
  ('c7000000-0000-4000-8000-000000000008', 'news.staff@example.test', '{"cc_role":"office_staff","cc_office_id":"2"}'),
  ('c7000000-0000-4000-8000-000000000009', 'news.admin@example.test', '{"cc_role":"admin"}');
-- The Dita resident is verified; the Ibabao resident is not.
update public.profiles set verification_status = 'approved' where id = 'c7000000-0000-4000-8000-000000000001';

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', 'c7000000-0000-4000-8000-' || p_user, 'role', 'authenticated')::text, true)
$$;
-- Titles of the test posts the current user can read.
create function pg_temp.visible() returns text[] language sql as $$
  select coalesce(array_agg(title order by title), '{}') from public.announcements where title like 'T7 %'
$$;

select ok((select relrowsecurity from pg_class where oid = 'public.announcements'::regclass),
  'RLS is enabled on announcements');

-------------------------------------------------------------------------------
-- The admin writes posts
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('000000000009');
select lives_ok(
  $$insert into public.announcements (id, title, body, category, status, is_pinned, target_barangay_ids) values
      ('c7100000-0000-4000-8000-000000000001', 'T7 Town fiesta schedule', 'Activities for everyone.', 'event', 'published', true, '{}'),
      ('c7100000-0000-4000-8000-000000000002', 'T7 Dita road works', 'One lane is closed.', 'advisory', 'published', false, '{6}'),
      ('c7100000-0000-4000-8000-000000000003', 'T7 Ibabao clean-up drive', 'Bring gloves.', 'news', 'published', false, '{9}'),
      ('c7100000-0000-4000-8000-000000000004', 'T7 Draft ordinance', 'Not yet final.', 'ordinance', 'draft', false, '{}'),
      ('c7100000-0000-4000-8000-000000000005', 'T7 Old notice', 'No longer current.', 'news', 'archived', false, '{}')$$,
  'an admin creates announcements in every status');
select is(
  (select count(*)::int from public.announcements where title like 'T7 %'), 5, 'admins read every announcement');
select ok(
  (select published_at is not null and created_by = 'c7000000-0000-4000-8000-000000000009'
   from public.announcements where id = 'c7100000-0000-4000-8000-000000000001'),
  'publishing records the publication time and the author');
select results_eq(
  $$select published_at is null, is_pinned from public.announcements where id = 'c7100000-0000-4000-8000-000000000004'$$,
  $$values (true, false)$$, 'a draft has no publication time');
select throws_ok(
  $$insert into public.announcements (title, body) values ('Hi', 'Too short a title.')$$,
  '23514', null, 'the title needs at least 3 characters');
select throws_ok(
  $$insert into public.announcements (title, body, target_barangay_ids) values ('T7 Bad target', 'Unknown barangay.', '{999}')$$,
  '23503', null, 'targeted barangays must exist');
select throws_ok(
  $$insert into public.announcements (title, body, image_path) values ('T7 Bad image', 'Wrong folder.', 'reports/x.jpg')$$,
  '23514', null, 'images must be in the announcements folder of civic-media');
select throws_ok(
  $$insert into public.announcements (title, body, status, is_pinned) values ('T7 Pinned draft', 'Hmm.', 'draft', true)$$,
  '23514', null, 'only published announcements can be pinned');
reset role;

-------------------------------------------------------------------------------
-- Who reads what
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('000000000001');
select is(pg_temp.visible(), array['T7 Dita road works', 'T7 Town fiesta schedule'],
  'a Dita resident reads posts for all barangays and for Dita only');
reset role;

set local role authenticated;
select pg_temp.login('000000000002');
select is(pg_temp.visible(), array['T7 Ibabao clean-up drive', 'T7 Town fiesta schedule'],
  'an unverified resident reads published posts too (their own barangay and all barangays)');
reset role;

set local role authenticated;
select pg_temp.login('000000000008');
select is(pg_temp.visible(), array['T7 Dita road works', 'T7 Ibabao clean-up drive', 'T7 Town fiesta schedule'],
  'office staff read every published post, but no drafts or archived posts');
select throws_ok(
  $$insert into public.announcements (title, body, status) values ('T7 Staff post', 'Not allowed.', 'published')$$,
  '42501', null, 'office staff cannot create announcements');
reset role;

set local role authenticated;
select pg_temp.login('000000000001');
select throws_ok(
  $$insert into public.announcements (title, body, status) values ('T7 Resident post', 'Not allowed.', 'published')$$,
  '42501', null, 'residents cannot create announcements');
update public.announcements set title = 'T7 Changed by a resident' where id = 'c7100000-0000-4000-8000-000000000001';
delete from public.announcements where id = 'c7100000-0000-4000-8000-000000000001';
reset role;
select is((select title from public.announcements where id = 'c7100000-0000-4000-8000-000000000001'),
  'T7 Town fiesta schedule', 'residents cannot edit or delete announcements');

-------------------------------------------------------------------------------
-- Publishing, archiving, and the audit log
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('000000000009');
update public.announcements set status = 'published' where id = 'c7100000-0000-4000-8000-000000000004';
update public.announcements set status = 'archived' where id = 'c7100000-0000-4000-8000-000000000001';
select results_eq(
  $$select is_pinned, archived_at is not null from public.announcements where id = 'c7100000-0000-4000-8000-000000000001'$$,
  $$values (false, true)$$, 'archiving a post unpins it and records the time');
select ok((select published_at is not null from public.announcements where id = 'c7100000-0000-4000-8000-000000000004'),
  'publishing a draft records the publication time');
delete from public.announcements where id = 'c7100000-0000-4000-8000-000000000005';
reset role;

set local role authenticated;
select pg_temp.login('000000000002');
select is(pg_temp.visible(), array['T7 Draft ordinance', 'T7 Ibabao clean-up drive'], 'archived posts disappear from the feed; published drafts appear');
reset role;

select results_eq(
  $$select action from public.audit_log
    where table_name = 'announcements'
      and record_id in ('c7100000-0000-4000-8000-000000000004', 'c7100000-0000-4000-8000-000000000005')
      and actor_id = 'c7000000-0000-4000-8000-000000000009'
    order by id$$,
  $$values ('announcements.insert'), ('announcements.insert'), ('announcements.update'), ('announcements.delete')$$,
  'admin creates, updates, and deletes are written to the audit log');

-------------------------------------------------------------------------------
-- civic-media bucket
-------------------------------------------------------------------------------
select ok((select public from storage.buckets where id = 'civic-media'), 'civic-media is a public bucket');
select is((select file_size_limit::int from storage.buckets where id = 'civic-media'), 5242880,
  'civic-media accepts files up to 5 MB');

set local role authenticated;
select pg_temp.login('000000000001');
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('civic-media', 'announcements/resident.jpg')$$,
  '42501', null, 'residents cannot upload to civic-media');
reset role;

set local role authenticated;
select pg_temp.login('000000000009');
select lives_ok(
  $$insert into storage.objects (bucket_id, name) values ('civic-media', 'announcements/fiesta.jpg')$$,
  'admins upload announcement photos');
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('civic-media', 'ids/someone.jpg')$$,
  '42501', null, 'admins upload only to the announcements, projects, and project-updates folders');
reset role;

select * from finish();
rollback;
