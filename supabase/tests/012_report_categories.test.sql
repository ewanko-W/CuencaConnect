-- Batch 3: one to three categories per report, the categories reference
-- table (sensitive flag, baseline severity), triage with several
-- categories (most severe baseline, one suggested office per category,
-- escalate-only), and access to report_categories.
begin;
create extension if not exists pgtap with schema extensions;

select plan(36);

insert into auth.users (id, email, raw_user_meta_data) values
  ('d1000000-0000-4000-8000-000000000001', 'cat.resident@example.test',
   '{"display_name":"Category Resident","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('d1000000-0000-4000-8000-000000000002', 'cat.other@example.test',
   '{"display_name":"Category Other","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}');
insert into auth.users (id, email, raw_app_meta_data) values
  ('d1000000-0000-4000-8000-000000000009', 'cat.admin@example.test', '{"cc_role":"admin"}');
update public.profiles set verification_status = 'approved'
where id in ('d1000000-0000-4000-8000-000000000001', 'd1000000-0000-4000-8000-000000000002');

-- Test offices with the lowest ids, so triage picks them over seed offices.
insert into public.offices (id, code, name, handles_type, handles_categories) overriding system value values
  (-2, 'TSTFIRE', 'Category Test Fire Office', 'emergency', '{fire}'),
  (-1, 'TSTCARE', 'Category Test Care Office', 'emergency', '{medical,crime}');

-------------------------------------------------------------------------------
-- Structure and reference data
-------------------------------------------------------------------------------
select has_table('public', 'categories', 'categories table exists');
select has_table('public', 'report_categories', 'report_categories table exists');
select ok((select relrowsecurity from pg_class where oid = 'public.categories'::regclass), 'RLS is enabled on categories');
select ok((select relrowsecurity from pg_class where oid = 'public.report_categories'::regclass), 'RLS is enabled on report_categories');
select col_is_pk('public', 'report_categories', array['report_id', 'category'],
  'report_categories primary key is (report_id, category): a category appears once per report');
select hasnt_column('public', 'reports', 'category', 'the single reports.category column is gone');
select is((select count(*)::int from public.categories), 11, 'there are 11 categories (6 Emergency, 5 Community Issue)');
select is(
  array(select code::text from public.categories where is_sensitive order by code),
  array['crime', 'medical'], 'medical and crime are the sensitive categories');
select is(public.category_base_severity('fire')::text, 'high', 'baseline severity comes from the categories table');

-------------------------------------------------------------------------------
-- submit_report with several categories
-------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"d1000000-0000-4000-8000-000000000001","role":"authenticated"}';

select lives_ok(
  $$select public.submit_report('d2000000-0000-4000-8000-000000000001', 'emergency', '{flood,accident}',
      'Flooded road near the plaza, cars cannot pass.', 13.9100, 121.0500)$$,
  'a verified resident submits a report with two categories');
select is(
  (select categories from public.my_reports() where description = 'Flooded road near the plaza, cars cannot pass.'),
  '{flood,accident}'::public.report_category[], 'reports.categories keeps the order the resident chose');
select results_eq(
  $$select c.category::text, c.position from public.report_categories c
    where c.report_id = (select id from public.my_reports() where description = 'Flooded road near the plaza, cars cannot pass.') order by c.position$$,
  $$values ('flood', 1::smallint), ('accident', 2::smallint)$$,
  'each category is stored in report_categories with its position');
select lives_ok(
  $$select public.submit_report('d2000000-0000-4000-8000-000000000002', 'community_issue', '{waste,road,other_issue}',
      'Three categories is the maximum allowed.', 13.9100, 121.0500)$$,
  'three categories are accepted');
select throws_ok(
  $$select public.submit_report('d2000000-0000-4000-8000-000000000003', 'community_issue', '{}',
      'A report without any category at all.', 13.9100, 121.0500)$$,
  '23514', 'Choose at least one category', 'a report needs at least one category');
select throws_ok(
  $$select public.submit_report('d2000000-0000-4000-8000-000000000004', 'emergency', '{fire,flood,medical,crime}',
      'Four categories is one too many here.', 13.9100, 121.0500)$$,
  '23514', 'A report can have at most 3 categories', 'more than 3 categories are rejected');
select throws_ok(
  $$select public.submit_report('d2000000-0000-4000-8000-000000000005', 'emergency', '{fire,fire}',
      'The same category chosen twice here.', 13.9100, 121.0500)$$,
  '23514', 'Choose each category only once', 'a category cannot be chosen twice');
select is(
  (select public.my_report_detail(id) -> 'offices' from public.my_reports() where description = 'Flooded road near the plaza, cars cannot pass.'),
  '[]'::jsonb, 'triage never routes to an office, whatever the categories');

-- Residents cannot write categories or read other people's.
select throws_ok(
  $$insert into public.report_categories (report_id, category, position)
    select id, 'crime', 3 from public.reports where client_uuid = 'd2000000-0000-4000-8000-000000000001'$$,
  '42501', null, 'residents cannot add categories directly');
select is(
  (select count(*)::int from public.report_categories c where c.report_id in (select id from public.my_reports())),
  5, 'a resident can read the categories of their own reports');
reset role;

create temp table resident_reports as
  select id from public.reports where reporter_id = 'd1000000-0000-4000-8000-000000000001';
grant select on resident_reports to authenticated;

update public.reports set review_status = 'accepted' where client_uuid = 'd2000000-0000-4000-8000-000000000001';
set local role authenticated;
set local request.jwt.claims to '{"sub":"d1000000-0000-4000-8000-000000000002","role":"authenticated"}';
select is(
  (select count(*)::int from public.report_categories c
   where c.report_id in (select id from resident_reports)),
  0, 'another resident cannot read those categories');
select is(
  (select categories from public.nearby_reports()
   where categories = '{flood,accident}'::public.report_category[] limit 1),
  '{flood,accident}'::public.report_category[], 'the barangay map returns the categories, main category first');
reset role;

-------------------------------------------------------------------------------
-- Limits enforced on the table itself
-------------------------------------------------------------------------------
select throws_ok(
  $$insert into public.report_categories (report_id, category, position)
    select id, 'crime', 3 from public.reports where client_uuid = 'd2000000-0000-4000-8000-000000000002'$$,
  '23514', 'A report can have at most 3 categories', 'a fourth category is rejected by the table');
select throws_ok(
  $$insert into public.report_categories (report_id, category, position)
    select id, 'flood', 3 from public.reports where client_uuid = 'd2000000-0000-4000-8000-000000000001'$$,
  '23505', null, 'a duplicate category is rejected by the primary key');
update public.reports set categories = '{crime}' where client_uuid = 'd2000000-0000-4000-8000-000000000001';
select is(
  (select categories from public.reports where client_uuid = 'd2000000-0000-4000-8000-000000000001'),
  '{flood,accident}'::public.report_category[], 'reports.categories cannot be overwritten: it is rebuilt from report_categories');

-------------------------------------------------------------------------------
-- Triage with several categories
-------------------------------------------------------------------------------
create function pg_temp.report(p_desc text, p_cats public.report_category[])
returns public.reports language plpgsql as $$
declare
  v public.reports;
begin
  insert into public.reports (client_uuid, reporter_id, description, lat, lng)
  values (gen_random_uuid(), 'd1000000-0000-4000-8000-000000000001', p_desc, 13.91, 121.05)
  returning * into v;
  insert into public.report_categories (report_id, category, position)
  select v.id, u.c, u.pos from unnest(p_cats) with ordinality as u (c, pos);
  select * into v from public.reports where id = v.id;
  return v;
end;
$$;

-- Only the test offices take part in the suggestions below.
update public.offices set is_active = false where id > 0;
select is(
  (select severity::text from pg_temp.report('Something happened near the corner store.', '{flood,fire}')),
  'high', 'the most severe category sets the baseline (flood + fire = high)');
select is(
  (select severity::text from pg_temp.report('Something happened near the corner store.', '{waste,road}')),
  'low', 'low categories keep a low baseline');
select is(
  (select severity::text from pg_temp.report('May sunog sa basurahan sa kanto.', '{waste}')),
  'critical', 'keywords still raise the severity above every category baseline');
select is(
  (select suggested_office_ids from pg_temp.report('Fire and an injured person at the corner.', '{fire,medical}')),
  '{-2,-1}'::smallint[], 'triage suggests the offices of each category, in the resident''s order');
select is(
  (select suggested_office_ids from pg_temp.report('An injured person at the corner store.', '{medical,fire}')),
  '{-1,-2}'::smallint[], 'the main category''s office comes first');
select is(
  (select suggested_office_ids from pg_temp.report('Injured person after a robbery nearby.', '{medical,crime}')),
  '{-1}'::smallint[], 'an office that handles two of the categories is suggested once');

-- Escalate-only: removing a category never lowers the severity.
create temp table esc as select * from pg_temp.report('Something happened near the corner store.', '{flood,fire}');
delete from public.report_categories where report_id = (select id from esc) and category = 'fire';
select results_eq(
  $$select severity::text, categories from public.reports where id = (select id from esc)$$,
  $$values ('high', '{flood}'::public.report_category[])$$,
  'removing a category updates the list but never lowers the severity');

-- Admin preview with several categories.
set local role authenticated;
set local request.jwt.claims to '{"sub":"d1000000-0000-4000-8000-000000000009","role":"authenticated"}';
select is(
  (select suggested_office_names from public.preview_triage('Fire and an injured person.', '{fire,medical}')),
  array['Category Test Fire Office', 'Category Test Care Office'],
  'an admin can preview the suggested offices for several categories');
reset role;

-------------------------------------------------------------------------------
-- At least one category, checked at commit (deferred constraint triggers)
-------------------------------------------------------------------------------
select lives_ok(
  $$set constraints public.reports_require_category, public.report_categories_keep_one immediate$$,
  'every report created so far has at least one category');
set constraints all deferred;

-- Removing one of two categories is allowed.
delete from public.report_categories
where report_id = (select id from public.reports where client_uuid = 'd2000000-0000-4000-8000-000000000001')
  and category = 'accident';
select lives_ok($$set constraints public.report_categories_keep_one immediate$$,
  'a category can be removed while another remains');
set constraints all deferred;

-- Removing the last category is rejected.
delete from public.report_categories
where report_id = (select id from public.reports where client_uuid = 'd2000000-0000-4000-8000-000000000001');
select throws_ok($$set constraints public.report_categories_keep_one immediate$$,
  '23514', 'A report needs at least one category', 'the last category of a report cannot be removed');
insert into public.report_categories (report_id, category, position)
select id, 'flood', 1 from public.reports where client_uuid = 'd2000000-0000-4000-8000-000000000001';

-- A report inserted without any category is rejected.
insert into public.reports (id, client_uuid, reporter_id, description, lat, lng) values
  ('d3000000-0000-4000-8000-000000000001', gen_random_uuid(), 'd1000000-0000-4000-8000-000000000001',
   'A report without a category at all.', 13.91, 121.05);
select throws_ok($$set constraints public.reports_require_category immediate$$,
  '23514', 'A report needs at least one category', 'a report without a category is rejected at commit');
delete from public.reports where id = 'd3000000-0000-4000-8000-000000000001';

select * from finish();
rollback;
