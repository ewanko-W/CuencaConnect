-- Batch 6: "Reports in my barangays" (nearby_reports without a device
-- location). Verified residents with the current consent only; accepted,
-- open reports from the last 14 days in their own and followed barangays;
-- never the reporter, the description, or media; sensitive reports at the
-- barangay reference point with the date only; fewer than 3 sensitive
-- reports in a barangay become one count; critical first; at most 50 rows.
begin;
create extension if not exists pgtap with schema extensions;

select plan(18);

insert into auth.users (id, email, raw_user_meta_data) values
  ('b5000000-0000-4000-8000-000000000001', 'map.viewer@example.test',
   '{"display_name":"Map Viewer","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('b5000000-0000-4000-8000-000000000002', 'map.unverified@example.test',
   '{"display_name":"Map Unverified","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('b5000000-0000-4000-8000-000000000003', 'map.oldconsent@example.test',
   '{"display_name":"Map Old Consent","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('b5000000-0000-4000-8000-000000000004', 'map.reporter@example.test',
   '{"display_name":"Map Reporter","barangay_id":"9","consent_given":"true","consent_version":"2026-12-v3"}');
insert into auth.users (id, email, raw_app_meta_data) values
  ('b5000000-0000-4000-8000-000000000009', 'map.admin@example.test', '{"cc_role":"admin"}');
update public.profiles set verification_status = 'approved'
where id in ('b5000000-0000-4000-8000-000000000001', 'b5000000-0000-4000-8000-000000000003',
             'b5000000-0000-4000-8000-000000000004');
update public.profiles set consent_version = '2026-11-v2' where id = 'b5000000-0000-4000-8000-000000000003';
-- The viewer (Dita) follows Ibabao (9).
insert into public.followed_barangays (user_id, barangay_id) values ('b5000000-0000-4000-8000-000000000001', 9);
-- A public reference point for Dita; Ibabao has none yet.
update public.barangays set reference_point = extensions.st_setsrid(extensions.st_makepoint(121.0500, 13.9000), 4326)::extensions.geography
where id = 6;

-- Seed data in these barangays is not part of this test.
update public.reports set review_status = 'rejected', review_reason = 'Excluded from test 019'
where barangay_id in (6, 9) and reporter_id::text not like 'b5000000-%';

-- Reports by the reporter (all with the same far-away coordinates so they
-- are easy to tell apart from the reference point 13.9000, 121.0500).
create function pg_temp.report(p_id text, p_cat public.report_category, p_desc text, p_barangay smallint,
                               p_age interval, p_review public.review_status default 'accepted')
returns void language plpgsql as $$
begin
  insert into public.reports (id, client_uuid, reporter_id, description, lat, lng, barangay_id, created_at)
  values (('b6000000-0000-4000-8000-0000000000' || p_id)::uuid, gen_random_uuid(),
          'b5000000-0000-4000-8000-000000000004', p_desc, 13.8765, 121.0432, p_barangay, now() - p_age);
  insert into public.report_categories (report_id, category, position)
  values (('b6000000-0000-4000-8000-0000000000' || p_id)::uuid, p_cat, 1);
  update public.reports set review_status = p_review,
         review_reason = case when p_review in ('rejected', 'duplicate') then 'Test' end
  where id = ('b6000000-0000-4000-8000-0000000000' || p_id)::uuid;
end;
$$;

select pg_temp.report('01', 'road', 'Pothole near the Dita chapel.', 6::smallint, interval '2 hours');
select pg_temp.report('02', 'fire', 'May sunog sa bodega sa Dita.', 6::smallint, interval '3 days');      -- critical
select pg_temp.report('11', 'medical', 'Someone fainted near the store.', 6::smallint, interval '1 hour');
select pg_temp.report('12', 'medical', 'An elderly man needs help walking.', 6::smallint, interval '2 days');
select pg_temp.report('13', 'crime', 'A bicycle was stolen near the court.', 6::smallint, interval '4 days');
select pg_temp.report('21', 'crime', 'Robbery reported near the market.', 9::smallint, interval '5 hours');
select pg_temp.report('31', 'road', 'Pending report, not yet reviewed.', 6::smallint, interval '1 hour', 'pending');
select pg_temp.report('32', 'road', 'Rejected report in Dita.', 6::smallint, interval '1 hour', 'rejected');
select pg_temp.report('33', 'road', 'Old report from three weeks ago.', 6::smallint, interval '20 days');
select pg_temp.report('34', 'road', 'Report in a barangay the viewer does not follow.', 1::smallint, interval '1 hour');

-------------------------------------------------------------------------------
-- What the function can return at all
-------------------------------------------------------------------------------
select is(
  array(select a from pg_proc p, unnest(p.proargnames) a
        where p.proname = 'nearby_reports' and a in ('reporter_id', 'reporter_name', 'display_name', 'description',
                                                     'storage_path', 'photo_urls', 'video_url', 'email')),
  '{}'::text[], 'the map never returns the reporter, the description, or media');

-------------------------------------------------------------------------------
-- Who may call it
-------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"b5000000-0000-4000-8000-000000000002","role":"authenticated"}';
select throws_ok($$select * from public.nearby_reports()$$, '42501', null, 'unverified residents are refused');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub":"b5000000-0000-4000-8000-000000000003","role":"authenticated"}';
select throws_ok($$select * from public.nearby_reports()$$, '42501', 'Accept the updated privacy notice first',
  'residents without the current consent are refused');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub":"b5000000-0000-4000-8000-000000000009","role":"authenticated"}';
select throws_ok($$select * from public.nearby_reports()$$, '42501', null, 'the map is for residents (admins use the Command Center)');
reset role;

-------------------------------------------------------------------------------
-- The verified viewer
-------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"b5000000-0000-4000-8000-000000000001","role":"authenticated"}';

select is((select count(*)::int from public.reports), 0, 'residents still cannot read reports directly');
select results_eq(
  $$select lat, lng, reported_hour is not null, is_sensitive from public.nearby_reports()
    where id = 'b6000000-0000-4000-8000-000000000001'$$,
  $$values (13.8765::float8, 121.0432::float8, true, false)$$,
  'a non-sensitive report shows its exact pin and the hour');
select is(
  (select count(*)::int from public.nearby_reports()
   where kind = 'report' and is_sensitive and barangay_name = 'Dita'),
  3, 'with 3 sensitive reports in Dita, each is listed (so residents can confirm or dispute it)');
select ok(
  (select bool_and(lat = 13.9 and lng = 121.05) from public.nearby_reports() where is_sensitive and kind = 'report'),
  'sensitive reports are placed at the barangay reference point, never at their real location');
select ok(
  (select bool_and(reported_hour is null and reported_date is not null) from public.nearby_reports() where is_sensitive and kind = 'report'),
  'sensitive reports show the date only, not the time');
select ok(
  (select bool_and(id is not null) from public.nearby_reports() where kind = 'report'),
  'report rows keep their id so residents can confirm or dispute them');
select results_eq(
  $$select kind, id is null, categories is null, sensitive_count, lat is null, barangay_name
    from public.nearby_reports() where barangay_name = 'Ibabao'$$,
  $$values ('sensitive_count', true, true, 1, true, 'Ibabao')$$,
  'fewer than 3 sensitive reports in a barangay become one count with no report details');
select is(
  (select count(*)::int from public.nearby_reports() where id in (
     'b6000000-0000-4000-8000-000000000031', 'b6000000-0000-4000-8000-000000000032')),
  0, 'pending and rejected reports are not shown');
select is(
  (select count(*)::int from public.nearby_reports() where id = 'b6000000-0000-4000-8000-000000000033'),
  0, 'reports older than 14 days are not shown');
select is(
  (select count(*)::int from public.nearby_reports() where id = 'b6000000-0000-4000-8000-000000000034'),
  0, 'reports in barangays the resident neither lives in nor follows are not shown');
select is(
  (select id::text from public.nearby_reports() limit 1),
  'b6000000-0000-4000-8000-000000000002', 'critical reports come first, even when older');
reset role;

-- Two more sensitive reports in Ibabao (3 in total): now each is listed,
-- without a pin because Ibabao has no reference point yet.
select pg_temp.report('22', 'medical', 'A child was hurt at the playground.', 9::smallint, interval '6 hours');
select pg_temp.report('23', 'crime', 'Suspicious persons at night.', 9::smallint, interval '7 hours');

set local role authenticated;
set local request.jwt.claims to '{"sub":"b5000000-0000-4000-8000-000000000001","role":"authenticated"}';
select results_eq(
  $$select count(*)::int, bool_and(lat is null), bool_and(kind = 'report')
    from public.nearby_reports() where barangay_name = 'Ibabao'$$,
  $$values (3, true, true)$$,
  'without a reference point, sensitive reports show the barangay name only');
reset role;

-- At most 50 rows.
select pg_temp.report(lpad(n::text, 2, '0'), 'road', 'Many potholes on the same road, report ' || n || '.',
                      6::smallint, (n || ' minutes')::interval)
from generate_series(40, 99) n;

set local role authenticated;
set local request.jwt.claims to '{"sub":"b5000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select count(*)::int from public.nearby_reports()), 50, 'the map returns at most 50 rows');
select is((select count(*)::int from public.nearby_reports() where is_critical), 1,
  'the critical report stays in the 50 rows');
reset role;

select * from finish();
rollback;
