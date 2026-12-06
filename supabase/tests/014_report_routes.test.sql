-- Batch 4: one report, several offices. Per-office transitions, returns
-- with reasons, the derived overall status (including "all offices
-- returned"), reopening by adding an office, removing an office only while
-- it is new, access for returned and removed offices (reports and media),
-- hidden remarks and return reasons, the residents' RPCs, the append-only
-- history, critical reports for every admin, and audit_log.
begin;
create extension if not exists pgtap with schema extensions;

select plan(52);

insert into public.offices (id, code, name, handles_type, handles_categories) overriding system value values
  (950, 'TSTRA', 'Route Office A', 'emergency', '{fire}'),
  (951, 'TSTRB', 'Route Office B', 'emergency', '{fire}'),
  (952, 'TSTRC', 'Route Office C', 'emergency', '{fire}');

insert into auth.users (id, email, raw_user_meta_data) values
  ('f1000000-0000-4000-8000-000000000001', 'route.reporter@example.test',
   '{"display_name":"Route Reporter","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('f1000000-0000-4000-8000-000000000002', 'route.other@example.test',
   '{"display_name":"Route Other","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}');
update public.profiles set verification_status = 'approved'
where id in ('f1000000-0000-4000-8000-000000000001', 'f1000000-0000-4000-8000-000000000002');
insert into auth.users (id, email, raw_app_meta_data) values
  ('f1000000-0000-4000-8000-00000000000a', 'route.staff.a@example.test', '{"cc_role":"office_staff","cc_office_id":"950"}'),
  ('f1000000-0000-4000-8000-00000000000b', 'route.staff.b@example.test', '{"cc_role":"office_staff","cc_office_id":"951"}'),
  ('f1000000-0000-4000-8000-00000000000c', 'route.staff.c@example.test', '{"cc_role":"office_staff","cc_office_id":"952"}'),
  ('f1000000-0000-4000-8000-000000000009', 'route.admin@example.test', '{"cc_role":"admin"}'),
  ('f1000000-0000-4000-8000-000000000008', 'route.admin2@example.test', '{"cc_role":"admin"}');

-- R1 is critical (keyword "sunog"); R2 is routine.
insert into public.reports (id, client_uuid, reporter_id, description, lat, lng) values
  ('f2000000-0000-4000-8000-000000000001', 'f3000000-0000-4000-8000-000000000001',
   'f1000000-0000-4000-8000-000000000001', 'May sunog sa bodega malapit sa plaza.', 13.88, 121.03),
  ('f2000000-0000-4000-8000-000000000002', 'f3000000-0000-4000-8000-000000000002',
   'f1000000-0000-4000-8000-000000000001', 'Small grass fire near the field.', 13.88, 121.03);
insert into public.report_categories (report_id, category, position) values
  ('f2000000-0000-4000-8000-000000000001', 'fire', 1),
  ('f2000000-0000-4000-8000-000000000002', 'fire', 1);
-- A photo of R1 in storage (inserted directly, as the upload would be).
insert into storage.objects (bucket_id, name) values
  ('report-media', 'f1000000-0000-4000-8000-000000000001/f3000000-0000-4000-8000-000000000001/1.jpg');

-- Signs in as the given user for the following statements.
create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', 'f1000000-0000-4000-8000-' || p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.status(p_report text) returns text language sql as $$
  select status::text from public.reports where id = ('f2000000-0000-4000-8000-00000000000' || p_report)::uuid
$$;

-------------------------------------------------------------------------------
-- Structure
-------------------------------------------------------------------------------
select col_is_pk('public', 'report_routes', array['report_id', 'office_id'], 'one route per report and office');
select ok((select relrowsecurity from pg_class where oid = 'public.report_routes'::regclass), 'RLS is enabled on report_routes');
select ok((select relrowsecurity from pg_class where oid = 'public.report_route_history'::regclass),
  'RLS is enabled on report_route_history');
select hasnt_table('public', 'routing_history', 'routing_history is replaced by report_route_history');

-------------------------------------------------------------------------------
-- Routing to two offices
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('000000000009');
select lives_ok($$select public.route_report('f2000000-0000-4000-8000-000000000001', '{950,951}', 'Two stations')$$,
  'an admin can route a report to two offices at once');
reset role;
select is(pg_temp.status('1'), 'routed', 'with only new routes the overall status is routed');

set local role authenticated;
select pg_temp.login('00000000000a');
select throws_ok($$select public.route_report('f2000000-0000-4000-8000-000000000001', '{952}')$$,
  '42501', null, 'office staff cannot route reports');
select throws_ok($$select public.review_report('f2000000-0000-4000-8000-000000000001', 'rejected', 'x')$$,
  '42501', null, 'office staff cannot review reports');
select is((select count(*)::int from public.report_routes where report_id = 'f2000000-0000-4000-8000-000000000001'),
  2, 'an office sees the names and statuses of every office on a report it can see');
select throws_ok($$select return_reason from public.report_routes$$,
  '42501', null, 'return reasons are not readable from report_routes (column privileges)');
select lives_ok($$select public.set_route_status('f2000000-0000-4000-8000-000000000001', 'acknowledged')$$,
  'an office can mark its own route as received');
select throws_ok($$select public.set_route_status('f2000000-0000-4000-8000-000000000001', 'new')$$,
  '22023', null, 'a route cannot go back to new');
select throws_ok($$select public.return_report('f2000000-0000-4000-8000-000000000001', '  ')$$,
  '22023', 'A reason is required to return a report', 'returning a report requires a reason');
select lives_ok($$select public.add_route_remark('f2000000-0000-4000-8000-000000000001', 'Truck 2 on the way')$$,
  'an office can add a remark to its own route');
reset role;
select is(pg_temp.status('1'), 'in_progress', 'once any office has received the report it is in progress');

set local role authenticated;
select pg_temp.login('00000000000c');
select throws_ok($$select public.set_route_status('f2000000-0000-4000-8000-000000000001', 'acknowledged')$$,
  '42501', 'This report is not routed to your office', 'an office cannot act on a report not routed to it');
select is((select count(*)::int from public.reports where id = 'f2000000-0000-4000-8000-000000000001'),
  0, 'an office cannot see a report not routed to it');
reset role;

set local role authenticated;
select pg_temp.login('00000000000b');
select is(
  (select count(*)::int from public.report_route_history
   where report_id = 'f2000000-0000-4000-8000-000000000001' and office_id = 950),
  0, 'an office cannot read another office''s remarks');
select lives_ok($$select public.return_report('f2000000-0000-4000-8000-000000000001', 'Not our area')$$,
  'an office can return a report with a reason');
select throws_ok($$select public.set_route_status('f2000000-0000-4000-8000-000000000001', 'in_progress')$$,
  '22023', null, 'a returned route stays returned until an admin routes the office again');
select is((select count(*)::int from public.reports where id = 'f2000000-0000-4000-8000-000000000001'),
  1, 'an office that returned a report keeps read access');
select is((select status::text from public.my_route_detail('f2000000-0000-4000-8000-000000000001')),
  'returned', 'an office reads its own route through my_route_detail');
reset role;
select is(pg_temp.status('1'), 'in_progress', 'one office returning does not change the work of the other');

set local role authenticated;
select pg_temp.login('00000000000a');
select lives_ok($$select public.set_route_status('f2000000-0000-4000-8000-000000000001', 'resolved', 'Fire out')$$,
  'an office can resolve its own route');
reset role;
select results_eq(
  $$select status::text, resolved_at is not null from public.reports where id = 'f2000000-0000-4000-8000-000000000001'$$,
  $$values ('resolved', true)$$,
  'when every remaining office has resolved its route, the report is resolved');

set local role authenticated;
select pg_temp.login('00000000000a');
select throws_ok($$select public.set_route_status('f2000000-0000-4000-8000-000000000001', 'in_progress')$$,
  '22023', 'A remark is required to reopen your work on a report', 'reopening an office''s own work needs a remark');
reset role;

-------------------------------------------------------------------------------
-- Admin: adding, re-adding, and removing offices
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('000000000009');
select lives_ok($$select public.route_report('f2000000-0000-4000-8000-000000000001', '{952}')$$,
  'an admin can add an office to a resolved report');
reset role;
select is(pg_temp.status('1'), 'in_progress', 'adding an office reopens a resolved report');

set local role authenticated;
select pg_temp.login('000000000009');
select lives_ok($$select public.route_report('f2000000-0000-4000-8000-000000000001', '{951}')$$,
  'an admin can route a returned office again');
select results_eq(
  $$select status::text, return_reason from public.admin_report_routes('f2000000-0000-4000-8000-000000000001')
    where office_id = 951$$,
  $$values ('new', null::text)$$,
  'a re-added office starts again as new');
select throws_ok($$select public.remove_report_route('f2000000-0000-4000-8000-000000000001', 952::smallint, '')$$,
  '22023', 'A reason is required to remove an office', 'removing an office requires a reason');
select throws_ok($$select public.remove_report_route('f2000000-0000-4000-8000-000000000001', 950::smallint, 'Wrong office')$$,
  '22023', 'An office can be removed only before it starts working on the report',
  'an office that already worked on the report cannot be removed');
select lives_ok($$select public.remove_report_route('f2000000-0000-4000-8000-000000000001', 952::smallint, 'Added by mistake')$$,
  'an admin can remove an office that has not started');
select is((select office_ids from public.reports where id = 'f2000000-0000-4000-8000-000000000001'),
  '{950,951}'::smallint[], 'a removed office leaves the report''s office list');
reset role;

set local role authenticated;
select pg_temp.login('00000000000c');
select is((select count(*)::int from public.reports where id = 'f2000000-0000-4000-8000-000000000001'),
  0, 'a removed office loses access to the report');
select is((select count(*)::int from storage.objects where bucket_id = 'report-media'
            and name like 'f1000000-0000-4000-8000-000000000001/f3000000-0000-4000-8000-000000000001/%'),
  0, 'a removed office loses access to the report''s photos');
reset role;

set local role authenticated;
select pg_temp.login('00000000000a');
select is((select count(*)::int from storage.objects where bucket_id = 'report-media'
            and name like 'f1000000-0000-4000-8000-000000000001/f3000000-0000-4000-8000-000000000001/%'),
  1, 'a routed office can view the report''s photos');
reset role;

-------------------------------------------------------------------------------
-- All offices returning puts the report back in the admin queue
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('000000000009');
select lives_ok($$select public.route_report('f2000000-0000-4000-8000-000000000002', '{950}')$$,
  'an admin routes the second report to one office');
reset role;
set local role authenticated;
select pg_temp.login('00000000000a');
select lives_ok($$select public.return_report('f2000000-0000-4000-8000-000000000002', 'Handled by the barangay')$$,
  'the only office returns it');
reset role;
select is(pg_temp.status('2'), 'accepted', 'when every office has returned the report, it waits for the admin again');

set local role authenticated;
select pg_temp.login('000000000009');
select is(
  (select return_reason from public.admin_report_routes('f2000000-0000-4000-8000-000000000002') where office_id = 950),
  'Handled by the barangay', 'admins read return reasons through admin_report_routes');
select ok(
  (select count(*) = 1 from public.report_route_history
   where report_id = 'f2000000-0000-4000-8000-000000000002' and event = 'returned'
     and actor_id = 'f1000000-0000-4000-8000-00000000000a' and note = 'Handled by the barangay' and created_at is not null),
  'the history records who returned the report, when, and why');
reset role;

-------------------------------------------------------------------------------
-- History is append-only
-------------------------------------------------------------------------------
select throws_ok($$update public.report_route_history set note = 'edited' where report_id = 'f2000000-0000-4000-8000-000000000002'$$,
  '42501', null, 'history rows cannot be edited');
select throws_ok($$delete from public.report_route_history where report_id = 'f2000000-0000-4000-8000-000000000002'$$,
  '42501', null, 'history rows cannot be deleted');

-------------------------------------------------------------------------------
-- Residents
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('000000000001');
select is((select count(*)::int from public.reports), 0, 'residents cannot read reports directly, even their own');
select is((select count(*)::int from public.my_reports()), 2, 'my_reports lists the resident''s own reports');
select is(
  (select array_agg(o ->> 'name' || ':' || (o ->> 'status') order by o ->> 'name')
   from jsonb_array_elements(public.my_report_detail('f2000000-0000-4000-8000-000000000001') -> 'offices') o),
  array['Route Office A:resolved', 'Route Office B:new'],
  'the reporter sees each office''s name and status');
select ok(
  (select bool_and((select array_agg(k order by k) from jsonb_object_keys(o) k) = array['name', 'status'])
   from jsonb_array_elements(public.my_report_detail('f2000000-0000-4000-8000-000000000001') -> 'offices') o),
  'the reporter never receives remarks or return reasons');
select is((select count(*)::int from public.report_route_history), 0, 'residents cannot read the routing history');
reset role;

set local role authenticated;
select pg_temp.login('000000000002');
select throws_ok($$select public.my_report_detail('f2000000-0000-4000-8000-000000000001')$$,
  'P0002', 'Report not found', 'another resident cannot open the report');
reset role;

-------------------------------------------------------------------------------
-- Critical reports: every admin; audit_log
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('000000000008');
select is(
  (select count(*)::int from public.reports where id = 'f2000000-0000-4000-8000-000000000001' and is_critical),
  1, 'a critical report stays visible to every admin, whatever its routes');
reset role;

select is(
  (select array_agg(distinct action order by action) from public.audit_log
   where record_id in ('f2000000-0000-4000-8000-000000000001', 'f2000000-0000-4000-8000-000000000002')
     and action like 'report.%'),
  array['report.remark', 'report.returned', 'report.route_removed', 'report.route_status_changed', 'report.routed'],
  'routing, office status changes, returns, removals, and remarks are written to audit_log');

select * from finish();
rollback;
