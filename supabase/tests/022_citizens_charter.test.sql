-- Batch 7a: Citizen's Charter. Every signed-in user reads published
-- services with their requirements and steps; office staff also read their
-- own office's unpublished services (not other offices'); only admins
-- write; search covers names, requirements, and offices and returns
-- published services only; office hours and contact numbers are checked;
-- every admin change is in the audit log.
begin;
create extension if not exists pgtap with schema extensions;

select plan(29);

insert into auth.users (id, email, raw_user_meta_data) values
  ('c8000000-0000-4000-8000-000000000001', 'charter.resident@example.test',
   '{"display_name":"Charter Resident","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}');
insert into auth.users (id, email, raw_app_meta_data) values
  ('c8000000-0000-4000-8000-000000000002', 'charter.bfp@example.test', '{"cc_role":"office_staff","cc_office_id":"2"}'),
  ('c8000000-0000-4000-8000-000000000003', 'charter.pnp@example.test', '{"cc_role":"office_staff","cc_office_id":"3"}'),
  ('c8000000-0000-4000-8000-000000000009', 'charter.admin@example.test', '{"cc_role":"admin"}');

create function pg_temp.login(p_user text) returns void language sql as $$
  select set_config('request.jwt.claims',
    json_build_object('sub', 'c8000000-0000-4000-8000-' || p_user, 'role', 'authenticated')::text, true)
$$;
create function pg_temp.visible() returns text[] language sql as $$
  select coalesce(array_agg(name order by name), '{}') from public.office_services where name like 'T8 %'
$$;
create function pg_temp.found(p_query text, p_office smallint default null) returns text[] language sql as $$
  select coalesce(array_agg(name order by name), '{}') from public.search_services(p_query, p_office) where name like 'T8 %'
$$;

select ok((select bool_and(relrowsecurity) from pg_class
           where oid in ('public.office_services'::regclass, 'public.service_requirements'::regclass,
                         'public.service_steps'::regclass)),
  'RLS is enabled on services, requirements, and steps');

-------------------------------------------------------------------------------
-- The admin writes the charter
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('000000000009');
select lives_ok(
  $$insert into public.office_services (id, office_id, name, description, fee_amount, processing_time, is_published) values
      ('c8100000-0000-4000-8000-000000000001', 2, 'T8 Fire safety inspection certificate',
       'Inspection of a business before its permit is issued.', 150.00, '3 working days', true),
      ('c8100000-0000-4000-8000-000000000002', 2, 'T8 Fire drill request',
       'A fire drill for a school or an office building.', null, '5 working days', false),
      ('c8100000-0000-4000-8000-000000000003', 3, 'T8 Police clearance',
       'A certificate that the applicant has no pending case.', 100.00, '1 working day', false)$$,
  'an admin creates services');
select lives_ok(
  $$insert into public.service_requirements (service_id, position, requirement, where_to_secure) values
      ('c8100000-0000-4000-8000-000000000001', 1, 'Barangay business clearance', 'Barangay hall'),
      ('c8100000-0000-4000-8000-000000000001', 2, 'Floor plan of the building', 'Applicant'),
      ('c8100000-0000-4000-8000-000000000002', 1, 'Request letter', 'Applicant')$$,
  'an admin adds requirements');
select lives_ok(
  $$insert into public.service_steps (service_id, position, client_step, office_action, step_fee, duration, responsible_unit) values
      ('c8100000-0000-4000-8000-000000000001', 1, 'Submit the requirements', 'Check the documents', null, '15 minutes', 'Fire Safety Enforcement Section'),
      ('c8100000-0000-4000-8000-000000000001', 2, 'Pay the inspection fee', 'Issue the official receipt', 150.00, '10 minutes', 'Cashier')$$,
  'an admin adds the steps');
select throws_ok(
  $$insert into public.office_services (office_id, name, description, fee_amount) values
      (2, 'T8 Negative fee', 'A fee below zero is not allowed here.', -1)$$,
  '23514', null, 'fees cannot be negative');
select throws_ok(
  $$insert into public.office_services (office_id, name, description) values
      (2, 'T8 Fire safety inspection certificate', 'The same name twice for one office.')$$,
  '23505', null, 'service names are unique within an office');
reset role;

-------------------------------------------------------------------------------
-- Who reads what
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('000000000001');
select is(pg_temp.visible(), array['T8 Fire safety inspection certificate'], 'residents read published services only');
select is(
  (select count(*)::int from public.service_requirements where service_id = 'c8100000-0000-4000-8000-000000000001'),
  2, 'residents read the requirements of a published service');
select is(
  (select count(*)::int from public.service_requirements where service_id = 'c8100000-0000-4000-8000-000000000002'),
  0, 'residents cannot read the requirements of an unpublished service');
select is(
  (select count(*)::int from public.service_steps where service_id = 'c8100000-0000-4000-8000-000000000001'),
  2, 'residents read the steps of a published service');
select throws_ok(
  $$insert into public.office_services (office_id, name, description) values (2, 'T8 Resident service', 'Residents cannot add services.')$$,
  '42501', null, 'residents cannot create services');
update public.office_services set fee_amount = 0 where id = 'c8100000-0000-4000-8000-000000000001';
update public.offices set office_hours = 'Always open' where id = 2;
reset role;
select is((select fee_amount from public.office_services where id = 'c8100000-0000-4000-8000-000000000001'),
  150.00::numeric, 'residents cannot change services');
select ok((select office_hours is distinct from 'Always open' from public.offices where id = 2),
  'residents cannot change office hours');

set local role authenticated;
select pg_temp.login('000000000002');
select is(pg_temp.visible(), array['T8 Fire drill request', 'T8 Fire safety inspection certificate'],
  'office staff also read their own office''s unpublished services');
update public.office_services set is_published = true where id = 'c8100000-0000-4000-8000-000000000002';
reset role;
select ok(not (select is_published from public.office_services where id = 'c8100000-0000-4000-8000-000000000002'),
  'office staff cannot publish or edit services (admins manage the charter)');

set local role authenticated;
select pg_temp.login('000000000003');
select is(pg_temp.visible(), array['T8 Fire safety inspection certificate', 'T8 Police clearance'],
  'office staff never read another office''s unpublished services');
reset role;

-------------------------------------------------------------------------------
-- Search
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('000000000001');
select is(pg_temp.found('CLEARANCE'), array['T8 Fire safety inspection certificate'],
  'search matches requirements, ignoring letter case');
select is(pg_temp.found('fire protection'), array['T8 Fire safety inspection certificate'],
  'search matches the office name');
select is(pg_temp.found('drill'), '{}'::text[], 'search never returns unpublished services');
select is(pg_temp.found('', 3::smallint), '{}'::text[], 'the office filter limits the results to that office');
reset role;

set local role authenticated;
select pg_temp.login('000000000002');
select is(pg_temp.found('drill'), '{}'::text[], 'search returns published services only, even for their office');
reset role;

-------------------------------------------------------------------------------
-- Office hours and contact numbers
-------------------------------------------------------------------------------
set local role authenticated;
select pg_temp.login('000000000009');
select lives_ok(
  $$update public.offices set office_hours = 'Monday to Friday, 8:00 AM to 5:00 PM',
      contact_numbers = '{"(043) 000-0002","0900 000 0002"}' where id = 2$$,
  'an admin sets office hours and contact numbers');
select throws_ok(
  $$update public.offices set contact_numbers = '{"call me"}' where id = 2$$,
  '23514', null, 'contact numbers contain digits, spaces, and ( ) + - only');
select throws_ok(
  $$update public.offices set contact_numbers = '{1111,2222,3333,4444,5555,6666}' where id = 2$$,
  '23514', null, 'an office has at most 5 contact numbers');
delete from public.office_services where id = 'c8100000-0000-4000-8000-000000000003';
-- Saving a service with its requirements and steps in one step.
create temp table saved (id uuid);
grant all on saved to authenticated;
insert into saved select public.save_office_service(
  '{"office_id":"2","name":"T8 Saved in one step","description":"Saved together with its lists.","fee_amount":"0","is_published":true}',
  '[{"requirement":"Request letter"},{"requirement":"Valid ID","where_to_secure":"Applicant"}]',
  '[{"client_step":"Submit the letter","duration":"10 minutes"}]');
select results_eq(
  $$select (select count(*)::int from public.service_requirements r where r.service_id = (select id from saved)),
           (select string_agg(requirement, ', ' order by position) from public.service_requirements r where r.service_id = (select id from saved)),
           (select count(*)::int from public.service_steps st where st.service_id = (select id from saved))$$,
  $$values (2, 'Request letter, Valid ID', 1)$$,
  'save_office_service stores a service with its requirements and steps, in order');
select public.save_office_service(
  jsonb_build_object('id', (select id from saved), 'office_id', '2', 'name', 'T8 Saved in one step',
                     'description', 'Saved together with its lists.', 'is_published', true),
  '[{"requirement":"Valid ID"}]', '[]');
select results_eq(
  $$select (select string_agg(requirement, ', ') from public.service_requirements r where r.service_id = (select id from saved)),
           (select count(*)::int from public.service_steps st where st.service_id = (select id from saved))$$,
  $$values ('Valid ID', 0)$$,
  'saving again replaces the requirements and steps');
select throws_ok(
  $$select public.save_office_service('{"office_id":"2","name":"T8 Bad","description":"A step without text is rejected."}', '[]', '[{"client_step":""}]')$$,
  '23514', null, 'an invalid step rolls back the whole save');
reset role;

set local role authenticated;
select pg_temp.login('000000000001');
select throws_ok(
  $$select public.save_office_service('{"office_id":"2","name":"T8 Resident","description":"Residents cannot save services."}')$$,
  '42501', null, 'only admins can save services');
reset role;

select results_eq(
  $$select action from public.audit_log
    where actor_id = 'c8000000-0000-4000-8000-000000000009'
      and table_name in ('office_services', 'service_requirements', 'service_steps')
    group by action order by action$$,
  $$values ('office_services.delete'), ('office_services.insert'), ('office_services.update'),
           ('service_requirements.delete'), ('service_requirements.insert'), ('service_steps.delete'), ('service_steps.insert')$$,
  'admin changes to the charter are written to the audit log');

select * from finish();
rollback;
