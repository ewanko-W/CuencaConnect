-- Demo accounts and demo data for LOCAL DEVELOPMENT ONLY.
-- Load order (supabase/config.jsonc, "sql_paths"):
--   1. seed/reference_data.sql     offices and keywords (safe for the hosted demo)
--   2. seed.sql                    THIS FILE: demo accounts with a known password
--   3. seed/simulated_reports.sql  simulated reports (safe for the hosted demo)
-- RULE: simulated data only. All names are fictitious, all emails use the
-- reserved domain example.test. The demo password below is for local test
-- accounts only: NEVER run this file on a hosted project.

-------------------------------------------------------------------------------
-- Demo accounts (password: CuencaDemo2026!)
--   admin@example.test      -> admin (provisioned via app_metadata)
--   bfp.staff@example.test  -> office_staff, BFP
--   resident@example.test   -> resident, Barangay Dita, unverified
-------------------------------------------------------------------------------
do $$
declare
  demo record;
begin
  for demo in
    select * from (values
      ('00000000-0000-4000-8000-000000000001'::uuid, 'admin@example.test',
        '{"provider":"email","providers":["email"],"cc_role":"admin"}'::jsonb,
        '{"display_name":"Demo Admin"}'::jsonb),
      ('00000000-0000-4000-8000-000000000002'::uuid, 'bfp.staff@example.test',
        '{"provider":"email","providers":["email"],"cc_role":"office_staff","cc_office_id":"2"}'::jsonb,
        '{"display_name":"Demo BFP Staff"}'::jsonb),
      ('00000000-0000-4000-8000-000000000003'::uuid, 'resident@example.test',
        '{"provider":"email","providers":["email"]}'::jsonb,
        '{"display_name":"Juan Dela Cruz (Demo)","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'::jsonb)
    ) as t (id, email, app_meta, user_meta)
  loop
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, email_change, email_change_token_new, recovery_token
    ) values (
      '00000000-0000-0000-0000-000000000000', demo.id, 'authenticated', 'authenticated',
      demo.email, extensions.crypt('CuencaDemo2026!', extensions.gen_salt('bf')), now(),
      demo.app_meta, demo.user_meta, now(), now(), '', '', '', ''
    ) on conflict (id) do nothing;

    insert into auth.identities (
      id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
    )
    select gen_random_uuid(), demo.id, demo.id::text,
           jsonb_build_object('sub', demo.id::text, 'email', demo.email, 'email_verified', true),
           'email', now(), now(), now()
    where not exists (
      select 1 from auth.identities i where i.user_id = demo.id and i.provider = 'email'
    );
  end loop;
end;
$$;

-------------------------------------------------------------------------------
-- Verified demo residents (password: CuencaDemo2026!)
--   verified.resident@example.test -> approved, Barangay Dita (can report and vote)
--   neighbor@example.test          -> approved, Barangay Ibabao
-- Verification is set directly here as postgres; in the app it is set by an
-- admin through review_verification (/admin/verifications).
-------------------------------------------------------------------------------
do $$
declare
  demo record;
begin
  for demo in
    select * from (values
      ('00000000-0000-4000-8000-000000000004'::uuid, 'verified.resident@example.test',
        '{"display_name":"Maria Santos (Demo)","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'::jsonb),
      ('00000000-0000-4000-8000-000000000005'::uuid, 'neighbor@example.test',
        '{"display_name":"Pedro Reyes (Demo)","barangay_id":"9","consent_given":"true","consent_version":"2026-12-v3"}'::jsonb)
    ) as t (id, email, user_meta)
  loop
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, email_change, email_change_token_new, recovery_token
    ) values (
      '00000000-0000-0000-0000-000000000000', demo.id, 'authenticated', 'authenticated',
      demo.email, extensions.crypt('CuencaDemo2026!', extensions.gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}'::jsonb, demo.user_meta, now(), now(), '', '', '', ''
    ) on conflict (id) do nothing;

    insert into auth.identities (
      id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at
    )
    select gen_random_uuid(), demo.id, demo.id::text,
           jsonb_build_object('sub', demo.id::text, 'email', demo.email, 'email_verified', true),
           'email', now(), now(), now()
    where not exists (
      select 1 from auth.identities i where i.user_id = demo.id and i.provider = 'email'
    );
  end loop;
end;
$$;

update public.profiles set verification_status = 'approved'
where id in ('00000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000005');

-------------------------------------------------------------------------------
-- Sample reports (fictitious incidents around the town center)
-------------------------------------------------------------------------------
-- One statement, so each report and its categories commit together
-- (a report without a category is rejected at commit).
do $seed$
begin
  insert into public.reports
    (id, client_uuid, reporter_id, report_type, description, lat, lng, gps_accuracy_m, location_source, created_at, barangay_id)
  values
    ('a0000000-0000-4000-8000-000000000001', 'c0000000-0000-4000-8000-000000000001',
     '00000000-0000-4000-8000-000000000005',
     'emergency',
     'Knee-deep flooding on the road near the chapel after heavy rain.', 13.9112, 121.0478, 12, 'gps', now() - interval '3 hours', 9),
    ('a0000000-0000-4000-8000-000000000002', 'c0000000-0000-4000-8000-000000000002',
     '00000000-0000-4000-8000-000000000005',
     'community_issue',
     'Large pothole in the middle of the lane, motorcycles swerving.', 13.9061, 121.0547, 20, 'adjusted', now() - interval '1 day', 15),
    ('a0000000-0000-4000-8000-000000000003', 'c0000000-0000-4000-8000-000000000003',
     '00000000-0000-4000-8000-000000000005',
     'community_issue',
     'Streetlight has been out for three nights on the corner.', 13.9135, 121.0525, 15, 'gps', now() - interval '2 days', 14),
    ('a0000000-0000-4000-8000-000000000004', 'c0000000-0000-4000-8000-000000000004',
     '00000000-0000-4000-8000-000000000004',
     'community_issue',
     'Uncollected garbage piling up beside the waiting shed.', 13.9088, 121.0499, 8, 'gps', now() - interval '5 hours', 6),
    ('a0000000-0000-4000-8000-000000000005', 'c0000000-0000-4000-8000-000000000005',
     '00000000-0000-4000-8000-000000000004',
     'community_issue',
     'Fallen tree branch blocking half of the road, already cleared.', 13.9040, 121.0580, 10, 'gps', now() - interval '4 days', 16),
    -- Unrouted critical reports in Filipino (triaged by the keyword lists).
    ('a0000000-0000-4000-8000-000000000006', 'c0000000-0000-4000-8000-000000000006',
     '00000000-0000-4000-8000-000000000004',
     'emergency',
     'May sunog sa likod ng palengke, makapal ang usok.', 13.9079, 121.0521, 9, 'gps', now() - interval '20 minutes', 6),
    ('a0000000-0000-4000-8000-000000000007', 'c0000000-0000-4000-8000-000000000007',
     '00000000-0000-4000-8000-000000000005',
     'emergency',
     'May lalaking walang malay sa tapat ng simbahan.', 13.9101, 121.0509, 11, 'gps', now() - interval '45 minutes', 14),
    -- Community issues, including a critical one (keyword "electrocuted"),
    -- and a road accident (Emergency).
    ('a0000000-0000-4000-8000-000000000008', 'c0000000-0000-4000-8000-000000000008',
     '00000000-0000-4000-8000-000000000005',
     'community_issue',
     'Drainage canal beside the chapel road is clogged after the flood.', 13.9110, 121.0482, 14, 'gps', now() - interval '2 hours', 9),
    ('a0000000-0000-4000-8000-000000000009', 'c0000000-0000-4000-8000-000000000009',
     '00000000-0000-4000-8000-000000000004',
     'community_issue',
     'Live wire hanging low near the basketball court, a dog was electrocuted.', 13.9084, 121.0506, 10, 'gps', now() - interval '30 minutes', 6),
    ('a0000000-0000-4000-8000-000000000010', 'c0000000-0000-4000-8000-000000000010',
     '00000000-0000-4000-8000-000000000005',
     'emergency',
     'Banggaan ng tricycle at motorsiklo sa may highway, may sugatan.', 13.9127, 121.0531, 8, 'gps', now() - interval '1 hour', 14)
  on conflict (id) do nothing;

  -- Categories (at least one per report; the first is the main category).
  -- Every category of a report is of the report's type. Report 10 shows a
  -- report with two categories.
  insert into public.report_categories (report_id, category, position)
  values
    ('a0000000-0000-4000-8000-000000000001', 'flood', 1),
    ('a0000000-0000-4000-8000-000000000002', 'road', 1),
    ('a0000000-0000-4000-8000-000000000003', 'utilities', 1),
    ('a0000000-0000-4000-8000-000000000004', 'waste', 1),
    ('a0000000-0000-4000-8000-000000000005', 'road', 1),
    ('a0000000-0000-4000-8000-000000000006', 'fire', 1),
    ('a0000000-0000-4000-8000-000000000007', 'medical', 1),
    ('a0000000-0000-4000-8000-000000000008', 'road', 1),
    ('a0000000-0000-4000-8000-000000000009', 'utilities', 1),
    ('a0000000-0000-4000-8000-000000000010', 'accident', 1),
    ('a0000000-0000-4000-8000-000000000010', 'medical', 2)
  on conflict do nothing;
end;
$seed$;

-- Review and routing (the overall status and the resident timeline are
-- derived by triggers from the review and each office's route).
do $$
declare
  v_note text;
begin
  -- Report 2: accepted and sent to the Engineering Office, which received it.
  insert into public.report_routes (report_id, office_id) values ('a0000000-0000-4000-8000-000000000002', 5)
  on conflict do nothing;
  perform set_config('cc.status_note', 'Sent to Municipal Engineering Office.', true);
  update public.reports set review_status = 'accepted', reviewed_at = now()
  where id = 'a0000000-0000-4000-8000-000000000002';
  perform set_config('cc.status_note', 'Inspection team acknowledged the report.', true);
  update public.report_routes set status = 'acknowledged'
  where report_id = 'a0000000-0000-4000-8000-000000000002' and office_id = 5;

  -- Report 5: Engineering Office worked on it and resolved it.
  insert into public.report_routes (report_id, office_id) values ('a0000000-0000-4000-8000-000000000005', 5)
  on conflict do nothing;
  perform set_config('cc.status_note', 'Sent to Municipal Engineering Office.', true);
  update public.reports set review_status = 'accepted', reviewed_at = now()
  where id = 'a0000000-0000-4000-8000-000000000005';
  perform set_config('cc.status_note', 'Crew dispatched.', true);
  update public.report_routes set status = 'in_progress'
  where report_id = 'a0000000-0000-4000-8000-000000000005' and office_id = 5;
  perform set_config('cc.status_note', 'Branch removed; road is clear.', true);
  update public.report_routes set status = 'resolved'
  where report_id = 'a0000000-0000-4000-8000-000000000005' and office_id = 5;

  -- Report 6 (critical fire): sent to the Bureau of Fire Protection, which
  -- has not opened it yet (so bfp.staff@example.test has work to do).
  insert into public.report_routes (report_id, office_id) values ('a0000000-0000-4000-8000-000000000006', 2)
  on conflict do nothing;
  perform set_config('cc.status_note', 'Sent to Bureau of Fire Protection - Cuenca.', true);
  update public.reports set review_status = 'accepted', reviewed_at = now()
  where id = 'a0000000-0000-4000-8000-000000000006';

  -- Report 1 (flood, Emergency): sent to the MDRRMO, which received it.
  insert into public.report_routes (report_id, office_id) values ('a0000000-0000-4000-8000-000000000001', 1)
  on conflict do nothing;
  v_note := 'Sent to Municipal Disaster Risk Reduction and Management Office.';
  perform set_config('cc.status_note', v_note, true);
  update public.reports set review_status = 'accepted', reviewed_at = now()
  where id = 'a0000000-0000-4000-8000-000000000001';
  perform set_config('cc.status_note', 'The MDRRMO team is checking the area.', true);
  update public.report_routes set status = 'acknowledged'
  where report_id = 'a0000000-0000-4000-8000-000000000001' and office_id = 1;

  -- Report 8 (clogged canal, Community Issue): sent to the Engineering
  -- Office, which received it.
  insert into public.report_routes (report_id, office_id) values ('a0000000-0000-4000-8000-000000000008', 5)
  on conflict do nothing;
  perform set_config('cc.status_note', 'Sent to Municipal Engineering Office.', true);
  update public.reports set review_status = 'accepted', reviewed_at = now()
  where id = 'a0000000-0000-4000-8000-000000000008';
  perform set_config('cc.status_note', 'The Engineering Office is checking the canal.', true);
  update public.report_routes set status = 'acknowledged'
  where report_id = 'a0000000-0000-4000-8000-000000000008' and office_id = 5;
  perform set_config('cc.status_note', '', true);

  -- Routing history for the admin page (seeded without an acting admin).
  insert into public.report_route_history (report_id, office_id, event, from_status, to_status, note)
  select x.report_id::uuid, x.office_id, x.event, x.from_status, x.to_status, x.note
  from (values
    ('a0000000-0000-4000-8000-000000000002', null::smallint, 'accepted', 'pending', 'accepted', null::text),
    ('a0000000-0000-4000-8000-000000000002', 5::smallint, 'routed', null, 'new', 'Road damage near the plaza'),
    ('a0000000-0000-4000-8000-000000000002', 5::smallint, 'status_changed', 'new', 'acknowledged', 'Inspection scheduled'),
    ('a0000000-0000-4000-8000-000000000005', null, 'accepted', 'pending', 'accepted', null),
    ('a0000000-0000-4000-8000-000000000005', 5, 'routed', null, 'new', null),
    ('a0000000-0000-4000-8000-000000000005', 5, 'status_changed', 'new', 'in_progress', 'Crew dispatched'),
    ('a0000000-0000-4000-8000-000000000005', 5, 'status_changed', 'in_progress', 'resolved', 'Branch removed'),
    ('a0000000-0000-4000-8000-000000000006', null, 'accepted', 'pending', 'accepted', null),
    ('a0000000-0000-4000-8000-000000000006', 2, 'routed', null, 'new', 'Critical fire near the market'),
    ('a0000000-0000-4000-8000-000000000001', null, 'accepted', 'pending', 'accepted', null),
    ('a0000000-0000-4000-8000-000000000001', 1, 'routed', null, 'new', 'Flooding near the chapel'),
    ('a0000000-0000-4000-8000-000000000001', 1, 'status_changed', 'new', 'acknowledged', null),
    ('a0000000-0000-4000-8000-000000000008', null, 'accepted', 'pending', 'accepted', null),
    ('a0000000-0000-4000-8000-000000000008', 5, 'routed', null, 'new', 'Clogged canal'),
    ('a0000000-0000-4000-8000-000000000008', 5, 'status_changed', 'new', 'acknowledged', null)
  ) as x (report_id, office_id, event, from_status, to_status, note)
  where not exists (select 1 from public.report_route_history h where h.report_id = x.report_id::uuid);
end;
$$;

-- Spread history timestamps after each report's creation for a realistic timeline.
update public.report_status_history h
set created_at = r.created_at + (h.id - first.min_id) * interval '2 hours'
from public.reports r,
     (select report_id, min(id) as min_id from public.report_status_history group by report_id) first
where h.report_id = r.id and first.report_id = r.id and r.id::text like 'a0000000-%';

-- Followed barangays: residents confirm or dispute only reports in their own
-- or followed barangays. Maria (Dita, 6) follows Ibabao (9); Pedro (Ibabao)
-- follows Dita.
insert into public.followed_barangays (user_id, barangay_id) values
  ('00000000-0000-4000-8000-000000000004', 9),
  ('00000000-0000-4000-8000-000000000005', 6)
on conflict do nothing;

-- Votes (one per user per report; never on one's own report; only in the
-- voter's own or followed barangays).
insert into public.report_votes (report_id, voter_id, vote) values
  ('a0000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000004', 'confirm'),
  ('a0000000-0000-4000-8000-000000000004', '00000000-0000-4000-8000-000000000005', 'confirm')
on conflict do nothing;

-------------------------------------------------------------------------------
-- More verified demo residents, to demonstrate the community thresholds
-- (default: 3 confirmations to confirm, 3 disputes to dispute, ratio 2.0).
-------------------------------------------------------------------------------
do $$
declare
  demo record;
begin
  for demo in
    select * from (values
      ('00000000-0000-4000-8000-000000000006'::uuid, 'ana.demo@example.test', 'Ana Reyes (Demo)', '6'),
      ('00000000-0000-4000-8000-000000000007'::uuid, 'jose.demo@example.test', 'Jose Garcia (Demo)', '9'),
      ('00000000-0000-4000-8000-000000000008'::uuid, 'liza.demo@example.test', 'Liza Mendoza (Demo)', '14')
    ) as t (id, email, display_name, barangay_id)
  loop
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, email_change, email_change_token_new, recovery_token
    ) values (
      '00000000-0000-0000-0000-000000000000', demo.id, 'authenticated', 'authenticated',
      demo.email, extensions.crypt('CuencaDemo2026!', extensions.gen_salt('bf')), now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object('display_name', demo.display_name, 'barangay_id', demo.barangay_id,
                         'consent_given', 'true', 'consent_version', '2026-12-v3'),
      now(), now(), '', '', '', ''
    ) on conflict (id) do nothing;

    insert into auth.identities (id, user_id, provider_id, identity_data, provider, last_sign_in_at, created_at, updated_at)
    select gen_random_uuid(), demo.id, demo.id::text,
           jsonb_build_object('sub', demo.id::text, 'email', demo.email, 'email_verified', true),
           'email', now(), now(), now()
    where not exists (select 1 from auth.identities i where i.user_id = demo.id and i.provider = 'email');
  end loop;
end;
$$;

update public.profiles set verification_status = 'approved'
where id in ('00000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-000000000007',
             '00000000-0000-4000-8000-000000000008');

-- The demo residents' (simulated) ID verifications: approved by the demo
-- admin 30 days ago, so the images were already deleted after the 7-day
-- limit. Only the ID type, the result, and the dates are kept.
insert into public.id_verifications (user_id, id_type_id, status, submitted_at, reviewed_by, reviewed_at, images_purged_at)
select d.id, d.id_type_id, 'approved', now() - interval '31 days',
       '00000000-0000-4000-8000-000000000001', now() - interval '30 days', now() - interval '23 days'
from (values
  ('00000000-0000-4000-8000-000000000004'::uuid, 1::smallint),
  ('00000000-0000-4000-8000-000000000005'::uuid, 2::smallint),
  ('00000000-0000-4000-8000-000000000006'::uuid, 5::smallint),
  ('00000000-0000-4000-8000-000000000007'::uuid, 1::smallint),
  ('00000000-0000-4000-8000-000000000008'::uuid, 6::smallint)
) as d (id, id_type_id)
where not exists (select 1 from public.id_verifications v where v.user_id = d.id);

-- Ana (Dita) follows Ibabao and Barangay 14; Jose (Ibabao) follows Dita and
-- Barangay 14; Liza (Barangay 14) follows Dita and Ibabao.
insert into public.followed_barangays (user_id, barangay_id) values
  ('00000000-0000-4000-8000-000000000006', 9),
  ('00000000-0000-4000-8000-000000000006', 14),
  ('00000000-0000-4000-8000-000000000007', 6),
  ('00000000-0000-4000-8000-000000000007', 14),
  ('00000000-0000-4000-8000-000000000008', 6),
  ('00000000-0000-4000-8000-000000000008', 9)
on conflict do nothing;

-- Flood report (a1): confirmed by the community (4 confirmations).
-- Streetlight report (a3): disputed (3 disputes) -> hidden from the residents' map.
-- Critical fire report (a6): disputed (3 disputes) -> still critical and still visible.
insert into public.report_votes (report_id, voter_id, vote) values
  ('a0000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000006', 'confirm'),
  ('a0000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000007', 'confirm'),
  ('a0000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000008', 'confirm'),
  ('a0000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000006', 'dispute'),
  ('a0000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000007', 'dispute'),
  ('a0000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000008', 'dispute'),
  ('a0000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-000000000005', 'dispute'),
  ('a0000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-000000000007', 'dispute'),
  ('a0000000-0000-4000-8000-000000000006', '00000000-0000-4000-8000-000000000008', 'dispute')
on conflict do nothing;

-------------------------------------------------------------------------------
-- Sample alerts
-------------------------------------------------------------------------------
insert into public.alerts (id, title_en, body_en, title_fil, body_fil, level, scope, target_barangay_ids, starts_at, expires_at, created_by)
values
  ('b0000000-0000-4000-8000-000000000001', 'Heavy rainfall advisory',
   'Moderate to heavy rain is expected this afternoon. Avoid low-lying roads and keep emergency kits ready. (Sample alert)',
   'Paalala: malakas na ulan',
   'Inaasahan ang katamtaman hanggang malakas na ulan ngayong hapon. Iwasan ang mabababang daan at ihanda ang emergency kit. (Halimbawang alerto)',
   'advisory', 'municipality', '{}', now() - interval '1 hour', now() + interval '2 days',
   '00000000-0000-4000-8000-000000000001'),
  ('b0000000-0000-4000-8000-000000000002', 'Flood warning for Barangay Dita',
   'Water levels near the creek are rising. Residents along the creek should prepare to evacuate to the barangay hall. (Sample alert)',
   'Babala sa baha para sa Barangay Dita',
   'Tumataas ang tubig sa sapa. Maghanda sa paglikas papunta sa barangay hall ang mga nakatira sa tabi ng sapa. (Halimbawang alerto)',
   'warning', 'barangay', '{6}', now() - interval '30 minutes', now() + interval '1 day',
   '00000000-0000-4000-8000-000000000001'),
  ('b0000000-0000-4000-8000-000000000003', 'Scheduled water interruption in Ibabao',
   'Water service will be interrupted from 9:00 AM to 3:00 PM for pipe repairs. (Sample alert)',
   null, null,
   'advisory', 'barangay', '{9}', now() - interval '2 hours', now() + interval '1 day',
   '00000000-0000-4000-8000-000000000001'),
  ('b0000000-0000-4000-8000-000000000004', 'Expired: road clearing operations',
   'Clearing operations have ended. (Sample alert, expired)',
   null, null,
   'advisory', 'municipality', '{}', now() - interval '5 days', now() - interval '4 days',
   '00000000-0000-4000-8000-000000000001')
on conflict (id) do nothing;
