-- Warn residents about a similar existing report, and show admins possible
-- duplicates (crowdsourced verification limits duplicate reports).
--
-- Rules enforced here (see CLAUDE.md, "Reports, routing, and triage"):
--   * community_thresholds gains the similarity radius (metres, 50 to 1000,
--     default 150) and time window (hours, 1 to 72, default 24), editable
--     by admins with the other thresholds (audited as before).
--   * similar_reports(lat, lng, categories, barangay) is for verified
--     residents with the current privacy notice only. It returns at most 3
--     open reports (not resolved, rejected, or duplicate) that share a
--     category with the new report and were created within the window,
--     never the caller's own:
--       - other reports within the radius: id, main category, status,
--         community status, distance rounded to 10 m, and time;
--       - medical and crime reports in the same barangay (matched by
--         barangay, not by distance, so moving the pin cannot reveal where
--         they are): id, main category, and barangay name only;
--     plus whether the caller may confirm it (own or followed barangay,
--     the vote rule) and the caller's own vote. Never the description, the
--     reporter, photos, video, or coordinates.
--   * submit_report gains p_similar_warning_shown (default false), stored on
--     reports.similar_warning_shown for the evaluation (how often the
--     warning appeared and the resident sent anyway). Every other rule of
--     submit_report is unchanged.
--   * possible_duplicate_reports(report) is for admins only: other reports
--     with a shared category, within the radius of the report and created
--     within the window before or after it, of any status (the original
--     may already be resolved), with descriptions; at most 10, nearest
--     first.
--   * Critical reports are never hidden or delayed: nothing here changes
--     visibility, triage, or status, and the app never waits for the check
--     before sending.

-------------------------------------------------------------------------------
-- Settings
-------------------------------------------------------------------------------
alter table public.community_thresholds
  add column similar_radius_m smallint not null default 150
    check (similar_radius_m between 50 and 1000),
  add column similar_window_hours smallint not null default 24
    check (similar_window_hours between 1 and 72);

comment on column public.community_thresholds.similar_radius_m is
  'Similar report warning: other reports within this distance (metres) are suggested.';
comment on column public.community_thresholds.similar_window_hours is
  'Similar report warning: other reports created within this many hours are suggested.';

grant update (similar_radius_m, similar_window_hours) on public.community_thresholds to authenticated;

-------------------------------------------------------------------------------
-- submit_report records whether the warning was shown
-------------------------------------------------------------------------------
alter table public.reports
  add column similar_warning_shown boolean not null default false;

comment on column public.reports.similar_warning_shown is
  'The resident saw the "similar report may already exist" warning and sent the report anyway.';

-- A new parameter needs a new function (create or replace would add an
-- ambiguous overload).
drop function public.submit_report(uuid, public.report_category[], text, double precision, double precision, real, text, smallint);

create function public.submit_report(
  p_client_uuid uuid,
  p_categories public.report_category[],
  p_description text,
  p_lat double precision,
  p_lng double precision,
  p_accuracy_m real default null,
  p_location_source text default 'gps',
  p_barangay_id smallint default null,
  p_similar_warning_shown boolean default false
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
    (client_uuid, reporter_id, description, lat, lng, gps_accuracy_m, location_source, barangay_id,
     similar_warning_shown)
  values
    (p_client_uuid, v_uid, btrim(p_description), p_lat, p_lng, p_accuracy_m, p_location_source,
     coalesce(p_barangay_id, public.my_barangay_id()), coalesce(p_similar_warning_shown, false))
  returning id into v_id;

  insert into public.report_categories (report_id, category, position)
  select v_id, u.category, u.pos
  from unnest(p_categories) with ordinality as u (category, pos);

  return v_id;
end;
$$;


revoke execute on function public.submit_report(uuid, public.report_category[], text, double precision, double precision, real, text, smallint, boolean) from public, anon;
grant execute on function public.submit_report(uuid, public.report_category[], text, double precision, double precision, real, text, smallint, boolean) to authenticated;

-------------------------------------------------------------------------------
-- Similar reports for the New Report page (residents)
-------------------------------------------------------------------------------
create function public.similar_reports(
  p_lat double precision,
  p_lng double precision,
  p_categories public.report_category[],
  p_barangay_id smallint default null
)
returns table (
  id uuid,
  main_category public.report_category,
  status public.report_status,
  community_status public.community_status,
  distance_m integer,
  created_at timestamptz,
  barangay_name text,
  is_sensitive boolean,
  can_confirm boolean,
  my_vote public.vote_type
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_radius integer;
  v_window interval;
  v_point extensions.geography;
  v_barangay smallint;
  v_mine smallint[];
begin
  if not exists (select 1 from public.profiles p
                 where p.id = v_uid and p.role = 'resident' and p.verification_status = 'approved') then
    raise exception 'ID verification is required to check for similar reports'
      using errcode = 'insufficient_privilege';
  end if;
  if not public.has_current_consent() then
    raise exception 'Accept the updated privacy notice first' using errcode = 'insufficient_privilege';
  end if;
  if p_lat is null or p_lng is null or not public.is_within_cuenca(p_lat, p_lng)
     or coalesce(cardinality(p_categories), 0) = 0 then
    return;
  end if;

  select t.similar_radius_m, make_interval(hours => t.similar_window_hours)
    into v_radius, v_window
  from public.community_thresholds t;
  v_point := extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography;
  v_barangay := coalesce(p_barangay_id, public.my_barangay_id());
  v_mine := public.user_barangay_ids(v_uid);

  return query
  with candidates as (
    select r.id, r.categories, r.status, r.community_status, r.created_at, r.barangay_id, r.location,
           exists (select 1 from public.categories c
                   where c.code = any (r.categories) and c.is_sensitive) as sensitive
    from public.reports r
    where public.is_active_report_status(r.status)
      and r.categories && p_categories
      and r.created_at > now() - v_window
      and r.reporter_id <> v_uid
  ),
  matches as (
    select c.*, case when c.sensitive then null
                     else extensions.st_distance(c.location, v_point) end as dist
    from candidates c
    where (not c.sensitive and extensions.st_dwithin(c.location, v_point, v_radius))
       or (c.sensitive and c.barangay_id = v_barangay)
  )
  select m.id,
         m.categories[1],
         case when m.sensitive then null else m.status end,
         case when m.sensitive then null else m.community_status end,
         case when m.sensitive then null else (round(m.dist / 10) * 10)::integer end,
         case when m.sensitive then null else m.created_at end,
         case when m.sensitive then b.name end,
         m.sensitive,
         coalesce(m.barangay_id = any (v_mine), false),
         (select v.vote from public.report_votes v where v.report_id = m.id and v.voter_id = v_uid)
  from matches m
  left join public.barangays b on b.id = m.barangay_id
  order by m.sensitive, m.dist nulls last, m.created_at desc
  limit 3;
end;
$$;

revoke execute on function public.similar_reports(double precision, double precision, public.report_category[], smallint) from public, anon;
grant execute on function public.similar_reports(double precision, double precision, public.report_category[], smallint) to authenticated;

-------------------------------------------------------------------------------
-- Possible duplicates for the admin report page
-------------------------------------------------------------------------------
-- SECURITY INVOKER: RLS still applies (admins read every report).
create function public.possible_duplicate_reports(p_report_id uuid)
returns table (
  id uuid,
  categories public.report_category[],
  description text,
  status public.report_status,
  review_status public.review_status,
  community_status public.community_status,
  is_critical boolean,
  barangay_name text,
  distance_m integer,
  created_at timestamptz
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_radius integer;
  v_window interval;
begin
  if not public.is_admin() then
    raise exception 'Only admins can see possible duplicates' using errcode = 'insufficient_privilege';
  end if;
  select t.similar_radius_m, make_interval(hours => t.similar_window_hours)
    into v_radius, v_window
  from public.community_thresholds t;

  return query
    select o.id, o.categories, o.description, o.status, o.review_status, o.community_status, o.is_critical,
           b.name,
           (round(extensions.st_distance(o.location, r.location) / 10) * 10)::integer,
           o.created_at
    from public.reports r
    join public.reports o
      on o.id <> r.id
     and o.categories && r.categories
     and o.created_at between r.created_at - v_window and r.created_at + v_window
     and extensions.st_dwithin(o.location, r.location, v_radius)
    left join public.barangays b on b.id = o.barangay_id
    where r.id = p_report_id
    order by extensions.st_distance(o.location, r.location), o.created_at desc
    limit 10;
end;
$$;

revoke execute on function public.possible_duplicate_reports(uuid) from public, anon;
grant execute on function public.possible_duplicate_reports(uuid) to authenticated;
