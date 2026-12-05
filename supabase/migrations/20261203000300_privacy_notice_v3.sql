-- Batch 6 (part 3): privacy notice version 2026-12-v3 and re-consent.
--
-- Version 3 tells residents that (1) the map of reports in their barangays
-- shows the exact pin and hour of non-sensitive reports, while medical and
-- crime reports show only the barangay and the date; (2) reports may carry a
-- short video, viewed only by the municipality and the routed offices;
-- (3) alerts can be sent as notifications (only the browser's push
-- endpoint is stored, never a location); and (4) users may follow up to five
-- barangays. Because the map now shows more, every resident must accept
-- version 3 again:
--   * new registrations must accept 2026-12-v3 (handle_new_user already
--     checks current_consent_version());
--   * existing residents accept it through accept_current_consent();
--   * submitting reports and voting require the current version (and the
--     map, in 20261203000400_nearby_reports_barangay.sql).

create or replace function public.current_consent_version()
returns text
language sql
immutable
set search_path = ''
as $$ select '2026-12-v3'::text $$;

create function public.has_current_consent()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.consent_version = public.current_consent_version()
  )
$$;

revoke execute on function public.has_current_consent() from public, anon;
grant execute on function public.has_current_consent() to authenticated;

-- Records consent to the current notice for the signed-in user (server time).
create function public.accept_current_consent()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old text;
begin
  if auth.uid() is null then
    raise exception 'Sign in to accept the privacy notice' using errcode = 'insufficient_privilege';
  end if;
  select consent_version into v_old from public.profiles where id = auth.uid();
  update public.profiles
    set consent_version = public.current_consent_version(), consented_at = now()
    where id = auth.uid();
  if v_old is distinct from public.current_consent_version() then
    perform public.write_audit(
      'profile.consent_accepted', 'profiles', auth.uid()::text,
      jsonb_build_object('consent_version', v_old),
      jsonb_build_object('consent_version', public.current_consent_version())
    );
  end if;
  return public.current_consent_version();
end;
$$;

revoke execute on function public.accept_current_consent() from public, anon;
grant execute on function public.accept_current_consent() to authenticated;

-------------------------------------------------------------------------------
-- Reporting requires the current consent
-------------------------------------------------------------------------------
create or replace function public.submit_report(
  p_client_uuid uuid,
  p_categories public.report_category[],
  p_description text,
  p_lat double precision,
  p_lng double precision,
  p_accuracy_m real default null,
  p_location_source text default 'gps',
  p_barangay_id smallint default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
begin
  if v_uid is null then
    raise exception 'Sign in to submit a report' using errcode = 'insufficient_privilege';
  end if;
  if not public.is_verified() then
    raise exception 'ID verification is required before submitting reports'
      using errcode = 'insufficient_privilege';
  end if;
  if not public.has_current_consent() then
    raise exception 'Accept the updated privacy notice first' using errcode = 'insufficient_privilege';
  end if;

  -- Idempotent retry from the offline outbox (checked before the rate limit).
  select r.id into v_id from public.reports r
  where r.client_uuid = p_client_uuid and r.reporter_id = v_uid;
  if v_id is not null then
    return v_id;
  end if;

  if coalesce(cardinality(p_categories), 0) = 0 then
    raise exception 'Choose at least one category' using errcode = 'check_violation';
  end if;
  if cardinality(p_categories) > 3 then
    raise exception 'A report can have at most 3 categories' using errcode = 'check_violation';
  end if;
  if array_position(p_categories, null) is not null
     or (select count(distinct c) from unnest(p_categories) c) <> cardinality(p_categories) then
    raise exception 'Choose each category only once' using errcode = 'check_violation';
  end if;

  if (select count(*) from public.reports r
      where r.reporter_id = v_uid and r.created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Too many reports in the last hour. For emergencies, call 911 or a hotline in the directory.'
      using errcode = 'program_limit_exceeded';
  end if;

  if not public.is_within_cuenca(p_lat, p_lng) then
    raise exception 'The location is outside the Municipality of Cuenca'
      using errcode = 'check_violation';
  end if;

  insert into public.reports
    (client_uuid, reporter_id, description, lat, lng, gps_accuracy_m, location_source, barangay_id)
  values
    (p_client_uuid, v_uid, btrim(p_description), p_lat, p_lng, p_accuracy_m, p_location_source,
     coalesce(p_barangay_id, public.my_barangay_id()))
  returning id into v_id;

  insert into public.report_categories (report_id, category, position)
  select v_id, u.category, u.pos
  from unnest(p_categories) with ordinality as u (category, pos);

  return v_id;
end;
$$;


-------------------------------------------------------------------------------
-- Voting requires the current consent (checked for every insert or change)
-------------------------------------------------------------------------------
create or replace function public.check_report_vote()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reporter uuid;
  v_status public.report_status;
begin
  if tg_op = 'UPDATE' and (new.report_id <> old.report_id or new.voter_id <> old.voter_id) then
    raise exception 'A vote cannot be moved to another report or user' using errcode = 'check_violation';
  end if;

  select r.reporter_id, r.status into v_reporter, v_status
  from public.reports r where r.id = new.report_id;

  if not exists (select 1 from public.profiles p
                 where p.id = new.voter_id and p.consent_version = public.current_consent_version()) then
    raise exception 'Accept the updated privacy notice first' using errcode = 'insufficient_privilege';
  end if;
  if v_reporter = new.voter_id then
    raise exception 'You cannot vote on your own report' using errcode = 'check_violation';
  end if;
  if not public.is_active_report_status(v_status) then
    raise exception 'Voting is closed for this report' using errcode = 'check_violation';
  end if;

  new.updated_at := now();
  return new;
end;
$$;
