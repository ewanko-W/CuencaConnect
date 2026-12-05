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
-- * Requires the Batch 7a migrations (20261205000100, 20261205000200) and
--   supabase/seed/reference_data.sql (offices) first.
--
-- Remove everything it created with supabase/seed/remove_simulated_civic.sql.

-- Stop with a clear instruction (instead of "relation does not exist") when
-- the database does not have the Batch 7a migrations yet.
do $$
begin
  if to_regclass('public.announcements') is null or to_regclass('public.office_services') is null then
    raise exception 'The Batch 7a tables are missing. Apply the migrations first (npx supabase db push, or npm run db:reset locally), then run this file again.';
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
