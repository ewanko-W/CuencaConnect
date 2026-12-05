-- Batch 2: preferred language (English or Filipino) per user.
--
-- * profiles.language is 'en' or 'fil' (default 'en').
-- * Sign-up stores the language chosen on the registration screen
--   (user metadata "language"); anything else falls back to 'en'.
-- * Users may change only their own language (column grant + existing RLS).
-- * The language is also used for push notifications (Batch 6).

alter table public.profiles
  add column language text not null default 'en'
    constraint profiles_language_allowed check (language in ('en', 'fil'));

comment on column public.profiles.language is 'UI and notification language: en (English) or fil (Filipino).';

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  user_meta jsonb := coalesce(new.raw_user_meta_data, '{}'::jsonb);
  app_meta jsonb := coalesce(new.raw_app_meta_data, '{}'::jsonb);
  provisioned_role text := nullif(app_meta ->> 'cc_role', '');
  v_display_name text := nullif(btrim(user_meta ->> 'display_name'), '');
  v_language text := case when user_meta ->> 'language' in ('en', 'fil') then user_meta ->> 'language' else 'en' end;
begin
  -- Manual provisioning of staff. app_metadata can only be written with the
  -- service role or SQL, never by the public sign-up endpoint.
  if provisioned_role is not null then
    if provisioned_role not in ('admin', 'office_staff') then
      raise exception 'Invalid provisioned role: %', provisioned_role
        using errcode = 'check_violation';
    end if;

    insert into public.profiles (id, role, office_id, display_name, language)
    values (
      new.id,
      provisioned_role::public.user_role,
      nullif(app_meta ->> 'cc_office_id', '')::smallint,
      coalesce(v_display_name, split_part(new.email, '@', 1)),
      v_language
    );
    return new;
  end if;

  -- Public sign-up: always a resident, and consent is mandatory.
  if coalesce(user_meta ->> 'consent_given', 'false') <> 'true'
     or coalesce(user_meta ->> 'consent_version', '') <> public.current_consent_version() then
    raise exception 'Consent to the current privacy notice is required to register'
      using errcode = 'check_violation';
  end if;

  insert into public.profiles (id, role, display_name, barangay_id, consent_version, consented_at, language)
  values (
    new.id,
    'resident',
    v_display_name,
    nullif(user_meta ->> 'barangay_id', '')::smallint,
    public.current_consent_version(),
    now(),  -- server time, not client-supplied
    v_language
  );
  return new;
end;
$$;

-- Users may update their own language (RLS limits updates to their own row).
grant update (language) on public.profiles to authenticated;
