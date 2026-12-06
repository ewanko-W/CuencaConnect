-- Critical report alerts for admins: per-admin, append-only
-- acknowledgements; unseen_critical_reports and acknowledge_critical_report
-- for admins only; acknowledging never hides a report from the Critical
-- panel; push recipients are active admins only (service role only); the
-- push request is sent on a critical insert and on false -> true, never on
-- other updates; the delivery log is service role only.
begin;
create extension if not exists pgtap with schema extensions;

select plan(45);

insert into auth.users (id, email, raw_user_meta_data) values
  ('c1000000-0000-4000-8000-000000000001', 'crit.reporter@example.test',
   '{"display_name":"Crit Reporter","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('c1000000-0000-4000-8000-000000000002', 'crit.voter@example.test',
   '{"display_name":"Crit Voter","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}');
update public.profiles set verification_status = 'approved'
where id in ('c1000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000002');
insert into auth.users (id, email, raw_app_meta_data) values
  ('c1000000-0000-4000-8000-0000000000a1', 'crit.admin.a@example.test', '{"cc_role":"admin"}'),
  ('c1000000-0000-4000-8000-0000000000a2', 'crit.admin.b@example.test', '{"cc_role":"admin"}'),
  ('c1000000-0000-4000-8000-0000000000a3', 'crit.admin.banned@example.test', '{"cc_role":"admin"}'),
  ('c1000000-0000-4000-8000-0000000000f1', 'crit.staff@example.test', '{"cc_role":"office_staff","cc_office_id":"2"}');
update auth.users set banned_until = now() + interval '30 days' where id = 'c1000000-0000-4000-8000-0000000000a3';
update public.profiles set language = 'fil' where id = 'c1000000-0000-4000-8000-0000000000a2';

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', 'c1000000-0000-4000-8000-' || p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.rid(p text) returns uuid language sql as $$
  select ('c2000000-0000-4000-8000-00000000000' || p)::uuid
$$;
create function pg_temp.unseen() returns uuid[] language sql as $$
  select coalesce(array_agg(u.id order by u.created_at desc, u.id), '{}')
  from public.unseen_critical_reports() u where u.id::text like 'c2000000-%'
$$;

-- Stand-ins for Vault and pg_net, for this transaction only (rolled back).
create temp table sent_requests (url text, body jsonb, headers jsonb);
create temp table push_config (url text, secret text);
create function pg_temp.requests() returns int language sql as $$
  select count(*)::int from pg_temp.sent_requests
$$;
grant select on sent_requests to authenticated, service_role;
create or replace function public.push_function_config(p_url_name text)
returns table (url text, secret text) language sql as $$
  select c.url, c.secret from pg_temp.push_config c where p_url_name = 'report_push_function_url'
  union all select null, null
  where not exists (select 1 from pg_temp.push_config) or p_url_name <> 'report_push_function_url'
$$;
create or replace function public.alert_push_post(p_url text, p_body jsonb, p_headers jsonb)
returns void language sql security definer as $$
  insert into pg_temp.sent_requests values (p_url, p_body, p_headers)
$$;

-------------------------------------------------------------------------------
-- Structure
-------------------------------------------------------------------------------
select col_is_pk('public', 'critical_report_acks', array['report_id', 'admin_id'], 'one acknowledgement per report and admin');
select ok((select relrowsecurity from pg_class where oid = 'public.critical_report_acks'::regclass),
  'RLS is enabled on critical_report_acks');

-------------------------------------------------------------------------------
-- The push request (critical insert, false -> true, nothing else)
-------------------------------------------------------------------------------
-- K0: critical, but push is not configured yet.
insert into public.reports (id, client_uuid, reporter_id, description, lat, lng, barangay_id, created_at) values
  (pg_temp.rid('0'), 'c3000000-0000-4000-8000-000000000000', 'c1000000-0000-4000-8000-000000000001',
   'May sunog sa likod ng palengke.', 13.88, 121.03, 6, now() - interval '3 hours');
select is(pg_temp.requests(), 0, 'without the Vault configuration a critical report sends no request (no error)');

insert into pg_temp.push_config values ('https://functions.example.test/send-report-push', 'test-secret');
insert into public.reports (id, client_uuid, reporter_id, description, lat, lng, barangay_id, created_at) values
  (pg_temp.rid('1'), 'c3000000-0000-4000-8000-000000000001', 'c1000000-0000-4000-8000-000000000001',
   'May sunog sa bodega malapit sa plaza.', 13.88, 121.03, 6, now() - interval '1 hour'),
  (pg_temp.rid('2'), 'c3000000-0000-4000-8000-000000000002', 'c1000000-0000-4000-8000-000000000001',
   'Sunog sa damuhan, malaki na ang apoy.', 13.88, 121.03, 6, now() - interval '2 hours'),
  (pg_temp.rid('3'), 'c3000000-0000-4000-8000-000000000003', 'c1000000-0000-4000-8000-000000000001',
   'Malaking lubak sa kalsada malapit sa paaralan.', 13.88, 121.03, 6, now() - interval '30 minutes'),
  (pg_temp.rid('4'), 'c3000000-0000-4000-8000-000000000004', 'c1000000-0000-4000-8000-000000000001',
   'Sunog daw sa kabilang bayan.', 13.88, 121.03, 6, now() - interval '4 hours'),
  (pg_temp.rid('5'), 'c3000000-0000-4000-8000-000000000005', 'c1000000-0000-4000-8000-000000000001',
   'May kakaibang amoy na parang kritikaltest sa kanto.', 13.88, 121.03, 6, now() - interval '10 minutes');
insert into public.report_categories (report_id, category, position) values
  (pg_temp.rid('0'), 'fire', 1), (pg_temp.rid('1'), 'fire', 1), (pg_temp.rid('2'), 'fire', 1),
  (pg_temp.rid('3'), 'road', 1), (pg_temp.rid('4'), 'fire', 1), (pg_temp.rid('5'), 'other_issue', 1);

select is(pg_temp.requests(), 3, 'each critical insert sends one request; a routine insert sends none');
select ok(not exists (select 1 from pg_temp.sent_requests
                      where (body->>'report_id')::uuid in (pg_temp.rid('3'), pg_temp.rid('5'))),
  'routine reports are not pushed');
select results_eq(
  $$select url, body->>'kind', headers->>'x-alert-push-secret' from pg_temp.sent_requests limit 1$$,
  $$values ('https://functions.example.test/send-report-push', 'critical_report', 'test-secret')$$,
  'the request names the kind, with the shared secret');
select ok(not exists (select 1 from pg_temp.sent_requests where body::text ~* 'sunog|bodega|plaza|reporter'),
  'the request carries no report text or reporter');

-- Other updates of a critical report send nothing.
set local role authenticated;
select pg_temp.login('0000000000a1');
select public.review_report(pg_temp.rid('4'), 'rejected', 'Not in Cuenca.');
select public.route_report(pg_temp.rid('1'), '{2}', 'Fire station');
reset role;
insert into public.report_votes (report_id, voter_id, vote)
values (pg_temp.rid('1'), 'c1000000-0000-4000-8000-000000000002', 'confirm');
update public.reports set description = description where id = pg_temp.rid('2');
select is(pg_temp.requests(), 3, 'review, routing, votes, and re-triage of a critical report send no new request');

-- A new critical keyword re-triages K5: false -> true sends one request.
set local role authenticated;
select pg_temp.login('0000000000a1');
insert into public.keywords (term, lang, severity) values ('kritikaltest', 'fil', 'critical');
reset role;
select ok((select is_critical from public.reports where id = pg_temp.rid('5')), 'the keyword made the report critical');
select is(pg_temp.requests(), 4, 'is_critical turning from false to true sends one request');
select is((select (body->>'report_id')::uuid from pg_temp.sent_requests order by ctid desc limit 1), pg_temp.rid('5'),
  'the request names the newly critical report');

-------------------------------------------------------------------------------
-- unseen_critical_reports (admins only)
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('000000000001');
select throws_ok($$select * from public.unseen_critical_reports()$$, '42501', null,
  'residents cannot call unseen_critical_reports');
select throws_ok($$select public.acknowledge_critical_report('c2000000-0000-4000-8000-000000000001')$$, '42501', null,
  'residents cannot acknowledge critical reports');
select is((select count(*)::int from public.critical_report_acks), 0, 'residents cannot read acknowledgements');
select pg_temp.login('0000000000f1');
select throws_ok($$select * from public.unseen_critical_reports()$$, '42501', null,
  'office staff cannot call unseen_critical_reports');
select throws_ok($$select public.acknowledge_critical_report('c2000000-0000-4000-8000-000000000001')$$, '42501', null,
  'office staff cannot acknowledge critical reports');

select pg_temp.login('0000000000a1');
select is(pg_temp.unseen(), array[pg_temp.rid('5'), pg_temp.rid('1'), pg_temp.rid('2'), pg_temp.rid('0')],
  'an admin sees open critical reports not yet seen, newest first (not routine or closed ones)');
select results_eq(
  $$select main_category::text, barangay_name from public.unseen_critical_reports() where id = 'c2000000-0000-4000-8000-000000000001'$$,
  $$select 'fire', name from public.barangays where id = 6$$,
  'each row has the main category and the barangay');
reset role;
select ok(
  not (select proargnames && array['description', 'reporter_id', 'reporter', 'display_name', 'lat', 'lng']
       from pg_proc where oid = 'public.unseen_critical_reports()'::regprocedure),
  'the list never includes the description, the reporter, or the location');

-------------------------------------------------------------------------------
-- Acknowledging
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('0000000000a1');
select is(public.acknowledge_critical_report(pg_temp.rid('1')), true, 'an admin acknowledges a critical report');
select is(public.acknowledge_critical_report(pg_temp.rid('1')), false, 'acknowledging again changes nothing');
select ok(not (pg_temp.rid('1') = any (pg_temp.unseen())), 'the acknowledged report leaves that admin''s list');
select is(
  (select count(*)::int from public.reports
   where id = pg_temp.rid('1') and is_critical
     and status in ('submitted', 'accepted', 'routed', 'acknowledged', 'in_progress')),
  1, 'the acknowledged report stays in the Critical panel query');
select throws_ok($$select public.acknowledge_critical_report('c2000000-0000-4000-8000-000000000003')$$, 'P0002', null,
  'only critical reports can be acknowledged');
select lives_ok(
  $$insert into public.critical_report_acks (report_id, admin_id)
    values ('c2000000-0000-4000-8000-000000000002', 'c1000000-0000-4000-8000-0000000000a1')$$,
  'an admin may insert their own acknowledgement');
select throws_ok(
  $$insert into public.critical_report_acks (report_id, admin_id)
    values ('c2000000-0000-4000-8000-000000000000', 'c1000000-0000-4000-8000-0000000000a2')$$,
  '42501', null, 'an admin cannot acknowledge for another admin');
select throws_ok(
  $$insert into public.critical_report_acks (report_id, admin_id)
    values ('c2000000-0000-4000-8000-000000000003', 'c1000000-0000-4000-8000-0000000000a1')$$,
  '42501', null, 'routine reports cannot be acknowledged');
select throws_ok($$update public.critical_report_acks set seen_at = now()$$, '42501', null,
  'admins cannot change acknowledgements');
select throws_ok($$delete from public.critical_report_acks$$, '42501', null, 'admins cannot delete acknowledgements');

select pg_temp.login('0000000000a2');
select ok(pg_temp.rid('1') = any (pg_temp.unseen()), 'acknowledgements are per admin: another admin still sees it');
select is((select count(*)::int from public.critical_report_acks where report_id = pg_temp.rid('1')), 1,
  'admins read every acknowledgement (who has seen a report)');
reset role;

select throws_ok($$update public.critical_report_acks set seen_at = now()$$, '42501', null,
  'acknowledgements are append-only, even for the table owner');
select is(
  (select count(*)::int from public.audit_log
   where action = 'report.critical_acknowledged' and record_id = 'c2000000-0000-4000-8000-000000000001'),
  1, 'the first acknowledgement is written to the audit log once');
select is(
  (select new_data->>'admin_id' from public.audit_log
   where action = 'report.critical_acknowledged' and record_id = 'c2000000-0000-4000-8000-000000000001'),
  'c1000000-0000-4000-8000-0000000000a1', 'the audit row names the admin');

-------------------------------------------------------------------------------
-- Push recipients (service role only, active admins only)
-------------------------------------------------------------------------------
insert into public.push_subscriptions (id, user_id, endpoint, p256dh, auth_key) overriding system value values
  (9801, 'c1000000-0000-4000-8000-0000000000a1', 'https://push.example.test/a1', repeat('k', 40), repeat('a', 20)),
  (9802, 'c1000000-0000-4000-8000-0000000000a2', 'https://push.example.test/a2', repeat('k', 40), repeat('a', 20)),
  (9803, 'c1000000-0000-4000-8000-0000000000a3', 'https://push.example.test/a3', repeat('k', 40), repeat('a', 20)),
  (9804, 'c1000000-0000-4000-8000-000000000001', 'https://push.example.test/r1', repeat('k', 40), repeat('a', 20)),
  (9805, 'c1000000-0000-4000-8000-0000000000f1', 'https://push.example.test/f1', repeat('k', 40), repeat('a', 20));

set local role authenticated;
select pg_temp.login('0000000000a1');
select throws_ok($$select * from public.critical_push_recipients('c2000000-0000-4000-8000-000000000001')$$,
  '42501', null, 'admins cannot call critical_push_recipients');
reset role;

set local role service_role;
select is(
  (select array_agg(endpoint order by endpoint) from public.critical_push_recipients(pg_temp.rid('1'))
   where endpoint like 'https://push.example.test/%'),
  array['https://push.example.test/a1', 'https://push.example.test/a2'],
  'only active admins receive critical report pushes (not residents, office staff, or banned admins)');
select results_eq(
  $$select language, main_category::text, barangay_name from public.critical_push_recipients('c2000000-0000-4000-8000-000000000001')
    where endpoint = 'https://push.example.test/a2'$$,
  $$select 'fil', 'fire', name from public.barangays where id = 6$$,
  'each admin gets their language, the main category, and the barangay');
select is((select count(*)::int from public.critical_push_recipients(pg_temp.rid('3'))), 0,
  'a routine report has no recipients');
reset role;
select ok(
  not (select proargnames && array['description', 'reporter_id', 'display_name']
       from pg_proc where oid = 'public.critical_push_recipients(uuid)'::regprocedure),
  'the recipients never include the description or the reporter');

-------------------------------------------------------------------------------
-- Delivery log (service role only)
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('0000000000a1');
select throws_ok($$select * from public.critical_push_deliveries$$, '42501', null,
  'admins cannot read the critical delivery log');
select throws_ok($$select public.record_critical_push_delivery('c2000000-0000-4000-8000-000000000001', 9801, 'sent', 201)$$,
  '42501', null, 'admins cannot record deliveries');
reset role;

update public.push_subscriptions set failure_count = 2 where id = 9801;
set local role service_role;
select public.record_critical_push_delivery(pg_temp.rid('1'), 9801, 'sent', 201);
select public.record_critical_push_delivery(pg_temp.rid('1'), 9802, 'failed', 500);
select public.record_critical_push_delivery(pg_temp.rid('1'), 9803, 'gone', 410);
reset role;
select is((select failure_count from public.push_subscriptions where id = 9801), 0, 'a sent push resets the failure count');
select is((select failure_count from public.push_subscriptions where id = 9802), 1, 'a failed push is counted');
select ok(not exists (select 1 from public.push_subscriptions where id = 9803), 'a gone subscription is removed');
select is((select count(*)::int from public.critical_push_deliveries where report_id = pg_temp.rid('1')), 3,
  'every attempt is logged');

select * from finish();
rollback;
