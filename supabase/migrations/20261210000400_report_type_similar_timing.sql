-- Two report types, part 4: similar reports and the timing log by type.
--
-- Rules enforced here (see CLAUDE.md, "Report types"):
--   * similar_reports compares only reports of the same type as the new
--     report (the type of its categories); possible_duplicate_reports
--     compares only reports of the same type. Every other rule of both
--     functions is unchanged.
--   * The timing log records the report type (timing_events.report_type):
--     the report_stored server event takes the type of the stored report,
--     and log_timing_event takes p_report_type for client report events,
--     so the Responsiveness Test can use emergency reports only. Alerts
--     never have a type. timing_gps_reports returns the type too.

-------------------------------------------------------------------------------
-- Similar reports: same type only
-------------------------------------------------------------------------------
create or replace function public.similar_reports(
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
  v_type public.report_type;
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

  -- Only reports of the same type: the categories give the type (a mixed
  -- list belongs to no type and matches nothing).
  if (select count(distinct k.report_type) from public.categories k where k.code = any (p_categories)) <> 1 then
    return;
  end if;
  select k.report_type into v_type from public.categories k where k.code = any (p_categories) limit 1;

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
      and r.report_type = v_type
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


-------------------------------------------------------------------------------
-- Possible duplicates: same type only
-------------------------------------------------------------------------------
create or replace function public.possible_duplicate_reports(p_report_id uuid)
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
     and o.report_type = r.report_type
     and o.categories && r.categories
     and o.created_at between r.created_at - v_window and r.created_at + v_window
     and extensions.st_dwithin(o.location, r.location, v_radius)
    left join public.barangays b on b.id = o.barangay_id
    where r.id = p_report_id
    order by extensions.st_distance(o.location, r.location), o.created_at desc
    limit 10;
end;
$$;


-------------------------------------------------------------------------------
-- Timing log: the report type
-------------------------------------------------------------------------------
alter table public.timing_events
  add column report_type public.report_type,
  add constraint timing_events_report_type_check check (report_type is null or subject_type = 'report');

comment on column public.timing_events.report_type is
  'Emergency or Community Issue, for report events (the type the report was sent as). Null for alerts and older rows.';

create or replace function public.timing_on_report_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.timing_log_on() then
    return null;
  end if;
  begin
    insert into public.timing_events (subject_type, subject_id, client_ref, event, report_type)
    values ('report', new.id, new.client_uuid, 'report_stored', new.report_type)
    on conflict do nothing;
  exception when others then
    null; -- the log is optional; the report must not fail
  end;
  return null;
end;
$$;

drop function public.log_timing_event(text, text, uuid, uuid, timestamptz, integer, text, text, boolean, jsonb);

create function public.log_timing_event(
  p_subject_type text,
  p_event text,
  p_subject_id uuid default null,
  p_client_ref uuid default null,
  p_client_at timestamptz default null,
  p_round_trip_ms integer default null,
  p_device_label text default null,
  p_network text default 'unknown',
  p_queued_offline boolean default false,
  p_details jsonb default null,
  p_report_type text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_role public.user_role := public.current_user_role();
begin
  if auth.uid() is null then
    raise exception 'Sign in first' using errcode = 'insufficient_privilege';
  end if;
  -- Off, no profile, or a server-only event: nothing is written.
  if v_role is null or not public.timing_log_on()
     or p_event in ('report_stored', 'alert_created', 'push_sent') then
    return;
  end if;
  -- Only admins see the dashboard and the critical banner.
  if p_event in ('report_shown_on_dashboard', 'critical_banner_shown') and v_role <> 'admin' then
    return;
  end if;
  -- A resident's sending events and status updates must be about their own report.
  if p_event in ('report_send_tapped', 'report_sent', 'report_send_failed', 'status_update_shown') then
    if p_subject_id is not null and not exists (
      select 1 from public.reports r where r.id = p_subject_id and r.reporter_id = auth.uid()) then
      return;
    end if;
    if p_client_ref is not null and exists (
      select 1 from public.reports r where r.client_uuid = p_client_ref and r.reporter_id <> auth.uid()) then
      return;
    end if;
  end if;
  -- Client times must be plausible (events may be uploaded late, after reconnecting).
  if p_client_at is null or p_client_at < now() - interval '7 days' or p_client_at > now() + interval '1 hour' then
    return;
  end if;
  if (select count(*) from public.timing_events) >= 20000 then
    return;
  end if;

  insert into public.timing_events (subject_type, subject_id, client_ref, event, client_at, round_trip_ms,
                                    device_label, network, queued_offline, user_role, details, report_type)
  values (p_subject_type, p_subject_id, p_client_ref, p_event, p_client_at, p_round_trip_ms,
          nullif(btrim(p_device_label), ''), coalesce(p_network, 'unknown'), coalesce(p_queued_offline, false),
          v_role, p_details,
          case when p_subject_type = 'report' and p_report_type in ('emergency', 'community_issue')
               then p_report_type::public.report_type end);
end;
$$;

comment on function public.log_timing_event(text, text, uuid, uuid, timestamptz, integer, text, text, boolean, jsonb, text) is
  'Records a client timing event while the timing log is on; otherwise does nothing.';

revoke execute on function public.log_timing_event(text, text, uuid, uuid, timestamptz, integer, text, text, boolean, jsonb, text)
  from public, anon;
grant execute on function public.log_timing_event(text, text, uuid, uuid, timestamptz, integer, text, text, boolean, jsonb, text)
  to authenticated;

drop function public.timing_gps_reports();

create function public.timing_gps_reports()
returns table (
  report_id uuid,
  report_type public.report_type,
  created_at timestamptz,
  device_label text,
  network text,
  lat double precision,
  lng double precision,
  gps_accuracy_m real,
  location_source text,
  barangay_name text
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only administrators can export test report locations' using errcode = 'insufficient_privilege';
  end if;
  return query
    select r.id, r.report_type, r.created_at, tap.device_label, tap.network, r.lat, r.lng, r.gps_accuracy_m,
           r.location_source, b.name
    from public.timing_events s
    join public.reports r on r.id = s.subject_id
    left join public.barangays b on b.id = r.barangay_id
    left join lateral (
      select e.device_label, e.network from public.timing_events e
      where e.client_ref = r.client_uuid and e.event = 'report_send_tapped'
      order by e.id limit 1
    ) tap on true
    where s.event = 'report_stored'
    order by r.created_at;
end;
$$;

revoke execute on function public.timing_gps_reports() from public, anon;
grant execute on function public.timing_gps_reports() to authenticated;
