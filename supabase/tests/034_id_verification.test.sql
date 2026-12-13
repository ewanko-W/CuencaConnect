-- Resident ID verification: accepted ID types, the id_verifications table
-- (no ID number; one pending row; a rejection needs a reason), the private
-- id-documents bucket (own-folder uploads only; nobody reads it), the
-- submit and review RPCs, the admin lists, the audited image view, the
-- 7-day purge (the row is kept), and the resident's notifications.
begin;
create extension if not exists pgtap with schema extensions;

select plan(89);

insert into auth.users (id, email, raw_user_meta_data) values
  ('34000000-0000-4000-8000-000000000001', 'idv.one@example.test',
   '{"display_name":"Idv Resident One","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('34000000-0000-4000-8000-000000000002', 'idv.two@example.test',
   '{"display_name":"Idv Resident Two","barangay_id":"9","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('34000000-0000-4000-8000-000000000003', 'idv.old@example.test',
   '{"display_name":"Idv Old Consent","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('34000000-0000-4000-8000-000000000004', 'idv.four@example.test',
   '{"display_name":"Idv Resident Four","barangay_id":"14","consent_given":"true","consent_version":"2026-12-v3"}');
insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
  ('34000000-0000-4000-8000-0000000000a1', 'idv.admin@example.test', '{"cc_role":"admin"}', '{"display_name":"Idv Admin"}'),
  ('34000000-0000-4000-8000-0000000000f1', 'idv.bfp@example.test', '{"cc_role":"office_staff","cc_office_id":"2"}', '{}');
-- Resident three accepted an older privacy notice.
update public.profiles set consent_version = '2026-11-v2' where id = '34000000-0000-4000-8000-000000000003';

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '34000000-0000-4000-8000-' || p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.uid(p_user text) returns text language sql as $$
  select '34000000-0000-4000-8000-' || p_user
$$;
-- The caller's view of a resident's latest verification (RLS applies).
create function pg_temp.vid(p_user text) returns uuid language sql as $$
  select id from public.id_verifications where user_id = ('34000000-0000-4000-8000-' || p_user)::uuid
  order by submitted_at desc, reviewed_at desc nulls first limit 1
$$;
create function pg_temp.upload(p_name text) returns void language sql as $$
  insert into storage.objects (bucket_id, name, owner) values ('id-documents', p_name, auth.uid())
$$;
create function pg_temp.cron_job_exists() returns boolean language plpgsql as $$
begin
  if to_regnamespace('cron') is null then return null; end if;
  return exists (select 1 from cron.job where jobname = 'purge-id-images' and command like '%purge_id_images%');
end;
$$;

-------------------------------------------------------------------------------
-- Schema
-------------------------------------------------------------------------------
select is(
  (select count(*)::int from information_schema.columns
   where table_schema = 'public' and table_name = 'id_verifications'
     and column_name ~* '(number|id_no|_no$|^no_|num)'),
  0, 'id_verifications has no column for the ID number');
select ok(
  (select bool_and(relrowsecurity) from pg_class
   where oid in ('public.id_verifications'::regclass, 'public.accepted_id_types'::regclass,
                 'public.verification_notifications'::regclass, 'public.verification_push_deliveries'::regclass)),
  'Row Level Security is enabled on the verification tables');
select results_eq(
  $$select name from public.accepted_id_types order by sort_order$$,
  $$values ('PhilSys National ID'), ('Driver''s License'), ('UMID'), ('Passport'), ('Postal ID'),
           ('Voter''s ID'), ('Senior Citizen ID'), ('Student ID')$$,
  'the accepted ID types are seeded in order');
select results_eq(
  $$select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'id-documents'$$,
  $$values (false, 5242880::bigint, array['image/jpeg', 'image/png', 'image/webp'])$$,
  'ID images: private bucket, 5 MB per file, JPEG/PNG/WebP only');
select is(
  (select count(*)::int from pg_policies
   where schemaname = 'storage' and tablename = 'objects' and cmd <> 'INSERT'
     and (coalesce(qual, '') like '%id-documents%' or coalesce(with_check, '') like '%id-documents%')),
  0, 'no policy lets anyone read, replace, or delete ID images through the API');

-------------------------------------------------------------------------------
-- Accepted ID types
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('0000000000a1');
select lives_ok(
  $$update public.accepted_id_types set is_active = false where name = 'Student ID'$$,
  'an admin deactivates an ID type');
select lives_ok(
  $$insert into public.accepted_id_types (name, sort_order) values ('Barangay ID (Test)', 90)$$,
  'an admin adds an ID type');
select is((select count(*)::int from public.accepted_id_types), 9, 'admins see inactive ID types too');
reset role;
select is(
  (select count(*)::int from public.audit_log
   where action in ('accepted_id_types.update', 'accepted_id_types.insert')
     and actor_id = '34000000-0000-4000-8000-0000000000a1'),
  2, 'admin changes to the ID types are audited');
set local role authenticated;
select pg_temp.login('000000000001');
select is((select count(*)::int from public.accepted_id_types), 8, 'residents see only active ID types');
select throws_ok(
  $$insert into public.accepted_id_types (name) values ('Fake ID')$$,
  '42501', null, 'residents cannot add ID types');

-------------------------------------------------------------------------------
-- The private bucket
-------------------------------------------------------------------------------
select lives_ok(
  format($$select pg_temp.upload(%L)$$, pg_temp.uid('000000000001') || '/front-1.jpg'),
  'an unverified resident uploads an ID image into their own folder');
select lives_ok(
  format($$select pg_temp.upload(%L)$$, pg_temp.uid('000000000001') || '/back-1.jpg'),
  'and a back image');
select throws_ok(
  format($$select pg_temp.upload(%L)$$, pg_temp.uid('000000000002') || '/front-x.jpg'),
  '42501', null, 'a resident cannot upload into another resident''s folder');
select throws_ok(
  format($$select pg_temp.upload(%L)$$, pg_temp.uid('000000000001') || '/nested/front.jpg'),
  '42501', null, 'uploads must sit directly in the resident''s folder');
select pg_temp.login('0000000000f1');
select throws_ok(
  format($$select pg_temp.upload(%L)$$, pg_temp.uid('0000000000f1') || '/front.jpg'),
  '42501', null, 'office staff cannot upload ID images');
select pg_temp.login('000000000003');
select throws_ok(
  format($$select pg_temp.upload(%L)$$, pg_temp.uid('000000000003') || '/front.jpg'),
  '42501', null, 'a resident with an old privacy notice cannot upload ID images');
select pg_temp.login('000000000002');
select lives_ok(
  format($$select pg_temp.upload(%L)$$, pg_temp.uid('000000000002') || '/front-a.jpg'),
  'a second resident uploads an ID image');
select pg_temp.login('000000000004');
select lives_ok(
  format($$select pg_temp.upload(%L)$$, pg_temp.uid('000000000004') || '/front-b.jpg'),
  'a third resident uploads an ID image');

select pg_temp.login('000000000001');
select is((select count(*)::int from storage.objects where bucket_id = 'id-documents'), 0,
  'a resident cannot read any ID image, not even their own');
select results_eq(
  $$with d as (delete from storage.objects where bucket_id = 'id-documents' returning 1) select count(*)::int from d$$,
  $$values (0)$$, 'a resident cannot delete ID images');
select pg_temp.login('0000000000a1');
select is((select count(*)::int from storage.objects where bucket_id = 'id-documents'), 0,
  'admins cannot read the bucket directly either');
reset role;
select is((select count(*)::int from storage.objects where bucket_id = 'id-documents'), 4,
  'the uploaded images are still there');

-------------------------------------------------------------------------------
-- submit_verification
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('000000000003');
select throws_ok(
  $$select public.submit_verification(1::smallint, 'x/front.jpg')$$,
  '42501', 'Accept the updated privacy notice first', 'the current privacy notice is required');
select pg_temp.login('0000000000f1');
select throws_ok(
  $$select public.submit_verification(1::smallint, 'x/front.jpg')$$,
  '42501', 'Only residents can submit an ID for verification', 'office staff cannot submit an ID');
select pg_temp.login('000000000001');
select throws_ok(
  format($$select public.submit_verification(8::smallint, %L)$$, pg_temp.uid('000000000001') || '/front-1.jpg'),
  '22023', 'Choose a valid ID type.', 'an inactive ID type is refused');
select throws_ok(
  format($$select public.submit_verification(1::smallint, %L)$$, pg_temp.uid('000000000001') || '/missing.jpg'),
  '22023', 'The ID photo was not uploaded. Please try again.', 'a file that was not uploaded is refused');
select throws_ok(
  format($$select public.submit_verification(1::smallint, %L)$$, pg_temp.uid('000000000002') || '/front-a.jpg'),
  '22023', 'The ID photo was not uploaded. Please try again.', 'another resident''s file is refused');
select throws_ok(
  $$insert into public.id_verifications (user_id, id_type_id, front_path)
    values (auth.uid(), 1, auth.uid()::text || '/front-1.jpg')$$,
  '42501', null, 'residents cannot insert verification rows directly');
select lives_ok(
  format($$select public.submit_verification(1::smallint, %L, %L)$$,
         pg_temp.uid('000000000001') || '/front-1.jpg', pg_temp.uid('000000000001') || '/back-1.jpg'),
  'a resident submits the front and back of an ID');
reset role;
select results_eq(
  $$select v.status::text, p.verification_status::text
    from public.id_verifications v join public.profiles p on p.id = v.user_id
    where v.user_id = '34000000-0000-4000-8000-000000000001'$$,
  $$values ('pending', 'pending')$$, 'the request and the profile are pending');
select is(
  (select count(*)::int from public.audit_log
   where action = 'id_verification.submitted' and actor_id = '34000000-0000-4000-8000-000000000001'),
  1, 'the submission is audited');
select throws_ok(
  $$insert into public.id_verifications (user_id, id_type_id, front_path)
    values ('34000000-0000-4000-8000-000000000001', 2, '34000000-0000-4000-8000-000000000001/other.jpg')$$,
  '23505', null, 'a resident cannot have two pending verifications');

set local role authenticated;
select pg_temp.login('000000000001');
select throws_ok(
  format($$select public.submit_verification(2::smallint, %L)$$, pg_temp.uid('000000000001') || '/front-1.jpg'),
  '22023', 'Your ID is already being reviewed.', 'a second request is refused while one is pending');
select throws_ok(
  format($$select pg_temp.upload(%L)$$, pg_temp.uid('000000000001') || '/front-9.jpg'),
  '42501', null, 'no uploads while a verification is pending');
select throws_ok(
  $$update public.id_verifications set status = 'approved'$$,
  '42501', null, 'a resident cannot change their verification');
select throws_ok(
  $$update public.profiles set verification_status = 'approved' where id = auth.uid()$$,
  '42501', null, 'a resident cannot set their own verification status');
select throws_ok(
  $$select front_path from public.id_verifications$$,
  '42501', null, 'the image paths are not readable through the API');
select results_eq(
  $$select status, id_type_name, rejection_reason from public.my_verification()$$,
  $$values ('pending', 'PhilSys National ID', null::text)$$,
  'the resident sees their own pending request');
select pg_temp.login('000000000002');
select is(
  (select count(*)::int from public.id_verifications where user_id = '34000000-0000-4000-8000-000000000001'),
  0, 'a resident cannot read another resident''s verification');

-------------------------------------------------------------------------------
-- review_verification
-------------------------------------------------------------------------------
select pg_temp.login('0000000000a1');
create temp table v1 as select pg_temp.vid('000000000001') as id;
grant select on v1 to authenticated, service_role;
select pg_temp.login('000000000002');
select throws_ok(
  $$select public.review_verification((select id from v1), 'approved')$$,
  '42501', 'Only admins can review ID verifications', 'residents cannot review verifications');
select pg_temp.login('0000000000f1');
select throws_ok(
  $$select public.review_verification((select id from v1), 'approved')$$,
  '42501', 'Only admins can review ID verifications', 'office staff cannot review verifications');
select pg_temp.login('0000000000a1');
select throws_ok(
  $$select public.review_verification((select id from v1), 'rejected', '   ')$$,
  '22023', 'A reason is required to reject a verification', 'rejecting needs a reason');
reset role;
select throws_ok(
  $$update public.id_verifications set status = 'rejected', reviewed_at = now() where id = (select id from v1)$$,
  '23514', null, 'the table itself refuses a rejection without a reason');

-- An admin's own request (inserted directly) cannot be reviewed by that admin.
insert into public.id_verifications (user_id, id_type_id, front_path)
values ('34000000-0000-4000-8000-0000000000a1', 1, '34000000-0000-4000-8000-0000000000a1/front.jpg');
set local role authenticated;
select pg_temp.login('0000000000a1');
select throws_ok(
  $$select public.review_verification(pg_temp.vid('0000000000a1'), 'approved')$$,
  '42501', 'You cannot review your own verification', 'self-review is refused');
reset role;
delete from public.id_verifications where user_id = '34000000-0000-4000-8000-0000000000a1';

set local role authenticated;
select pg_temp.login('0000000000a1');
select lives_ok(
  $$select public.review_verification((select id from v1), 'rejected', 'The photo is blurred. Please take a clearer photo.')$$,
  'an admin rejects a request with a reason');
reset role;
select results_eq(
  $$select v.status::text, v.rejection_reason, v.reviewed_by::text, v.reviewed_at is not null, p.verification_status::text
    from public.id_verifications v join public.profiles p on p.id = v.user_id where v.id = (select id from v1)$$,
  $$values ('rejected', 'The photo is blurred. Please take a clearer photo.', '34000000-0000-4000-8000-0000000000a1', true, 'rejected')$$,
  'the reason, reviewer, time, and profile status are recorded');
select results_eq(
  $$select new_data ->> 'status', new_data ->> 'reason' from public.audit_log
    where action = 'id_verification.rejected' and record_id = (select id from v1)::text$$,
  $$values ('rejected', 'The photo is blurred. Please take a clearer photo.')$$,
  'the rejection is audited with the reason');
select results_eq(
  $$select user_id::text, event from public.verification_notifications where verification_id = (select id from v1)$$,
  $$values ('34000000-0000-4000-8000-000000000001', 'rejected')$$,
  'the resident is notified of the decision');
set local role authenticated;
select pg_temp.login('0000000000a1');
select throws_ok(
  $$select public.review_verification((select id from v1), 'approved')$$,
  '22023', 'This verification was already reviewed.', 'a decided request cannot be reviewed again');
select pg_temp.login('000000000001');
select results_eq(
  $$select status, rejection_reason from public.my_verification()$$,
  $$values ('rejected', 'The photo is blurred. Please take a clearer photo.')$$,
  'the resident sees the reason');

-------------------------------------------------------------------------------
-- Submitting again after a rejection, and approval
-------------------------------------------------------------------------------
select lives_ok(
  format($$select pg_temp.upload(%L)$$, pg_temp.uid('000000000001') || '/front-2.jpg'),
  'after a rejection, the resident may upload again');
select throws_ok(
  format($$select public.submit_verification(1::smallint, %L)$$, pg_temp.uid('000000000001') || '/front-1.jpg'),
  '22023', 'Upload new photos of your ID for each request.', 'photos of an earlier request cannot be reused');
select lives_ok(
  format($$select public.submit_verification(2::smallint, %L)$$, pg_temp.uid('000000000001') || '/front-2.jpg'),
  'the resident submits again');
select pg_temp.login('0000000000a1');
create temp table v2 as select pg_temp.vid('000000000001') as id;
grant select on v2 to authenticated, service_role;
select lives_ok($$select public.review_verification((select id from v2), 'approved')$$, 'an admin approves the new request');
reset role;
select results_eq(
  $$select v.status::text, v.rejection_reason, p.verification_status::text
    from public.id_verifications v join public.profiles p on p.id = v.user_id where v.id = (select id from v2)$$,
  $$values ('approved', null::text, 'approved')$$, 'the resident is now verified');
set local role authenticated;
select pg_temp.login('000000000001');
select throws_ok(
  format($$select pg_temp.upload(%L)$$, pg_temp.uid('000000000001') || '/front-3.jpg'),
  '42501', null, 'a verified resident cannot upload ID images');
select throws_ok(
  format($$select public.submit_verification(1::smallint, %L)$$, pg_temp.uid('000000000001') || '/front-3.jpg'),
  '22023', 'Your account is already verified.', 'a verified resident cannot submit again');

-------------------------------------------------------------------------------
-- Admin lists and detail
-------------------------------------------------------------------------------
select pg_temp.login('000000000004');
select lives_ok(
  format($$select public.submit_verification(4::smallint, %L)$$, pg_temp.uid('000000000004') || '/front-b.jpg'),
  'resident four submits');
select pg_temp.login('000000000002');
select lives_ok(
  format($$select public.submit_verification(5::smallint, %L)$$, pg_temp.uid('000000000002') || '/front-a.jpg'),
  'resident two submits');
reset role;
update public.id_verifications set submitted_at = now() - interval '2 hours'
where user_id = '34000000-0000-4000-8000-000000000002';
set local role authenticated;
select pg_temp.login('0000000000a1');
select results_eq(
  $$select display_name, barangay_name, id_type_name, has_back from public.pending_verifications()$$,
  $$values ('Idv Resident Two', 'Ibabao', 'Postal ID', false),
           ('Idv Resident Four', 'Barangay 1 (Poblacion)', 'Passport', false)$$,
  'admins see the pending requests, oldest first');
select is(public.pending_verification_count(), 2, 'the pending count for the sidebar');
select results_eq(
  $$select status, has_back, reviewer_name, id_type_name from public.verification_detail((select id from v1))$$,
  $$values ('rejected', true, 'Idv Admin', 'PhilSys National ID')$$,
  'the detail shows the decision and the reviewer');
select ok(
  pg_get_function_result('public.pending_verifications()'::regprocedure) !~ 'path'
  and pg_get_function_result('public.verification_detail(uuid)'::regprocedure) !~ 'path',
  'the admin lists never return image paths');
select pg_temp.login('000000000002');
select throws_ok($$select * from public.pending_verifications()$$, '42501', null,
  'residents cannot list verifications');

-------------------------------------------------------------------------------
-- id_image_view (used by the id-image-url Edge Function)
-------------------------------------------------------------------------------
select throws_ok(
  $$select public.id_image_view((select id from v1), 'front')$$,
  '42501', 'Only admins can view ID images', 'residents cannot view ID images');
select pg_temp.login('0000000000a1');
select is(
  public.id_image_view(pg_temp.vid('000000000002'), 'front'),
  '34000000-0000-4000-8000-000000000002/front-a.jpg', 'an admin gets the path of the front image');
select is(
  public.id_image_view(pg_temp.vid('000000000002'), 'front'),
  '34000000-0000-4000-8000-000000000002/front-a.jpg', 'and again');
reset role;
select is(
  (select count(*)::int from public.audit_log
   where action = 'id_verification.image_viewed' and actor_id = '34000000-0000-4000-8000-0000000000a1'
     and new_data ->> 'side' = 'front'),
  2, 'each view writes one audit row');
set local role authenticated;
select pg_temp.login('0000000000a1');
select throws_ok(
  $$select public.id_image_view(pg_temp.vid('000000000002'), 'back')$$,
  'P0002', 'This verification has no back image', 'a missing back image is reported');
select throws_ok(
  $$select public.id_image_view(pg_temp.vid('000000000002'), 'side')$$,
  '22023', 'Choose the front or back image', 'only front or back');

-------------------------------------------------------------------------------
-- Purge: 7 days after the decision; the row is kept
-------------------------------------------------------------------------------
reset role;
update public.id_verifications set reviewed_at = now() - interval '8 days' where id = (select id from v1);
update public.id_verifications set reviewed_at = now() - interval '6 days' where id = (select id from v2);
insert into storage.objects (bucket_id, name, created_at) values
  ('id-documents', '34000000-0000-4000-8000-000000000004/orphan.jpg', now() - interval '2 days'),
  ('id-documents', '34000000-0000-4000-8000-000000000004/recent.jpg', now() - interval '1 hour');

select ok(
  not has_function_privilege('authenticated', 'public.id_images_due_for_purge()', 'execute')
  and not has_function_privilege('authenticated', 'public.mark_id_images_purged(uuid[])', 'execute')
  and not has_function_privilege('authenticated', 'public.purge_id_images()', 'execute'),
  'only the service role can run the purge functions');
set local role service_role;
select results_eq(
  $$select verification_id is not null, path from public.id_images_due_for_purge() order by path$$,
  $$values (true, '34000000-0000-4000-8000-000000000001/back-1.jpg'),
           (true, '34000000-0000-4000-8000-000000000001/front-1.jpg'),
           (false, '34000000-0000-4000-8000-000000000004/orphan.jpg')$$,
  'due: images decided over 7 days ago and uploads never submitted after 24 hours (not 6-day-old or pending ones)');
select is(public.mark_id_images_purged(array[(select id from v1)]), 0,
  'nothing is marked while the files still exist');
reset role;
-- The Edge Function deletes the files through the Storage API.
delete from storage.objects where bucket_id = 'id-documents'
  and name in ('34000000-0000-4000-8000-000000000001/front-1.jpg', '34000000-0000-4000-8000-000000000001/back-1.jpg',
               '34000000-0000-4000-8000-000000000004/orphan.jpg');
set local role service_role;
select is(public.mark_id_images_purged(array[(select id from v1), (select id from v2)]), 1,
  'the request whose files were deleted is marked; the 6-day-old one is not');
reset role;
select results_eq(
  $$select id_type_id::int, status::text, rejection_reason, reviewed_by::text, reviewed_at is not null,
           front_path, back_path, images_purged_at is not null
    from public.id_verifications where id = (select id from v1)$$,
  $$values (1, 'rejected', 'The photo is blurred. Please take a clearer photo.',
            '34000000-0000-4000-8000-0000000000a1', true, null::text, null::text, true)$$,
  'the row is kept (type, status, dates, reviewer) without the image paths');
select is(
  (select count(*)::int from public.audit_log
   where action = 'id_verification.images_purged' and record_id = (select id from v1)::text),
  1, 'the purge is audited');
set local role authenticated;
select pg_temp.login('0000000000a1');
select throws_ok(
  $$select public.id_image_view((select id from v1), 'front')$$,
  '55000', 'Image deleted after review', 'a purged image says it was deleted after review');
reset role;
select lives_ok($$select public.purge_id_images()$$, 'the daily purge call only raises a notice without pg_net and Vault');
select case when pg_temp.cron_job_exists() is null
  then skip('pg_cron is not installed in this database', 1)
  else ok(pg_temp.cron_job_exists(), 'pg_cron runs purge_id_images() daily') end;
update public.id_verifications set reviewed_at = now() - interval '9 days' where id = (select id from v2);
set local role authenticated;
select pg_temp.login('0000000000a1');
select is(public.id_image_purge_overdue(), 1, 'admins are warned when images are past the limit');

-------------------------------------------------------------------------------
-- Notifications
-------------------------------------------------------------------------------
select pg_temp.login('000000000001');
select results_eq(
  $$select event from public.verification_notifications order by created_at$$,
  $$values ('rejected'), ('approved')$$, 'the resident reads their own decision notifications');
select is(public.mark_verification_notifications_read(), 2, 'the resident marks them as read');
update public.verification_notifications set read_at = null;
select is((select count(*)::int from public.verification_notifications where read_at is null), 0,
  'read_at cannot be cleared');
select pg_temp.login('000000000002');
select is((select count(*)::int from public.verification_notifications), 0, 'other residents read none');
select pg_temp.login('0000000000a1');
select is((select count(*)::int from public.verification_notifications), 0, 'admins read none');
select pg_temp.login('0000000000f1');
select is((select count(*)::int from public.verification_notifications), 0, 'office staff read none');
reset role;

select is(
  array(select p.proname::text from pg_proc p
        where p.pronamespace = 'public'::regnamespace
          and p.proname in ('can_upload_id_image', 'my_verification', 'id_image_uploaded', 'submit_verification',
                            'mark_verification_notifications_read', 'review_verification', 'pending_verifications',
                            'verification_detail', 'pending_verification_count', 'id_image_purge_overdue',
                            'id_image_view', 'id_images_due_for_purge', 'mark_id_images_purged', 'purge_id_images',
                            'verification_push_recipients', 'record_verification_push_delivery')
          and has_function_privilege('anon', p.oid, 'execute')
        order by 1),
  '{}'::text[], 'anonymous visitors cannot call any verification function');
select is(
  array(select p.proname::text from pg_proc p
        where p.pronamespace = 'public'::regnamespace
          and p.proname in ('id_image_uploaded', 'verification_push_recipients', 'record_verification_push_delivery',
                            'notify_verification_push')
          and has_function_privilege('authenticated', p.oid, 'execute')
        order by 1),
  '{}'::text[], 'internal verification helpers are not callable by signed-in users');

select * from finish();
rollback;
