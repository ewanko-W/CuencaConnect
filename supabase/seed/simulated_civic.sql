-- Simulated civic-engagement data for demos (fictitious data only).
--
-- * Batch 7a: 8 announcements (one pinned, one archived, some for one
--   barangay only), office hours and sample contact numbers for the six
--   seeded offices, and a sample Citizen's Charter (2 or 3 services per
--   office, with requirements and steps).
-- * Fees, hours, and numbers are SAMPLES, not the municipality's actual
--   values. No real names: steps name a unit or position, never a person.
-- * Deterministic ids (prefix 5e7a... for announcements, 5e7b... for
--   services) and idempotent: each part does nothing if its rows exist.
-- * Safe for the hosted demo: no accounts, no personal data.
-- * Batch 7b: 6 projects (every status, one unpublished draft) with
--   progress updates, and ratings from the simulated residents of
--   simulated_reports.sql when they exist. No photos (no seed images).
-- * Batch 7c: 4 polls (open for all, closed, open for Dita only, and an
--   upcoming draft) with votes from the simulated residents when they
--   exist, and suggestions in every status, some with replies.
-- * Requires the Batch 7 migrations (20261205000100 to 20261205000500)
--   and supabase/seed/reference_data.sql (offices) first.
--
-- Remove everything it created with supabase/seed/remove_simulated_civic.sql.

-- Stop with a clear instruction (instead of "relation does not exist") when
-- the database does not have the Batch 7 migrations yet.
do $$
begin
  if to_regclass('public.announcements') is null or to_regclass('public.office_services') is null
     or to_regclass('public.projects') is null or to_regclass('public.polls') is null
     or to_regclass('public.suggestions') is null then
    raise exception 'The Batch 7 tables are missing. Apply the migrations first (npx supabase db push --remote, or npm run db:reset locally), then run this file again.';
  end if;
end $$;

-------------------------------------------------------------------------------
-- Announcements
-------------------------------------------------------------------------------
insert into public.announcements
  (id, title, body, category, event_date, target_barangay_ids, is_pinned, status, published_at)
select * from (values
  ('5e7a0000-0000-4000-8000-000000000001'::uuid,
   'Scheduled water service interruption this Saturday',
   E'Water service will be interrupted from 8:00 AM to 3:00 PM this Saturday for pipe maintenance near the town center.\n\nPlease store enough water the night before. (Simulated announcement for the prototype.)',
   'advisory'::public.announcement_category, null::timestamptz, '{}'::smallint[], true, 'published'::public.announcement_status,
   now() - interval '1 day'),
  ('5e7a0000-0000-4000-8000-000000000002',
   'Municipal clean-up day',
   E'Join the municipal clean-up day. Assembly is at the town plaza at 6:00 AM. Bring gloves, a hat, and drinking water.\n\nEach barangay will receive a cleaning area. (Simulated announcement for the prototype.)',
   'event', date_trunc('day', now()) + interval '10 days 6 hours', '{}', false, 'published', now() - interval '2 days'),
  ('5e7a0000-0000-4000-8000-000000000003',
   'Office hotlines and services are now in the app',
   E'You can now find the hotlines, office hours, and the Citizen''s Charter of each municipal office in CuencaConnect, under Services. (Simulated announcement for the prototype.)',
   'news', null, '{}', false, 'published', now() - interval '3 days'),
  ('5e7a0000-0000-4000-8000-000000000004',
   'Sample ordinance on waste segregation at source',
   E'Households must separate biodegradable, recyclable, and residual waste before collection. Collection schedules are posted at each barangay hall.\n\nThis is a sample text, not an actual ordinance of the municipality. (Simulated announcement for the prototype.)',
   'ordinance', null, '{}', false, 'published', now() - interval '5 days'),
  ('5e7a0000-0000-4000-8000-000000000005',
   'Road repair along the main Dita barangay road',
   E'One lane of the main barangay road in Dita will be closed from Monday to Wednesday for concrete repair. Please use the alternate route near the chapel. (Simulated announcement for the prototype.)',
   'advisory', null, '{6}', false, 'published', now() - interval '6 hours'),
  ('5e7a0000-0000-4000-8000-000000000006',
   'Libreng konsultasyon sa barangay hall ng Ibabao',
   E'Magkakaroon ng libreng konsultasyon at pagkuha ng blood pressure sa barangay hall ng Ibabao. Magdala ng sariling face mask. (Simulated na anunsiyo para sa prototype.)',
   'event', date_trunc('day', now()) + interval '4 days 8 hours', '{9}', false, 'published', now() - interval '1 day'),
  ('5e7a0000-0000-4000-8000-000000000007',
   'Pagpaparehistro sa pagsasanay sa paghahanda sa sakuna',
   E'Bukas na ang pagpaparehistro para sa pagsasanay sa first aid at paghahanda sa lindol at baha. Magparehistro sa inyong barangay hall hanggang Biyernes. (Simulated na anunsiyo para sa prototype.)',
   'news', null, '{}', false, 'published', now() - interval '4 days'),
  ('5e7a0000-0000-4000-8000-000000000008',
   'Town fiesta schedule from last month',
   E'The schedule of last month''s town fiesta activities. Kept for reference only. (Simulated announcement for the prototype.)',
   'event', now() - interval '30 days', '{}', false, 'archived', now() - interval '40 days')
) as v (id, title, body, category, event_date, target_barangay_ids, is_pinned, status, published_at)
where not exists (select 1 from public.announcements a where a.id::text like '5e7a0000-%');

-------------------------------------------------------------------------------
-- Office hours and sample contact numbers (only where none are set)
-------------------------------------------------------------------------------
update public.offices o
set office_hours = v.hours, contact_numbers = v.numbers
from (values
  (1::smallint, 'Open 24 hours for emergencies; office transactions Monday to Friday, 8:00 AM to 5:00 PM', '{"(043) 000-0001","0900 000 0001"}'::text[]),
  (2, 'Open 24 hours for emergencies; office transactions Monday to Friday, 8:00 AM to 5:00 PM', '{"(043) 000-0002","0900 000 0002"}'),
  (3, 'Open 24 hours; clearance window Monday to Friday, 8:00 AM to 5:00 PM', '{"(043) 000-0003","0900 000 0003"}'),
  (4, 'Monday to Friday, 8:00 AM to 5:00 PM', '{"(043) 000-0004"}'),
  (5, 'Monday to Friday, 8:00 AM to 5:00 PM', '{"(043) 000-0005"}'),
  (6, 'Monday to Friday, 8:00 AM to 5:00 PM', '{"(043) 000-0006"}')
) as v (id, hours, numbers)
where o.id = v.id and o.office_hours is null;

-------------------------------------------------------------------------------
-- Citizen's Charter (sample services)
-------------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from public.office_services s where s.id::text like '5e7b0000-%') then
    return;
  end if;

  insert into public.office_services
    (id, office_id, name, description, who_may_avail, fee_amount, fee_note, processing_time, is_published, sort_order)
  values
    -- MDRRMO (1)
    ('5e7b0000-0000-4000-8000-000000000101', 1, 'Disaster preparedness orientation',
     'An orientation on earthquake, flood, and fire preparedness for barangays, schools, and organizations.',
     'Barangays, schools, and community organizations in Cuenca', 0, null, '7 working days to schedule', true, 1),
    ('5e7b0000-0000-4000-8000-000000000102', 1, 'Hazard assessment certification',
     'A certification of the natural hazards (flood, landslide) affecting a lot, for building or business permits.',
     'Lot owners and permit applicants', 100, 'Sample fee only; confirm with the office.', '3 working days', true, 2),
    -- BFP (2)
    ('5e7b0000-0000-4000-8000-000000000201', 2, 'Fire Safety Inspection Certificate for a business',
     'Inspection of a business establishment before its business permit is issued or renewed.',
     'Owners of new and renewing businesses', 500, 'Sample fee only; the actual fee depends on the assessment.', '3 working days', true, 1),
    ('5e7b0000-0000-4000-8000-000000000202', 2, 'Fire Safety Evaluation Clearance for a building',
     'Evaluation of the building plans for fire safety before a building permit is issued.',
     'Building permit applicants', 300, 'Sample fee only; the actual fee depends on the assessment.', '5 working days', true, 2),
    ('5e7b0000-0000-4000-8000-000000000203', 2, 'Fire drill and fire safety lecture',
     'A fire drill and a lecture on fire prevention for a school, office, or barangay.',
     'Schools, offices, and barangays in Cuenca', 0, null, '5 working days to schedule', true, 3),
    -- PNP (3)
    ('5e7b0000-0000-4000-8000-000000000301', 3, 'Local police clearance',
     'A clearance stating that the applicant has no record in the local police station, for local employment or other purposes.',
     'Residents of Cuenca', 100, 'Sample fee only; confirm with the office.', '1 working day', true, 1),
    ('5e7b0000-0000-4000-8000-000000000302', 3, 'Blotter certification',
     'A certified copy of an entry in the police blotter, for the people involved in the incident.',
     'People named in the blotter entry', 50, 'Sample fee only; confirm with the office.', '1 working day', true, 2),
    -- MHO (4)
    ('5e7b0000-0000-4000-8000-000000000401', 4, 'Health certificate for food handlers',
     'A health certificate required for workers who handle food in restaurants, stores, and markets.',
     'Food handlers working in Cuenca', 150, 'Sample fee only; confirm with the office.', '2 working days', true, 1),
    ('5e7b0000-0000-4000-8000-000000000402', 4, 'Sanitary permit',
     'A permit showing that a business meets the sanitation requirements.',
     'Owners of businesses in Cuenca', 200, 'Sample fee only; confirm with the office.', '3 working days', true, 2),
    -- MEO (5)
    ('5e7b0000-0000-4000-8000-000000000501', 5, 'Building permit',
     'A permit to construct, renovate, or extend a building, after the plans are reviewed.',
     'Owners of the lot or their authorized representatives', 1500, 'Sample fee only; the actual fee depends on the floor area.', '10 working days', true, 1),
    ('5e7b0000-0000-4000-8000-000000000502', 5, 'Excavation permit for road works',
     'A permit to dig along a municipal road, for example to connect water or power lines.',
     'Utility companies and property owners', 500, 'Sample fee only; confirm with the office.', '5 working days', true, 2),
    -- MENRO (6)
    ('5e7b0000-0000-4000-8000-000000000601', 6, 'Collection of bulky waste',
     'A scheduled collection of bulky waste such as old furniture and appliances.',
     'Households in Cuenca', 0, null, 'Next scheduled collection day', true, 1),
    ('5e7b0000-0000-4000-8000-000000000602', 6, 'Tree cutting endorsement',
     'An endorsement needed before a tree on private land may be cut or pruned.',
     'Lot owners', 0, null, '5 working days, including a site visit', true, 2);

  insert into public.service_requirements (service_id, position, requirement, where_to_secure) values
    ('5e7b0000-0000-4000-8000-000000000101', 1, 'Request letter from the barangay or organization', 'Requesting barangay or organization'),
    ('5e7b0000-0000-4000-8000-000000000101', 2, 'Proposed date and expected number of participants', 'Requesting barangay or organization'),
    ('5e7b0000-0000-4000-8000-000000000102', 1, 'Barangay clearance', 'Barangay hall'),
    ('5e7b0000-0000-4000-8000-000000000102', 2, 'Vicinity map of the lot', 'Applicant'),
    ('5e7b0000-0000-4000-8000-000000000201', 1, 'Barangay business clearance', 'Barangay hall'),
    ('5e7b0000-0000-4000-8000-000000000201', 2, 'Copy of the business permit application', 'Business Permits and Licensing Office'),
    ('5e7b0000-0000-4000-8000-000000000201', 3, 'Fire insurance policy, if any', 'Applicant'),
    ('5e7b0000-0000-4000-8000-000000000202', 1, 'Building plans signed by a licensed engineer', 'Applicant'),
    ('5e7b0000-0000-4000-8000-000000000202', 2, 'Bill of materials', 'Applicant'),
    ('5e7b0000-0000-4000-8000-000000000203', 1, 'Request letter', 'Requesting school, office, or barangay'),
    ('5e7b0000-0000-4000-8000-000000000301', 1, 'Barangay clearance', 'Barangay hall'),
    ('5e7b0000-0000-4000-8000-000000000301', 2, 'One valid government ID', 'Applicant'),
    ('5e7b0000-0000-4000-8000-000000000302', 1, 'Date and approximate time of the blotter entry', 'Applicant'),
    ('5e7b0000-0000-4000-8000-000000000302', 2, 'One valid government ID', 'Applicant'),
    ('5e7b0000-0000-4000-8000-000000000401', 1, 'Laboratory results required by the office', 'Accredited laboratory'),
    ('5e7b0000-0000-4000-8000-000000000401', 2, 'One 1x1 ID photo', 'Applicant'),
    ('5e7b0000-0000-4000-8000-000000000402', 1, 'Barangay business clearance', 'Barangay hall'),
    ('5e7b0000-0000-4000-8000-000000000402', 2, 'Health certificates of all food handlers', 'Municipal Health Office'),
    ('5e7b0000-0000-4000-8000-000000000501', 1, 'Proof of lot ownership or authority to build', 'Applicant'),
    ('5e7b0000-0000-4000-8000-000000000501', 2, 'Building plans signed by licensed professionals', 'Applicant'),
    ('5e7b0000-0000-4000-8000-000000000501', 3, 'Fire Safety Evaluation Clearance', 'Bureau of Fire Protection'),
    ('5e7b0000-0000-4000-8000-000000000502', 1, 'Excavation plan and schedule', 'Applicant'),
    ('5e7b0000-0000-4000-8000-000000000601', 1, 'List of items to be collected', 'Household'),
    ('5e7b0000-0000-4000-8000-000000000602', 1, 'Barangay clearance', 'Barangay hall'),
    ('5e7b0000-0000-4000-8000-000000000602', 2, 'Photos of the tree and its location', 'Applicant');

  insert into public.service_steps (service_id, position, client_step, office_action, step_fee, duration, responsible_unit) values
    ('5e7b0000-0000-4000-8000-000000000101', 1, 'Submit the request letter', 'Receive the request and propose a schedule', null, '15 minutes', 'Training and Education Unit'),
    ('5e7b0000-0000-4000-8000-000000000101', 2, 'Confirm the schedule', 'Assign the trainers', null, '1 day', 'Training and Education Unit'),
    ('5e7b0000-0000-4000-8000-000000000102', 1, 'Submit the requirements', 'Check the documents and plot the lot on the hazard maps', null, '30 minutes', 'Research and Planning Unit'),
    ('5e7b0000-0000-4000-8000-000000000102', 2, 'Pay the certification fee', 'Issue the official receipt', 100, '10 minutes', 'Municipal Treasurer''s Office'),
    ('5e7b0000-0000-4000-8000-000000000102', 3, 'Claim the certification', 'Release the signed certification', null, '10 minutes', 'Research and Planning Unit'),
    ('5e7b0000-0000-4000-8000-000000000201', 1, 'Submit the requirements', 'Check the documents and assess the fee', null, '20 minutes', 'Fire Safety Enforcement Section'),
    ('5e7b0000-0000-4000-8000-000000000201', 2, 'Pay the assessed fee', 'Issue the official receipt', 500, '10 minutes', 'Collecting Officer'),
    ('5e7b0000-0000-4000-8000-000000000201', 3, 'Wait for the inspection of the establishment', 'Inspect the establishment', null, '1 to 2 days', 'Fire Safety Inspector'),
    ('5e7b0000-0000-4000-8000-000000000201', 4, 'Claim the certificate', 'Release the certificate', null, '10 minutes', 'Fire Safety Enforcement Section'),
    ('5e7b0000-0000-4000-8000-000000000202', 1, 'Submit the building plans', 'Evaluate the plans for fire safety', null, '3 days', 'Plan Evaluation Section'),
    ('5e7b0000-0000-4000-8000-000000000202', 2, 'Pay the assessed fee', 'Issue the official receipt', 300, '10 minutes', 'Collecting Officer'),
    ('5e7b0000-0000-4000-8000-000000000203', 1, 'Submit the request letter', 'Schedule the drill and lecture', null, '15 minutes', 'Community Relations Section'),
    ('5e7b0000-0000-4000-8000-000000000301', 1, 'Fill out the application form', 'Check the records', null, '30 minutes', 'Clearance Desk'),
    ('5e7b0000-0000-4000-8000-000000000301', 2, 'Pay the clearance fee', 'Issue the official receipt', 100, '10 minutes', 'Clearance Desk'),
    ('5e7b0000-0000-4000-8000-000000000301', 3, 'Claim the clearance', 'Release the signed clearance', null, '10 minutes', 'Clearance Desk'),
    ('5e7b0000-0000-4000-8000-000000000302', 1, 'Request the certification', 'Find the entry and prepare the certification', 50, '30 minutes', 'Investigation Section'),
    ('5e7b0000-0000-4000-8000-000000000401', 1, 'Submit the requirements', 'Review the laboratory results', null, '20 minutes', 'Sanitation Unit'),
    ('5e7b0000-0000-4000-8000-000000000401', 2, 'Pay the fee and claim the certificate', 'Issue the receipt and the certificate', 150, '15 minutes', 'Sanitation Unit'),
    ('5e7b0000-0000-4000-8000-000000000402', 1, 'Submit the requirements', 'Schedule a sanitary inspection', null, '20 minutes', 'Sanitation Unit'),
    ('5e7b0000-0000-4000-8000-000000000402', 2, 'Wait for the inspection', 'Inspect the establishment', null, '1 to 2 days', 'Sanitary Inspector'),
    ('5e7b0000-0000-4000-8000-000000000402', 3, 'Pay the fee and claim the permit', 'Issue the receipt and the permit', 200, '15 minutes', 'Sanitation Unit'),
    ('5e7b0000-0000-4000-8000-000000000501', 1, 'Submit the requirements', 'Check that the application is complete', null, '30 minutes', 'Building Official''s Office'),
    ('5e7b0000-0000-4000-8000-000000000501', 2, 'Wait for the evaluation of the plans', 'Evaluate the plans and assess the fees', null, '7 days', 'Building Official''s Office'),
    ('5e7b0000-0000-4000-8000-000000000501', 3, 'Pay the assessed fees and claim the permit', 'Issue the receipt and the permit', 1500, '1 day', 'Municipal Treasurer''s Office'),
    ('5e7b0000-0000-4000-8000-000000000502', 1, 'Submit the excavation plan', 'Review the plan and inspect the site', null, '3 days', 'Road and Bridges Section'),
    ('5e7b0000-0000-4000-8000-000000000502', 2, 'Pay the fee and claim the permit', 'Issue the receipt and the permit', 500, '1 day', 'Municipal Treasurer''s Office'),
    ('5e7b0000-0000-4000-8000-000000000601', 1, 'Call or visit the office with the list of items', 'Schedule the collection', null, '10 minutes', 'Solid Waste Management Section'),
    ('5e7b0000-0000-4000-8000-000000000602', 1, 'Submit the requirements', 'Schedule a site visit', null, '15 minutes', 'Environmental Protection Section'),
    ('5e7b0000-0000-4000-8000-000000000602', 2, 'Accompany the site visit', 'Inspect the tree and prepare the endorsement', null, '1 day', 'Environmental Protection Section');
end;
$$;

-------------------------------------------------------------------------------
-- Projects (Batch 7b): ids 5e7c0000-...; contractors and fund sources are
-- fictitious. Ratings come from the simulated residents (sim-01..sim-12)
-- only when simulated_reports.sql has created them.
-------------------------------------------------------------------------------
do $$
declare
  v_base smallint[] := array[4, 2, 5, 4];
  v_count int[] := array[8, 10, 12, 6];
  v_user uuid;
begin
  if exists (select 1 from public.projects where id::text like '5e7c0000-%') then
    raise notice 'Simulated projects already exist; nothing to do.';
    return;
  end if;

  insert into public.projects
    (id, name, description, office_id, barangay_id, lat, lng, budget, fund_source, contractor,
     start_date, target_end_date, actual_end_date, status, is_published)
  values
    ('5e7c0000-0000-4000-8000-000000000001', 'Concreting of the Dita barangay road (simulated)',
     'Concreting of about 600 meters of the barangay road, with shoulders and a side drain. One lane stays open while work is ongoing. Sample project for the prototype.',
     5, 6, 13.9125, 121.0462, 3200000, '20% Development Fund (simulated)', 'Sample Builders Co. (simulated)',
     '2026-09-15', '2027-02-28', null, 'ongoing', true),
    ('5e7c0000-0000-4000-8000-000000000002', 'Drainage canal improvement in Ibabao (simulated)',
     'Widening and lining of the drainage canal along the low-lying part of the barangay to reduce flooding. Sample project for the prototype.',
     5, 9, 13.9031, 121.0587, 1850000, 'Disaster risk reduction fund (simulated)', 'Sample Construction Services (simulated)',
     '2026-07-01', '2026-11-30', null, 'delayed', true),
    ('5e7c0000-0000-4000-8000-000000000003', 'Rural Health Unit roof repair (simulated)',
     'Replacement of the leaking roof and ceiling of the Rural Health Unit, done in phases so the clinic stayed open. Sample project for the prototype.',
     4, 14, 13.9097, 121.0509, 650000, 'General Fund (simulated)', 'Sample Roofing Works (simulated)',
     '2026-03-01', '2026-06-30', '2026-06-20', 'completed', true),
    ('5e7c0000-0000-4000-8000-000000000004', 'Solar streetlights along the municipal road (simulated)',
     'Installation of 80 solar-powered streetlights along the main municipal road, for all barangays. Sample project for the prototype.',
     5, null, 13.9180, 121.0440, 2400000, 'National grant (simulated)', 'Sample Electrical Supply (simulated)',
     '2026-10-01', '2027-01-31', null, 'ongoing', true),
    ('5e7c0000-0000-4000-8000-000000000005', 'Evacuation center expansion in Dalipit West (simulated)',
     'Additional rooms, toilets, and a water tank for the barangay evacuation center. Bidding is scheduled; work has not started. Sample project for the prototype.',
     1, 5, 13.8985, 121.0420, 5000000, 'Disaster risk reduction fund (simulated)', null,
     '2027-02-01', '2027-10-31', null, 'planned', true),
    ('5e7c0000-0000-4000-8000-000000000006', 'Materials recovery facility in San Felipe (simulated)',
     'A materials recovery facility for sorting recyclable waste. Draft entry: not yet visible to residents. Sample project for the prototype.',
     6, 12, 13.9240, 121.0610, 1200000, 'General Fund (simulated)', null,
     null, null, null, 'planned', false);

  insert into public.project_updates (project_id, update_date, note, percent_complete) values
    ('5e7c0000-0000-4000-8000-000000000001', '2026-09-20', 'Contractor mobilized; traffic signs installed.', 10),
    ('5e7c0000-0000-4000-8000-000000000001', '2026-10-25', 'Subbase and the side drain completed.', 35),
    ('5e7c0000-0000-4000-8000-000000000001', '2026-11-28', 'First lane poured; curing for 14 days.', 60),
    ('5e7c0000-0000-4000-8000-000000000002', '2026-07-10', 'Excavation of the canal started.', 20),
    ('5e7c0000-0000-4000-8000-000000000002', '2026-09-05', 'Work paused because of heavy rains and flooding.', 40),
    ('5e7c0000-0000-4000-8000-000000000002', '2026-11-15', 'Work resumed; new target completion under review.', 45),
    ('5e7c0000-0000-4000-8000-000000000003', '2026-04-01', 'Old roofing removed from the first wing.', 30),
    ('5e7c0000-0000-4000-8000-000000000003', '2026-05-15', 'New roof installed on both wings.', 75),
    ('5e7c0000-0000-4000-8000-000000000003', '2026-06-20', 'Ceiling finished; project turned over.', 100),
    ('5e7c0000-0000-4000-8000-000000000004', '2026-10-20', 'First 16 streetlights installed.', 20),
    ('5e7c0000-0000-4000-8000-000000000004', '2026-11-25', '36 of 80 streetlights installed and working.', 45);

  for p in 1..4 loop
    for i in 1..v_count[p] loop
      v_user := ('5100' || lpad(i::text, 4, '0') || '-0000-4000-8000-000000000000')::uuid;
      if exists (select 1 from public.profiles where id = v_user) then
        insert into public.project_ratings (project_id, user_id, rating)
        values (('5e7c0000-0000-4000-8000-00000000000' || p)::uuid, v_user,
                greatest(1, least(5, v_base[p] + (i % 3) - 1)))
        on conflict do nothing;
      end if;
    end loop;
  end loop;
end;
$$;

-------------------------------------------------------------------------------
-- Polls and suggestions (Batch 7c): polls 5e7d0000-..., options
-- 5e7d1000-..., suggestions 5e7e0000-.... Votes and suggestions come from
-- the simulated residents (sim-01..sim-12) only when they exist; the
-- Dita-only poll gets votes only from simulated residents of Dita.
-------------------------------------------------------------------------------
do $$
declare
  v_user uuid;
  v_barangay smallint;
  -- The option each simulated resident picks, per poll (1-based).
  v_pick1 int[] := array[1, 1, 2, 1, 3, 1, 2, 1, 1, 3, 2, 1];
  v_pick2 int[] := array[2, 1, 2, 2, 3, 2, 1, 2, 2, 1, 2, 3];
  v_pick3 int[] := array[1, 2, 1, 1, 2, 1, 1, 2, 1, 1, 2, 1];
begin
  if exists (select 1 from public.polls where id::text like '5e7d0000-%') then
    return;
  end if;

  insert into public.polls (id, question, description, target_barangay_ids, opens_at, closes_at, is_published) values
    ('5e7d0000-0000-4000-8000-000000000001', 'Which day works best for the municipal clean-up drive? (simulated)',
     'The Municipal Environment Office plans a town-wide clean-up drive next month. Simulated poll for the prototype.',
     '{}', now() - interval '3 days', now() + interval '10 days', true),
    ('5e7d0000-0000-4000-8000-000000000002', 'What time should the free health caravan start? (simulated)',
     'The Municipal Health Office asked residents for the most convenient time. Simulated poll for the prototype.',
     '{}', now() - interval '30 days', now() - interval '5 days', true),
    ('5e7d0000-0000-4000-8000-000000000003', 'Where should the new waiting shed in Barangay Dita be built? (simulated)',
     null, '{6}', now() - interval '2 days', now() + interval '12 days', true),
    ('5e7d0000-0000-4000-8000-000000000004', 'Which theme should next year''s town fiesta use? (simulated)',
     'Draft poll, not yet published. Simulated poll for the prototype.',
     '{}', now() + interval '5 days', now() + interval '20 days', false);

  insert into public.poll_options (id, poll_id, position, label) values
    ('5e7d1000-0000-4000-8000-000000000011', '5e7d0000-0000-4000-8000-000000000001', 1, 'Saturday morning'),
    ('5e7d1000-0000-4000-8000-000000000012', '5e7d0000-0000-4000-8000-000000000001', 2, 'Sunday morning'),
    ('5e7d1000-0000-4000-8000-000000000013', '5e7d0000-0000-4000-8000-000000000001', 3, 'Either day is fine'),
    ('5e7d1000-0000-4000-8000-000000000021', '5e7d0000-0000-4000-8000-000000000002', 1, '7:00 AM'),
    ('5e7d1000-0000-4000-8000-000000000022', '5e7d0000-0000-4000-8000-000000000002', 2, '9:00 AM'),
    ('5e7d1000-0000-4000-8000-000000000023', '5e7d0000-0000-4000-8000-000000000002', 3, '1:00 PM'),
    ('5e7d1000-0000-4000-8000-000000000031', '5e7d0000-0000-4000-8000-000000000003', 1, 'Near the barangay chapel'),
    ('5e7d1000-0000-4000-8000-000000000032', '5e7d0000-0000-4000-8000-000000000003', 2, 'Near the elementary school'),
    ('5e7d1000-0000-4000-8000-000000000041', '5e7d0000-0000-4000-8000-000000000004', 1, 'Coffee heritage'),
    ('5e7d1000-0000-4000-8000-000000000042', '5e7d0000-0000-4000-8000-000000000004', 2, 'Mount Maculot'),
    ('5e7d1000-0000-4000-8000-000000000043', '5e7d0000-0000-4000-8000-000000000004', 3, 'Local food and crafts');

  for i in 1..12 loop
    v_user := ('5100' || lpad(i::text, 4, '0') || '-0000-4000-8000-000000000000')::uuid;
    select p.barangay_id into v_barangay from public.profiles p where p.id = v_user and p.role = 'resident';
    continue when not found;

    insert into public.poll_votes (poll_id, option_id, voter_id, created_at) values
      ('5e7d0000-0000-4000-8000-000000000001', ('5e7d1000-0000-4000-8000-00000000001' || v_pick1[i])::uuid, v_user,
       now() - make_interval(hours => i * 5)),
      ('5e7d0000-0000-4000-8000-000000000002', ('5e7d1000-0000-4000-8000-00000000002' || v_pick2[i])::uuid, v_user,
       now() - make_interval(days => 6 + i));
    if v_barangay = 6 then
      insert into public.poll_votes (poll_id, option_id, voter_id, created_at)
      values ('5e7d0000-0000-4000-8000-000000000003', ('5e7d1000-0000-4000-8000-00000000003' || v_pick3[i])::uuid, v_user,
              now() - make_interval(hours => i * 3));
    end if;

    if i <= 8 then
      insert into public.suggestions (id, user_id, category, message, status, reply, replied_at, created_at)
      select ('5e7e0000-0000-4000-8000-0000000000' || lpad(i::text, 2, '0'))::uuid, v_user, s.category, s.message,
             s.status, s.reply, case when s.reply is not null then now() - make_interval(days => i) end,
             now() - make_interval(days => i + 2)
      from (values
        (1, 'infrastructure'::public.suggestion_category,
         'Please add a pedestrian lane and a waiting shed near the public market. (Simulated suggestion.)',
         'answered'::public.suggestion_status,
         'Thank you. The Municipal Engineering Office included the waiting shed in next year''s plan. (Simulated reply.)'),
        (2, 'environment', 'Schedule the garbage collection earlier in the morning in our area. (Simulated suggestion.)',
         'under_review', null),
        (3, 'health_sanitation', 'Hold the free check-up in the barangay hall on a Saturday. (Simulated suggestion.)',
         'answered', 'The Municipal Health Office will hold a Saturday session next month. (Simulated reply.)'),
        (4, 'peace_order', 'Add more lights on the road to the elementary school. (Simulated suggestion.)', 'received', null),
        (5, 'permits_business', 'Allow online appointments for the business permit renewal. (Simulated suggestion.)',
         'under_review', 'We are reviewing this with the Business Permits and Licensing Office. (Simulated reply.)'),
        (6, 'events_tourism', 'Feature local coffee farms during the town fiesta. (Simulated suggestion.)', 'received', null),
        (7, 'app_feedback', 'Please add a dark mode to the CuencaConnect app. (Simulated suggestion.)', 'received', null),
        (8, 'other', 'Post the schedule of the mobile library in the app. (Simulated suggestion.)', 'answered',
         'Noted. The schedule will be posted under News. (Simulated reply.)')
      ) as s(n, category, message, status, reply)
      where s.n = i;
    end if;
  end loop;
end;
$$;

-- Simulated directory contacts (not responding offices; never routed to).
-- Sample names and (043) 000-xxxx numbers only. Requires 20261214000100.
do $$
begin
  if to_regclass('public.directory_contacts') is null then
    raise notice 'Skipping directory contacts: run migration 20261214000100 first.';
    return;
  end if;
  insert into public.directory_contacts (id, name, category, phone, address, sort_order)
  select v.id::uuid, v.name, v.category, v.phone, v.address, v.sort_order
  from (values
    ('5e7f0000-0000-4000-8000-000000000001', 'Municipal Hall Information Desk (Sample)', 'government',
     '(043) 000-0101', 'Poblacion, Cuenca, Batangas (sample address)', 10),
    ('5e7f0000-0000-4000-8000-000000000002', 'Sample District Hospital', 'health',
     '(043) 000-0102', 'Sample address, Batangas', 20),
    ('5e7f0000-0000-4000-8000-000000000003', 'Barangay Hall Hotline (Sample)', 'barangay',
     '0900 000 0101', null, 30),
    ('5e7f0000-0000-4000-8000-000000000004', 'Electric Cooperative Hotline (Sample)', 'utility',
     '(043) 000-0103', null, 40)
  ) as v(id, name, category, phone, address, sort_order)
  where not exists (select 1 from public.directory_contacts d where d.id = v.id::uuid);
end $$;
