-- Batch 6: bilingual alerts and the personal-data warning. English is
-- required, Filipino optional (both or neither, same rules); every
-- signed-in user reads every active alert; only admins write; ending an
-- alert records ended_at; the detector finds phone numbers, emails,
-- addresses, and names but ignores barangays, offices, and common words.
begin;
create extension if not exists pgtap with schema extensions;

select plan(22);

insert into auth.users (id, email, raw_user_meta_data) values
  ('a9000000-0000-4000-8000-000000000001', 'bi.resident@example.test',
   '{"display_name":"Bilingual Resident","barangay_id":"9","consent_given":"true","consent_version":"2026-12-v3"}');
insert into auth.users (id, email, raw_app_meta_data) values
  ('a9000000-0000-4000-8000-000000000009', 'bi.admin@example.test', '{"cc_role":"admin"}'),
  ('a9000000-0000-4000-8000-000000000008', 'bi.staff@example.test', '{"cc_role":"office_staff","cc_office_id":"2"}');

-------------------------------------------------------------------------------
-- Text rules
-------------------------------------------------------------------------------
select has_column('public', 'alerts', 'title_en', 'alerts have an English title');
select has_column('public', 'alerts', 'title_fil', 'alerts have an optional Filipino title');
select throws_ok(
  $$insert into public.alerts (title_en, body_en) values ('', 'Message only')$$,
  '23514', null, 'the English title is required');
select throws_ok(
  $$insert into public.alerts (title_en, body_en, title_fil) values ('Flood advisory', 'Avoid the creek.', 'Paalala sa baha')$$,
  '23514', null, 'the Filipino title and message go together (both or neither)');
select throws_ok(
  $$insert into public.alerts (title_en, body_en, title_fil, body_fil) values ('Flood advisory', 'Avoid the creek.', 'x', 'Iwasan ang sapa.')$$,
  '23514', null, 'the Filipino title follows the same length rule');
select throws_ok(
  $$insert into public.alerts (title_en, body_en, title_fil, body_fil)
    values ('Flood advisory', 'Avoid the creek.', E'Paalala\nsa baha', 'Iwasan ang sapa.')$$,
  '23514', null, 'the Filipino title follows the same character rule');
select lives_ok(
  $$insert into public.alerts (id, title_en, body_en, title_fil, body_fil, scope, target_barangay_ids)
    values ('aa000000-0000-4000-8000-000000000001', 'Flood warning', 'Prepare to evacuate.',
            'Babala sa baha', 'Maghanda sa paglikas.', 'barangay', '{6}')$$,
  'an alert can have English and Filipino text');
select lives_ok(
  $$insert into public.alerts (id, title_en, body_en) values ('aa000000-0000-4000-8000-000000000002', 'Water interruption', 'No water until 3 PM.')$$,
  'an alert can be English only');

-------------------------------------------------------------------------------
-- Ending an alert
-------------------------------------------------------------------------------
update public.alerts set is_active = false where id = 'aa000000-0000-4000-8000-000000000002';
select ok((select ended_at is not null from public.alerts where id = 'aa000000-0000-4000-8000-000000000002'),
  'ending (deactivating) an alert records ended_at');

-------------------------------------------------------------------------------
-- Reading and writing
-------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"a9000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is((select title_fil from public.alerts where id = 'aa000000-0000-4000-8000-000000000001'),
  'Babala sa baha', 'an unverified resident of another barangay can read an active alert, in both languages');
select is((select count(*)::int from public.alerts where id = 'aa000000-0000-4000-8000-000000000002'),
  0, 'ended alerts are not shown to residents');
select throws_ok($$insert into public.alerts (title_en, body_en) values ('Fake alert', 'Not from the town')$$,
  '42501', null, 'residents cannot write alerts');
select throws_ok($$select public.alert_text_warnings('Hi', 'Call 0917 123 4567')$$,
  '42501', null, 'only admins can run the personal-data check');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub":"a9000000-0000-4000-8000-000000000008","role":"authenticated"}';
update public.alerts set title_en = 'Changed' where id = 'aa000000-0000-4000-8000-000000000001';
select is((select title_en from public.alerts where id = 'aa000000-0000-4000-8000-000000000001'),
  'Flood warning', 'office staff cannot change alerts (RLS: no rows updated)');
reset role;

-------------------------------------------------------------------------------
-- Personal-data detector
-------------------------------------------------------------------------------
set local role authenticated;
set local request.jwt.claims to '{"sub":"a9000000-0000-4000-8000-000000000009","role":"authenticated"}';
select is(public.alert_text_warnings('Flood warning', 'Call 0917-123-4567 or +63 917 123 4567.'),
  array['phone'], 'mobile numbers are detected');
select is(public.alert_text_warnings('Advisory', 'For questions call (043) 123-4567.'),
  array['phone'], 'landline numbers are detected');
select is(public.alert_text_warnings('Advisory', 'Email juan.delacruz@example.com for details.'),
  array['email'], 'email addresses are detected');
select is(public.alert_text_warnings('Road closure', 'The house at Blk 4 Lot 12, Purok 3 is affected.'),
  array['address'], 'block, lot, and purok addresses are detected');
select is(public.alert_text_warnings('Missing child', 'Please contact Kap. Santos if you see Maria Clara Reyes.'),
  array['name'], 'names after an honorific are detected');
select is(public.alert_text_warnings('Advisory', 'We are looking for Jose Rizal Mercado near the river.'),
  array['name'], 'two to three capitalized words that are not places are flagged as possible names');
select is(
  public.alert_text_warnings('Flood Warning for Dalipit West', 'Residents of Dalipit West and San Isidro should go to the Barangay Hall.',
                             'Babala sa Baha', 'Pumunta sa Municipal Disaster Risk Reduction and Management Office.'),
  '{}'::text[], 'barangay names, office names, and common alert words are not flagged');
select is(public.alert_text_warnings('Heavy rainfall advisory', 'Avoid low-lying roads until 6 PM.'),
  '{}'::text[], 'an ordinary alert has no warnings');
reset role;

select * from finish();
rollback;
