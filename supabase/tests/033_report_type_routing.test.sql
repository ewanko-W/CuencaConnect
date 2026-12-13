-- Routing by report type and reclassification: route_report sends a report
-- only to offices of its type (existing routes stay); reclassify_report is
-- for admins only, needs a reason, the other type, categories of that type,
-- an open report, and no office working on it; it writes the routing
-- history, the audit log, and the resident's timeline, and the reporter is
-- notified that the report moved.
begin;
create extension if not exists pgtap with schema extensions;

select plan(31);

insert into auth.users (id, email, raw_user_meta_data) values
  ('33000000-0000-4000-8000-000000000001', 'reclass.resident@example.test',
   '{"display_name":"Reclass Resident","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}');
update public.profiles set verification_status = 'approved' where id = '33000000-0000-4000-8000-000000000001';
insert into auth.users (id, email, raw_app_meta_data) values
  ('33000000-0000-4000-8000-0000000000a1', 'reclass.admin@example.test', '{"cc_role":"admin"}'),
  ('33000000-0000-4000-8000-0000000000f2', 'reclass.bfp@example.test', '{"cc_role":"office_staff","cc_office_id":"2"}');

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '33000000-0000-4000-8000-' || p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.rid(p text) returns uuid language sql as $$
  select ('33100000-0000-4000-8000-00000000000' || p)::uuid
$$;
create function pg_temp.office(p_code text) returns smallint language sql as $$
  select id from public.offices where code = p_code
$$;

insert into public.reports (id, client_uuid, reporter_id, description, lat, lng, barangay_id) values
  (pg_temp.rid('1'), gen_random_uuid(), '33000000-0000-4000-8000-000000000001', 'Grass fire behind the chapel.', 13.88, 121.03, 6),
  (pg_temp.rid('2'), gen_random_uuid(), '33000000-0000-4000-8000-000000000001', 'Streetlight out near the court.', 13.88, 121.03, 6),
  (pg_temp.rid('3'), gen_random_uuid(), '33000000-0000-4000-8000-000000000001', 'Live wire on the road, a dog was electrocuted.', 13.88, 121.03, 6),
  (pg_temp.rid('4'), gen_random_uuid(), '33000000-0000-4000-8000-000000000001', 'Someone fainted at the plaza.', 13.88, 121.03, 6);
insert into public.report_categories (report_id, category, position) values
  (pg_temp.rid('1'), 'fire', 1), (pg_temp.rid('2'), 'utilities', 1), (pg_temp.rid('3'), 'utilities', 1),
  (pg_temp.rid('4'), 'medical', 1);
-- A route made before the split: the MHO on a medical (now Emergency) report.
insert into public.report_routes (report_id, office_id) values (pg_temp.rid('4'), pg_temp.office('MHO'));
set constraints public.reports_notify_status immediate;
set constraints public.reports_notify_status deferred;

-------------------------------------------------------------------------------
-- route_report: only offices of the report's type
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('0000000000a1');
select throws_ok(
  format($$select public.route_report(%L, array[%s]::smallint[])$$, pg_temp.rid('1'), pg_temp.office('MHO')),
  '22023', 'This office does not handle this type of report.',
  'an emergency report cannot be sent to the MHO');
select throws_ok(
  format($$select public.route_report(%L, array[%s, %s]::smallint[])$$, pg_temp.rid('2'), pg_temp.office('MEO'), pg_temp.office('MDRRMO')),
  '22023', 'This office does not handle this type of report.',
  'a community issue cannot be sent to the MDRRMO, even together with the MEO');
select lives_ok(
  format($$select public.route_report(%L, array[%s]::smallint[])$$, pg_temp.rid('1'), pg_temp.office('BFP')),
  'an emergency report is sent to the BFP');
select lives_ok(
  format($$select public.route_report(%L, array[%s]::smallint[])$$, pg_temp.rid('4'), pg_temp.office('MDRRMO')),
  'an old report with an MHO route can be sent to the MDRRMO');
reset role;
select is(
  (select array_agg(o.code order by o.code) from public.report_routes rr join public.offices o on o.id = rr.office_id
   where rr.report_id = pg_temp.rid('4') and rr.removed_at is null),
  array['MDRRMO', 'MHO'], 'the existing MHO route is not changed');

-------------------------------------------------------------------------------
-- reclassify_report: who and when
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('000000000001');
select throws_ok(
  format($$select public.reclassify_report(%L, 'emergency', '{other_emergency}', 'It is an emergency.')$$, pg_temp.rid('2')),
  '42501', 'Only admins can reclassify reports', 'a resident cannot reclassify a report');
select pg_temp.login('0000000000f2');
select throws_ok(
  format($$select public.reclassify_report(%L, 'community_issue', '{other_issue}', 'Not an emergency.')$$, pg_temp.rid('1')),
  '42501', 'Only admins can reclassify reports', 'office staff cannot reclassify a report');

select pg_temp.login('0000000000a1');
select throws_ok(
  format($$select public.reclassify_report(%L, 'emergency', '{utilities}', '   ')$$, pg_temp.rid('2')),
  '22023', 'A reason is required to reclassify a report', 'a reason is required');
select throws_ok(
  format($$select public.reclassify_report(%L, 'community_issue', '{road}', 'Same type.')$$, pg_temp.rid('2')),
  '22023', 'Choose the other report type', 'the new type must be the other type');
select throws_ok(
  format($$select public.reclassify_report(%L, 'emergency', '{utilities}', 'Live wire is dangerous.')$$, pg_temp.rid('2')),
  '23514', 'Choose only Emergency categories for an emergency report.',
  'the new categories must be of the new type');
select throws_ok(
  format($$select public.reclassify_report(%L, 'emergency', '{}', 'Live wire is dangerous.')$$, pg_temp.rid('2')),
  '23514', 'Choose at least one category', 'at least one category is required');
select throws_ok(
  format($$select public.reclassify_report(%L, 'community_issue', '{other_issue}', 'Only a small fire.')$$, pg_temp.rid('1')),
  '22023', 'Remove the offices working on this report before reclassifying it.',
  'a report with an active route cannot be reclassified');

-- Once the BFP returns it, the report can move.
reset role;
update public.report_routes set status = 'returned', return_reason = 'Not a fire: a burning pile of leaves.'
where report_id = pg_temp.rid('1');
set local role authenticated;
select pg_temp.login('0000000000a1');
select lives_ok(
  format($$select public.reclassify_report(%L, 'community_issue', '{waste,other_issue}', 'Leaves burning in a pile, not a fire emergency.')$$, pg_temp.rid('1')),
  'a report whose office returned it can be reclassified');
reset role;
select results_eq(
  format($$select report_type::text, categories::text[] from public.reports where id = %L$$, pg_temp.rid('1')),
  $$values ('community_issue', array['waste', 'other_issue'])$$,
  'the type and the categories change together');
select is(
  (select array(select o.code from unnest(suggested_office_ids) s (id) join public.offices o on o.id = s.id)
   from public.reports where id = pg_temp.rid('1')),
  array['MENRO'], 'the suggestions follow the new type');
select results_eq(
  format($$select event, from_status, to_status, note, actor_id::text from public.report_route_history
           where report_id = %L and event = 'reclassified'$$, pg_temp.rid('1')),
  $$values ('reclassified', 'emergency', 'community_issue', 'Leaves burning in a pile, not a fire emergency.',
            '33000000-0000-4000-8000-0000000000a1')$$,
  'the routing history records the change, the reason, and the admin');
select results_eq(
  format($$select old_data ->> 'report_type', new_data ->> 'report_type', new_data -> 'categories', new_data ->> 'reason'
           from public.audit_log where action = 'report.reclassified' and record_id = %L$$, pg_temp.rid('1')),
  $$values ('emergency', 'community_issue', '["waste", "other_issue"]'::jsonb, 'Leaves burning in a pile, not a fire emergency.')$$,
  'the audit log records the old and new type, the categories, and the reason');
select is(
  (select note from public.report_status_history where report_id = pg_temp.rid('1') order by id desc limit 1),
  'Moved to Community Issues.', 'the resident''s timeline says where the report moved');
set constraints public.reports_notify_status immediate;
set constraints public.reports_notify_status deferred;
select results_eq(
  format($$select user_id::text, office_ids from public.report_notifications
           where report_id = %L and event = 'moved_community_issue'$$, pg_temp.rid('1')),
  $$values ('33000000-0000-4000-8000-000000000001', '{}'::smallint[])$$,
  'the reporter is notified once that the report moved to Community Issues');
select is(
  (select count(*)::int from public.report_routes where report_id = pg_temp.rid('1')),
  1, 'the returned BFP route stays in the history');

-- Removing a new route also allows it.
set local role authenticated;
select pg_temp.login('0000000000a1');
select lives_ok(
  format($$select public.route_report(%L, array[%s]::smallint[])$$, pg_temp.rid('2'), pg_temp.office('MEO')),
  'the community issue is sent to the MEO');
select lives_ok(
  format($$select public.remove_report_route(%L, %s::smallint, 'Sent by mistake.')$$, pg_temp.rid('2'), pg_temp.office('MEO')),
  'the admin removes the new MEO route');
select lives_ok(
  format($$select public.reclassify_report(%L, 'emergency', '{other_emergency}', 'Sparks near the houses.')$$, pg_temp.rid('2')),
  'a report whose routes were removed can be reclassified');
select throws_ok(
  format($$select public.route_report(%L, array[%s]::smallint[])$$, pg_temp.rid('2'), pg_temp.office('MEO')),
  '22023', 'This office does not handle this type of report.',
  'after reclassification, the MEO can no longer receive it');
reset role;
set constraints public.reports_notify_status immediate;
set constraints public.reports_notify_status deferred;
select is(
  (select count(*)::int from public.report_notifications where report_id = pg_temp.rid('2') and event = 'moved_emergency'),
  1, 'the reporter is notified that the report moved to Emergency Reports');

-- A critical community issue moves to Emergency Reports and stays critical.
select is((select is_critical from public.reports where id = pg_temp.rid('3')), true,
  'the live wire community issue is critical');
set local role authenticated;
select pg_temp.login('0000000000a1');
select lives_ok(
  format($$select public.reclassify_report(%L, 'emergency', '{other_emergency}', 'Live wire: danger to life.')$$, pg_temp.rid('3')),
  'an admin reclassifies a critical community issue as an emergency');
reset role;
select results_eq(
  format($$select report_type::text, is_critical, severity::text from public.reports where id = %L$$, pg_temp.rid('3')),
  $$values ('emergency', true, 'critical')$$,
  'it stays critical after reclassification (escalate-only triage)');

-- Closed reports must be reopened first.
update public.reports set review_status = 'rejected', review_reason = 'Test.' where id = pg_temp.rid('3');
set local role authenticated;
select pg_temp.login('0000000000a1');
select throws_ok(
  format($$select public.reclassify_report(%L, 'community_issue', '{utilities}', 'Back again.')$$, pg_temp.rid('3')),
  '22023', 'Closed reports cannot be reclassified. Reopen the report first.',
  'a closed report cannot be reclassified');
select throws_ok(
  format($$select public.reclassify_report(%L, 'community_issue', '{utilities}', 'Unknown report.')$$, gen_random_uuid()),
  'P0002', 'Report not found', 'an unknown report is refused');
reset role;
select ok(not has_function_privilege('anon', 'public.reclassify_report(uuid, public.report_type, public.report_category[], text)', 'execute'),
  'anonymous users cannot call reclassify_report');

select * from finish();
rollback;
