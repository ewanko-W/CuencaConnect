-- Two report types: every category and office belongs to one type; a report
-- has one type and only categories of that type; submit_report checks the
-- type; the type never changes by a direct update; the legacy mapping used
-- by the data migration ("Emergency wins"); triage suggests offices of the
-- report's type and flags critical community issues, which reach the
-- admins' critical query and the critical push.
begin;
create extension if not exists pgtap with schema extensions;

select plan(48);

insert into auth.users (id, email, raw_user_meta_data) values
  ('32000000-0000-4000-8000-000000000001', 'type.resident@example.test',
   '{"display_name":"Type Resident","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('32000000-0000-4000-8000-000000000002', 'type.other@example.test',
   '{"display_name":"Type Other","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}');
update public.profiles set verification_status = 'approved'
where id in ('32000000-0000-4000-8000-000000000001', '32000000-0000-4000-8000-000000000002');
insert into auth.users (id, email, raw_app_meta_data) values
  ('32000000-0000-4000-8000-0000000000a1', 'type.admin@example.test', '{"cc_role":"admin"}');

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '32000000-0000-4000-8000-' || p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.submit(p_ref text, p_type text, p_cats text, p_desc text) returns uuid language sql as $$
  select public.submit_report(('32100000-0000-4000-8000-0000000000' || p_ref)::uuid, p_type::public.report_type,
    p_cats::public.report_category[], p_desc, 13.88, 121.03)
$$;
-- Suggested office codes of a new report (direct insert, as the seeds do).
create function pg_temp.suggest(p_cats text, p_desc text default 'Something happened near the corner.')
returns text[] language plpgsql as $$
declare
  v uuid;
begin
  insert into public.reports (client_uuid, reporter_id, description, lat, lng)
  values (gen_random_uuid(), '32000000-0000-4000-8000-000000000002', p_desc, 13.88, 121.03)
  returning id into v;
  insert into public.report_categories (report_id, category, position)
  select v, u.c::public.report_category, u.pos from unnest(p_cats::text[]) with ordinality as u (c, pos);
  return array(select o.code from unnest((select suggested_office_ids from public.reports where id = v))
               with ordinality as s (id, pos) join public.offices o on o.id = s.id order by s.pos);
end;
$$;

-- Stand-ins for Vault and pg_net, for this transaction only (rolled back).
create temp table sent_requests (url text, body jsonb, headers jsonb);
grant select on sent_requests to authenticated, service_role;
create or replace function public.push_function_config(p_url_name text)
returns table (url text, secret text) language sql as $$
  select 'https://push.example.test/send-report-push'::text, 'test-secret'::text
$$;
create or replace function public.alert_push_post(p_url text, p_body jsonb, p_headers jsonb)
returns void language sql security definer as $$
  insert into pg_temp.sent_requests values (p_url, p_body, p_headers)
$$;

-------------------------------------------------------------------------------
-- Every category and every office has one report type
-------------------------------------------------------------------------------
select enum_has_labels('public', 'report_type', array['emergency', 'community_issue'],
  'the report types are emergency and community_issue');
select col_not_null('public', 'categories', 'report_type', 'every category has a report type');
select results_eq(
  $$select report_type::text, array_agg(code::text order by sort_order) from public.categories group by report_type order by 1$$,
  $$values ('community_issue', array['road', 'utilities', 'waste', 'health_sanitation', 'other_issue']),
           ('emergency', array['fire', 'flood', 'medical', 'accident', 'crime', 'other_emergency'])$$,
  'the categories of each type, in order');
select ok(not exists (select 1 from public.categories where code = 'other'), 'the old "other" category is gone');
select is(
  array(select code::text from public.categories where is_sensitive order by code),
  array['crime', 'medical'], 'medical and crime stay sensitive; health_sanitation is not');
select col_not_null('public', 'offices', 'handles_type', 'every office handles one report type');
select results_eq(
  $$select code, handles_type::text, handles_categories::text[] from public.offices
    where code in ('MDRRMO', 'BFP', 'PNP', 'MHO', 'MEO', 'MENRO') order by id$$,
  $$values ('MDRRMO', 'emergency', array['flood', 'medical', 'accident', 'other_emergency']),
           ('BFP', 'emergency', array['fire']),
           ('PNP', 'emergency', array['crime', 'accident']),
           ('MHO', 'community_issue', array['health_sanitation']),
           ('MEO', 'community_issue', array['road', 'utilities']),
           ('MENRO', 'community_issue', array['waste'])$$,
  'the six offices, their types, and categories');
select ok(not exists (
    select 1 from public.offices o, unnest(o.handles_categories) c
    join public.categories k on k.code = c where k.report_type <> o.handles_type),
  'no office handles a category of the other type');
select throws_ok(
  $$update public.offices set handles_categories = '{fire,road}' where code = 'BFP'$$,
  '23514', 'An office can handle only categories of its report type',
  'an office cannot take a category of the other type');
select throws_ok(
  $$insert into public.keywords (term, lang, category, severity) values ('oldother', 'en', 'other', 'low')$$,
  '23503', null, 'a keyword cannot use the old "other" category');

-------------------------------------------------------------------------------
-- Migration of existing reports ("Emergency wins")
-------------------------------------------------------------------------------
select is(public.legacy_report_type('{flood,road}', false)::text, 'emergency', 'a mixed report becomes an Emergency');
select is(public.legacy_report_type('{road,waste}', false)::text, 'community_issue', 'road and waste are a Community Issue');
select is(public.legacy_report_type('{other}', true)::text, 'emergency', 'a critical "other" report becomes an Emergency');
select is(public.legacy_report_type('{other}', false)::text, 'community_issue', 'a routine "other" report becomes a Community Issue');
select is(public.legacy_report_categories('{flood,road}', false)::text[], array['flood'],
  'categories of the other type are removed');
select is(public.legacy_report_categories('{road,medical,utilities}', false)::text[], array['medical'],
  'the emergency category is kept even when it was not the main one');
select is(public.legacy_report_categories('{other,road}', false)::text[], array['other_issue', 'road'],
  '"other" becomes Other Community Issue in a community issue, in the same order');
select is(public.legacy_report_categories('{road,other}', true)::text[], array['other_emergency'],
  '"other" becomes Other Emergency in a critical report');
select is(public.legacy_report_categories('{fire,crime}', false)::text[], array['fire', 'crime'],
  'reports of one type keep their categories');
select ok(not has_function_privilege('authenticated', 'public.legacy_report_categories(text[], boolean)', 'execute'),
  'the migration helpers cannot be called by clients');
select is((select count(*)::int from public.reports where report_type is null), 0, 'every report has a type');
select is(
  (select count(*)::int from public.report_categories c
   join public.reports r on r.id = c.report_id join public.categories k on k.code = c.category
   where k.report_type <> r.report_type),
  0, 'every category of every report matches its type');

-------------------------------------------------------------------------------
-- submit_report takes the type
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('000000000001');
select throws_ok($$select pg_temp.submit('01', 'emergency', '{fire,road}', 'Fire near the road, check please.')$$,
  '23514', 'Choose only Emergency categories for an emergency report.',
  'an emergency report cannot mix in a community issue category');
select throws_ok($$select pg_temp.submit('02', 'community_issue', '{road,fire}', 'Pothole and also a small fire.')$$,
  '23514', 'Choose only Community Issue categories for a community issue report.',
  'a community issue report cannot mix in an emergency category');
select throws_ok($$select pg_temp.submit('03', 'community_issue', '{medical}', 'Someone is hurt near the plaza.')$$,
  '23514', 'Choose only Community Issue categories for a community issue report.',
  'a category of the wrong type is refused');
select throws_ok($$select public.submit_report('32100000-0000-4000-8000-000000000004', null, '{road}',
    'Pothole near the plaza fountain.', 13.88, 121.03)$$,
  '23514', 'Choose a report type', 'the type is required');
select lives_ok($$select pg_temp.submit('05', 'emergency', '{accident,medical}', 'Motorcycle accident, the rider is hurt.')$$,
  'a verified resident sends an Emergency Report');
select lives_ok($$select pg_temp.submit('06', 'community_issue', '{health_sanitation}', 'Stagnant water in the canal, many mosquitoes.')$$,
  'a verified resident sends a Community Issue Report');
select results_eq(
  $$select report_type::text, categories::text[] from public.my_reports() order by created_at, description$$,
  $$values ('emergency', array['accident', 'medical']), ('community_issue', array['health_sanitation'])$$,
  'my_reports returns the type of each report');
select is(
  (select public.my_report_detail(id) ->> 'report_type' from public.my_reports() where 'accident' = any (categories)),
  'emergency', 'my_report_detail returns the type');
select is(
  (select (public.my_report_detail(id) ->> 'is_critical')::boolean from public.my_reports() where 'health_sanitation' = any (categories)),
  false, 'my_report_detail returns whether the resident''s report is critical');
reset role;

-------------------------------------------------------------------------------
-- The type never changes by itself
-------------------------------------------------------------------------------
select throws_ok(
  $$update public.reports set report_type = 'emergency' where client_uuid = '32100000-0000-4000-8000-000000000006'$$,
  '42501', 'The report type can be changed only by reclassifying the report',
  'the type cannot be changed by a direct update');
select throws_ok(
  $$insert into public.report_categories (report_id, category, position)
    select id, 'fire', 2 from public.reports where client_uuid = '32100000-0000-4000-8000-000000000006'$$,
  '23514', 'Every category must match the report type',
  'a category of the other type cannot be added to a report');
select throws_ok(
  $$update public.report_categories set category = 'road'
    where report_id = (select id from public.reports where client_uuid = '32100000-0000-4000-8000-000000000005')
      and category = 'medical'$$,
  '23514', 'Every category must match the report type',
  'a category cannot be changed to one of the other type');

-------------------------------------------------------------------------------
-- Triage on both types
-------------------------------------------------------------------------------
select is(pg_temp.suggest('{accident}'), array['MDRRMO', 'PNP'], 'Road Accident suggests the MDRRMO and the PNP');
select is(pg_temp.suggest('{medical}'), array['MDRRMO'], 'Medical Emergency suggests the MDRRMO, no longer the MHO');
select is(pg_temp.suggest('{fire,crime}'), array['BFP', 'PNP'], 'each emergency category suggests its office, in order');
select is(pg_temp.suggest('{health_sanitation}'), array['MHO'], 'Health and Sanitation suggests the MHO');
select is(pg_temp.suggest('{waste,road}'), array['MENRO', 'MEO'], 'community issue categories suggest MENRO and MEO');
select is(pg_temp.suggest('{other_issue}'), '{}'::text[], 'Other Community Issue suggests no office (the admin decides)');
select is(pg_temp.suggest('{other_emergency}'), array['MDRRMO'], 'Other Emergency suggests the MDRRMO');
select is(pg_temp.suggest('{other_emergency}', 'May sunog sa likod ng bahay.'), array['BFP'],
  'Other Emergency follows an emergency keyword (sunog: Fire)');
select is(pg_temp.suggest('{other_issue}', 'May sunog sa likod ng bahay.'), '{}'::text[],
  'Other Community Issue ignores a keyword of the other type');

-- A community issue with a critical keyword is critical, reaches the
-- admins' critical query, and sends the critical push.
set local role authenticated;
select pg_temp.login('000000000001');
select lives_ok($$select pg_temp.submit('07', 'community_issue', '{utilities}', 'Live wire near the court, a dog was electrocuted.')$$,
  'a community issue with a critical keyword is accepted');
reset role;
select results_eq(
  $$select report_type::text, is_critical, severity::text from public.reports
    where client_uuid = '32100000-0000-4000-8000-000000000007'$$,
  $$values ('community_issue', true, 'critical')$$,
  'the community issue is flagged critical (triage runs on both types)');
select is(
  (select count(*)::int from pg_temp.sent_requests s
   join public.reports r on r.id = (s.body ->> 'report_id')::uuid
   where s.body ->> 'kind' = 'critical_report' and r.client_uuid = '32100000-0000-4000-8000-000000000007'),
  1, 'the critical community issue sends the critical push');
set local role authenticated;
select pg_temp.login('0000000000a1');
select ok(
  (select id from public.reports where client_uuid = '32100000-0000-4000-8000-000000000007')
    in (select id from public.unseen_critical_reports()),
  'the critical community issue appears in the admins'' critical query');
reset role;
select is(
  (select is_critical from public.reports where client_uuid = '32100000-0000-4000-8000-000000000006'),
  false, 'a routine community issue is not critical');

select * from finish();
rollback;
