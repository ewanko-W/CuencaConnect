-- Timing log (migration 20261209000100): off by default and nothing is
-- written while off; only admins toggle (audited), read, and clear
-- (audited); only signed-in users log; admin-only events, server-only
-- events, and other people's reports are ignored; server events
-- (report_stored, alert_created, push_sent) appear only while on; no
-- column can hold report text, names, or coordinates.
begin;
create extension if not exists pgtap with schema extensions;

select plan(52);

-------------------------------------------------------------------------------
-- Fixtures: resident R (reporter), resident S, admin A, office staff F.
-------------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('e1000000-0000-4000-8000-000000000001', 'tl.r@example.test',
   '{"display_name":"Timing R","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('e1000000-0000-4000-8000-000000000002', 'tl.s@example.test',
   '{"display_name":"Timing S","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}');
update public.profiles set verification_status = 'approved' where id::text like 'e1000000-%';
insert into auth.users (id, email, raw_app_meta_data) values
  ('e1000000-0000-4000-8000-0000000000a1', 'tl.admin@example.test', '{"cc_role":"admin"}'),
  ('e1000000-0000-4000-8000-0000000000f1', 'tl.staff@example.test', '{"cc_role":"office_staff","cc_office_id":"2"}');

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims',
           json_build_object('sub', 'e1000000-0000-4000-8000-' || p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.n(p_event text default null) returns int language sql security definer as $$
  select count(*)::int from public.timing_events where p_event is null or event = p_event
$$;
create function pg_temp.new_report(p_id text, p_reporter text) returns void language sql as $$
  insert into public.reports (id, client_uuid, reporter_id, report_type, description, lat, lng, barangay_id, gps_accuracy_m)
  values (('e2000000-0000-4000-8000-00000000000' || p_id)::uuid, ('e3000000-0000-4000-8000-00000000000' || p_id)::uuid,
          ('e1000000-0000-4000-8000-' || p_reporter)::uuid, 'community_issue', 'Timing test report text.', 13.91, 121.05, 6, 8);
  insert into public.report_categories (report_id, category, position)
  values (('e2000000-0000-4000-8000-00000000000' || p_id)::uuid, 'road', 1);
$$;
create function pg_temp.rid(p text) returns uuid language sql as $$ select ('e2000000-0000-4000-8000-00000000000' || p)::uuid $$;
create function pg_temp.ref(p text) returns uuid language sql as $$ select ('e3000000-0000-4000-8000-00000000000' || p)::uuid $$;
create function pg_temp.new_alert(p_id text) returns void language sql as $$
  insert into public.alerts (id, title_en, body_en) values (('e4000000-0000-4000-8000-00000000000' || p_id)::uuid, 'Timing alert', 'Timing alert body.')
$$;
create function pg_temp.aid(p text) returns uuid language sql as $$ select ('e4000000-0000-4000-8000-00000000000' || p)::uuid $$;
grant execute on all functions in schema pg_temp to authenticated;

-------------------------------------------------------------------------------
-- Structure: no column can hold report text, names, or coordinates
-------------------------------------------------------------------------------
select columns_are('public', 'timing_events',
  array['id', 'subject_type', 'subject_id', 'client_ref', 'event', 'client_at', 'server_at', 'round_trip_ms',
        'device_label', 'network', 'queued_offline', 'user_role', 'details', 'report_type'],
  'timing_events has only timing columns (no description, name, reporter, or coordinates)');
select is(
  array(select column_name::text from information_schema.columns
        where table_schema = 'public' and table_name = 'timing_events' and data_type in ('text', 'character varying')
        order by 1),
  array['device_label', 'event', 'network', 'subject_type'],
  'the only text columns are the device label and fixed-list codes');
select is((select timing_log_enabled from public.app_settings), false, 'the timing log is off by default');

-------------------------------------------------------------------------------
-- Off: nothing is written
-------------------------------------------------------------------------------
select pg_temp.new_report('1', '000000000001');
select pg_temp.new_alert('1');
insert into public.alert_push_deliveries (alert_id, subscription_id, status) values (pg_temp.aid('1'), 1, 'sent');
insert into public.critical_push_deliveries (report_id, subscription_id, status) values (pg_temp.rid('1'), 1, 'sent');

select pg_temp.login('000000000001');
select lives_ok($$select public.log_timing_event('report', 'report_send_tapped', null, pg_temp.ref('9'), now())$$,
  'logging while off is accepted without an error');
reset role;
select is(pg_temp.n(), 0, 'while off: no client event, report_stored, alert_created, or push_sent is written');

-------------------------------------------------------------------------------
-- Turning it on: admins only, audited
-------------------------------------------------------------------------------
select pg_temp.login('000000000001');
update public.app_settings set timing_log_enabled = true;
select is((select timing_log_enabled from public.app_settings), false, 'a resident cannot turn the log on');
select throws_ok($$update public.app_settings set updated_by = auth.uid()$$, '42501', null,
  'a resident cannot change other settings columns');
select pg_temp.login('0000000000f1');
update public.app_settings set timing_log_enabled = true;
select is((select timing_log_enabled from public.app_settings), false, 'office staff cannot turn the log on');
select ok(not has_table_privilege('anon', 'public.app_settings', 'update'), 'anonymous visitors cannot change settings');

select pg_temp.login('0000000000a1');
update public.app_settings set timing_log_enabled = true;
select is((select timing_log_enabled from public.app_settings), true, 'an admin turns the log on');
reset role;
select is((select count(*)::int from public.audit_log where action = 'app_settings.update'
           and new_data ->> 'timing_log_enabled' = 'true' and actor_id = 'e1000000-0000-4000-8000-0000000000a1'), 1,
  'turning the log on is audited with the admin');

-------------------------------------------------------------------------------
-- Who may log, and what is ignored
-------------------------------------------------------------------------------
select ok(not has_function_privilege('anon',
  'public.log_timing_event(text, text, uuid, uuid, timestamptz, integer, text, text, boolean, jsonb, text)', 'execute'),
  'anonymous visitors cannot log');
select ok(not has_function_privilege('anon', 'public.server_now()', 'execute'), 'anonymous visitors cannot read server_now');
select ok(has_function_privilege('authenticated', 'public.server_now()', 'execute'), 'signed-in users can read server_now');
select ok(not has_function_privilege('authenticated', 'public.timing_log_on()', 'execute'), 'timing_log_on is internal');

select pg_temp.login('000000000001');
select ok(abs(extract(epoch from public.server_now() - clock_timestamp())) < 1, 'server_now returns the server clock');
select public.log_timing_event('report', 'report_send_tapped', null, pg_temp.ref('2'), now() - interval '2 seconds', 85,
                               '  Phone A  ', 'wifi', false, null, 'community_issue');
reset role;
select results_eq(
  $$select event, client_ref, round_trip_ms, device_label, network, user_role::text, details, report_type::text
    from public.timing_events where event = 'report_send_tapped'$$,
  $$values ('report_send_tapped', pg_temp.ref('2'), 85, 'Phone A', 'wifi', 'resident', null::jsonb, 'community_issue')$$,
  'a resident logs a tap with the corrected time, round trip, trimmed label, network, report type, and role from the server');

select pg_temp.login('000000000001');
select public.log_timing_event('report', 'report_sent', pg_temp.rid('1'), pg_temp.ref('1'), now(), 85, 'Phone A', 'wifi',
                               false, null, 'not_a_type');
select public.log_timing_event('report', 'report_send_failed', null, pg_temp.ref('3'), now(), 85, 'Phone A', 'cellular',
                               true, '{"error_type": "network"}');
reset role;
select is(pg_temp.n('report_sent'), 1, 'a resident logs report_sent for their own report');
select is((select report_type from public.timing_events where event = 'report_sent'), null::public.report_type,
  'an unknown report type is stored as no type');
select is((select queued_offline from public.timing_events where event = 'report_send_failed'), true,
  'a failed send keeps queued_offline and the error type');

select pg_temp.login('000000000002');
select public.log_timing_event('report', 'report_sent', pg_temp.rid('1'), null, now());
select public.log_timing_event('report', 'report_send_tapped', null, pg_temp.ref('1'), now());
select public.log_timing_event('report', 'status_update_shown', pg_temp.rid('1'), null, now());
select public.log_timing_event('report', 'report_shown_on_dashboard', pg_temp.rid('1'), null, now());
select public.log_timing_event('report', 'critical_banner_shown', pg_temp.rid('1'), null, now());
select public.log_timing_event('report', 'report_stored', pg_temp.rid('9'), null, now());
select public.log_timing_event('alert', 'alert_created', pg_temp.aid('9'), null, now());
select public.log_timing_event('report', 'report_send_tapped', null, pg_temp.ref('4'), null);
select public.log_timing_event('report', 'report_send_tapped', null, pg_temp.ref('4'), now() - interval '8 days');
select public.log_timing_event('report', 'report_send_tapped', null, pg_temp.ref('4'), now() + interval '2 hours');
reset role;
select is(pg_temp.n(), 3,
  'ignored: another person''s report (by id or client_ref), admin-only events from residents, server-only events, and missing or implausible times');

select pg_temp.login('000000000002');
select throws_ok(
  $$select public.log_timing_event('report', 'report_send_failed', null, pg_temp.ref('5'), now(), null, null, 'unknown',
                                   false, '{"error_type": "network", "message": "Kalye Mabini, Juan Dela Cruz"}')$$,
  '23514', null, 'details cannot hold any text besides the error type');
select throws_ok(
  $$select public.log_timing_event('report', 'report_send_failed', null, pg_temp.ref('5'), now(), null, null, 'unknown',
                                   false, '{"error_type": "Juan Dela Cruz"}')$$,
  '23514', null, 'the error type must come from the fixed list');
select throws_ok(
  $$select public.log_timing_event('report', 'report_send_tapped', null, pg_temp.ref('5'), now(), null, repeat('x', 41))$$,
  '23514', null, 'device labels are at most 40 characters');
select throws_ok(
  $$select public.log_timing_event('report', 'report_send_tapped', null, pg_temp.ref('5'), now(), null, 'Phone B', 'lte')$$,
  '23514', null, 'network must be wifi, cellular, or unknown');
select throws_ok(
  $$select public.log_timing_event('alert', 'report_sent', null, pg_temp.ref('5'), now())$$,
  '23514', null, 'the event must match the subject type');
select throws_ok(
  $$select public.log_timing_event('report', 'report_send_tapped', null, pg_temp.ref('5'), now(), 999999)$$,
  '23514', null, 'the round trip is bounded');

select pg_temp.login('0000000000a1');
select public.log_timing_event('report', 'report_shown_on_dashboard', pg_temp.rid('1'), null, now(), 40, 'Admin PC', 'wifi');
select public.log_timing_event('report', 'critical_banner_shown', pg_temp.rid('1'), null, now(), 40, 'Admin PC', 'wifi');
reset role;
select is((select array_agg(user_role::text order by event) from public.timing_events
           where event in ('report_shown_on_dashboard', 'critical_banner_shown')), array['admin', 'admin'],
  'admins log dashboard and critical banner events');

select pg_temp.login('000000000002');
select public.log_timing_event('alert', 'alert_shown_in_app', pg_temp.aid('1'), null, now(), 120, 'Phone B', 'cellular',
                               false, null, 'emergency');
reset role;
select is(pg_temp.n('alert_shown_in_app'), 1, 'any signed-in user logs that an alert was shown');
select is((select report_type from public.timing_events where event = 'alert_shown_in_app'), null::public.report_type,
  'alerts never have a report type');

-------------------------------------------------------------------------------
-- Server events while on
-------------------------------------------------------------------------------
select pg_temp.new_report('2', '000000000001');
select results_eq(
  $$select subject_type, subject_id, client_ref, client_at, user_role::text, report_type::text
    from public.timing_events where event = 'report_stored'$$,
  $$values ('report', pg_temp.rid('2'), pg_temp.ref('2'), null::timestamptz, null::text, 'community_issue')$$,
  'a new report writes report_stored with its client_ref and type (server time only)');
select pg_temp.new_alert('2');
select is((select subject_id from public.timing_events where event = 'alert_created'), pg_temp.aid('2'),
  'a new alert writes alert_created');
insert into public.alert_push_deliveries (alert_id, subscription_id, status) values (pg_temp.aid('2'), 1, 'failed');
select is(pg_temp.n('push_sent'), 0, 'a failed push delivery writes nothing');
insert into public.alert_push_deliveries (alert_id, subscription_id, status) values (pg_temp.aid('2'), 2, 'sent'), (pg_temp.aid('2'), 3, 'sent');
select is((select count(*)::int from public.timing_events where event = 'push_sent' and subject_type = 'alert'
           and subject_id = pg_temp.aid('2')), 1, 'the first successful alert delivery writes push_sent once');
insert into public.critical_push_deliveries (report_id, subscription_id, status) values (pg_temp.rid('2'), 4, 'sent');
select is((select count(*)::int from public.timing_events where event = 'push_sent' and subject_type = 'report'
           and subject_id = pg_temp.rid('2')), 1, 'a critical report push writes push_sent for the report');
select is((select server_at from public.timing_events where event = 'report_stored') is not null, true,
  'server events carry the server time');

-------------------------------------------------------------------------------
-- Reading, deleting, clearing, and the GPS export
-------------------------------------------------------------------------------
select pg_temp.login('000000000001');
select is((select count(*)::int from public.timing_events), 0, 'residents cannot read the log (not even their own events)');
select throws_ok($$delete from public.timing_events$$, '42501', null, 'residents cannot delete log rows');
select throws_ok($$insert into public.timing_events (subject_type, event) values ('report', 'report_sent')$$, '42501', null,
  'nobody inserts rows directly');
select throws_ok($$select public.clear_timing_log()$$, '42501', 'Only administrators can clear the timing log',
  'residents cannot clear the log');
select throws_ok($$select * from public.timing_gps_reports()$$, '42501', 'Only administrators can export test report locations',
  'residents cannot export test report locations');
select pg_temp.login('0000000000f1');
select is((select count(*)::int from public.timing_events), 0, 'office staff cannot read the log');
select throws_ok($$select public.clear_timing_log()$$, '42501', null, 'office staff cannot clear the log');

select pg_temp.login('0000000000a1');
select is((select count(*)::int from public.timing_events), pg_temp.n(), 'admins read every row');
select throws_ok($$delete from public.timing_events$$, '42501', null, 'even admins delete only through Clear Log');
select results_eq(
  $$select report_id, report_type::text, device_label, network, lat, lng, gps_accuracy_m from public.timing_gps_reports()$$,
  $$values (pg_temp.rid('2'), 'community_issue', 'Phone A', 'wifi', 13.91::float8, 121.05::float8, 8::real)$$,
  'the GPS export lists test reports with their type, coordinates, accuracy, and the device that sent them');
select is(public.clear_timing_log(), 10, 'Clear Log removes every row and returns the count');
reset role;
select is(pg_temp.n(), 0, 'the log is empty after Clear Log');
select is((select (new_data ->> 'rows_deleted')::int from public.audit_log where action = 'timing_events.clear'
           and actor_id = 'e1000000-0000-4000-8000-0000000000a1'), 10, 'Clear Log is audited with the number of rows');

-------------------------------------------------------------------------------
-- Row cap, then off again
-------------------------------------------------------------------------------
insert into public.timing_events (subject_type, event, client_at)
select 'report', 'report_sent', now() from generate_series(1, 20000);
select pg_temp.login('000000000001');
select public.log_timing_event('report', 'report_send_tapped', null, pg_temp.ref('6'), now());
reset role;
select is(pg_temp.n(), 20000, 'logging stops at 20,000 rows');
delete from public.timing_events;

select pg_temp.login('0000000000a1');
update public.app_settings set timing_log_enabled = false;
select pg_temp.login('000000000001');
select public.log_timing_event('report', 'report_send_tapped', null, pg_temp.ref('7'), now());
reset role;
select pg_temp.new_report('3', '000000000001');
select pg_temp.new_alert('3');
select is(pg_temp.n(), 0, 'after turning the log off, nothing is written again');
select is((select count(*)::int from public.audit_log where action = 'app_settings.update'
           and new_data ->> 'timing_log_enabled' = 'false'), 1, 'turning the log off is audited');

select * from finish();
rollback;
