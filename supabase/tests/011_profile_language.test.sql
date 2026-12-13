-- Batch 2: profiles.language (English or Filipino).
begin;
create extension if not exists pgtap with schema extensions;

select plan(11);

insert into auth.users (id, email, raw_user_meta_data) values
  ('d1000000-0000-4000-8000-000000000001', 'lang.default@example.test',
   '{"display_name":"Lang Default","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3"}'),
  ('d1000000-0000-4000-8000-000000000002', 'lang.fil@example.test',
   '{"display_name":"Lang Filipino","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3","language":"fil"}'),
  ('d1000000-0000-4000-8000-000000000003', 'lang.bogus@example.test',
   '{"display_name":"Lang Bogus","barangay_id":"6","consent_given":"true","consent_version":"2026-12-v3","language":"es"}');
insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data) values
  ('d1000000-0000-4000-8000-000000000009', 'lang.admin@example.test', '{"cc_role":"admin"}', '{"language":"fil"}');

select col_default_is('public', 'profiles', 'language', 'en'::text, 'the default language is English');
select is((select language from public.profiles where id = 'd1000000-0000-4000-8000-000000000001'),
  'en', 'sign-up without a language stores English');
select is((select language from public.profiles where id = 'd1000000-0000-4000-8000-000000000002'),
  'fil', 'sign-up with Filipino stores Filipino');
select is((select language from public.profiles where id = 'd1000000-0000-4000-8000-000000000003'),
  'en', 'an unsupported sign-up language falls back to English');
select is((select language from public.profiles where id = 'd1000000-0000-4000-8000-000000000009'),
  'fil', 'provisioned staff accounts also keep their language');
select throws_ok(
  $$update public.profiles set language = 'es' where id = 'd1000000-0000-4000-8000-000000000001'$$,
  '23514', null, 'only en and fil are allowed');

set local role authenticated;
set local request.jwt.claims to '{"sub":"d1000000-0000-4000-8000-000000000001","role":"authenticated"}';
select lives_ok(
  $$update public.profiles set language = 'fil' where id = 'd1000000-0000-4000-8000-000000000001'$$,
  'a user can change their own language');
select lives_ok(
  $$update public.profiles set language = 'en' where id = 'd1000000-0000-4000-8000-000000000002'$$,
  'updating someone else''s language runs (RLS filters it to 0 rows)');
select throws_ok(
  $$update public.profiles set role = 'admin', language = 'en' where id = 'd1000000-0000-4000-8000-000000000001'$$,
  '42501', null, 'changing the language does not open a path to change the role');
reset role;

select is((select language from public.profiles where id = 'd1000000-0000-4000-8000-000000000001'),
  'fil', 'the user''s own change was saved');
select is((select language from public.profiles where id = 'd1000000-0000-4000-8000-000000000002'),
  'fil', 'another user''s language was not changed');

select * from finish();
rollback;
