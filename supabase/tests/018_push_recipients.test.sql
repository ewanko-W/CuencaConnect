-- Batch 6: Web Push. Who receives an alert (municipality-wide; verified
-- residents of a target barangay; followers of a target barangay), in
-- which language, one row per endpoint, nothing after push is turned off,
-- service role only, own subscriptions only, gone endpoints removed, and
-- the alert trigger calling the Edge Function only when Vault is set up.
begin;
create extension if not exists pgtap with schema extensions;

select plan(21);

-- R1 verified, Dita (6), Filipino. R2 verified, Ibabao (9), English.
-- R3 unverified, Dita (6). R4 unverified, Ibabao (9), follows Dita, Filipino.
-- R5 verified, Dita, push turned off (no subscription).
insert into auth.users (id, email, raw_user_meta_data) values
  ('ac000000-0000-4000-8000-000000000001', 'push.r1@example.test',
   '{"display_name":"Push R1","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3","language":"fil"}'),
  ('ac000000-0000-4000-8000-000000000002', 'push.r2@example.test',
   '{"display_name":"Push R2","barangay_id":"9","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('ac000000-0000-4000-8000-000000000003', 'push.r3@example.test',
   '{"display_name":"Push R3","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('ac000000-0000-4000-8000-000000000004', 'push.r4@example.test',
   '{"display_name":"Push R4","barangay_id":"9","consent_given":"true","consent_version":"2026-12-v3","language":"fil"}'),
  ('ac000000-0000-4000-8000-000000000005', 'push.r5@example.test',
   '{"display_name":"Push R5","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}');
update public.profiles set verification_status = 'approved'
where id in ('ac000000-0000-4000-8000-000000000001', 'ac000000-0000-4000-8000-000000000002',
             'ac000000-0000-4000-8000-000000000005');
insert into public.followed_barangays (user_id, barangay_id) values ('ac000000-0000-4000-8000-000000000004', 6);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', 'ac000000-0000-4000-8000-' || p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.subscribe(p_user text, p_endpoint text) returns void language plpgsql as $$
begin
  perform pg_temp.login(p_user);
  perform public.save_push_subscription('https://push.example.test/' || p_endpoint,
    'BPublicKeyForTestingOnly0123456789abcdef', 'authsecret0123');
end;
$$;

set local role authenticated;
select pg_temp.subscribe('000000000001', 'r1');
select pg_temp.subscribe('000000000002', 'r2');
select pg_temp.subscribe('000000000003', 'r3');
select pg_temp.subscribe('000000000004', 'r4');
select pg_temp.subscribe('000000000005', 'r5');
reset role;

-- R5 turns push off again.
set local role authenticated;
select pg_temp.login('000000000005');
select public.delete_push_subscription('https://push.example.test/r5');
reset role;

-- Stand-ins for Vault and pg_net, for this transaction only (rolled back):
-- the configuration starts empty, and requests are recorded, not sent.
-- This works the same on a local Supabase stack and without one.
create temp table sent_requests (url text, body jsonb, headers jsonb);
create temp table push_config (url text, secret text);
create or replace function public.alert_push_config()
returns table (url text, secret text) language sql as $$
  select c.url, c.secret from pg_temp.push_config c
  union all select null, null where not exists (select 1 from pg_temp.push_config)
$$;
create or replace function public.alert_push_post(p_url text, p_body jsonb, p_headers jsonb)
returns void language sql as $$
  insert into pg_temp.sent_requests values (p_url, p_body, p_headers)
$$;

-- Not configured yet: inserting alerts must not call the Edge Function.
insert into public.alerts (id, title_en, body_en, title_fil, body_fil, level, scope, target_barangay_ids) values
  ('ad000000-0000-4000-8000-000000000001', 'Town advisory', 'For everyone.', 'Paalala sa bayan', 'Para sa lahat.',
   'advisory', 'municipality', '{}'),
  ('ad000000-0000-4000-8000-000000000002', 'Dita flood warning', 'Prepare to evacuate.', null, null,
   'warning', 'barangay', '{6}');

-------------------------------------------------------------------------------
-- Targeting and language
-------------------------------------------------------------------------------
set local role service_role;
select is(
  (select array_agg(endpoint order by endpoint) from public.alert_push_recipients('ad000000-0000-4000-8000-000000000001')),
  array['https://push.example.test/r1', 'https://push.example.test/r2', 'https://push.example.test/r3',
        'https://push.example.test/r4'],
  'a municipality-wide alert goes to everyone with push turned on, verified or not');
select is(
  (select array_agg(endpoint order by endpoint) from public.alert_push_recipients('ad000000-0000-4000-8000-000000000002')),
  array['https://push.example.test/r1', 'https://push.example.test/r4'],
  'a barangay alert goes to verified residents of the barangay and to its followers');
select ok(
  not exists (select 1 from public.alert_push_recipients('ad000000-0000-4000-8000-000000000002')
              where endpoint = 'https://push.example.test/r3'),
  'an unverified resident of the barangay who does not follow it gets no push for it');
select ok(
  not exists (select 1 from public.alert_push_recipients('ad000000-0000-4000-8000-000000000001')
              where endpoint = 'https://push.example.test/r5'),
  'a user who turned push off gets nothing');
select results_eq(
  $$select language, title, body from public.alert_push_recipients('ad000000-0000-4000-8000-000000000001')
    where endpoint = 'https://push.example.test/r1'$$,
  $$values ('fil', 'Paalala sa bayan', 'Para sa lahat.')$$,
  'Filipino readers get the Filipino text');
select results_eq(
  $$select language, title from public.alert_push_recipients('ad000000-0000-4000-8000-000000000001')
    where endpoint = 'https://push.example.test/r2'$$,
  $$values ('en', 'Town advisory')$$,
  'English readers get the English text');
select results_eq(
  $$select language, title from public.alert_push_recipients('ad000000-0000-4000-8000-000000000002')
    where endpoint = 'https://push.example.test/r4'$$,
  $$values ('en', 'Dita flood warning')$$,
  'a Filipino reader falls back to English when the alert has no Filipino text');
select is(
  (select count(*)::int from public.alert_push_recipients('ad000000-0000-4000-8000-000000000002')
   where endpoint = 'https://push.example.test/r1'),
  1, 'each endpoint appears once');
reset role;

-------------------------------------------------------------------------------
-- Access
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('000000000001');
select throws_ok($$select * from public.alert_push_recipients('ad000000-0000-4000-8000-000000000001')$$,
  '42501', null, 'signed-in users cannot list push recipients');
select throws_ok($$select public.record_push_delivery('ad000000-0000-4000-8000-000000000001', 1, 'sent')$$,
  '42501', null, 'signed-in users cannot write the delivery log');
select is((select count(*)::int from public.push_subscriptions), 1, 'users see only their own subscriptions');
select throws_ok(
  $$insert into public.push_subscriptions (user_id, endpoint, p256dh, auth_key)
    values ('ac000000-0000-4000-8000-000000000002', 'https://push.example.test/x', 'BPublicKeyForTestingOnly0123456789abcdef', 'authsecret0123')$$,
  '42501', null, 'subscriptions are added only through save_push_subscription');
delete from public.push_subscriptions where endpoint = 'https://push.example.test/r2';
reset role;
select is((select count(*)::int from public.push_subscriptions where endpoint = 'https://push.example.test/r2'),
  1, 'users cannot delete someone else''s subscription');

-- A shared phone: R2 signs in on R1's browser and turns push on.
set local role authenticated;
select pg_temp.subscribe('000000000002', 'r1');
reset role;
select is((select user_id::text from public.push_subscriptions where endpoint = 'https://push.example.test/r1'),
  'ac000000-0000-4000-8000-000000000002', 'turning push on takes over the browser''s endpoint for the new user');
select throws_ok(
  $$insert into public.push_subscriptions (user_id, endpoint, p256dh, auth_key)
    values ('ac000000-0000-4000-8000-000000000001', 'http://insecure.example.test/x', 'BPublicKeyForTestingOnly0123456789abcdef', 'authsecret0123')$$,
  '23514', null, 'push endpoints must use HTTPS');

-------------------------------------------------------------------------------
-- Delivery log
-------------------------------------------------------------------------------
set local role service_role;
select lives_ok(
  $$select public.record_push_delivery('ad000000-0000-4000-8000-000000000001',
      (select id from public.push_subscriptions where endpoint = 'https://push.example.test/r3'), 'gone', 410)$$,
  'the Edge Function records a delivery');
reset role;
select is((select count(*)::int from public.push_subscriptions where endpoint = 'https://push.example.test/r3'),
  0, 'an endpoint the push service reports as gone is removed');
select is((select count(*)::int from public.alert_push_deliveries where status = 'gone'), 1, 'each attempt is logged');

-------------------------------------------------------------------------------
-- Trigger: Edge Function call through pg_net, configured in Vault
-------------------------------------------------------------------------------
select is((select count(*)::int from pg_temp.sent_requests), 0,
  'without the Vault secrets, a new alert is saved but not pushed');
insert into pg_temp.push_config values ('https://functions.example.test/send-alert-push', 'test-secret');
insert into public.alerts (id, title_en, body_en) values
  ('ad000000-0000-4000-8000-000000000003', 'Road closure', 'Use the national highway.');
select results_eq(
  $$select url, body ->> 'alert_id', headers ->> 'x-alert-push-secret' from pg_temp.sent_requests$$,
  $$values ('https://functions.example.test/send-alert-push', 'ad000000-0000-4000-8000-000000000003', 'test-secret')$$,
  'a new alert calls the Edge Function with its id and the shared secret');
insert into public.alerts (title_en, body_en, starts_at) values
  ('Scheduled advisory', 'Starts tomorrow.', now() + interval '1 day');
select is((select count(*)::int from pg_temp.sent_requests), 1, 'alerts scheduled for later are not pushed at creation');

select * from finish();
rollback;
