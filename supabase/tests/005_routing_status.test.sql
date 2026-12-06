-- Centralized review and routing (admin side): admin-only RPCs, accepting
-- by routing, validated review decisions with reasons, the derived overall
-- status, report_route_history, the resident timeline, and audit_log.
-- Multi-office work and office actions are tested in 014_report_routes.
begin;
create extension if not exists pgtap with schema extensions;

select plan(31);

insert into auth.users (id, email, raw_user_meta_data) values
  ('70000000-0000-4000-8000-000000000001', 'rs.resident@example.test',
   '{"display_name":"Routing Resident","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}');
update public.profiles set verification_status = 'approved' where id = '70000000-0000-4000-8000-000000000001';

insert into public.offices (id, code, name, handles_type, handles_categories, is_active) overriding system value values
  (900, 'TSTA', 'Test Office A', 'emergency', '{fire}', true),
  (901, 'TSTOFF', 'Inactive Office', 'emergency', '{fire}', false),
  (902, 'TSTB', 'Test Office B', 'community_issue', '{road}', true);

insert into auth.users (id, email, raw_app_meta_data) values
  ('70000000-0000-4000-8000-000000000009', 'rs.admin@example.test', '{"cc_role":"admin"}'),
  ('70000000-0000-4000-8000-000000000008', 'rs.staff@example.test', '{"cc_role":"office_staff","cc_office_id":"902"}');

insert into public.reports (id, client_uuid, reporter_id, description, lat, lng) values
  ('71000000-0000-4000-8000-000000000001', '72000000-0000-4000-8000-000000000001',
   '70000000-0000-4000-8000-000000000001', 'Grass fire spreading behind the school.', 13.91, 121.05),
  ('71000000-0000-4000-8000-000000000002', '72000000-0000-4000-8000-000000000002',
   '70000000-0000-4000-8000-000000000001', 'Report that will be rejected as invalid.', 13.91, 121.05);
insert into public.report_categories (report_id, category, position) values
  ('71000000-0000-4000-8000-000000000001', 'fire', 1),
  ('71000000-0000-4000-8000-000000000002', 'road', 1);

-------------------------------------------------------------------------------
-- Non-admins
-------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"70000000-0000-4000-8000-000000000001","role":"authenticated"}';
select throws_ok($$select public.route_report('71000000-0000-4000-8000-000000000001', '{900}')$$,
  '42501', null, 'a resident cannot route reports');
select throws_ok($$select public.review_report('71000000-0000-4000-8000-000000000001', 'accepted')$$,
  '42501', null, 'a resident cannot review reports');
select throws_ok($$select * from public.preview_triage('sunog')$$,
  '42501', null, 'a resident cannot use the triage preview');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub":"70000000-0000-4000-8000-000000000008","role":"authenticated"}';
select throws_ok($$select public.route_report('71000000-0000-4000-8000-000000000001', '{902}')$$,
  '42501', null, 'office staff cannot route reports');
select is((select count(*)::int from public.reports where id = '71000000-0000-4000-8000-000000000001'),
  0, 'office staff cannot see unrouted reports');
reset role;

-------------------------------------------------------------------------------
-- Admin: routing
-------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"70000000-0000-4000-8000-000000000009","role":"authenticated"}';

select throws_ok($$select public.route_report('71000000-0000-4000-8000-000000000001', '{901}')$$,
  '22023', 'Choose an active office', 'routing to an inactive office is rejected');
select throws_ok($$select public.route_report('71000000-0000-4000-8000-000000000001', '{}')$$,
  '22023', 'Choose at least one office', 'routing needs at least one office');
select throws_ok($$update public.reports set status = 'resolved' where id = '71000000-0000-4000-8000-000000000001'$$,
  '42501', null, 'admins cannot update reports directly, bypassing the RPCs');

select lives_ok($$select public.route_report('71000000-0000-4000-8000-000000000001', '{900}', 'Nearest station')$$,
  'an admin can route a pending report to an office');
select results_eq(
  $$select status::text, review_status::text, office_ids from public.reports where id = '71000000-0000-4000-8000-000000000001'$$,
  $$values ('routed', 'accepted', '{900}'::smallint[])$$,
  'routing accepts the report and the overall status becomes routed');
select set_eq(
  $$select event, office_id::int, note, actor_id::text from public.report_route_history
    where report_id = '71000000-0000-4000-8000-000000000001'$$,
  $$values ('accepted', null::int, null::text, '70000000-0000-4000-8000-000000000009'),
           ('routed', 900, 'Nearest station', '70000000-0000-4000-8000-000000000009')$$,
  'routing writes report_route_history with the admin and the internal note');
select is(
  (select count(*)::int from public.audit_log
   where action = 'report.routed' and record_id = '71000000-0000-4000-8000-000000000001'
     and actor_id = '70000000-0000-4000-8000-000000000009'),
  1, 'routing writes audit_log with the acting admin');
select throws_ok($$select public.route_report('71000000-0000-4000-8000-000000000001', '{900}')$$,
  '22023', 'The report is already assigned to this office', 'routing to an office already working on it is rejected');
select lives_ok($$select public.route_report('71000000-0000-4000-8000-000000000001', '{902}')$$,
  'an admin can add a second office');
select is((select office_ids from public.reports where id = '71000000-0000-4000-8000-000000000001'),
  '{900,902}'::smallint[], 'both offices are on the report');
select results_eq(
  $$select note from public.report_status_history
    where report_id = '71000000-0000-4000-8000-000000000001' and status = 'routed' order by id$$,
  $$values ('Sent to Test Office A.'), ('Sent to Test Office B.')$$,
  'the resident timeline shows each office, not the internal note');
reset role;

update public.reports set status = 'resolved' where id = '71000000-0000-4000-8000-000000000001';
select is((select status::text from public.reports where id = '71000000-0000-4000-8000-000000000001'),
  'routed', 'the overall status cannot be set by hand: it is derived from the review and the routes');

-------------------------------------------------------------------------------
-- Admin: review decisions
-------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"70000000-0000-4000-8000-000000000009","role":"authenticated"}';

select throws_ok($$select public.review_report('71000000-0000-4000-8000-000000000002', 'rejected')$$,
  '22023', null, 'rejecting without a reason is rejected');
select lives_ok($$select public.review_report('71000000-0000-4000-8000-000000000002', 'rejected', 'Not an incident')$$,
  'an admin can reject a report with a reason');
select results_eq(
  $$select status::text, review_reason from public.reports where id = '71000000-0000-4000-8000-000000000002'$$,
  $$values ('rejected', 'Not an incident')$$,
  'the report is rejected and keeps the reason for the reporter');
select is(
  (select note from public.report_status_history where report_id = '71000000-0000-4000-8000-000000000002' and status = 'rejected'),
  'Not an incident', 'the rejection reason appears on the resident timeline');
select throws_ok($$select public.route_report('71000000-0000-4000-8000-000000000002', '{900}')$$,
  '22023', 'Closed reports cannot be routed. Reopen the report first.', 'rejected reports cannot be routed');
select throws_ok($$select public.review_report('71000000-0000-4000-8000-000000000002', 'accepted')$$,
  '22023', null, 'a rejected report cannot be accepted without reopening it first');
select throws_ok($$select public.review_report('71000000-0000-4000-8000-000000000002', 'pending')$$,
  '22023', null, 'reopening without a reason is rejected');
select lives_ok($$select public.review_report('71000000-0000-4000-8000-000000000002', 'pending', 'Checked again')$$,
  'an admin can reopen a rejected report with a reason');
select results_eq(
  $$select status::text, review_status::text, review_reason from public.reports where id = '71000000-0000-4000-8000-000000000002'$$,
  $$values ('submitted', 'pending', null::text)$$,
  'reopening returns the report to the review queue');
select lives_ok($$select public.review_report('71000000-0000-4000-8000-000000000002', 'accepted')$$,
  'an admin can accept a report without routing it');
select is((select status::text from public.reports where id = '71000000-0000-4000-8000-000000000002'),
  'accepted', 'an accepted report without offices waits in the admin queue');
select is(
  (select count(*)::int from public.audit_log where action = 'report.reviewed' and record_id = '71000000-0000-4000-8000-000000000002'),
  3, 'every review decision is written to audit_log');
reset role;

-------------------------------------------------------------------------------
-- Office staff see reports routed to their office, and only their own history
-------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"70000000-0000-4000-8000-000000000008","role":"authenticated"}';
select is((select count(*)::int from public.reports where id = '71000000-0000-4000-8000-000000000001'),
  1, 'office staff see a report once it is routed to their office');
select is(
  (select count(*)::int from public.report_route_history
   where report_id = '71000000-0000-4000-8000-000000000001' and office_id is distinct from 902),
  0, 'office staff see only their own office''s history rows');
reset role;

select * from finish();
rollback;
