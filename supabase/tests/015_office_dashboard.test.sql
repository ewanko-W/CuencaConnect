-- Batch 5: office dashboard. An office lists only reports routed to it
-- (not removed), with counts per own status and working filters; staff
-- cannot change other offices' routes, cannot route, cannot read other
-- offices' remarks, and never see the reporter's identity.
begin;
create extension if not exists pgtap with schema extensions;

select plan(21);

insert into public.offices (id, code, name, handles_type, handles_categories) overriding system value values
  (960, 'TSTDX', 'Dashboard Office X', 'emergency', '{fire}'),
  (961, 'TSTDY', 'Dashboard Office Y', 'emergency', '{fire}');

insert into auth.users (id, email, raw_user_meta_data) values
  ('a7000000-0000-4000-8000-000000000001', 'dash.reporter@example.test',
   '{"display_name":"Dash Reporter","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}');
update public.profiles set verification_status = 'approved' where id = 'a7000000-0000-4000-8000-000000000001';
insert into auth.users (id, email, raw_app_meta_data) values
  ('a7000000-0000-4000-8000-00000000000a', 'dash.staff.x@example.test', '{"cc_role":"office_staff","cc_office_id":"960"}'),
  ('a7000000-0000-4000-8000-00000000000b', 'dash.staff.y@example.test', '{"cc_role":"office_staff","cc_office_id":"961"}'),
  ('a7000000-0000-4000-8000-000000000009', 'dash.admin@example.test', '{"cc_role":"admin"}');

-- R1 critical fire (today), R2 flood (10 days ago), R3 other emergency (removed from X), R4 only for Y.
insert into public.reports (id, client_uuid, reporter_id, description, lat, lng, created_at, barangay_id) values
  ('a8000000-0000-4000-8000-000000000001', gen_random_uuid(), 'a7000000-0000-4000-8000-000000000001',
   'May sunog sa likod ng paaralan.', 13.88, 121.03, now(), 6),
  ('a8000000-0000-4000-8000-000000000002', gen_random_uuid(), 'a7000000-0000-4000-8000-000000000001',
   'Flooded street near the creek.', 13.88, 121.03, now() - interval '10 days', 6),
  ('a8000000-0000-4000-8000-000000000003', gen_random_uuid(), 'a7000000-0000-4000-8000-000000000001',
   'Fallen tree that was routed by mistake.', 13.88, 121.03, now() - interval '1 day', 6),
  ('a8000000-0000-4000-8000-000000000004', gen_random_uuid(), 'a7000000-0000-4000-8000-000000000001',
   'Fire report for office Y only.', 13.88, 121.03, now() - interval '2 days', 6);
insert into public.report_categories (report_id, category, position) values
  ('a8000000-0000-4000-8000-000000000001', 'fire', 1),
  ('a8000000-0000-4000-8000-000000000002', 'flood', 1),
  ('a8000000-0000-4000-8000-000000000003', 'other_emergency', 1),
  ('a8000000-0000-4000-8000-000000000004', 'fire', 1);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', 'a7000000-0000-4000-8000-' || p_user, 'role', 'authenticated')::text, true)
$$;

set local role authenticated;
select pg_temp.login('000000000009');
select public.route_report('a8000000-0000-4000-8000-000000000001', '{960,961}');
select public.route_report('a8000000-0000-4000-8000-000000000002', '{960}');
select public.route_report('a8000000-0000-4000-8000-000000000003', '{960}');
select public.remove_report_route('a8000000-0000-4000-8000-000000000003', 960::smallint, 'Wrong office');
select public.route_report('a8000000-0000-4000-8000-000000000004', '{961}');
reset role;

set local role authenticated;
select pg_temp.login('00000000000a');
select public.set_route_status('a8000000-0000-4000-8000-000000000001', 'acknowledged');
select public.set_route_status('a8000000-0000-4000-8000-000000000002', 'resolved');
reset role;

set local role authenticated;
select pg_temp.login('00000000000b');
select public.add_route_remark('a8000000-0000-4000-8000-000000000001', 'Office Y internal note');
reset role;

-------------------------------------------------------------------------------
-- Structure
-------------------------------------------------------------------------------
select ok(not (select prosecdef from pg_proc where oid = 'public.office_reports'::regproc),
  'office_reports runs with the caller''s permissions (RLS applies)');
select ok(not (select prosecdef from pg_proc where oid = 'public.office_status_counts'::regproc),
  'office_status_counts runs with the caller''s permissions (RLS applies)');

-------------------------------------------------------------------------------
-- Office X
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('00000000000a');

select results_eq(
  $$select id::text, route_status::text, is_critical from public.office_reports()$$,
  $$values ('a8000000-0000-4000-8000-000000000001', 'acknowledged', true),
           ('a8000000-0000-4000-8000-000000000002', 'resolved', false)$$,
  'an office lists only reports routed to it (not removed), newest first, with its own status and the critical flag');
select is(
  (select array_agg(id::text) from public.office_reports(p_status => 'acknowledged')),
  array['a8000000-0000-4000-8000-000000000001'], 'the status filter uses the office''s own route status');
select is(
  (select array_agg(id::text) from public.office_reports(p_category => 'flood')),
  array['a8000000-0000-4000-8000-000000000002'], 'the category filter matches any of the report''s categories');
select is(
  (select array_agg(id::text) from public.office_reports(p_from => current_date - 2)),
  array['a8000000-0000-4000-8000-000000000001'], 'the "from" date keeps newer reports');
select is(
  (select array_agg(id::text) from public.office_reports(p_to => current_date - 5)),
  array['a8000000-0000-4000-8000-000000000002'], 'the "to" date keeps older reports');
select is(
  (select barangay_name from public.office_reports() where id = 'a8000000-0000-4000-8000-000000000002'),
  'Dita', 'the list shows the barangay name');
select results_eq(
  $$select route_status::text, total from public.office_status_counts()$$,
  $$values ('new', 0), ('acknowledged', 1), ('in_progress', 0), ('resolved', 1), ('returned', 0)$$,
  'the counts per status cover only the office''s own routes');

select is((select count(*)::int from public.reports where id = 'a8000000-0000-4000-8000-000000000004'),
  0, 'an office cannot read a report routed only to another office');
select is((select count(*)::int from public.reports where id = 'a8000000-0000-4000-8000-000000000003'),
  0, 'an office cannot read a report it was removed from');
select is((select count(*)::int from public.report_routes where report_id = 'a8000000-0000-4000-8000-000000000001'),
  2, 'an office sees which other offices are on a report and their statuses');
select is(
  (select count(*)::int from public.report_route_history
   where report_id = 'a8000000-0000-4000-8000-000000000001' and office_id = 961),
  0, 'an office cannot read another office''s remarks');
select is(
  (select count(*)::int from public.profiles where id = 'a7000000-0000-4000-8000-000000000001'),
  0, 'office staff cannot read the reporter''s profile (name hidden)');
select throws_ok(
  $$update public.report_routes set status = 'resolved' where report_id = 'a8000000-0000-4000-8000-000000000001' and office_id = 961$$,
  '42501', null, 'an office cannot change another office''s route directly');
select throws_ok($$select public.route_report('a8000000-0000-4000-8000-000000000001', '{960}')$$,
  '42501', null, 'office staff cannot route reports');
select throws_ok($$select public.remove_report_route('a8000000-0000-4000-8000-000000000001', 961::smallint, 'x')$$,
  '42501', null, 'office staff cannot remove other offices');
reset role;

-------------------------------------------------------------------------------
-- Office Y has its own view
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('00000000000b');
select results_eq(
  $$select route_status::text, total from public.office_status_counts() where total > 0$$,
  $$values ('new', 2)$$,
  'another office''s counts are independent');
reset role;

-------------------------------------------------------------------------------
-- Only office staff
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('000000000001');
select throws_ok($$select * from public.office_reports()$$, '42501', null, 'residents cannot open the office dashboard');
select throws_ok($$select * from public.office_status_counts()$$, '42501', null, 'residents cannot read office counts');
reset role;

set local role authenticated;
select pg_temp.login('000000000009');
select throws_ok($$select * from public.office_reports()$$, '42501', null,
  'admins use the Command Center, not the office dashboard');
reset role;

select * from finish();
rollback;
