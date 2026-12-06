-- Similar report warning and possible duplicates (migration
-- 20261208000200, and same type only from 20261210000400): radius, time window, shared category, own and closed
-- reports excluded, sensitive reports by barangay without distance, access
-- by role, threshold limits, and the submit_report flag.
begin;
create extension if not exists pgtap with schema extensions;

select plan(42);

-------------------------------------------------------------------------------
-- Fixtures. P = (13.8600, 121.0000), away from the seed data; 0.000904
-- degrees of latitude ~ 100 m.
-- A: verified resident of Dita (6) who follows Ibabao (9). B: reporter.
-------------------------------------------------------------------------------
insert into auth.users (id, email, raw_user_meta_data) values
  ('e1000000-0000-4000-8000-00000000000a', 'sim.a@example.test',
   '{"display_name":"Similar A","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('e1000000-0000-4000-8000-00000000000b', 'sim.b@example.test',
   '{"display_name":"Similar B","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('e1000000-0000-4000-8000-00000000000c', 'sim.old@example.test',
   '{"display_name":"Similar Old Consent","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('e1000000-0000-4000-8000-00000000000d', 'sim.unverified@example.test',
   '{"display_name":"Similar Unverified","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}');
update public.profiles set verification_status = 'approved'
where id in ('e1000000-0000-4000-8000-00000000000a', 'e1000000-0000-4000-8000-00000000000b',
             'e1000000-0000-4000-8000-00000000000c');
update public.profiles set consent_version = '2026-11-v2' where id = 'e1000000-0000-4000-8000-00000000000c';
insert into public.followed_barangays (user_id, barangay_id) values ('e1000000-0000-4000-8000-00000000000a', 9);
insert into auth.users (id, email, raw_app_meta_data) values
  ('e1000000-0000-4000-8000-0000000000ad', 'sim.admin@example.test', '{"cc_role":"admin"}'),
  ('e1000000-0000-4000-8000-0000000000f1', 'sim.staff@example.test', '{"cc_role":"office_staff","cc_office_id":"2"}');
update public.profiles set role = 'admin' where id = 'e1000000-0000-4000-8000-0000000000ad';
update public.profiles set role = 'office_staff', office_id = 2 where id = 'e1000000-0000-4000-8000-0000000000f1';

create function pg_temp.rid(p text) returns uuid language sql immutable as $$
  select ('e2000000-0000-4000-8000-' || lpad(p, 12, '0'))::uuid
$$;

-- (key, reporter, lat offset in metres, barangay, hours ago, categories)
insert into public.reports (id, client_uuid, reporter_id, description, lat, lng, barangay_id, created_at)
select pg_temp.rid(k), gen_random_uuid(), reporter::uuid, 'Simulated report ' || k || ' (description must stay hidden).',
       13.8600 + metres * 0.00000904, 121.0000, brgy, now() - hours * interval '1 hour'
from (values
  ('1',  'e1000000-0000-4000-8000-00000000000b', 100, 9,  1),   -- flood, 100 m, followed barangay
  ('2',  'e1000000-0000-4000-8000-00000000000b', 40,  14, 2),   -- flood + accident, 40 m, other barangay
  ('11', 'e1000000-0000-4000-8000-00000000000b', 130, 6,  3),   -- flood, 130 m, own barangay
  ('12', 'e1000000-0000-4000-8000-00000000000b', 140, 6,  4),   -- flood, 140 m (4th match: cut by the limit)
  ('6',  'e1000000-0000-4000-8000-00000000000a', 20,  6,  1),   -- flood by A (own report)
  ('7',  'e1000000-0000-4000-8000-00000000000b', 10,  6,  1),   -- flood, resolved
  ('8',  'e1000000-0000-4000-8000-00000000000b', 10,  6,  1),   -- flood, rejected
  ('13', 'e1000000-0000-4000-8000-00000000000b', 0,   6,  30),  -- flood, 30 hours ago
  ('21', 'e1000000-0000-4000-8000-00000000000b', 200, 6,  1),   -- waste, 200 m
  ('22', 'e1000000-0000-4000-8000-00000000000b', 50,  6,  30),  -- waste, 50 m, 30 hours ago
  ('23', 'e1000000-0000-4000-8000-00000000000b', 60,  6,  23),  -- waste, 60 m, 23 hours ago
  ('31', 'e1000000-0000-4000-8000-00000000000b', 2000, 6, 1),   -- medical + flood, 2 km, Dita
  ('32', 'e1000000-0000-4000-8000-00000000000b', 10,  9,  1)    -- medical, 10 m, Ibabao
) as f (k, reporter, metres, brgy, hours);

insert into public.report_categories (report_id, category, position)
select pg_temp.rid(k), c::public.report_category, pos
from (values ('1', 'flood', 1), ('2', 'flood', 1), ('2', 'accident', 2), ('11', 'flood', 1), ('12', 'flood', 1),
             ('6', 'flood', 1), ('7', 'flood', 1), ('8', 'flood', 1), ('13', 'flood', 1),
             ('21', 'waste', 1), ('22', 'waste', 1), ('23', 'waste', 1),
             ('31', 'medical', 1), ('31', 'flood', 2), ('32', 'medical', 1)) as x (k, c, pos);

-- 7: resolved by an office; 8: rejected by an admin.
insert into public.report_routes (report_id, office_id, status) values (pg_temp.rid('7'), (select min(id) from public.offices), 'resolved');
update public.reports set review_status = 'accepted' where id = pg_temp.rid('7');
update public.reports set review_status = 'rejected', reviewed_at = now(), review_reason = 'Not an incident (simulated).'
where id = pg_temp.rid('8');

-- Keep the seed data out of the time window (rolled back at the end).
update public.reports set created_at = now() - interval '60 days' where id::text not like 'e2000000-%';

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('role', 'authenticated', true),
         set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.similar(p_categories text) returns uuid[] language sql as $$
  select coalesce(array_agg(s.id), '{}')
  from public.similar_reports(13.8600, 121.0000, p_categories::public.report_category[], 6::smallint) s
$$;

-------------------------------------------------------------------------------
-- Structure and settings
-------------------------------------------------------------------------------
select is((select similar_radius_m::int from public.community_thresholds), 150, 'the default similarity radius is 150 m');
select is((select similar_window_hours::int from public.community_thresholds), 24, 'the default time window is 24 hours');
select col_default_is('public', 'reports', 'similar_warning_shown', 'false', 'similar_warning_shown defaults to false');
select is((select count(*)::int from pg_proc where proname = 'submit_report'), 1, 'only one submit_report exists (no ambiguous overload)');
select ok(pg_get_function_result('public.similar_reports(double precision, double precision, public.report_category[], smallint)'::regprocedure)
          !~ '(description|reporter|\mlat\M|\mlng\M|location|photo|media)',
  'similar_reports never returns the description, reporter, coordinates, or media');

-------------------------------------------------------------------------------
-- Matching (as resident A)
-------------------------------------------------------------------------------
select pg_temp.login('e1000000-0000-4000-8000-00000000000a');
select is(pg_temp.similar('{flood}'), array[pg_temp.rid('2'), pg_temp.rid('1'), pg_temp.rid('11')],
  'nearest open reports with a shared category, within the radius and window, at most 3 (own, resolved, rejected, old, and the 4th excluded)');
select ok(not (pg_temp.similar('{flood}') && array[pg_temp.rid('6')]), 'the caller''s own reports are excluded');
select ok(not (pg_temp.similar('{flood}') && array[pg_temp.rid('7'), pg_temp.rid('8')]), 'resolved and rejected reports are excluded');
select is(pg_temp.similar('{fire}'), '{}'::uuid[], 'reports with no shared category are not suggested');
select is(pg_temp.similar('{waste}'), array[pg_temp.rid('23')],
  'only reports inside the radius (not 200 m) and the window (not 30 hours ago) are suggested');
select is((select array_agg(s.distance_m order by s.distance_m)
           from public.similar_reports(13.8600, 121.0000, '{flood}', 6::smallint) s),
          array[40, 100, 130], 'distances are rounded to 10 m');
select is((select array_agg(s.can_confirm order by s.distance_m)
           from public.similar_reports(13.8600, 121.0000, '{flood}', 6::smallint) s),
          array[false, true, true], 'can_confirm follows the vote rule (own or followed barangay only)');
select ok((select bool_and(s.status is not null and s.created_at is not null and s.barangay_name is null and not s.is_sensitive)
           from public.similar_reports(13.8600, 121.0000, '{flood}', 6::smallint) s),
  'non-sensitive reports show the status and time, not the barangay');
select is(pg_temp.similar('{flood,fire}'), array[pg_temp.rid('2'), pg_temp.rid('1'), pg_temp.rid('11')],
  'one shared category is enough');
select is((select count(*)::int from public.similar_reports(14.5, 121.05, '{flood}', 6::smallint)), 0,
  'a location outside Cuenca returns nothing');
select is((select count(*)::int from public.similar_reports(13.86, 121.00, '{}', 6::smallint)), 0,
  'no categories returns nothing');

-- Sensitive reports: matched by barangay, never by distance.
select is(pg_temp.similar('{medical}'), array[pg_temp.rid('31')],
  'medical reports are matched by barangay (2 km away in Dita), not by radius (10 m away in Ibabao)');
select results_eq(
  $$select main_category::text, barangay_name, distance_m, status::text, created_at, is_sensitive
    from public.similar_reports(13.8600, 121.0000, '{medical}', 6::smallint)$$,
  $$values ('medical', 'Dita', null::integer, null::text, null::timestamptz, true)$$,
  'sensitive reports return only the category and barangay (no distance, status, or time)');

-- The caller's own vote is returned.
select lives_ok($$select * from public.cast_vote(pg_temp.rid('1'), 'confirm')$$, 'A confirms report 1 (followed barangay)');
select is((select s.my_vote::text from public.similar_reports(13.8600, 121.0000, '{flood}', 6::smallint) s where s.id = pg_temp.rid('1')),
  'confirm', 'the caller''s own vote is returned');

-------------------------------------------------------------------------------
-- Access
-------------------------------------------------------------------------------
select pg_temp.login('e1000000-0000-4000-8000-00000000000d');
select throws_ok($$select * from public.similar_reports(13.86, 121.00, '{flood}')$$, '42501', null,
  'unverified residents cannot check for similar reports');
select pg_temp.login('e1000000-0000-4000-8000-00000000000c');
select throws_ok($$select * from public.similar_reports(13.86, 121.00, '{flood}')$$, '42501', 'Accept the updated privacy notice first',
  'residents with an old privacy notice cannot check');
select pg_temp.login('e1000000-0000-4000-8000-0000000000f1');
select throws_ok($$select * from public.similar_reports(13.86, 121.00, '{flood}')$$, '42501', null, 'office staff cannot call similar_reports');
select throws_ok($$select * from public.possible_duplicate_reports(pg_temp.rid('1'))$$, '42501', null,
  'office staff cannot see possible duplicates');
select pg_temp.login('e1000000-0000-4000-8000-0000000000ad');
select throws_ok($$select * from public.similar_reports(13.86, 121.00, '{flood}')$$, '42501', null, 'admins use possible duplicates instead');
reset role;
select ok(not has_function_privilege('anon', 'public.similar_reports(double precision, double precision, public.report_category[], smallint)', 'execute'),
  'anonymous visitors cannot call similar_reports');

-------------------------------------------------------------------------------
-- Possible duplicates (admins)
-------------------------------------------------------------------------------
select pg_temp.login('e1000000-0000-4000-8000-00000000000a');
select throws_ok($$select * from public.possible_duplicate_reports(pg_temp.rid('1'))$$, '42501', null,
  'residents cannot see possible duplicates');
select pg_temp.login('e1000000-0000-4000-8000-0000000000ad');
select set_eq(
  $$select id from public.possible_duplicate_reports(pg_temp.rid('1'))$$,
  $$select unnest(array[pg_temp.rid('2'), pg_temp.rid('11'), pg_temp.rid('12'), pg_temp.rid('6'), pg_temp.rid('7'), pg_temp.rid('8')])$$,
  'admins see reports with a shared category within the radius and window, of any status (the 30-hour-old report is outside)');
select is((select description from public.possible_duplicate_reports(pg_temp.rid('1')) where id = pg_temp.rid('2')),
  'Simulated report 2 (description must stay hidden).', 'admins see the descriptions of possible duplicates');

-------------------------------------------------------------------------------
-- Threshold limits (admins edit; CHECK constraints)
-------------------------------------------------------------------------------
select throws_ok($$update public.community_thresholds set similar_radius_m = 49$$, '23514', null, 'a radius below 50 m is refused');
select throws_ok($$update public.community_thresholds set similar_radius_m = 1001$$, '23514', null, 'a radius above 1000 m is refused');
select throws_ok($$update public.community_thresholds set similar_window_hours = 0$$, '23514', null, 'a window below 1 hour is refused');
select throws_ok($$update public.community_thresholds set similar_window_hours = 73$$, '23514', null, 'a window above 72 hours is refused');
update public.community_thresholds set similar_radius_m = 250, similar_window_hours = 36;
select pg_temp.login('e1000000-0000-4000-8000-00000000000a');
select is(pg_temp.similar('{waste}'), array[pg_temp.rid('22'), pg_temp.rid('23'), pg_temp.rid('21')],
  'a larger radius and window (set by an admin) take effect at once');
select pg_temp.login('e1000000-0000-4000-8000-0000000000f1');
update public.community_thresholds set similar_radius_m = 1000;
reset role;
select is((select similar_radius_m::int from public.community_thresholds), 250, 'office staff cannot change the settings');

-------------------------------------------------------------------------------
-- submit_report records whether the warning was shown
-------------------------------------------------------------------------------
select pg_temp.login('e1000000-0000-4000-8000-00000000000a');
select lives_ok($$select public.submit_report('e3000000-0000-4000-8000-000000000001', 'emergency', '{flood}',
  'Flooded road near the chapel (test).', 13.8600, 121.0000, 10, 'gps', 6::smallint, true)$$,
  'submit_report accepts p_similar_warning_shown');
select lives_ok($$select public.submit_report('e3000000-0000-4000-8000-000000000002', 'emergency', '{flood}',
  'Second flood report (test).', 13.8600, 121.0000)$$, 'submit_report still works without the flag');
reset role;
select is((select array_agg(similar_warning_shown order by client_uuid) from public.reports
           where client_uuid in ('e3000000-0000-4000-8000-000000000001', 'e3000000-0000-4000-8000-000000000002')),
          array[true, false], 'submit_report stores the warning flag (default false)');

-------------------------------------------------------------------------------
-- Same report type only (20261210000400)
-------------------------------------------------------------------------------
insert into public.reports (id, client_uuid, reporter_id, description, lat, lng, barangay_id, created_at) values
  (pg_temp.rid('41'), gen_random_uuid(), 'e1000000-0000-4000-8000-00000000000b',
   'Clogged canal beside the flooded road (test).', 13.8600 + 30 * 0.00000904, 121.0000, 6, now() - interval '1 hour');
insert into public.report_categories (report_id, category, position) values (pg_temp.rid('41'), 'road', 1);
select pg_temp.login('e1000000-0000-4000-8000-00000000000a');
select is(pg_temp.similar('{road}'), array[pg_temp.rid('41')], 'a community issue matches community issues nearby');
select ok(not (pg_temp.similar('{flood}') && array[pg_temp.rid('41')]),
  'an emergency never matches a community issue at the same place');
select is(pg_temp.similar('{flood,road}'), '{}'::uuid[], 'a list that mixes both types matches nothing');
select pg_temp.login('e1000000-0000-4000-8000-0000000000ad');
select ok(not exists (select 1 from public.possible_duplicate_reports(pg_temp.rid('1')) d where d.id = pg_temp.rid('41')),
  'possible duplicates of an emergency never include a community issue');
reset role;

select * from finish();
rollback;
