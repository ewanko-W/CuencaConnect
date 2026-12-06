-- Batch 6: privacy notice version 2026-12-v3. New registrations need v3;
-- residents who accepted an older version must accept v3 before reporting
-- or voting; acceptance is recorded with server time and audited; nobody
-- can write their consent fields directly.
begin;
create extension if not exists pgtap with schema extensions;

select plan(14);

insert into auth.users (id, email, raw_user_meta_data) values
  ('ae000000-0000-4000-8000-000000000001', 'consent.old@example.test',
   '{"display_name":"Consent Old","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('ae000000-0000-4000-8000-000000000002', 'consent.reporter@example.test',
   '{"display_name":"Consent Reporter","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}');
update public.profiles set verification_status = 'approved'
where id in ('ae000000-0000-4000-8000-000000000001', 'ae000000-0000-4000-8000-000000000002');
-- Simulate a resident who registered under version 2.
update public.profiles set consent_version = '2026-11-v2', consented_at = now() - interval '30 days'
where id = 'ae000000-0000-4000-8000-000000000001';

-- A report by the other resident, open for votes.
-- In the voters' barangay (6): votes are allowed only in one's own or
-- followed barangays.
insert into public.reports (id, client_uuid, reporter_id, description, lat, lng, barangay_id) values
  ('af000000-0000-4000-8000-000000000001', gen_random_uuid(), 'ae000000-0000-4000-8000-000000000002',
   'Open report for consent tests.', 13.88, 121.03, 6);
insert into public.report_categories (report_id, category, position)
values ('af000000-0000-4000-8000-000000000001', 'road', 1);

select is(public.current_consent_version(), '2026-12-v3', 'the current privacy notice is version 2026-12-v3');
select throws_ok(
  $$insert into auth.users (id, email, raw_user_meta_data) values (gen_random_uuid(), 'consent.v2@example.test',
     '{"display_name":"Registers V2","barangay_id":"6","consent_given":"true","consent_version":"2026-11-v2"}')$$,
  '23514', null, 'new registrations must accept version 3');

set local role authenticated;
set local request.jwt.claims to '{"sub":"ae000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(public.has_current_consent(), false, 'a resident who accepted version 2 has not accepted the current notice');
select throws_ok(
  $$select public.submit_report(gen_random_uuid(), 'community_issue', '{road}', 'Pothole near the chapel, still there.', 13.88, 121.03)$$,
  '42501', 'Accept the updated privacy notice first', 'reporting requires the current privacy notice');
select throws_ok(
  $$select * from public.cast_vote('af000000-0000-4000-8000-000000000001', 'confirm')$$,
  '42501', 'Accept the updated privacy notice first', 'voting requires the current privacy notice');
select throws_ok(
  $$update public.profiles set consent_version = '2026-12-v3' where id = 'ae000000-0000-4000-8000-000000000001'$$,
  '42501', null, 'residents cannot write their consent fields directly');
select is(public.accept_current_consent(), '2026-12-v3', 'a resident accepts the current notice');
select is(public.has_current_consent(), true, 'the acceptance is recorded');
select lives_ok(
  $$select public.submit_report(gen_random_uuid(), 'community_issue', '{road}', 'Pothole near the chapel, still there.', 13.88, 121.03)$$,
  'after accepting, the resident can report');
select lives_ok(
  $$select * from public.cast_vote('af000000-0000-4000-8000-000000000001', 'confirm')$$,
  'after accepting, the resident can vote');
reset role;

select ok(
  (select consented_at > now() - interval '1 minute' from public.profiles where id = 'ae000000-0000-4000-8000-000000000001'),
  'consent is recorded with server time');
select is(
  (select count(*)::int from public.audit_log
   where action = 'profile.consent_accepted' and record_id = 'ae000000-0000-4000-8000-000000000001'),
  1, 'accepting the new notice is written to audit_log');

set local role anon;
set local request.jwt.claims to '{"role":"anon"}';
select throws_ok($$select public.accept_current_consent()$$, '42501', null, 'anonymous visitors cannot accept consent');
reset role;

set local role authenticated;
set local request.jwt.claims to '{"sub":"ae000000-0000-4000-8000-000000000001","role":"authenticated"}';
select is(public.accept_current_consent(), '2026-12-v3', 'accepting again is harmless');
reset role;

select * from finish();
rollback;
