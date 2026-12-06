-- Report status notifications: one row per real change of the overall
-- status (none when unchanged, none for route-only changes), only for the
-- reporter; residents read and mark only their own rows; the
-- notify_report_updates choice; the service-role-only push recipients and
-- delivery log; and the pg_net trigger (no request until configured).
--
-- The change is detected by a deferred constraint trigger (at commit). A
-- test never commits, so the paired SET CONSTRAINTS lines below run the
-- pending checks (IMMEDIATE), then defer again.
begin;
create extension if not exists pgtap with schema extensions;

select plan(59);

insert into public.offices (id, code, name, handles_type, handles_categories) overriding system value values
  (960, 'TSTNA', 'Notify Office A', 'emergency', '{fire}'),
  (961, 'TSTNB', 'Notify Office B', 'emergency', '{fire}');

insert into auth.users (id, email, raw_user_meta_data) values
  ('e1000000-0000-4000-8000-000000000001', 'notify.reporter@example.test',
   '{"display_name":"Notify Reporter","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3","language":"fil"}'),
  ('e1000000-0000-4000-8000-000000000002', 'notify.other@example.test',
   '{"display_name":"Notify Other","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}');
update public.profiles set verification_status = 'approved', language = 'fil'
where id = 'e1000000-0000-4000-8000-000000000001';
update public.profiles set verification_status = 'approved'
where id = 'e1000000-0000-4000-8000-000000000002';
insert into auth.users (id, email, raw_app_meta_data) values
  ('e1000000-0000-4000-8000-00000000000a', 'notify.staff.a@example.test', '{"cc_role":"office_staff","cc_office_id":"960"}'),
  ('e1000000-0000-4000-8000-00000000000b', 'notify.staff.b@example.test', '{"cc_role":"office_staff","cc_office_id":"961"}'),
  ('e1000000-0000-4000-8000-000000000009', 'notify.admin@example.test', '{"cc_role":"admin"}');

-- N1 and N2 belong to the reporter, N3 to the other resident.
insert into public.reports (id, client_uuid, reporter_id, description, lat, lng) values
  ('e2000000-0000-4000-8000-000000000001', 'e3000000-0000-4000-8000-000000000001',
   'e1000000-0000-4000-8000-000000000001', 'Smoke from the old warehouse.', 13.88, 121.03),
  ('e2000000-0000-4000-8000-000000000002', 'e3000000-0000-4000-8000-000000000002',
   'e1000000-0000-4000-8000-000000000001', 'Grass fire near the field.', 13.88, 121.03),
  ('e2000000-0000-4000-8000-000000000003', 'e3000000-0000-4000-8000-000000000003',
   'e1000000-0000-4000-8000-000000000002', 'Burning trash beside the road.', 13.88, 121.03);
insert into public.report_categories (report_id, category, position) values
  ('e2000000-0000-4000-8000-000000000001', 'fire', 1),
  ('e2000000-0000-4000-8000-000000000002', 'fire', 1),
  ('e2000000-0000-4000-8000-000000000003', 'fire', 1);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', 'e1000000-0000-4000-8000-' || p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.events(p_report text) returns text[] language sql as $$
  select coalesce(array_agg(event order by created_at, id), '{}') from public.report_notifications
  where report_id = ('e2000000-0000-4000-8000-00000000000' || p_report)::uuid
$$;
create function pg_temp.total() returns int language sql as $$
  select count(*)::int from public.report_notifications
  where report_id::text like 'e2000000-0000-4000-8000-%'
$$;

-- Stand-ins for Vault and pg_net, for this transaction only (rolled back):
-- the configuration starts empty, and requests are recorded, not sent.
create temp table sent_requests (url text, body jsonb, headers jsonb);
create temp table push_config (url text, secret text);
create or replace function public.push_function_config(p_url_name text)
returns table (url text, secret text) language sql as $$
  select c.url, c.secret from pg_temp.push_config c where p_url_name = 'report_push_function_url'
  union all select null, null
  where not exists (select 1 from pg_temp.push_config) or p_url_name <> 'report_push_function_url'
$$;
create or replace function public.alert_push_post(p_url text, p_body jsonb, p_headers jsonb)
returns void language sql as $$
  insert into pg_temp.sent_requests values (p_url, p_body, p_headers)
$$;

set constraints public.reports_notify_status immediate;
set constraints public.reports_notify_status deferred;

-------------------------------------------------------------------------------
-- Structure
-------------------------------------------------------------------------------
select has_table('public', 'report_notifications', 'report_notifications exists');
select ok((select relrowsecurity from pg_class where oid = 'public.report_notifications'::regclass),
  'RLS is enabled on report_notifications');
select ok(exists (select 1 from pg_publication_tables
                  where pubname = 'supabase_realtime' and tablename = 'report_notifications'),
  'report_notifications is published to Realtime');
select is(pg_temp.total(), 0, 'a newly sent report gives no notification');

-------------------------------------------------------------------------------
-- One notification per real change of the overall status (N1)
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('000000000009');
select public.review_report('e2000000-0000-4000-8000-000000000001', 'accepted');
reset role;
set constraints public.reports_notify_status immediate;
set constraints public.reports_notify_status deferred;
select is(pg_temp.events('1'), array['accepted'], 'accepting a report notifies the reporter once');

set local role authenticated;
select pg_temp.login('000000000009');
select public.route_report('e2000000-0000-4000-8000-000000000001', '{960,961}', 'Both offices');
reset role;
set constraints public.reports_notify_status immediate;
set constraints public.reports_notify_status deferred;
select is(pg_temp.events('1'), array['accepted', 'routed'], 'routing to two offices gives one notification');
select is(
  (select office_ids from public.report_notifications
   where report_id = 'e2000000-0000-4000-8000-000000000001' and event = 'routed'),
  '{960,961}'::smallint[], 'the routed notification lists every office of the transaction');

update public.reports set status = status where id = 'e2000000-0000-4000-8000-000000000001';
set constraints public.reports_notify_status immediate;
set constraints public.reports_notify_status deferred;
select is(pg_temp.total(), 2, 'no notification when the status is unchanged');

set local role authenticated;
select pg_temp.login('00000000000a');
select public.add_route_remark('e2000000-0000-4000-8000-000000000001', 'Checking the address.');
reset role;
set constraints public.reports_notify_status immediate;
set constraints public.reports_notify_status deferred;
select is(pg_temp.total(), 2, 'an office remark gives no notification');

set local role authenticated;
select pg_temp.login('00000000000a');
select public.set_route_status('e2000000-0000-4000-8000-000000000001', 'acknowledged');
reset role;
set constraints public.reports_notify_status immediate;
set constraints public.reports_notify_status deferred;
select is(pg_temp.events('1'), array['accepted', 'routed', 'acknowledged'],
  'the first office acknowledging the report gives "acknowledged"');

set local role authenticated;
select pg_temp.login('00000000000b');
select public.set_route_status('e2000000-0000-4000-8000-000000000001', 'acknowledged');
select pg_temp.login('00000000000a');
select public.set_route_status('e2000000-0000-4000-8000-000000000001', 'in_progress');
select public.set_route_status('e2000000-0000-4000-8000-000000000001', 'resolved');
reset role;
set constraints public.reports_notify_status immediate;
set constraints public.reports_notify_status deferred;
select is(pg_temp.total(), 3, 'route changes that keep the overall status give no notification');

set local role authenticated;
select pg_temp.login('00000000000b');
select public.set_route_status('e2000000-0000-4000-8000-000000000001', 'resolved');
reset role;
set constraints public.reports_notify_status immediate;
set constraints public.reports_notify_status deferred;
select is(pg_temp.events('1'), array['accepted', 'routed', 'acknowledged', 'resolved'],
  'the last office resolving its route resolves the report and notifies');
select ok(
  (select bool_and(user_id = 'e1000000-0000-4000-8000-000000000001') from public.report_notifications
   where report_id = 'e2000000-0000-4000-8000-000000000001'),
  'every notification of a report goes to its reporter');

-- Work reopened on a resolved report: the overall status is in_progress again.
set local role authenticated;
select pg_temp.login('00000000000a');
select public.set_route_status('e2000000-0000-4000-8000-000000000001', 'in_progress', 'One more check.');
reset role;
set constraints public.reports_notify_status immediate;
set constraints public.reports_notify_status deferred;
select is((pg_temp.events('1'))[5], 'in_progress', 'reopening work on a resolved report gives "in_progress"');

-------------------------------------------------------------------------------
-- Rejected, reopened, duplicate (N2); returned by every office (N3)
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('000000000009');
select public.review_report('e2000000-0000-4000-8000-000000000002', 'rejected', 'Not in Cuenca.');
reset role;
set constraints public.reports_notify_status immediate;
set constraints public.reports_notify_status deferred;
set local role authenticated;
select pg_temp.login('000000000009');
select public.review_report('e2000000-0000-4000-8000-000000000002', 'pending', 'Location corrected.');
reset role;
set constraints public.reports_notify_status immediate;
set constraints public.reports_notify_status deferred;
set local role authenticated;
select pg_temp.login('000000000009');
select public.review_report('e2000000-0000-4000-8000-000000000002', 'duplicate', 'Same as an earlier report.');
reset role;
set constraints public.reports_notify_status immediate;
set constraints public.reports_notify_status deferred;
select is(pg_temp.events('2'), array['rejected', 'reopened', 'duplicate'],
  'rejecting, reopening, and marking as duplicate each notify once');
select ok(
  not exists (select 1 from public.report_notifications
              where report_id = 'e2000000-0000-4000-8000-000000000002' and office_ids <> '{}'),
  'only "routed" lists offices');

set local role authenticated;
select pg_temp.login('000000000009');
select public.route_report('e2000000-0000-4000-8000-000000000003', '{960}');
reset role;
set constraints public.reports_notify_status immediate;
set constraints public.reports_notify_status deferred;
set local role authenticated;
select pg_temp.login('00000000000a');
select public.return_report('e2000000-0000-4000-8000-000000000003', 'Not our area.');
reset role;
set constraints public.reports_notify_status immediate;
set constraints public.reports_notify_status deferred;
select is(pg_temp.events('3'), array['routed', 'accepted'],
  'routing a pending report notifies "routed"; all offices returning it notifies "accepted"');
select is(
  (select user_id from public.report_notifications where report_id = 'e2000000-0000-4000-8000-000000000003' limit 1),
  'e1000000-0000-4000-8000-000000000002'::uuid, 'notifications go to that report''s reporter, not other users');

-------------------------------------------------------------------------------
-- Residents read and mark only their own rows
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('000000000001');
select is((select count(*)::int from public.report_notifications), 8, 'the reporter reads all of their notifications');
select ok((select bool_and(user_id = 'e1000000-0000-4000-8000-000000000001') from public.report_notifications),
  'the reporter reads only their own notifications');
select pg_temp.login('000000000002');
select is((select count(*)::int from public.report_notifications), 2, 'another resident reads only their own');
select pg_temp.login('00000000000a');
select is((select count(*)::int from public.report_notifications), 0, 'office staff read no notifications');
select pg_temp.login('000000000009');
select is((select count(*)::int from public.report_notifications), 0, 'admins read no notifications');
select throws_ok(
  $$insert into public.report_notifications (report_id, user_id, event)
    values ('e2000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', 'resolved')$$,
  '42501', null, 'nobody inserts notifications directly');

select pg_temp.login('000000000001');
select throws_ok(
  $$insert into public.report_notifications (report_id, user_id, event)
    values ('e2000000-0000-4000-8000-000000000001', 'e1000000-0000-4000-8000-000000000001', 'resolved')$$,
  '42501', null, 'a resident cannot insert notifications');
select throws_ok($$delete from public.report_notifications$$, '42501', null, 'a resident cannot delete notifications');
select throws_ok($$update public.report_notifications set event = 'resolved'$$, '42501', null,
  'a resident can change only read_at');
select is(public.mark_report_notifications_read('e2000000-0000-4000-8000-000000000002'), 3,
  'mark_report_notifications_read marks the report''s unread notifications');
select is(
  (select count(*)::int from public.report_notifications where read_at is null), 5,
  'notifications of other reports stay unread');
update public.report_notifications set read_at = null where report_id = 'e2000000-0000-4000-8000-000000000002';
select is(
  (select count(*)::int from public.report_notifications
   where report_id = 'e2000000-0000-4000-8000-000000000002' and read_at is not null), 3,
  'read_at cannot be cleared');
update public.report_notifications set read_at = '2000-01-01'
where report_id = 'e2000000-0000-4000-8000-000000000001' and event = 'accepted';
select ok(
  (select read_at > now() - interval '1 minute' from public.report_notifications
   where report_id = 'e2000000-0000-4000-8000-000000000001' and event = 'accepted'),
  'read_at is stamped with the current time');

select pg_temp.login('000000000002');
update public.report_notifications set read_at = now() where report_id = 'e2000000-0000-4000-8000-000000000001';
select is(public.mark_report_notifications_read('e2000000-0000-4000-8000-000000000001'), 0,
  'a resident cannot mark another resident''s notifications');
reset role;
select is(
  (select count(*)::int from public.report_notifications
   where report_id = 'e2000000-0000-4000-8000-000000000001' and read_at is not null), 1,
  'another resident''s update reaches no rows');

-------------------------------------------------------------------------------
-- notify_report_updates
-------------------------------------------------------------------------------
select is(
  (select notify_report_updates from public.profiles where id = 'e1000000-0000-4000-8000-000000000002'),
  true, 'report updates are on by default');
set local role authenticated;
select pg_temp.login('000000000002');
select lives_ok(
  $$update public.profiles set notify_report_updates = false where id = 'e1000000-0000-4000-8000-000000000002'$$,
  'a user can turn report updates off for themselves');
update public.profiles set notify_report_updates = false where id = 'e1000000-0000-4000-8000-000000000001';
reset role;
select is(
  (select notify_report_updates from public.profiles where id = 'e1000000-0000-4000-8000-000000000002'),
  false, 'the choice is saved');
select is(
  (select notify_report_updates from public.profiles where id = 'e1000000-0000-4000-8000-000000000001'),
  true, 'a user cannot change another user''s choice');
update public.profiles set notify_report_updates = true where id = 'e1000000-0000-4000-8000-000000000002';

-------------------------------------------------------------------------------
-- Push recipients (service role only)
-------------------------------------------------------------------------------
insert into public.push_subscriptions (id, user_id, endpoint, p256dh, auth_key) overriding system value values
  (9701, 'e1000000-0000-4000-8000-000000000001', 'https://push.example.test/n1', repeat('k', 40), repeat('a', 20)),
  (9702, 'e1000000-0000-4000-8000-000000000001', 'https://push.example.test/n2', repeat('k', 40), repeat('a', 20)),
  (9703, 'e1000000-0000-4000-8000-000000000002', 'https://push.example.test/n3', repeat('k', 40), repeat('a', 20));
create temp table routed_id as
  select id from public.report_notifications
  where report_id = 'e2000000-0000-4000-8000-000000000001' and event = 'routed';
grant select on routed_id to authenticated, service_role;

set local role authenticated;
select pg_temp.login('000000000009');
select throws_ok($$select * from public.report_push_recipients((select id from routed_id))$$,
  '42501', null, 'admins cannot call report_push_recipients');
select pg_temp.login('000000000001');
select throws_ok($$select * from public.report_push_recipients((select id from routed_id))$$,
  '42501', null, 'residents cannot call report_push_recipients');
reset role;

set local role service_role;
select is(
  (select array_agg(endpoint order by endpoint) from public.report_push_recipients((select id from routed_id))),
  array['https://push.example.test/n1', 'https://push.example.test/n2'],
  'the recipients are the reporter''s own subscriptions');
select results_eq(
  $$select distinct language, event, report_id, office_names from public.report_push_recipients((select id from routed_id))$$,
  $$values ('fil', 'routed', 'e2000000-0000-4000-8000-000000000001'::uuid, array['Notify Office A', 'Notify Office B'])$$,
  'each recipient gets the language, the event, and the office names');
reset role;
select ok(
  not (select proargnames && array['description', 'review_reason', 'remark', 'return_reason', 'display_name', 'note']
       from pg_proc where oid = 'public.report_push_recipients(uuid)'::regprocedure),
  'the recipients never include the description, remarks, reasons, or names');
update public.profiles set notify_report_updates = false where id = 'e1000000-0000-4000-8000-000000000001';
set local role service_role;
select is((select count(*)::int from public.report_push_recipients((select id from routed_id))), 0,
  'nobody is pushed when the reporter turned report updates off');
reset role;
update public.profiles set notify_report_updates = true where id = 'e1000000-0000-4000-8000-000000000001';

-------------------------------------------------------------------------------
-- Delivery log (service role only)
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('000000000009');
select throws_ok($$select * from public.report_push_deliveries$$, '42501', null,
  'admins cannot read the report delivery log');
select throws_ok($$select public.record_report_push_delivery((select id from routed_id), 9701, 'sent', 201)$$,
  '42501', null, 'admins cannot record deliveries');
select pg_temp.login('000000000001');
select throws_ok($$select * from public.report_push_deliveries$$, '42501', null,
  'residents cannot read the report delivery log');
reset role;

update public.push_subscriptions set failure_count = 2 where id = 9701;
set local role service_role;
select lives_ok($$select public.record_report_push_delivery((select id from routed_id), 9701, 'sent', 201)$$,
  'the service role records a sent push');
select lives_ok($$select public.record_report_push_delivery((select id from routed_id), 9702, 'failed', 500)$$,
  'the service role records a failed push');
select lives_ok($$select public.record_report_push_delivery((select id from routed_id), 9703, 'gone', 410)$$,
  'the service role records a gone subscription');
reset role;
select results_eq(
  $$select failure_count, last_success_at is not null from public.push_subscriptions where id = 9701$$,
  $$values (0, true)$$, 'a sent push resets the failure count');
select is((select failure_count from public.push_subscriptions where id = 9702), 1, 'a failed push is counted');
select ok(not exists (select 1 from public.push_subscriptions where id = 9703),
  'a subscription reported as gone is removed');
select is((select count(*)::int from public.report_push_deliveries where notification_id = (select id from routed_id)), 3,
  'every attempt is logged');
select throws_ok(
  $$select public.record_report_push_delivery((select id from routed_id), 9701, 'maybe')$$,
  '23514', null, 'the delivery status must be sent, gone, or failed');
select is((select count(*)::int from public.report_notify_state where report_id::text like 'e2000000-0000-4000-8000-%'), 3,
  'each report has one saved state');

-------------------------------------------------------------------------------
-- New notification -> Edge Function
-------------------------------------------------------------------------------
select is((select count(*)::int from pg_temp.sent_requests), 0,
  'without the Vault configuration no request is sent (the in-app update still exists)');

insert into pg_temp.push_config values ('https://functions.example.test/send-report-push', 'test-secret');
set local role authenticated;
select pg_temp.login('000000000009');
select public.route_report('e2000000-0000-4000-8000-000000000003', '{961}');
reset role;
set constraints public.reports_notify_status immediate;
set constraints public.reports_notify_status deferred;
select is((select count(*)::int from pg_temp.sent_requests), 1, 'a new notification sends one request');
select results_eq(
  $$select url, body->>'kind', (body->>'notification_id')::uuid, headers->>'x-alert-push-secret' from pg_temp.sent_requests$$,
  $$select 'https://functions.example.test/send-report-push', 'status_update', n.id, 'test-secret'
    from public.report_notifications n
    where n.report_id = 'e2000000-0000-4000-8000-000000000003' and n.event = 'routed' and n.office_ids = '{961}'$$,
  'the request names the kind and the notification, with the shared secret');
select ok(
  not (select body::text ~ 'Burning|trash|Not our area' from pg_temp.sent_requests),
  'the request carries no report text');

select * from finish();
rollback;
