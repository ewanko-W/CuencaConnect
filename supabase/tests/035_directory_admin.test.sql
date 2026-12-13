-- Directory administration: only admins edit offices (name, hotline,
-- contact information, active flag) through update_office; the office code
-- and report type cannot change; an office with open reports cannot be
-- deactivated; edits are trimmed, validated, and audited. Other directory
-- contacts are read by signed-in users and written by admins only through
-- RPCs; they never become offices.
begin;
create extension if not exists pgtap with schema extensions;

select plan(47);

insert into public.offices (id, code, name, hotline, handles_type, handles_categories) overriding system value values
  (970, 'TSTDIRA', 'Directory Office A', '(043) 000-9701', 'emergency', '{fire}'),
  (971, 'TSTDIRB', 'Directory Office B', null, 'emergency', '{fire}'),
  (972, 'TSTDIRC', 'Directory Office C', null, 'community_issue', '{road}');

insert into auth.users (id, email, raw_user_meta_data) values
  ('35000000-0000-4000-8000-000000000001', 'dir.resident@example.test',
   '{"display_name":"Dir Resident","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}');
update public.profiles set verification_status = 'approved' where id = '35000000-0000-4000-8000-000000000001';
insert into auth.users (id, email, raw_app_meta_data) values
  ('35000000-0000-4000-8000-0000000000a1', 'dir.admin@example.test', '{"cc_role":"admin"}'),
  ('35000000-0000-4000-8000-0000000000f1', 'dir.staff@example.test', '{"cc_role":"office_staff","cc_office_id":"970"}');

-- R1 open, routed to A; R2 routed to B and resolved by B; R3 routed to C, then C removed.
insert into public.reports (id, client_uuid, reporter_id, description, lat, lng, barangay_id) values
  ('35100000-0000-4000-8000-000000000001', gen_random_uuid(), '35000000-0000-4000-8000-000000000001',
   'Smoke from the back of the store.', 13.88, 121.03, 6),
  ('35100000-0000-4000-8000-000000000002', gen_random_uuid(), '35000000-0000-4000-8000-000000000001',
   'Small grass fire near the court.', 13.88, 121.03, 6),
  ('35100000-0000-4000-8000-000000000003', gen_random_uuid(), '35000000-0000-4000-8000-000000000001',
   'Fire routed to the wrong office.', 13.88, 121.03, 6);
insert into public.report_categories (report_id, category, position) values
  ('35100000-0000-4000-8000-000000000001', 'fire', 1),
  ('35100000-0000-4000-8000-000000000002', 'fire', 1),
  ('35100000-0000-4000-8000-000000000003', 'fire', 1);

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', '35000000-0000-4000-8000-' || p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.audit_count(p_action text, p_record text) returns int language sql as $$
  select count(*)::int from public.audit_log where action = p_action and record_id = p_record
$$;

set local role authenticated;
select pg_temp.login('0000000000a1');
select public.route_report('35100000-0000-4000-8000-000000000001', '{970}');
select public.route_report('35100000-0000-4000-8000-000000000002', '{971}');
select public.route_report('35100000-0000-4000-8000-000000000003', '{971}');
reset role;
-- Office B resolves R2; R3 is returned by B (both are no longer open for B).
update public.report_routes set status = 'resolved' where report_id = '35100000-0000-4000-8000-000000000002' and office_id = 971;
update public.report_routes set status = 'returned', return_reason = 'Not ours'
  where report_id = '35100000-0000-4000-8000-000000000003' and office_id = 971;

-------------------------------------------------------------------------------
-- Only admins edit offices
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('000000000001');
select throws_ok(
  $$select public.update_office(970::smallint, 'Renamed by resident', null, null, true)$$,
  '42501', 'Only admins can edit the directory', 'residents cannot call update_office');
select pg_temp.login('0000000000f1');
select throws_ok(
  $$select public.update_office(970::smallint, 'Renamed by staff', null, null, true)$$,
  '42501', 'Only admins can edit the directory', 'office staff cannot call update_office, even for their own office');
-- Direct updates through the API are refused for these columns (no grant), even for admins.
select pg_temp.login('0000000000a1');
select throws_ok(
  $$update public.offices set name = 'Direct rename' where id = 970$$,
  '42501', null, 'admins cannot rename an office directly (only through update_office)');
select throws_ok(
  $$update public.offices set code = 'HACK' where id = 970$$,
  '42501', null, 'the office code cannot be changed through the API');
select throws_ok(
  $$update public.offices set handles_type = 'community_issue' where id = 970$$,
  '42501', null, 'the office report type cannot be changed through the API');
select throws_ok(
  $$update public.offices set is_active = false where id = 970$$,
  '42501', null, 'the active flag cannot be changed directly (only through update_office)');
select lives_ok(
  $$update public.offices set office_hours = 'Monday to Friday, 8:00 AM to 5:00 PM' where id = 970$$,
  'Citizen''s Charter fields (office hours) can still be edited by admins');
reset role;
select is((select name from public.offices where id = 970), 'Directory Office A', 'the name was not changed by the refused calls');

-------------------------------------------------------------------------------
-- update_office: trimmed, validated, audited; code and type stay
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('0000000000a1');
select lives_ok(
  $$select public.update_office(970::smallint, '  Directory Office Alpha  ', '  (043) 000-9799 ', '  Municipal Hall, ground floor  ', true)$$,
  'an admin edits the name, hotline, and contact information');
reset role;
select results_eq(
  $$select name, hotline, contact_info, code, handles_type::text, is_active from public.offices where id = 970$$,
  $$values ('Directory Office Alpha'::text, '(043) 000-9799'::text, 'Municipal Hall, ground floor'::text,
            'TSTDIRA'::text, 'emergency'::text, true)$$,
  'values are trimmed; the code and report type are unchanged');
select ok((select updated_at >= now() from public.offices where id = 970), 'updated_at is set');
select is(pg_temp.audit_count('offices.edited', '970'), 1, 'the edit writes one audit row');
select is(pg_temp.audit_count('offices.update', '970'), 1,
  'the generic row audit does not duplicate it (only the earlier office hours edit is there)');
select is(
  (select old_data from public.audit_log where action = 'offices.edited' and record_id = '970'),
  '{"name": "Directory Office A", "hotline": "(043) 000-9701", "contact_info": null, "code": "TSTDIRA"}'::jsonb,
  'the audit row holds the old values of the changed fields');
select is(
  (select new_data from public.audit_log where action = 'offices.edited' and record_id = '970'),
  '{"name": "Directory Office Alpha", "hotline": "(043) 000-9799", "contact_info": "Municipal Hall, ground floor", "code": "TSTDIRA"}'::jsonb,
  'the audit row holds the new values of the changed fields');
select is((select actor_id::text from public.audit_log where action = 'offices.edited' and record_id = '970'),
  '35000000-0000-4000-8000-0000000000a1', 'the audit row records the admin');

set local role authenticated;
select pg_temp.login('0000000000a1');
select lives_ok($$select public.update_office(970::smallint, 'Directory Office Alpha', '(043) 000-9799', 'Municipal Hall, ground floor', true)$$,
  'saving without changes succeeds');
reset role;
select is(pg_temp.audit_count('offices.edited', '970'), 1, 'saving without changes writes no audit row');

set local role authenticated;
select pg_temp.login('0000000000a1');
select lives_ok($$select public.update_office(971::smallint, 'Directory Office B', '   ', '', true)$$,
  'blank hotline and contact information are saved as empty');
select throws_ok($$select public.update_office(970::smallint, ' X ', null, null, true)$$,
  '22023', 'The office name must be 2 to 120 characters.', 'a name shorter than 2 characters is refused');
select throws_ok($$select public.update_office(970::smallint, repeat('N', 121), null, null, true)$$,
  '22023', 'The office name must be 2 to 120 characters.', 'a name longer than 120 characters is refused');
select throws_ok($$select public.update_office(970::smallint, 'Directory Office Alpha', repeat('1', 41), null, true)$$,
  '22023', null, 'a hotline longer than 40 characters is refused');
select throws_ok($$select public.update_office(970::smallint, 'Directory Office Alpha', 'call the mayor', null, true)$$,
  '22023', null, 'a hotline must look like a phone number');
select throws_ok($$select public.update_office(970::smallint, 'Directory Office Alpha', null, repeat('c', 501), true)$$,
  '22023', 'The contact information must be at most 500 characters.', 'contact information longer than 500 characters is refused');
select throws_ok($$select public.update_office(970::smallint, 'directory office b', null, null, true)$$,
  '23505', 'Another office already has this name.', 'two offices cannot share a name');
select throws_ok($$select public.update_office(32000::smallint, 'Nowhere Office', null, null, true)$$,
  'P0002', 'Office not found', 'an unknown office is reported');
reset role;
select is((select hotline from public.offices where id = 971), null, 'office B has no hotline');

-------------------------------------------------------------------------------
-- Deactivation is refused while the office has open reports
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('0000000000a1');
select throws_ok($$select public.update_office(970::smallint, 'Directory Office Alpha', null, null, false)$$,
  '55000', 'This office still has open reports. Resolve, return, or remove them first.',
  'an office with an open report cannot be deactivated');
reset role;
select is((select is_active from public.offices where id = 970), true, 'office A stays active');
select is((select hotline from public.offices where id = 970), '(043) 000-9799',
  'a refused deactivation changes nothing else');

set local role authenticated;
select pg_temp.login('0000000000a1');
select lives_ok($$select public.update_office(971::smallint, 'Directory Office B', null, null, false)$$,
  'an office whose routes are resolved or returned can be deactivated');
select lives_ok($$select public.update_office(972::smallint, 'Directory Office C', null, null, false)$$,
  'an office with no routes can be deactivated');
select is((select count(*)::int from public.offices where id in (971, 972) and not is_active), 2,
  'admins still see inactive offices');
select lives_ok($$select public.update_office(972::smallint, 'Directory Office C', null, null, true)$$,
  'an inactive office can be activated again');
select pg_temp.login('000000000001');
select is((select count(*)::int from public.offices where id = 971), 0, 'residents do not see an inactive office');
reset role;
select is(
  (select new_data from public.audit_log where action = 'offices.edited' and record_id = '971' order by id desc limit 1),
  '{"is_active": false, "code": "TSTDIRB"}'::jsonb, 'the deactivation is audited');

-------------------------------------------------------------------------------
-- Other directory contacts
-------------------------------------------------------------------------------
select ok((select relrowsecurity from pg_class where oid = 'public.directory_contacts'::regclass),
  'directory_contacts has Row Level Security');
set local role authenticated;
select pg_temp.login('000000000001');
select throws_ok(
  $$select public.save_directory_contact(null, 'Resident Contact', 'other', '0900 000 0000', null, 10::smallint)$$,
  '42501', 'Only admins can edit the directory', 'residents cannot add contacts');
select throws_ok(
  $$insert into public.directory_contacts (name, category, phone) values ('Direct', 'other', '0900 000 0000')$$,
  '42501', null, 'nobody inserts contacts directly');
select pg_temp.login('0000000000a1');
select throws_ok(
  $$insert into public.directory_contacts (name, category, phone) values ('Direct', 'other', '0900 000 0000')$$,
  '42501', null, 'admins also write contacts only through the RPCs');
select lives_ok(
  $$select public.save_directory_contact(null, '  Test Barangay Hall  ', 'barangay', '(043) 000-1111', ' Purok 1 ', 20::smallint)$$,
  'an admin adds a contact');
select throws_ok(
  $$select public.save_directory_contact(null, 'Bad Phone', 'other', 'none', null, 10::smallint)$$,
  '22023', null, 'a contact phone must look like a phone number');
select throws_ok(
  $$select public.save_directory_contact(null, 'Bad Category', 'office', '0900 000 0000', null, 10::smallint)$$,
  '22023', 'Choose a category for the contact.', 'the category must be from the list');
select lives_ok(
  $$select public.set_directory_contact_active(
      (select id from public.directory_contacts where name = 'Test Barangay Hall'), false)$$,
  'an admin deactivates a contact');
select pg_temp.login('000000000001');
select is((select count(*)::int from public.directory_contacts where name = 'Test Barangay Hall'), 0,
  'residents do not see an inactive contact');
reset role;
select results_eq(
  $$select action from public.audit_log where table_name = 'directory_contacts'
      and record_id = (select id::text from public.directory_contacts where name = 'Test Barangay Hall') order by id$$,
  $$values ('directory_contacts.created'::text), ('directory_contacts.deactivated'::text)$$,
  'contact changes are audited');
select is((select count(*)::int from public.offices where name = 'Test Barangay Hall'), 0,
  'a contact is never an office (not in the office picker or routing)');

select * from finish();
rollback;
