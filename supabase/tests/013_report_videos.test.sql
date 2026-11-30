-- Batch 3: video evidence. Bucket limits, accepted formats, one video per
-- report, the 60-second duration rule, uploads only for one's own open
-- report, and who can read videos.
begin;
create extension if not exists pgtap with schema extensions;

select plan(24);

insert into auth.users (id, email, raw_user_meta_data) values
  ('e1000000-0000-4000-8000-000000000001', 'vid.a@example.test',
   '{"display_name":"Video A","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('e1000000-0000-4000-8000-000000000002', 'vid.b@example.test',
   '{"display_name":"Video B","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('e1000000-0000-4000-8000-000000000003', 'vid.unverified@example.test',
   '{"display_name":"Video Unverified","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}');
insert into auth.users (id, email, raw_app_meta_data) values
  ('e1000000-0000-4000-8000-000000000009', 'vid.admin@example.test', '{"cc_role":"admin"}');
update public.profiles set verification_status = 'approved'
where id in ('e1000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000002');

insert into public.reports (id, client_uuid, reporter_id, description, lat, lng) values
  ('e2000000-0000-4000-8000-000000000001', 'e3000000-0000-4000-8000-000000000001',
   'e1000000-0000-4000-8000-000000000001', 'Open report for video tests.', 13.88, 121.03),
  ('e2000000-0000-4000-8000-000000000002', 'e3000000-0000-4000-8000-000000000002',
   'e1000000-0000-4000-8000-000000000001', 'Routed report for video tests.', 13.88, 121.03);
insert into public.report_categories (report_id, category, position) values
  ('e2000000-0000-4000-8000-000000000001', 'flood', 1),
  ('e2000000-0000-4000-8000-000000000002', 'flood', 1);
-- Route the second report (accepted and sent to an office).
insert into public.report_routes (report_id, office_id)
values ('e2000000-0000-4000-8000-000000000002', (select min(id) from public.offices));
update public.reports set review_status = 'accepted' where id = 'e2000000-0000-4000-8000-000000000002';

-------------------------------------------------------------------------------
-- Bucket
-------------------------------------------------------------------------------
select results_eq(
  $$select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'report-videos'$$,
  $$values (false, 52428800::bigint, array['video/mp4', 'video/quicktime', 'video/webm'])$$,
  'report videos: private bucket, 50 MB per file, MP4/MOV/WebM only');
select is(
  (select count(*)::int from pg_policies
   where schemaname = 'storage' and tablename = 'objects' and cmd in ('UPDATE', 'DELETE', 'ALL')
     and (qual like '%report-videos%' or with_check like '%report-videos%')),
  0, 'uploaded videos cannot be overwritten or deleted through the API');
select has_column('public', 'report_media', 'media_type', 'report_media records whether a file is a photo or a video');

-------------------------------------------------------------------------------
-- Storage upload rules (as the API role)
-------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"e1000000-0000-4000-8000-000000000001","role":"authenticated"}';
select lives_ok(
  $$insert into storage.objects (bucket_id, name) values
    ('report-videos', 'e1000000-0000-4000-8000-000000000001/e3000000-0000-4000-8000-000000000001/video.mp4')$$,
  'a verified resident can upload a video for their own open report');
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values
    ('report-videos', 'e1000000-0000-4000-8000-000000000001/e3000000-0000-4000-8000-000000000001/video2.mp4')$$,
  '42501', null, 'a second video for the same report is rejected');
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values
    ('report-videos', 'e1000000-0000-4000-8000-000000000001/e3000000-0000-4000-8000-000000000002/video.mp4')$$,
  '42501', null, 'a video cannot be added once the report is routed');
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values
    ('report-videos', 'e1000000-0000-4000-8000-000000000001/' || gen_random_uuid() || '/video.mp4')$$,
  '42501', null, 'a video cannot be uploaded for a report that does not exist');
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values
    ('report-videos', 'e1000000-0000-4000-8000-000000000002/e3000000-0000-4000-8000-000000000001/video.mp4')$$,
  '42501', null, 'a video cannot be uploaded into another user''s folder');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub":"e1000000-0000-4000-8000-000000000002","role":"authenticated"}';
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values
    ('report-videos', 'e1000000-0000-4000-8000-000000000002/e3000000-0000-4000-8000-000000000001/video.mp4')$$,
  '42501', null, 'a resident cannot attach a video to someone else''s report');
select is(
  (select count(*)::int from storage.objects where bucket_id = 'report-videos'),
  0, 'other residents cannot see someone else''s videos');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub":"e1000000-0000-4000-8000-000000000003","role":"authenticated"}';
select throws_ok(
  $$insert into storage.objects (bucket_id, name) values
    ('report-videos', 'e1000000-0000-4000-8000-000000000003/e3000000-0000-4000-8000-000000000001/video.mp4')$$,
  '42501', null, 'unverified residents cannot upload videos');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub":"e1000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(
  (select count(*)::int from storage.objects where bucket_id = 'report-videos'),
  1, 'the reporter can read their own video');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub":"e1000000-0000-4000-8000-000000000009","role":"authenticated"}';
select is(
  (select count(*)::int from storage.objects where bucket_id = 'report-videos'
     and name like 'e1000000-0000-4000-8000-000000000001/%'),
  1, 'admins can read report videos');
reset role;

set local role anon;
set local request.jwt.claims to '{"role":"anon"}';
select is((select count(*)::int from storage.objects where bucket_id = 'report-videos'), 0,
  'anonymous visitors cannot see any report video');
reset role;

-------------------------------------------------------------------------------
-- report_media rows for videos (as the reporter)
-------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"e1000000-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok(
  $$insert into public.report_media (report_id, storage_path, mime_type, size_bytes, media_type, duration_seconds)
    values ('e2000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001/e3000000-0000-4000-8000-000000000001/long.mp4',
            'video/mp4', 1000000, 'video', 61)$$,
  '23514', null, 'a video longer than 60 seconds is rejected');
select throws_ok(
  $$insert into public.report_media (report_id, storage_path, mime_type, size_bytes, media_type, duration_seconds)
    values ('e2000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001/e3000000-0000-4000-8000-000000000001/nolength.mp4',
            'video/mp4', 1000000, 'video', null)$$,
  '23514', null, 'a video must have a recorded duration');
select throws_ok(
  $$insert into public.report_media (report_id, storage_path, mime_type, size_bytes, media_type, duration_seconds)
    values ('e2000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001/e3000000-0000-4000-8000-000000000001/huge.mp4',
            'video/mp4', 52428801, 'video', 30)$$,
  '23514', null, 'a video larger than 50 MB is rejected');
select throws_ok(
  $$insert into public.report_media (report_id, storage_path, mime_type, size_bytes, media_type, duration_seconds)
    values ('e2000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001/e3000000-0000-4000-8000-000000000001/clip.avi',
            'video/x-msvideo', 1000000, 'video', 30)$$,
  '23514', null, 'video formats other than MP4, MOV, and WebM are rejected');
select throws_ok(
  $$insert into public.report_media (report_id, storage_path, mime_type, size_bytes, media_type)
    values ('e2000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001/e3000000-0000-4000-8000-000000000001/photo.mp4',
            'video/mp4', 1000000, 'photo')$$,
  '23514', null, 'a video file cannot be recorded as a photo');
select lives_ok(
  $$insert into public.report_media (report_id, storage_path, mime_type, size_bytes, media_type, duration_seconds)
    values ('e2000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001/e3000000-0000-4000-8000-000000000001/video.mov',
            'video/quicktime', 20000000, 'video', 30)$$,
  'a 30-second MOV video of 20 MB is accepted');
select throws_ok(
  $$insert into public.report_media (report_id, storage_path, mime_type, size_bytes, media_type, duration_seconds)
    values ('e2000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001/e3000000-0000-4000-8000-000000000001/second.webm',
            'video/webm', 1000000, 'video', 10)$$,
  '23514', 'A report can have at most 1 video', 'only one video per report is recorded');
select lives_ok(
  $$insert into public.report_media (report_id, storage_path, mime_type, size_bytes)
    values ('e2000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001/e3000000-0000-4000-8000-000000000001/1.jpg',
            'image/jpeg', 200000)$$,
  'photos can still be added next to the video (photo is the default type)');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub":"e1000000-0000-4000-8000-000000000002","role":"authenticated"}';
select is(
  (select count(*)::int from public.report_media where report_id = 'e2000000-0000-4000-8000-000000000001'),
  0, 'other residents cannot see the report''s media records');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub":"e1000000-0000-4000-8000-000000000009","role":"authenticated"}';
select results_eq(
  $$select media_type, duration_seconds from public.report_media
    where report_id = 'e2000000-0000-4000-8000-000000000001' order by media_type$$,
  $$values ('photo', null::numeric), ('video', 30.0::numeric)$$,
  'admins see each file''s type and the video''s duration');
reset role;

select * from finish();
rollback;
