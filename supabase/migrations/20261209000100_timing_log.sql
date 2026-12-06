-- Timing log for the Chapter III Responsiveness and Data Transmission tests.
--
-- Testers turn it on only during testing (/admin/timing). It never changes
-- how the app behaves:
--   * app_settings.timing_log_enabled (default false): only admins change it,
--     and every change is audited. Nothing is written while it is off.
--   * timing_events: one row per measured moment. No personal data, no
--     report text, no coordinates: the only free text is a 40-character
--     device label chosen by the tester ("Phone A"), and details may hold
--     only {"error_type": ...} from a fixed list.
--   * client_ref is the report's random client_uuid, so the tap (before the
--     report has an id), the outcome, and report_stored join into one trial.
--   * log_timing_event(): signed-in users only; does nothing while the log
--     is off; admin-only events from others and other people's reports are
--     ignored; at most 20,000 rows.
--   * server_now(): the server clock, for the clients' clock-offset check.
--   * Server events (only while on): report_stored (report insert),
--     alert_created (alert insert), push_sent (the push functions' first
--     successful delivery per alert or critical report, from their delivery
--     logs). A failure to log never blocks the insert that triggered it.
--   * Admins read every row; nobody else reads any. Rows are removed only
--     through clear_timing_log() (admins, audited).
--   * timing_gps_reports(): admins only; the test reports with their
--     coordinates and GPS accuracy, for the GPS Localization Test.

-------------------------------------------------------------------------------
-- Settings
-------------------------------------------------------------------------------
create table public.app_settings (
  id boolean primary key default true check (id),
  timing_log_enabled boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by uuid
);

comment on table public.app_settings is
  'Single-row application settings. timing_log_enabled turns the test timing log on (admins only, audited).';

insert into public.app_settings default values;

create function public.touch_app_settings()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end;
$$;

create trigger app_settings_touch
  before update on public.app_settings
  for each row execute function public.touch_app_settings();

create trigger app_settings_audit
  after insert or update or delete on public.app_settings
  for each row execute function public.audit_row_change();

revoke all on public.app_settings from anon, authenticated;
grant select (id, timing_log_enabled, updated_at) on public.app_settings to authenticated;
grant update (timing_log_enabled) on public.app_settings to authenticated;
alter table public.app_settings enable row level security;

create policy app_settings_select on public.app_settings
  for select to authenticated
  using (true);

create policy app_settings_update_admin on public.app_settings
  for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-- Internal: is the timing log on?
create function public.timing_log_on()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select s.timing_log_enabled from public.app_settings s where s.id), false)
$$;

revoke execute on function public.timing_log_on() from public, anon, authenticated;

-------------------------------------------------------------------------------
-- Timing events
-------------------------------------------------------------------------------
create table public.timing_events (
  id bigint generated always as identity primary key,
  subject_type text not null,
  subject_id uuid,
  client_ref uuid,
  event text not null,
  client_at timestamptz,
  server_at timestamptz not null default clock_timestamp(),
  round_trip_ms integer check (round_trip_ms between 0 and 60000),
  device_label text check (
    device_label is null
    or (char_length(device_label) between 1 and 40 and device_label !~ '[[:cntrl:]]')
  ),
  network text not null default 'unknown' check (network in ('wifi', 'cellular', 'unknown')),
  queued_offline boolean not null default false,
  user_role public.user_role,
  details jsonb check (
    details is null
    or (jsonb_typeof(details) = 'object'
        and details - 'error_type' = '{}'::jsonb
        and details ->> 'error_type' in ('offline', 'network', 'rule', 'unknown'))
  ),
  constraint timing_events_event_check check (
    (subject_type = 'report' and event in ('report_send_tapped', 'report_sent', 'report_send_failed', 'report_stored',
                                           'report_shown_on_dashboard', 'critical_banner_shown',
                                           'status_update_shown', 'push_sent'))
    or (subject_type = 'alert' and event in ('alert_created', 'push_sent', 'alert_shown_in_app'))
  )
);

comment on table public.timing_events is
  'Test timing log (Chapter III). Times only: no personal data, report text, or coordinates. Admins read; cleared with clear_timing_log().';

create index timing_events_subject_idx on public.timing_events (subject_type, subject_id);
create index timing_events_client_ref_idx on public.timing_events (client_ref) where client_ref is not null;
-- One server event of each kind per report or alert.
create unique index timing_events_server_once on public.timing_events (event, subject_id)
  where event in ('report_stored', 'alert_created', 'push_sent');

revoke all on public.timing_events from anon, authenticated;
grant select on public.timing_events to authenticated;
alter table public.timing_events enable row level security;

create policy timing_events_select_admin on public.timing_events
  for select to authenticated
  using ((select public.is_admin()));

-------------------------------------------------------------------------------
-- Client functions
-------------------------------------------------------------------------------
create function public.server_now()
returns timestamptz
language sql
volatile
set search_path = ''
as $$
  select clock_timestamp()
$$;

comment on function public.server_now() is
  'The server clock, for the timing log''s clock-offset check (midpoint method).';

revoke execute on function public.server_now() from public, anon;
grant execute on function public.server_now() to authenticated;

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
  p_details jsonb default null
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
                                    device_label, network, queued_offline, user_role, details)
  values (p_subject_type, p_subject_id, p_client_ref, p_event, p_client_at, p_round_trip_ms,
          nullif(btrim(p_device_label), ''), coalesce(p_network, 'unknown'), coalesce(p_queued_offline, false),
          v_role, p_details);
end;
$$;

comment on function public.log_timing_event(text, text, uuid, uuid, timestamptz, integer, text, text, boolean, jsonb) is
  'Records a client timing event while the timing log is on; otherwise does nothing.';

revoke execute on function public.log_timing_event(text, text, uuid, uuid, timestamptz, integer, text, text, boolean, jsonb)
  from public, anon;
grant execute on function public.log_timing_event(text, text, uuid, uuid, timestamptz, integer, text, text, boolean, jsonb)
  to authenticated;

create function public.clear_timing_log()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  if not public.is_admin() then
    raise exception 'Only administrators can clear the timing log' using errcode = 'insufficient_privilege';
  end if;
  delete from public.timing_events where true;
  get diagnostics v_count = row_count;
  perform public.write_audit('timing_events.clear', 'timing_events', null, null,
                             jsonb_build_object('rows_deleted', v_count));
  return v_count;
end;
$$;

revoke execute on function public.clear_timing_log() from public, anon;
grant execute on function public.clear_timing_log() to authenticated;

create function public.timing_gps_reports()
returns table (
  report_id uuid,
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
    select r.id, r.created_at, tap.device_label, tap.network, r.lat, r.lng, r.gps_accuracy_m, r.location_source, b.name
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

-------------------------------------------------------------------------------
-- Server events (only while on; a logging failure never blocks the insert)
-------------------------------------------------------------------------------
create function public.timing_server_event(p_subject_type text, p_subject_id uuid, p_client_ref uuid, p_event text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.timing_log_on() then
    return;
  end if;
  begin
    insert into public.timing_events (subject_type, subject_id, client_ref, event)
    values (p_subject_type, p_subject_id, p_client_ref, p_event)
    on conflict do nothing;
  exception when others then
    null; -- the log is optional; the report, alert, or delivery must not fail
  end;
end;
$$;

revoke execute on function public.timing_server_event(text, uuid, uuid, text) from public, anon, authenticated;

create function public.timing_on_report_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.timing_server_event('report', new.id, new.client_uuid, 'report_stored');
  return null;
end;
$$;

create function public.timing_on_alert_insert()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.timing_server_event('alert', new.id, null, 'alert_created');
  return null;
end;
$$;

create function public.timing_on_alert_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.timing_server_event('alert', new.alert_id, null, 'push_sent');
  return null;
end;
$$;

create function public.timing_on_critical_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.timing_server_event('report', new.report_id, null, 'push_sent');
  return null;
end;
$$;

revoke execute on function public.timing_on_report_insert() from public, anon, authenticated;
revoke execute on function public.timing_on_alert_insert() from public, anon, authenticated;
revoke execute on function public.timing_on_alert_push() from public, anon, authenticated;
revoke execute on function public.timing_on_critical_push() from public, anon, authenticated;

create trigger reports_timing_stored after insert on public.reports
  for each row execute function public.timing_on_report_insert();
create trigger alerts_timing_created after insert on public.alerts
  for each row execute function public.timing_on_alert_insert();
create trigger alert_push_deliveries_timing after insert on public.alert_push_deliveries
  for each row when (new.status = 'sent') execute function public.timing_on_alert_push();
create trigger critical_push_deliveries_timing after insert on public.critical_push_deliveries
  for each row when (new.status = 'sent') execute function public.timing_on_critical_push();
