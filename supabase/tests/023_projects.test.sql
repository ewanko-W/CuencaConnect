-- Batch 7b: Project Transparency Board. Unpublished projects are hidden
-- from residents (office staff see their own office's); one rating per
-- resident per project, only when verified, with the current notice, and
-- for a started, published project; individual ratings and follows are
-- private (even from admins), while the summary is public; the latest
-- update sets the progress; locations stay inside Cuenca; at most 10
-- photos; only admins write; admin changes are in the audit log.
begin;
create extension if not exists pgtap with schema extensions;

select plan(41);

insert into auth.users (id, email, raw_user_meta_data) values
  ('c9000000-0000-4000-8000-000000000001', 'proj.a@example.test',
   '{"display_name":"Proj A","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('c9000000-0000-4000-8000-000000000002', 'proj.b@example.test',
   '{"display_name":"Proj B","barangay_id":"9","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('c9000000-0000-4000-8000-000000000003', 'proj.unverified@example.test',
   '{"display_name":"Proj Unverified","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('c9000000-0000-4000-8000-000000000004', 'proj.oldconsent@example.test',
   '{"display_name":"Proj Old Consent","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}');
insert into auth.users (id, email, raw_app_meta_data) values
  ('c9000000-0000-4000-8000-000000000007', 'proj.mho@example.test', '{"cc_role":"office_staff","cc_office_id":"4"}'),
  ('c9000000-0000-4000-8000-000000000008', 'proj.bfp@example.test', '{"cc_role":"office_staff","cc_office_id":"2"}'),
  ('c9000000-0000-4000-8000-000000000009', 'proj.admin@example.test', '{"cc_role":"admin"}');
update public.profiles set verification_status = 'approved'
where id in ('c9000000-0000-4000-8000-000000000001', 'c9000000-0000-4000-8000-000000000002',
             'c9000000-0000-4000-8000-000000000004');
update public.profiles set consent_version = '2026-11-v2' where id = 'c9000000-0000-4000-8000-000000000004';

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', 'c9000000-0000-4000-8000-' || p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.visible() returns text[] language sql as $$
  select coalesce(array_agg(name order by name), '{}') from public.project_list where name like 'T9 %'
$$;

select ok(
  (select bool_and(relrowsecurity) from pg_class
   where oid in ('public.projects'::regclass, 'public.project_photos'::regclass, 'public.project_updates'::regclass,
                 'public.project_follows'::regclass, 'public.project_ratings'::regclass)),
  'RLS is enabled on every project table');
select hasnt_column('public', 'project_ratings', 'comment', 'ratings have no comment column');

-------------------------------------------------------------------------------
-- The admin writes projects
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('000000000009');
select lives_ok(
  $$insert into public.projects (id, name, description, office_id, barangay_id, lat, lng, budget, status, is_published, start_date, target_end_date) values
      ('c9100000-0000-4000-8000-000000000001', 'T9 Road concreting', 'Concreting of the barangay road.', 2, 6, 13.91, 121.05, 1500000, 'ongoing', true, '2026-10-01', '2027-03-31'),
      ('c9100000-0000-4000-8000-000000000002', 'T9 Covered court', 'A covered court for the barangay.', 2, null, 13.91, 121.05, null, 'planned', true, null, null),
      ('c9100000-0000-4000-8000-000000000003', 'T9 Draft drainage', 'Drainage canal still being prepared.', 2, 9, 13.91, 121.05, 800000, 'ongoing', false, null, null),
      ('c9100000-0000-4000-8000-000000000004', 'T9 Health center repair', 'Repair of the health center roof.', 5, null, 13.92, 121.04, 250000, 'completed', true, '2026-01-10', '2026-06-30')$$,
  'an admin creates projects');
select throws_ok(
  $$insert into public.projects (name, description, office_id, lat, lng) values ('T9 Far away', 'A project outside the municipality.', 2, 14.5, 121.0)$$,
  '23514', null, 'a location outside Cuenca is rejected');
select throws_ok(
  $$insert into public.projects (name, description, office_id, lat, lng, start_date, target_end_date)
    values ('T9 Backwards', 'The target end date is before the start.', 2, 13.91, 121.05, '2026-05-01', '2026-04-01')$$,
  '23514', null, 'a target end date before the start date is rejected');
select throws_ok(
  $$insert into public.projects (name, description, office_id, lat, lng, budget) values ('T9 Negative', 'A budget below zero.', 2, 13.91, 121.05, -1)$$,
  '23514', null, 'a negative budget is rejected');

-- Progress updates: the latest by date sets the percentage.
select lives_ok(
  $$insert into public.project_updates (id, project_id, update_date, note, percent_complete) values
      ('c9200000-0000-4000-8000-000000000001', 'c9100000-0000-4000-8000-000000000001', '2026-11-01', 'Base course laid.', 30),
      ('c9200000-0000-4000-8000-000000000002', 'c9100000-0000-4000-8000-000000000001', '2026-11-20', 'First lane poured.', 55),
      ('c9200000-0000-4000-8000-000000000003', 'c9100000-0000-4000-8000-000000000001', '2026-10-15', 'Site cleared (entered late).', 10)$$,
  'an admin adds progress updates');
select is((select percent_complete::int from public.projects where id = 'c9100000-0000-4000-8000-000000000001'), 55,
  'the latest update by date sets the progress, even when an older one is entered later');
delete from public.project_updates where id = 'c9200000-0000-4000-8000-000000000002';
select is((select percent_complete::int from public.projects where id = 'c9100000-0000-4000-8000-000000000001'), 30,
  'deleting the latest update falls back to the previous one');

-- Photos: only under projects/, at most 10.
select throws_ok(
  $$insert into public.project_photos (project_id, storage_path) values ('c9100000-0000-4000-8000-000000000001', 'announcements/x.jpg')$$,
  '23514', null, 'a photo path outside projects/ is rejected');
insert into public.project_photos (project_id, storage_path, sort_order)
select 'c9100000-0000-4000-8000-000000000001', 'projects/c9300000-0000-4000-8000-' || lpad(i::text, 12, '0') || '.jpg', i
from generate_series(1, 10) i;
select throws_like(
  $$insert into public.project_photos (project_id, storage_path) values ('c9100000-0000-4000-8000-000000000001', 'projects/eleventh.jpg')$$,
  '%at most 10 photos%', 'an 11th photo is refused');
delete from public.project_photos where storage_path like 'projects/c9300000-0000-4000-8000-00000000000_.jpg';
update public.projects set fund_source = 'Local development fund (test)' where id = 'c9100000-0000-4000-8000-000000000001';
select is(pg_temp.visible(), array['T9 Covered court', 'T9 Draft drainage', 'T9 Health center repair', 'T9 Road concreting'],
  'admins see every project, published or not');
reset role;

-------------------------------------------------------------------------------
-- Visibility
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('000000000003');
select is(pg_temp.visible(), array['T9 Covered court', 'T9 Health center repair', 'T9 Road concreting'],
  'residents, even unverified, see only published projects');
select is((select count(*)::int from public.project_updates where project_id = 'c9100000-0000-4000-8000-000000000001'), 2,
  'residents read the updates of a published project');
select is((select count(*)::int from public.project_photos where project_id = 'c9100000-0000-4000-8000-000000000001'), 1,
  'residents read the photos of a published project');

select pg_temp.login('000000000008');
select is(pg_temp.visible(), array['T9 Covered court', 'T9 Draft drainage', 'T9 Health center repair', 'T9 Road concreting'],
  'office staff also see their own office''s unpublished projects');
select is(
  (select count(*)::int from public.projects where id = 'c9100000-0000-4000-8000-000000000001' and name like 'T9 %'), 1,
  'office staff can read their projects');
select is_empty(
  $$update public.projects set percent_complete = 99 where id = 'c9100000-0000-4000-8000-000000000001' returning id$$,
  'office staff cannot change a project');
select throws_ok(
  $$insert into public.project_updates (project_id, note, percent_complete) values ('c9100000-0000-4000-8000-000000000001', 'Staff note.', 60)$$,
  '42501', null, 'office staff cannot add progress updates');

select pg_temp.login('000000000007');
select is(pg_temp.visible(), array['T9 Covered court', 'T9 Health center repair', 'T9 Road concreting'],
  'staff of another office do not see the unpublished project');

select pg_temp.login('000000000001');
select throws_ok(
  $$insert into public.projects (name, description, office_id, lat, lng) values ('T9 Resident', 'Residents cannot add projects.', 2, 13.91, 121.05)$$,
  '42501', null, 'residents cannot add projects');
select is_empty(
  $$delete from public.project_updates where project_id = 'c9100000-0000-4000-8000-000000000001' returning id$$,
  'residents cannot delete progress updates');

-------------------------------------------------------------------------------
-- Ratings: one per resident per project; verified, current notice, started
-------------------------------------------------------------------------------
select is(public.rate_project('c9100000-0000-4000-8000-000000000001', 4::smallint)::int, 4,
  'a verified resident rates an ongoing project');
select throws_ok(
  $$insert into public.project_ratings (project_id, rating) values ('c9100000-0000-4000-8000-000000000001', 2)$$,
  '23505', null, 'a second rating row by the same resident is rejected (one rating per project)');
select is(public.rate_project('c9100000-0000-4000-8000-000000000001', 5::smallint)::int, 5,
  'rating again changes the resident''s rating');
select results_eq(
  $$select count(*)::int, max(rating)::int from public.project_ratings where project_id = 'c9100000-0000-4000-8000-000000000001'$$,
  $$values (1, 5)$$, 'the resident still has exactly one rating, with the new value');
select throws_ok(
  $$select public.rate_project('c9100000-0000-4000-8000-000000000001', 6::smallint)$$,
  '23514', null, 'a rating above 5 is rejected');
select throws_like(
  $$select public.rate_project('c9100000-0000-4000-8000-000000000002', 3::smallint)$$,
  '%when work on the project starts%', 'a planned project cannot be rated yet');
select throws_ok(
  $$select public.rate_project('c9100000-0000-4000-8000-000000000003', 3::smallint)$$,
  '23514', 'This project is not open for ratings.', 'an unpublished project cannot be rated');
select lives_ok(
  $$insert into public.project_follows (project_id) values ('c9100000-0000-4000-8000-000000000001')$$,
  'a resident follows a project');
select throws_ok(
  $$insert into public.project_follows (project_id) values ('c9100000-0000-4000-8000-000000000003')$$,
  '42501', null, 'a resident cannot follow a project they cannot see');

select pg_temp.login('000000000002');
select lives_ok($$select public.rate_project('c9100000-0000-4000-8000-000000000001', 2::smallint)$$,
  'another verified resident rates the same project');
select results_eq(
  $$select (select count(*)::int from public.project_ratings), (select count(*)::int from public.project_follows)$$,
  $$values (1, 0)$$, 'residents see only their own ratings and follows');
select results_eq(
  $$select average, total from public.project_rating_summary('c9100000-0000-4000-8000-000000000001')$$,
  $$values (3.5::numeric, 2)$$, 'the summary gives everyone the average and the count');

select pg_temp.login('000000000003');
select throws_like(
  $$select public.rate_project('c9100000-0000-4000-8000-000000000004', 4::smallint)$$,
  '%ID verification is required%', 'unverified residents cannot rate');
select pg_temp.login('000000000004');
select throws_like(
  $$select public.rate_project('c9100000-0000-4000-8000-000000000004', 4::smallint)$$,
  '%privacy notice%', 'residents who have not accepted the current notice cannot rate');

select pg_temp.login('000000000001');
select results_eq(
  $$select is_following, rating_count from public.project_list where id = 'c9100000-0000-4000-8000-000000000001'$$,
  $$values (true, 2)$$, 'the list shows the resident''s follow and the rating count');
delete from public.project_follows where project_id = 'c9100000-0000-4000-8000-000000000001';

select pg_temp.login('000000000009');
select is((select count(*)::int from public.project_ratings), 0, 'admins cannot read individual ratings');
delete from public.projects where id = 'c9100000-0000-4000-8000-000000000002';
reset role;

select is(
  (select count(*)::int from public.project_follows where project_id = 'c9100000-0000-4000-8000-000000000001'), 0,
  'a resident can unfollow a project');

select results_eq(
  $$select action from public.audit_log
    where actor_id = 'c9000000-0000-4000-8000-000000000009'
      and table_name in ('projects', 'project_photos', 'project_updates')
    group by action order by action$$,
  $$values ('project_photos.delete'), ('project_photos.insert'), ('project_updates.delete'), ('project_updates.insert'),
           ('projects.delete'), ('projects.insert'), ('projects.update')$$,
  'admin changes to projects, photos, and updates are written to the audit log');

set local role anon;
set local request.jwt.claims to '{"role":"anon"}';
select throws_ok($$select 1 from public.project_list$$, '42501', null, 'visitors who are not signed in cannot read projects');
reset role;

select * from finish();
rollback;
