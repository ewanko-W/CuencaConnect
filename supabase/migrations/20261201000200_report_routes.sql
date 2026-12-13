-- Batch 4 (part 2): route one report to several offices.
--
-- Rules enforced here (see CLAUDE.md and docs/batch-plan.md):
--   * An admin reviews each report: accept, reject, mark as duplicate, or
--     reopen (review_report). Rejecting, marking as duplicate, and reopening
--     need a reason. Routing a pending report accepts it automatically.
--   * route_report(report, offices[], note) is the only way to send a report
--     to offices; it needs at least one active office. Each office gets one
--     row in report_routes. A returned or removed office can be added again.
--   * Each office moves its own route forward (set_route_status), returns
--     the report with a reason (return_report), or adds remarks
--     (add_route_remark). Offices cannot touch other offices' routes.
--   * An admin can remove an office only while its route is still 'new',
--     with a reason (remove_report_route).
--   * reports.status is the overall status. It is derived by trigger from
--     the review and the routes, never set by hand:
--       pending -> submitted; rejected / duplicate -> the same;
--       accepted with no active route (none, or all returned/removed)
--         -> accepted (back in the admin queue);
--       all active routes resolved -> resolved;
--       any active route acknowledged, in progress, or resolved -> in_progress;
--       otherwise -> routed.
--   * report_route_history records every review, routing, removal, status
--     change, return, and remark with the user, time, and reason. It is
--     append-only. It replaces routing_history (rows are migrated).
--   * Visibility: admins see every report. Office staff see a report while
--     their office has a route that was not removed (a returned route keeps
--     read access). Residents no longer read reports directly: my_reports()
--     and my_report_detail() return their own reports with each office's
--     name and status, never remarks or return reasons. Office staff see
--     only their own office's history rows; other offices' remarks and
--     return reasons stay hidden (column privileges on report_routes).
--   * Report photos and videos are readable by the reporter, admins, and
--     offices that can see the report; a removed office loses access.

-------------------------------------------------------------------------------
-- Review columns and the routed-offices copy on reports
-------------------------------------------------------------------------------
alter table public.reports
  add column review_status public.review_status not null default 'pending',
  add column reviewed_by uuid references public.profiles (id) on delete set null,
  add column reviewed_at timestamptz,
  add column review_reason text check (review_reason is null or char_length(review_reason) <= 500),
  add column office_ids smallint[] not null default '{}';

comment on column public.reports.status is
  'Overall status, derived by trigger from review_status and report_routes. Never set by hand.';
comment on column public.reports.review_reason is
  'Reason for rejecting or marking as duplicate; shown to the reporter.';
comment on column public.reports.office_ids is
  'Read-only copy of the offices with a route that was not removed (for filtering).';

create index reports_office_ids_idx on public.reports using gin (office_ids);

-- Existing reports: the review follows the old status.
update public.reports r set
  review_status = (case r.status
    when 'submitted' then 'pending'
    when 'rejected' then 'rejected'
    when 'duplicate' then 'duplicate'
    else 'accepted' end)::public.review_status,
  reviewed_at = case when r.status <> 'submitted' then r.updated_at end,
  review_reason = case when r.status in ('rejected', 'duplicate') then
    (select h.note from public.report_status_history h
     where h.report_id = r.id and h.status = r.status order by h.id desc limit 1) end;

-------------------------------------------------------------------------------
-- Routes
-------------------------------------------------------------------------------
create table public.report_routes (
  report_id uuid not null references public.reports (id) on delete cascade,
  office_id smallint not null references public.offices (id),
  status public.route_status not null default 'new',
  return_reason text check (return_reason is null or char_length(return_reason) <= 500),
  routed_by uuid references public.profiles (id) on delete set null,
  routed_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  removed_at timestamptz,
  removed_by uuid references public.profiles (id) on delete set null,
  removal_reason text check (removal_reason is null or char_length(removal_reason) <= 500),
  primary key (report_id, office_id),
  constraint report_routes_return_reason_required check (status <> 'returned' or return_reason is not null),
  constraint report_routes_removal_reason_required check (removed_at is null or removal_reason is not null)
);

create index report_routes_office_idx on public.report_routes (office_id) where removed_at is null;

-- Existing assignments become routes.
insert into public.report_routes (report_id, office_id, status, routed_at, updated_at)
select r.id, r.assigned_office_id,
       (case r.status when 'routed' then 'new' else r.status::text end)::public.route_status,
       r.updated_at, r.updated_at
from public.reports r
where r.assigned_office_id is not null
  and r.status in ('routed', 'acknowledged', 'in_progress', 'resolved');

create trigger report_routes_touch_updated_at
  before update on public.report_routes
  for each row execute function public.touch_updated_at();

-------------------------------------------------------------------------------
-- History (append-only)
-------------------------------------------------------------------------------
create table public.report_route_history (
  id bigint generated always as identity primary key,
  report_id uuid not null references public.reports (id) on delete cascade,
  -- Null for review decisions, which concern the whole report.
  office_id smallint references public.offices (id),
  event text not null check (event in
    ('accepted', 'rejected', 'duplicate', 'reopened', 'routed', 'removed', 'status_changed', 'returned', 'remark')),
  from_status text,
  to_status text,
  note text check (note is null or char_length(note) <= 500),
  actor_id uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index report_route_history_report_idx on public.report_route_history (report_id, created_at);

-- Old routing history moves here before routing_history is dropped.
insert into public.report_route_history (report_id, office_id, event, to_status, note, actor_id, created_at)
select h.report_id, h.to_office_id, 'routed', 'new', h.note,
       (select p.id from public.profiles p where p.id = h.routed_by), h.created_at
from public.routing_history h
order by h.id;

create function public.prevent_route_history_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Rows may disappear only together with their report (ON DELETE CASCADE,
  -- e.g., removing simulated data); they can never be edited.
  if tg_op = 'DELETE' and not exists (select 1 from public.reports r where r.id = old.report_id) then
    return old;
  end if;
  raise exception 'report_route_history is append-only' using errcode = 'insufficient_privilege';
end;
$$;

create trigger report_route_history_no_update_delete
  before update or delete on public.report_route_history
  for each row execute function public.prevent_route_history_change();

create trigger report_route_history_no_truncate
  before truncate on public.report_route_history
  for each statement execute function public.prevent_route_history_change();

-------------------------------------------------------------------------------
-- Derived overall status
-------------------------------------------------------------------------------
create or replace function public.is_active_report_status(s public.report_status)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select s in ('submitted', 'accepted', 'routed', 'acknowledged', 'in_progress')
$$;

create function public.derive_report_status()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_active integer;
  v_resolved integer;
  v_working integer;
begin
  select count(*) filter (where rr.status <> 'returned'),
         count(*) filter (where rr.status = 'resolved'),
         count(*) filter (where rr.status in ('acknowledged', 'in_progress', 'resolved'))
    into v_active, v_resolved, v_working
  from public.report_routes rr
  where rr.report_id = new.id and rr.removed_at is null;

  new.office_ids := coalesce(
    (select array_agg(rr.office_id order by rr.routed_at, rr.office_id)
     from public.report_routes rr where rr.report_id = new.id and rr.removed_at is null),
    '{}');

  new.status := (case new.review_status
    when 'pending' then 'submitted'
    when 'rejected' then 'rejected'
    when 'duplicate' then 'duplicate'
    else case
      when v_active = 0 then 'accepted'
      when v_resolved = v_active then 'resolved'
      when v_working > 0 then 'in_progress'
      else 'routed'
    end
  end)::public.report_status;

  new.resolved_at := case
    when new.status <> 'resolved' then null
    when tg_op = 'UPDATE' and old.status = 'resolved' then old.resolved_at
    else now()
  end;
  return new;
end;
$$;

-- Fires after reports_a_derive_categories and before reports_triage.
create trigger reports_b_derive_status
  before insert or update on public.reports
  for each row execute function public.derive_report_status();

-- Any change to a route re-derives the report (and its timeline entry).
create function public.sync_report_after_route_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.reports r set status = r.status where r.id = coalesce(new.report_id, old.report_id);
  return null;
end;
$$;

create trigger report_routes_sync
  after insert or update or delete on public.report_routes
  for each row execute function public.sync_report_after_route_change();

-- The timeline records every change of the derived status, whichever
-- column caused it (the trigger already skips unchanged statuses).
drop trigger reports_record_status on public.reports;
create trigger reports_record_status
  after insert or update on public.reports
  for each row execute function public.record_report_status();

-------------------------------------------------------------------------------
-- Drop the single-office model
-------------------------------------------------------------------------------
drop policy reports_select_own on public.reports;
drop policy reports_select_office on public.reports;
drop policy routing_history_select_admin on public.routing_history;
drop policy routing_history_select_office on public.routing_history;
drop table public.routing_history;
drop function public.set_report_status(uuid, public.report_status, text);
drop function public.is_allowed_status_transition(public.report_status, public.report_status);
drop function public.route_report(uuid, smallint, text);
drop index public.reports_assigned_office_idx;
alter table public.reports drop column assigned_office_id;

-- Derive every existing report once (no-op on a fresh database).
update public.reports r set status = r.status;

-------------------------------------------------------------------------------
-- Visibility helpers (SECURITY DEFINER so policies can use them without
-- recursion; each returns only a yes/no answer)
-------------------------------------------------------------------------------
create function public.office_can_view_report(p_report_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_office_staff() and exists (
    select 1 from public.report_routes rr
    where rr.report_id = p_report_id and rr.office_id = public.my_office_id() and rr.removed_at is null
  )
$$;

create function public.can_view_report(p_report_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_admin()
    or exists (select 1 from public.reports r where r.id = p_report_id and r.reporter_id = auth.uid())
    or public.office_can_view_report(p_report_id)
$$;

-- "<reporter id>/<client uuid>/<file>" in report-media or report-videos.
create function public.can_view_report_media(p_object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.reports r
    where r.client_uuid::text = (storage.foldername(p_object_name))[2]
      and r.reporter_id::text = (storage.foldername(p_object_name))[1]
      and public.can_view_report(r.id)
  )
$$;

create function public.is_own_open_report(p_report_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.reports r
    where r.id = p_report_id and r.reporter_id = auth.uid() and r.status = 'submitted'
  )
$$;

revoke execute on function public.office_can_view_report(uuid) from public, anon;
revoke execute on function public.can_view_report(uuid) from public, anon;
revoke execute on function public.can_view_report_media(text) from public, anon;
revoke execute on function public.is_own_open_report(uuid) from public, anon;
grant execute on function public.office_can_view_report(uuid) to authenticated;
grant execute on function public.can_view_report(uuid) to authenticated;
grant execute on function public.can_view_report_media(text) to authenticated;
grant execute on function public.is_own_open_report(uuid) to authenticated;

-------------------------------------------------------------------------------
-- Row Level Security
-------------------------------------------------------------------------------
-- reports: admins (reports_select_admin, unchanged) and offices with a route.
create policy reports_select_office on public.reports
  for select to authenticated
  using ((select public.is_office_staff()) and public.office_can_view_report(id));

-- Related rows follow report visibility, including the reporter's own.
drop policy report_status_history_select on public.report_status_history;
create policy report_status_history_select on public.report_status_history
  for select to authenticated
  using (public.can_view_report(report_id));

drop policy report_media_select on public.report_media;
create policy report_media_select on public.report_media
  for select to authenticated
  using (public.can_view_report(report_id));

drop policy report_media_insert_own on public.report_media;
create policy report_media_insert_own on public.report_media
  for insert to authenticated
  with check (
    (select public.is_verified())
    and uploaded_by = (select auth.uid())
    and storage_path like (select auth.uid())::text || '/%'
    and public.is_own_open_report(report_id)
  );

drop policy report_categories_select on public.report_categories;
create policy report_categories_select on public.report_categories
  for select to authenticated
  using (public.can_view_report(report_id));

-- report_routes: office names and statuses only; reasons through RPCs.
revoke all on public.report_routes from anon, authenticated;
grant select (report_id, office_id, status, routed_at, updated_at, removed_at) on public.report_routes to authenticated;
alter table public.report_routes enable row level security;
create policy report_routes_select on public.report_routes
  for select to authenticated
  using ((select public.is_admin()) or public.office_can_view_report(report_id));

-- report_route_history: admins see everything; an office only its own rows.
revoke all on public.report_route_history from anon, authenticated;
grant select on public.report_route_history to authenticated;
alter table public.report_route_history enable row level security;
create policy report_route_history_select on public.report_route_history
  for select to authenticated
  using (
    (select public.is_admin())
    or ((select public.is_office_staff()) and office_id = (select public.my_office_id()))
  );

-- Storage: replace "own folder or admin" with "can see the report".
drop policy report_media_read_own_or_admin on storage.objects;
create policy report_media_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'report-media'
    and ((storage.foldername(name))[1] = (select auth.uid())::text or public.can_view_report_media(name))
  );

drop policy report_videos_read_own_or_admin on storage.objects;
create policy report_videos_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'report-videos'
    and ((storage.foldername(name))[1] = (select auth.uid())::text or public.can_view_report_media(name))
  );

-------------------------------------------------------------------------------
-- Admin: review and routing
-------------------------------------------------------------------------------
create function public.review_report(
  p_report_id uuid,
  p_decision public.review_status,
  p_reason text default null
)
returns public.report_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_report public.reports;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_status public.report_status;
begin
  if not public.is_admin() then
    raise exception 'Only admins can review reports' using errcode = 'insufficient_privilege';
  end if;
  select * into v_report from public.reports where id = p_report_id for update;
  if not found then
    raise exception 'Report not found' using errcode = 'no_data_found';
  end if;

  if not ((v_report.review_status::text || '>' || p_decision::text) = any (array[
      'pending>accepted', 'pending>rejected', 'pending>duplicate',
      'accepted>rejected', 'accepted>duplicate',
      'rejected>pending', 'duplicate>pending'])) then
    raise exception 'Cannot change the review from % to %', v_report.review_status, p_decision
      using errcode = 'invalid_parameter_value';
  end if;
  if v_reason is null and p_decision in ('rejected', 'duplicate', 'pending') then
    raise exception 'A reason is required to reject, mark as duplicate, or reopen a report'
      using errcode = 'invalid_parameter_value';
  end if;
  if char_length(v_reason) > 500 then
    raise exception 'The reason must be at most 500 characters' using errcode = 'invalid_parameter_value';
  end if;

  perform set_config('cc.status_note', coalesce(v_reason, ''), true);
  update public.reports
    set review_status = p_decision,
        reviewed_by = auth.uid(),
        reviewed_at = now(),
        review_reason = case when p_decision in ('rejected', 'duplicate') then v_reason end
    where id = p_report_id
    returning status into v_status;
  perform set_config('cc.status_note', '', true);

  insert into public.report_route_history (report_id, event, from_status, to_status, note, actor_id)
  values (p_report_id,
          case p_decision when 'pending' then 'reopened' else p_decision::text end,
          v_report.review_status::text, p_decision::text, v_reason, auth.uid());

  perform public.write_audit(
    'report.reviewed', 'reports', p_report_id::text,
    jsonb_build_object('review_status', v_report.review_status, 'status', v_report.status),
    jsonb_build_object('review_status', p_decision, 'status', v_status, 'reason', v_reason)
  );
  return v_status;
end;
$$;

create function public.route_report(p_report_id uuid, p_office_ids smallint[], p_note text default null)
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

create function public.remove_report_route(p_report_id uuid, p_office_id smallint, p_reason text)
returns public.report_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_route public.report_routes;
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_status public.report_status;
begin
  if not public.is_admin() then
    raise exception 'Only admins can remove an office from a report' using errcode = 'insufficient_privilege';
  end if;
  if v_reason is null then
    raise exception 'A reason is required to remove an office' using errcode = 'invalid_parameter_value';
  end if;
  if char_length(v_reason) > 500 then
    raise exception 'The reason must be at most 500 characters' using errcode = 'invalid_parameter_value';
  end if;
  select * into v_route from public.report_routes
  where report_id = p_report_id and office_id = p_office_id and removed_at is null
  for update;
  if not found then
    raise exception 'This office is not on the report' using errcode = 'invalid_parameter_value';
  end if;
  if v_route.status <> 'new' then
    raise exception 'An office can be removed only before it starts working on the report'
      using errcode = 'invalid_parameter_value';
  end if;

  update public.report_routes
    set removed_at = now(), removed_by = auth.uid(), removal_reason = v_reason
    where report_id = p_report_id and office_id = p_office_id;
  select r.status into v_status from public.reports r where r.id = p_report_id;

  insert into public.report_route_history (report_id, office_id, event, from_status, note, actor_id)
  values (p_report_id, p_office_id, 'removed', v_route.status::text, v_reason, auth.uid());
  perform public.write_audit(
    'report.route_removed', 'report_routes', p_report_id::text,
    jsonb_build_object('office_id', p_office_id, 'status', v_route.status),
    jsonb_build_object('office_id', p_office_id, 'reason', v_reason)
  );
  return v_status;
end;
$$;

-- Routes with reasons, for the admin report page.
create function public.admin_report_routes(p_report_id uuid)
returns table (
  office_id smallint,
  office_name text,
  office_code text,
  status public.route_status,
  return_reason text,
  routed_at timestamptz,
  updated_at timestamptz,
  removed_at timestamptz,
  removal_reason text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can read routing details' using errcode = 'insufficient_privilege';
  end if;
  return query
    select rr.office_id, o.name, o.code, rr.status, rr.return_reason, rr.routed_at, rr.updated_at,
           rr.removed_at, rr.removal_reason
    from public.report_routes rr
    join public.offices o on o.id = rr.office_id
    where rr.report_id = p_report_id
    order by rr.removed_at nulls first, rr.routed_at, o.name;
end;
$$;

-------------------------------------------------------------------------------
-- Office staff: their own office's route only
-------------------------------------------------------------------------------
create function public.my_route(p_report_id uuid)
returns public.report_routes
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_route public.report_routes;
begin
  if not public.is_office_staff() then
    raise exception 'Only office staff can update their office''s work on a report'
      using errcode = 'insufficient_privilege';
  end if;
  select * into v_route from public.report_routes
  where report_id = p_report_id and office_id = public.my_office_id() and removed_at is null
  for update;
  if not found then
    raise exception 'This report is not routed to your office' using errcode = 'insufficient_privilege';
  end if;
  if (select r.review_status from public.reports r where r.id = p_report_id) <> 'accepted' then
    raise exception 'Closed reports cannot be updated' using errcode = 'invalid_parameter_value';
  end if;
  return v_route;
end;
$$;

revoke execute on function public.my_route(uuid) from public, anon, authenticated;

create function public.set_route_status(
  p_report_id uuid,
  p_status public.route_status,
  p_remark text default null
)
returns public.report_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_route public.report_routes := public.my_route(p_report_id);
  v_remark text := nullif(btrim(coalesce(p_remark, '')), '');
  v_status public.report_status;
begin
  if p_status in ('new', 'returned') then
    raise exception 'Use return_report to return a report; a route cannot go back to new'
      using errcode = 'invalid_parameter_value';
  end if;
  if not ((v_route.status::text || '>' || p_status::text) = any (array[
      'new>acknowledged', 'new>in_progress', 'new>resolved',
      'acknowledged>in_progress', 'acknowledged>resolved',
      'in_progress>resolved', 'resolved>in_progress'])) then
    raise exception 'Cannot change status from % to %', v_route.status, p_status
      using errcode = 'invalid_parameter_value';
  end if;
  if v_route.status = 'resolved' and v_remark is null then
    raise exception 'A remark is required to reopen your work on a report' using errcode = 'invalid_parameter_value';
  end if;
  if char_length(v_remark) > 500 then
    raise exception 'The remark must be at most 500 characters' using errcode = 'invalid_parameter_value';
  end if;

  update public.report_routes set status = p_status
  where report_id = p_report_id and office_id = v_route.office_id;
  select r.status into v_status from public.reports r where r.id = p_report_id;

  insert into public.report_route_history (report_id, office_id, event, from_status, to_status, note, actor_id)
  values (p_report_id, v_route.office_id, 'status_changed', v_route.status::text, p_status::text, v_remark, auth.uid());
  perform public.write_audit(
    'report.route_status_changed', 'report_routes', p_report_id::text,
    jsonb_build_object('office_id', v_route.office_id, 'status', v_route.status),
    jsonb_build_object('office_id', v_route.office_id, 'status', p_status)
  );
  return v_status;
end;
$$;

create function public.return_report(p_report_id uuid, p_reason text)
returns public.report_status
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_route public.report_routes := public.my_route(p_report_id);
  v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
  v_status public.report_status;
begin
  if v_reason is null then
    raise exception 'A reason is required to return a report' using errcode = 'invalid_parameter_value';
  end if;
  if char_length(v_reason) > 500 then
    raise exception 'The reason must be at most 500 characters' using errcode = 'invalid_parameter_value';
  end if;
  if v_route.status not in ('new', 'acknowledged', 'in_progress') then
    raise exception 'Only open work can be returned' using errcode = 'invalid_parameter_value';
  end if;

  update public.report_routes set status = 'returned', return_reason = v_reason
  where report_id = p_report_id and office_id = v_route.office_id;
  select r.status into v_status from public.reports r where r.id = p_report_id;

  insert into public.report_route_history (report_id, office_id, event, from_status, to_status, note, actor_id)
  values (p_report_id, v_route.office_id, 'returned', v_route.status::text, 'returned', v_reason, auth.uid());
  perform public.write_audit(
    'report.returned', 'report_routes', p_report_id::text,
    jsonb_build_object('office_id', v_route.office_id, 'status', v_route.status),
    jsonb_build_object('office_id', v_route.office_id, 'status', 'returned', 'reason', v_reason)
  );
  return v_status;
end;
$$;

create function public.add_route_remark(p_report_id uuid, p_remark text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_route public.report_routes := public.my_route(p_report_id);
  v_remark text := nullif(btrim(coalesce(p_remark, '')), '');
begin
  if v_remark is null then
    raise exception 'Write a remark first' using errcode = 'invalid_parameter_value';
  end if;
  if char_length(v_remark) > 500 then
    raise exception 'The remark must be at most 500 characters' using errcode = 'invalid_parameter_value';
  end if;
  insert into public.report_route_history (report_id, office_id, event, to_status, note, actor_id)
  values (p_report_id, v_route.office_id, 'remark', v_route.status::text, v_remark, auth.uid());
  perform public.write_audit(
    'report.remark', 'report_routes', p_report_id::text, null,
    jsonb_build_object('office_id', v_route.office_id)
  );
end;
$$;

-- An office's own route, with its return reason (used by the office dashboard).
create function public.my_route_detail(p_report_id uuid)
returns table (
  office_id smallint,
  status public.route_status,
  return_reason text,
  routed_at timestamptz,
  updated_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select rr.office_id, rr.status, rr.return_reason, rr.routed_at, rr.updated_at
  from public.report_routes rr
  where public.is_office_staff()
    and rr.report_id = p_report_id and rr.office_id = public.my_office_id() and rr.removed_at is null
$$;

-------------------------------------------------------------------------------
-- Residents: their own reports, without internal fields
-------------------------------------------------------------------------------
create function public.my_reports()
returns table (
  id uuid,
  categories public.report_category[],
  description text,
  status public.report_status,
  created_at timestamptz,
  updated_at timestamptz,
  confirm_count integer,
  dispute_count integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select r.id, r.categories, r.description, r.status, r.created_at, r.updated_at, r.confirm_count, r.dispute_count
  from public.reports r
  where r.reporter_id = auth.uid()
  order by r.created_at desc
$$;

create function public.my_report_detail(p_report_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_detail jsonb;
begin
  select jsonb_build_object(
    'id', r.id,
    'categories', to_jsonb(r.categories),
    'description', r.description,
    'status', r.status,
    'created_at', r.created_at,
    'updated_at', r.updated_at,
    'confirm_count', r.confirm_count,
    'dispute_count', r.dispute_count,
    'lat', r.lat,
    'lng', r.lng,
    'location_source', r.location_source,
    'review_reason', case when r.review_status in ('rejected', 'duplicate') then r.review_reason end,
    'events', coalesce((
      select jsonb_agg(jsonb_build_object('status', h.status, 'note', h.note, 'created_at', h.created_at)
                       order by h.created_at, h.id)
      from public.report_status_history h where h.report_id = r.id), '[]'::jsonb),
    'media', coalesce((
      select jsonb_agg(jsonb_build_object('storage_path', m.storage_path, 'media_type', m.media_type)
                       order by m.created_at, m.storage_path)
      from public.report_media m where m.report_id = r.id), '[]'::jsonb),
    -- Office names and statuses only: never remarks or return reasons.
    'offices', coalesce((
      select jsonb_agg(jsonb_build_object('name', o.name, 'status', rr.status) order by rr.routed_at, o.name)
      from public.report_routes rr join public.offices o on o.id = rr.office_id
      where rr.report_id = r.id and rr.removed_at is null), '[]'::jsonb)
  ) into v_detail
  from public.reports r
  where r.id = p_report_id and r.reporter_id = auth.uid();

  if v_detail is null then
    raise exception 'Report not found' using errcode = 'no_data_found';
  end if;
  return v_detail;
end;
$$;

-------------------------------------------------------------------------------
-- Grants
-------------------------------------------------------------------------------
revoke execute on function public.review_report(uuid, public.review_status, text) from public, anon;
revoke execute on function public.route_report(uuid, smallint[], text) from public, anon;
revoke execute on function public.remove_report_route(uuid, smallint, text) from public, anon;
revoke execute on function public.admin_report_routes(uuid) from public, anon;
revoke execute on function public.set_route_status(uuid, public.route_status, text) from public, anon;
revoke execute on function public.return_report(uuid, text) from public, anon;
revoke execute on function public.add_route_remark(uuid, text) from public, anon;
revoke execute on function public.my_route_detail(uuid) from public, anon;
revoke execute on function public.my_reports() from public, anon;
revoke execute on function public.my_report_detail(uuid) from public, anon;

grant execute on function public.review_report(uuid, public.review_status, text) to authenticated;
grant execute on function public.route_report(uuid, smallint[], text) to authenticated;
grant execute on function public.remove_report_route(uuid, smallint, text) to authenticated;
grant execute on function public.admin_report_routes(uuid) to authenticated;
grant execute on function public.set_route_status(uuid, public.route_status, text) to authenticated;
grant execute on function public.return_report(uuid, text) to authenticated;
grant execute on function public.add_route_remark(uuid, text) to authenticated;
grant execute on function public.my_route_detail(uuid) to authenticated;
grant execute on function public.my_reports() to authenticated;
grant execute on function public.my_report_detail(uuid) to authenticated;

-- Admins and offices see route changes live (RLS applies).
alter publication supabase_realtime add table public.report_routes;
