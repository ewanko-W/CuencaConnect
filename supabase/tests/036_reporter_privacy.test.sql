-- Reporter privacy: only administrators can learn who sent a report.
-- Resident summaries (nearby_reports, similar_reports) and the office
-- functions never return the reporter; office staff cannot select
-- reports.reporter_id or report_media.uploaded_by, never see an evidence
-- path that contains the reporter's id, and cannot read profiles.
begin;
create extension if not exists pgtap with schema extensions;

select plan(37);

insert into public.offices (id, code, name, handles_type, handles_categories) overriding system value values
  (980, 'TSTPRIV', 'Privacy Test Office', 'emergency', '{fire}');

insert into auth.users (id, email, raw_user_meta_data) values
  ('36000000-0000-4000-8000-000000000001', 'priv.reporter@example.test',
   '{"display_name":"Privacy Reporter","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('36000000-0000-4000-8000-000000000002', 'priv.neighbor@example.test',
   '{"display_name":"Privacy Neighbor","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}');
update public.profiles set verification_status = 'approved'
where id in ('36000000-0000-4000-8000-000000000001', '36000000-0000-4000-8000-000000000002');
insert into auth.users (id, email, raw_app_meta_data) values
  ('36000000-0000-4000-8000-0000000000a1', 'priv.admin@example.test', '{"cc_role":"admin"}'),
  ('36000000-0000-4000-8000-0000000000f1', 'priv.staff@example.test', '{"cc_role":"office_staff","cc_office_id":"980"}');

-- R1 is routed to the test office; R2 is still open for evidence.
insert into public.reports (id, client_uuid, reporter_id, description, lat, lng, barangay_id) values
  ('36100000-0000-4000-8000-000000000001', '36200000-0000-4000-8000-000000000001',
   '36000000-0000-4000-8000-000000000001', 'Smoke from the roof of the bakery.', 13.88, 121.03, 6),
  ('36100000-0000-4000-8000-000000000002', '36200000-0000-4000-8000-000000000002',
   '36000000-0000-4000-8000-000000000001', 'Small fire in a vacant lot.', 13.88, 121.03, 6);
insert into public.report_categories (report_id, category, position) values
  ('36100000-0000-4000-8000-000000000001', 'fire', 1),
  ('36100000-0000-4000-8000-000000000002', 'fire', 1);

-- Evidence for R1: one file in the new format, one in the older format.
insert into storage.objects (bucket_id, name, owner) values
  ('report-media', '36200000-0000-4000-8000-000000000001/1.jpg', '36000000-0000-4000-8000-000000000001'),
  ('report-media', '36000000-0000-4000-8000-000000000001/36200000-0000-4000-8000-000000000001/old.jpg',
   '36000000-0000-4000-8000-000000000001');
insert into public.report_media (report_id, storage_path, mime_type, size_bytes, uploaded_by) values
  ('36100000-0000-4000-8000-000000000001', '36200000-0000-4000-8000-000000000001/1.jpg', 'image/jpeg', 2048,
   '36000000-0000-4000-8000-000000000001'),
  ('36100000-0000-4000-8000-000000000001',
   '36000000-0000-4000-8000-000000000001/36200000-0000-4000-8000-000000000001/old.jpg', 'image/jpeg', 2048,
   '36000000-0000-4000-8000-000000000001');

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '36000000-0000-4000-8000-' || p_user, 'role', 'authenticated')::text, true)
$$;

set local role authenticated;
select pg_temp.login('0000000000a1');
select public.route_report('36100000-0000-4000-8000-000000000001', '{980}');
reset role;

-------------------------------------------------------------------------------
-- Result columns of the resident and office functions
-------------------------------------------------------------------------------
select is(
  (select count(distinct p.proname)::int from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('nearby_reports', 'similar_reports', 'office_reports', 'office_status_counts', 'my_route_detail')),
  5, 'the five functions exist');
select is(
  (select count(*)::int
   from pg_proc p, unnest(p.proargnames, p.proargmodes::text[]) as a(name, mode)
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('nearby_reports', 'similar_reports', 'office_reports', 'office_status_counts', 'my_route_detail')
     and a.mode in ('o', 't')
     and (a.name in ('reporter_id', 'display_name', 'phone', 'uploaded_by', 'user_id', 'profile_id')
          or a.name like '%reporter%')),
  0, 'none of them returns reporter_id, display_name, phone, uploaded_by, or any reporter column');
select hasnt_column('public', 'profiles', 'phone', 'profiles stores no phone number');
select hasnt_column('public', 'reports', 'phone', 'reports store no phone number');

-------------------------------------------------------------------------------
-- Office staff
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('0000000000f1');
select is((select count(*)::int from public.office_reports()), 1, 'the office sees its routed report');
select is(
  (select count(*)::int from public.office_reports() o, jsonb_object_keys(to_jsonb(o)) k
   where k like '%reporter%' or k in ('display_name', 'phone', 'uploaded_by')),
  0, 'office_reports() rows have no reporter keys');
select is(
  (select count(*)::int from public.office_reports() o
   where to_jsonb(o)::text like '%36000000-0000-4000-8000-000000000001%' or to_jsonb(o)::text like '%Privacy Reporter%'),
  0, 'office_reports() rows contain neither the reporter''s id nor name');
select is(
  (select count(*)::int from public.my_route_detail('36100000-0000-4000-8000-000000000001') d
   where to_jsonb(d)::text like '%36000000-0000-4000-8000-000000000001%'),
  0, 'my_route_detail() does not contain the reporter''s id');
select is(
  (select count(*)::int from public.office_status_counts() c
   where to_jsonb(c)::text like '%36000000-0000-4000-8000-000000000001%'),
  0, 'office_status_counts() does not contain the reporter''s id');
select throws_ok($$select reporter_id from public.reports$$, '42501', null,
  'office staff cannot select reports.reporter_id');
select throws_ok($$select * from public.reports$$, '42501', null,
  'office staff cannot select every column of reports');
select is(
  (select count(*)::int from public.reports where id = '36100000-0000-4000-8000-000000000001' and description is not null),
  1, 'the office report detail columns are still readable');
select throws_ok($$select uploaded_by from public.report_media$$, '42501', null,
  'office staff cannot select report_media.uploaded_by');
select results_eq(
  $$select storage_path from public.report_media where report_id = '36100000-0000-4000-8000-000000000001'$$,
  $$values ('36200000-0000-4000-8000-000000000001/1.jpg'::text)$$,
  'the office gets only evidence paths without a user id');
select results_eq(
  $$select name from storage.objects where bucket_id = 'report-media' and name like '%36200000-0000-4000-8000-000000000001%'$$,
  $$values ('36200000-0000-4000-8000-000000000001/1.jpg'::text)$$,
  'the office can read only evidence files without a user id');
select is((select count(*)::int from public.profiles where id = '36000000-0000-4000-8000-000000000001'), 0,
  'office staff cannot read the reporter''s profile');
select throws_ok($$select public.admin_report_reporter('36100000-0000-4000-8000-000000000001')$$,
  '42501', 'Only admins can see who sent a report', 'office staff cannot ask who sent a report');
reset role;

-------------------------------------------------------------------------------
-- Residents
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('000000000002');
select ok((select count(*) from public.nearby_reports()) >= 1, 'the neighbor sees the report on the map');
select is(
  (select count(*)::int from public.nearby_reports() n
   where to_jsonb(n)::text like '%36000000-0000-4000-8000-000000000001%' or to_jsonb(n)::text like '%Privacy Reporter%'),
  0, 'nearby_reports() contains neither the reporter''s id nor name');
select ok((select count(*) from public.similar_reports(13.88, 121.03, '{fire}', 6::smallint)) >= 1,
  'the neighbor gets the similar report warning');
select is(
  (select count(*)::int from public.similar_reports(13.88, 121.03, '{fire}', 6::smallint) s
   where to_jsonb(s)::text like '%36000000-0000-4000-8000-000000000001%' or to_jsonb(s)::text like '%Privacy Reporter%'),
  0, 'similar_reports() contains neither the reporter''s id nor name');
select throws_ok($$select reporter_id from public.reports$$, '42501', null,
  'residents cannot select reports.reporter_id');
select throws_ok($$select public.admin_report_reporter('36100000-0000-4000-8000-000000000001')$$,
  '42501', 'Only admins can see who sent a report', 'residents cannot ask who sent a report');
select is((select count(*)::int from storage.objects where bucket_id = 'report-media' and name like '%36200000-0000-4000-8000-000000000001%'),
  0, 'other residents cannot read the evidence');
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('report-media', '36200000-0000-4000-8000-000000000002/1.jpg')$$,
  '42501', null, 'a resident cannot upload into another resident''s report folder');
reset role;

-- The reporter
set local role authenticated;
select pg_temp.login('000000000001');
select is((select count(*)::int from storage.objects where bucket_id = 'report-media' and name like '%36200000-0000-4000-8000-000000000001%'),
  2, 'the reporter reads their evidence in both formats');
select lives_ok(
  $$insert into storage.objects (bucket_id, name) values ('report-media', '36200000-0000-4000-8000-000000000002/1.jpg')$$,
  'the reporter uploads into the report''s folder (no user id in the path)');
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values
    ('report-media', '36000000-0000-4000-8000-000000000001/36200000-0000-4000-8000-000000000002/2.jpg')$$,
  '42501', null, 'the older path with the user id is no longer accepted');
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values ('report-media', '36200000-0000-4000-8000-000000000001/2.jpg')$$,
  '42501', null, 'no uploads once the report is routed');
select lives_ok(
  $$insert into public.report_media (report_id, storage_path, mime_type, size_bytes)
    values ('36100000-0000-4000-8000-000000000002', '36200000-0000-4000-8000-000000000002/1.jpg', 'image/jpeg', 2048)$$,
  'the reporter records the photo with the new path');
select throws_ok(
  $$insert into public.report_media (report_id, storage_path, mime_type, size_bytes)
    values ('36100000-0000-4000-8000-000000000002',
            '36000000-0000-4000-8000-000000000001/36200000-0000-4000-8000-000000000002/3.jpg', 'image/jpeg', 2048)$$,
  '42501', null, 'a media row with the older path is refused');
select throws_ok(
  $$insert into public.report_media (report_id, storage_path, mime_type, size_bytes)
    values ('36100000-0000-4000-8000-000000000002', '36200000-0000-4000-8000-000000000001/9.jpg', 'image/jpeg', 2048)$$,
  '42501', null, 'a media row in another report''s folder is refused');
reset role;

-------------------------------------------------------------------------------
-- Administrators
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('0000000000a1');
select is(public.admin_report_reporter('36100000-0000-4000-8000-000000000001'), 'Privacy Reporter',
  'admins see who sent the report');
select is((select count(*)::int from public.report_media where report_id = '36100000-0000-4000-8000-000000000001'), 2,
  'admins see every evidence row');
select is((select count(*)::int from storage.objects where bucket_id = 'report-media' and name like '%36200000-0000-4000-8000-000000000001%'),
  2, 'admins read evidence in both formats');
select throws_ok($$select reporter_id from public.reports$$, '42501', null,
  'even admins read the reporter only through admin_report_reporter()');
reset role;

set local role anon;
select throws_ok($$select public.admin_report_reporter('36100000-0000-4000-8000-000000000001')$$,
  '42501', null, 'anonymous visitors cannot call admin_report_reporter()');
reset role;

select * from finish();
rollback;
