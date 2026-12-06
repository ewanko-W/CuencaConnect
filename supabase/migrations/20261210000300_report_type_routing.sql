-- Two report types, part 3: routing by type and reclassification.
--
-- Rules enforced here (see CLAUDE.md, "Report types"):
--   * route_report sends a report only to active offices whose
--     handles_type equals the report's type. MHO, MEO, and MENRO never
--     receive emergency reports; MDRRMO, BFP, and PNP never receive
--     community issue reports. Existing routes are not checked again.
--   * reclassify_report(report, new type, new categories, reason) is for
--     admins only, needs a reason, and is allowed only while no office is
--     working on the report (every route removed or returned) and the
--     report is open. It sets the type and the categories (1 to 3, all of
--     the new type), re-runs triage (escalate-only, so a critical report
--     stays critical; suggestions follow the new type), and writes
--     report_route_history ("reclassified") and audit_log.
--   * The reporter is told through the report status notifications: a
--     change of type inserts "moved_emergency" or "moved_community_issue"
--     (report_notify_state remembers the last notified type).

-------------------------------------------------------------------------------
-- route_report: only offices of the report's type
-------------------------------------------------------------------------------
create or replace function public.route_report(p_report_id uuid, p_office_ids smallint[], p_note text default null)
returns public.report_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_report public.reports;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
  v_ids smallint[];
  v_new smallint[];
  v_names text;
  v_status public.report_status;
begin
  if not public.is_admin() then
    raise exception 'Only admins can route reports' using errcode = 'insufficient_privilege';
  end if;
  select * into v_report from public.reports where id = p_report_id for update;
  if not found then
    raise exception 'Report not found' using errcode = 'no_data_found';
  end if;
  if v_report.review_status in ('rejected', 'duplicate') then
    raise exception 'Closed reports cannot be routed. Reopen the report first.' using errcode = 'invalid_parameter_value';
  end if;

  v_ids := array(select distinct u from unnest(coalesce(p_office_ids, '{}')) u where u is not null);
  if cardinality(v_ids) = 0 then
    raise exception 'Choose at least one office' using errcode = 'invalid_parameter_value';
  end if;
  if exists (select 1 from unnest(v_ids) u
             where not exists (select 1 from public.offices o where o.id = u and o.is_active)) then
    raise exception 'Choose an active office' using errcode = 'invalid_parameter_value';
  end if;
  if exists (select 1 from unnest(v_ids) u join public.offices o on o.id = u
             where o.handles_type <> v_report.report_type) then
    raise exception 'This office does not handle this type of report.' using errcode = 'invalid_parameter_value';
  end if;
  if char_length(v_note) > 500 then
    raise exception 'The note must be at most 500 characters' using errcode = 'invalid_parameter_value';
  end if;

  -- Offices not already working on the report (new, or returned/removed before).
  v_new := array(
    select u from unnest(v_ids) u
    where not exists (
      select 1 from public.report_routes rr
      where rr.report_id = p_report_id and rr.office_id = u and rr.removed_at is null and rr.status <> 'returned')
    order by u);
  if cardinality(v_new) = 0 then
    raise exception 'The report is already assigned to this office' using errcode = 'invalid_parameter_value';
  end if;
  select string_agg(o.name, ', ' order by o.name) into v_names from public.offices o where o.id = any (v_new);

  -- Resident-facing timeline note: only the office names (admin notes stay internal).
  perform set_config('cc.status_note', 'Sent to ' || v_names || '.', true);
  insert into public.report_routes as rr (report_id, office_id, status, routed_by, routed_at)
  select p_report_id, u, 'new', auth.uid(), now() from unnest(v_new) u
  on conflict (report_id, office_id) do update
    set status = 'new', return_reason = null, removed_at = null, removed_by = null, removal_reason = null,
        routed_by = excluded.routed_by, routed_at = excluded.routed_at;

  -- Routing a pending report accepts it (after the routes exist, so the
  -- timeline goes straight from submitted to routed).
  if v_report.review_status = 'pending' then
    update public.reports
      set review_status = 'accepted', reviewed_by = auth.uid(), reviewed_at = now(), review_reason = null
      where id = p_report_id;
    insert into public.report_route_history (report_id, event, from_status, to_status, actor_id)
    values (p_report_id, 'accepted', 'pending', 'accepted', auth.uid());
  end if;

  select r.status into v_status from public.reports r where r.id = p_report_id;
  if v_status = v_report.status then
    -- The overall status did not change: still tell the resident about the new office.
    insert into public.report_status_history (report_id, status, note)
    values (p_report_id, v_status, 'Sent to ' || v_names || '.');
  end if;
  perform set_config('cc.status_note', '', true);

  insert into public.report_route_history (report_id, office_id, event, to_status, note, actor_id)
  select p_report_id, u, 'routed', 'new', v_note, auth.uid() from unnest(v_new) u;

  perform public.write_audit(
    'report.routed', 'reports', p_report_id::text,
    jsonb_build_object('status', v_report.status, 'office_ids', to_jsonb(v_report.office_ids)),
    jsonb_build_object('status', v_status, 'added_office_ids', to_jsonb(v_new),
                       'suggested_office_ids', to_jsonb(v_report.suggested_office_ids), 'note', v_note)
  );
  return v_status;
end;
$$;

-------------------------------------------------------------------------------
-- Reclassification (admins only)
-------------------------------------------------------------------------------
alter table public.report_route_history drop constraint report_route_history_event_check;
alter table public.report_route_history add constraint report_route_history_event_check check (event in
  ('accepted', 'rejected', 'duplicate', 'reopened', 'routed', 'removed', 'status_changed', 'returned', 'remark',
   'reclassified'));

create function public.reclassify_report(
  p_report_id uuid,
  p_new_type public.report_type,
  p_new_categories public.report_category[],
  p_reason text
)
returns public.report_type
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_report public.reports;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
begin
  if not public.is_admin() then
    raise exception 'Only admins can reclassify reports' using errcode = 'insufficient_privilege';
  end if;
  if v_reason is null then
    raise exception 'A reason is required to reclassify a report' using errcode = 'invalid_parameter_value';
  end if;
  if char_length(v_reason) > 500 then
    raise exception 'The reason must be at most 500 characters' using errcode = 'invalid_parameter_value';
  end if;
  select * into v_report from public.reports where id = p_report_id for update;
  if not found then
    raise exception 'Report not found' using errcode = 'no_data_found';
  end if;
  if p_new_type is null or p_new_type = v_report.report_type then
    raise exception 'Choose the other report type' using errcode = 'invalid_parameter_value';
  end if;
  if not public.is_active_report_status(v_report.status) then
    raise exception 'Closed reports cannot be reclassified. Reopen the report first.'
      using errcode = 'invalid_parameter_value';
  end if;
  if exists (select 1 from public.report_routes rr
             where rr.report_id = p_report_id and rr.removed_at is null and rr.status <> 'returned') then
    raise exception 'Remove the offices working on this report before reclassifying it.'
      using errcode = 'invalid_parameter_value';
  end if;

  if coalesce(cardinality(p_new_categories), 0) = 0 then
    raise exception 'Choose at least one category' using errcode = 'check_violation';
  end if;
  if cardinality(p_new_categories) > 3 then
    raise exception 'A report can have at most 3 categories' using errcode = 'check_violation';
  end if;
  if array_position(p_new_categories, null) is not null
     or (select count(distinct c) from unnest(p_new_categories) c) <> cardinality(p_new_categories) then
    raise exception 'Choose each category only once' using errcode = 'check_violation';
  end if;
  if exists (select 1 from unnest(p_new_categories) c
             where not exists (select 1 from public.categories k
                               where k.code = c and k.report_type = p_new_type)) then
    if p_new_type = 'emergency' then
      raise exception 'Choose only Emergency categories for an emergency report.' using errcode = 'check_violation';
    end if;
    raise exception 'Choose only Community Issue categories for a community issue report.' using errcode = 'check_violation';
  end if;

  perform set_config('cc.report_type_change', 'on', true);
  update public.reports set report_type = p_new_type where id = p_report_id;
  perform set_config('cc.report_type_change', '', true);

  -- New categories (re-runs triage: escalate-only, suggestions of the new type).
  delete from public.report_categories where report_id = p_report_id;
  insert into public.report_categories (report_id, category, position)
  select p_report_id, u.category, u.pos from unnest(p_new_categories) with ordinality as u (category, pos);

  -- The resident's timeline (the status is unchanged).
  insert into public.report_status_history (report_id, status, note)
  values (p_report_id, v_report.status,
          case p_new_type when 'emergency' then 'Moved to Emergency Reports.' else 'Moved to Community Issues.' end);

  insert into public.report_route_history (report_id, event, from_status, to_status, note, actor_id)
  values (p_report_id, 'reclassified', v_report.report_type::text, p_new_type::text, v_reason, auth.uid());

  perform public.write_audit(
    'report.reclassified', 'reports', p_report_id::text,
    jsonb_build_object('report_type', v_report.report_type, 'categories', to_jsonb(v_report.categories)),
    jsonb_build_object('report_type', p_new_type, 'categories', to_jsonb(p_new_categories), 'reason', v_reason)
  );
  return p_new_type;
end;
$$;

revoke execute on function public.reclassify_report(uuid, public.report_type, public.report_category[], text) from public, anon;
grant execute on function public.reclassify_report(uuid, public.report_type, public.report_category[], text) to authenticated;

-------------------------------------------------------------------------------
-- The reporter is told when the report moves to the other type
-------------------------------------------------------------------------------
alter table public.report_notifications drop constraint report_notifications_event_check;
alter table public.report_notifications add constraint report_notifications_event_check check (event in
  ('accepted', 'routed', 'acknowledged', 'in_progress', 'resolved', 'rejected', 'duplicate', 'reopened',
   'moved_emergency', 'moved_community_issue'));

alter table public.report_notify_state add column report_type public.report_type;
update public.report_notify_state s set report_type = r.report_type from public.reports r where r.id = s.report_id;

create or replace function public.notify_report_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_report public.reports;
  v_state public.report_notify_state;
  v_event text;
begin
  -- The trigger runs at commit: read the report as it is now, after every
  -- route of the transaction has been added.
  select * into v_report from public.reports where id = new.id;
  if not found then
    return null;
  end if;

  select * into v_state from public.report_notify_state where report_id = v_report.id;
  if not found then
    -- A new report: the resident has just sent it; nothing to tell yet.
    insert into public.report_notify_state (report_id, status, review_status, report_type)
    values (v_report.id, v_report.status, v_report.review_status, v_report.report_type)
    on conflict (report_id) do nothing;
    return null;
  end if;

  -- Reclassified: the report moved to the other type.
  if v_state.report_type is distinct from v_report.report_type then
    update public.report_notify_state set report_type = v_report.report_type where report_id = v_report.id;
    if v_state.report_type is not null then
      insert into public.report_notifications (report_id, user_id, event)
      values (v_report.id, v_report.reporter_id,
              case v_report.report_type when 'emergency' then 'moved_emergency' else 'moved_community_issue' end);
    end if;
  end if;

  if v_state.status = v_report.status and v_state.review_status = v_report.review_status then
    return null; -- nothing changed (or this transaction already notified it)
  end if;

  v_event := case
    when v_report.review_status = 'pending' and v_state.review_status in ('rejected', 'duplicate') then 'reopened'
    when v_report.status = 'in_progress' then
      case when exists (select 1 from public.report_routes rr
                        where rr.report_id = v_report.id and rr.removed_at is null
                          and rr.status in ('in_progress', 'resolved'))
           then 'in_progress' else 'acknowledged' end
    when v_report.status::text in ('accepted', 'routed', 'acknowledged', 'resolved', 'rejected', 'duplicate')
      then v_report.status::text
  end;

  update public.report_notify_state
    set status = v_report.status, review_status = v_report.review_status
    where report_id = v_report.id;

  if v_event is not null then
    insert into public.report_notifications (report_id, user_id, event, office_ids)
    values (v_report.id, v_report.reporter_id, v_event,
            case when v_event = 'routed' then coalesce(
              (select array_agg(rr.office_id order by rr.routed_at, rr.office_id) from public.report_routes rr
               where rr.report_id = v_report.id and rr.removed_at is null and rr.status <> 'returned'),
              '{}') else '{}'::smallint[] end);
  end if;
  return null;
end;
$$;

drop trigger reports_notify_status on public.reports;
create constraint trigger reports_notify_status
  after insert or update of status, review_status, report_type on public.reports
  deferrable initially deferred
  for each row execute function public.notify_report_status();
