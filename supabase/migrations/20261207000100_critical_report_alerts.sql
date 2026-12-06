-- Alert administrators immediately when a report is critical.
--
-- Rules enforced here (see CLAUDE.md, "Alerts"):
--   * critical_report_acks records that an admin has seen a critical report
--     (one row per report and admin). Admins insert only their own rows and
--     read every row (who has seen a report). Rows are append-only: they
--     disappear only together with their report or admin.
--   * unseen_critical_reports() (admins only) lists the open critical
--     reports the calling admin has not acknowledged, newest first, with
--     the id, main category, barangay name, and time. Never the
--     description or the reporter.
--   * acknowledge_critical_report(report) (admins only) writes the ack and
--     an audit_log row. Acknowledging only stops that admin's banner and
--     sound: critical reports stay in the Critical panel for every admin,
--     whatever the votes, acknowledgements, or routing.
--   * A report inserted as critical, or whose is_critical turns from false
--     to true (triage is escalate-only), calls the send-report-push Edge
--     Function through pg_net with {"kind": "critical_report", ...}, using
--     the Vault secrets report_push_function_url and alert_push_secret. A
--     notice, not an error, when push is not configured.
--   * critical_push_recipients(report) (service role only) returns the push
--     subscriptions of active admins only (role admin, not banned or
--     deleted in Supabase Auth), with the main category and barangay.
--   * critical_push_deliveries logs each attempt (service role only);
--     record_critical_push_delivery() removes subscriptions the push
--     service reports as gone (apply_push_delivery_result).

-------------------------------------------------------------------------------
-- Acknowledgements
-------------------------------------------------------------------------------
create table public.critical_report_acks (
  report_id uuid not null references public.reports (id) on delete cascade,
  admin_id uuid not null references public.profiles (id) on delete cascade,
  seen_at timestamptz not null default now(),
  primary key (report_id, admin_id)
);

comment on table public.critical_report_acks is
  'An admin has seen a critical report (stops that admin''s banner and sound). Append-only.';

create index critical_report_acks_admin_idx on public.critical_report_acks (admin_id);

revoke all on public.critical_report_acks from anon, authenticated;
grant select, insert on public.critical_report_acks to authenticated;
alter table public.critical_report_acks enable row level security;
create policy critical_report_acks_select_admin on public.critical_report_acks
  for select to authenticated
  using ((select public.is_admin()));
create policy critical_report_acks_insert_own on public.critical_report_acks
  for insert to authenticated
  with check (
    admin_id = (select auth.uid())
    and (select public.is_admin())
    and exists (select 1 from public.reports r where r.id = report_id and r.is_critical)
  );

create function public.prevent_critical_ack_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Rows may disappear only together with their report or admin (ON DELETE
  -- CASCADE, e.g., removing simulated data); they are never edited.
  if tg_op = 'DELETE'
     and (not exists (select 1 from public.reports r where r.id = old.report_id)
          or not exists (select 1 from public.profiles p where p.id = old.admin_id)) then
    return old;
  end if;
  raise exception 'critical_report_acks is append-only' using errcode = 'insufficient_privilege';
end;
$$;

create trigger critical_report_acks_no_update_delete
  before update or delete on public.critical_report_acks
  for each row execute function public.prevent_critical_ack_change();

create trigger critical_report_acks_no_truncate
  before truncate on public.critical_report_acks
  for each statement execute function public.prevent_critical_ack_change();

-------------------------------------------------------------------------------
-- RPCs for the admin dashboard
-------------------------------------------------------------------------------
-- SECURITY INVOKER: RLS still applies (admins read every report).
create function public.unseen_critical_reports()
returns table (
  id uuid,
  main_category public.report_category,
  barangay_name text,
  created_at timestamptz
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can see critical report alerts' using errcode = 'insufficient_privilege';
  end if;
  return query
    select r.id, r.categories[1], b.name, r.created_at
    from public.reports r
    left join public.barangays b on b.id = r.barangay_id
    where r.is_critical
      and public.is_active_report_status(r.status)
      and not exists (select 1 from public.critical_report_acks a
                      where a.report_id = r.id and a.admin_id = auth.uid())
    order by r.created_at desc, r.id;
end;
$$;

create function public.acknowledge_critical_report(p_report_id uuid)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_inserted integer;
begin
  if not public.is_admin() then
    raise exception 'Only admins can acknowledge critical reports' using errcode = 'insufficient_privilege';
  end if;
  if not exists (select 1 from public.reports r where r.id = p_report_id and r.is_critical) then
    raise exception 'Critical report not found' using errcode = 'no_data_found';
  end if;

  insert into public.critical_report_acks (report_id, admin_id)
  values (p_report_id, auth.uid())
  on conflict (report_id, admin_id) do nothing;
  get diagnostics v_inserted = row_count;

  if v_inserted > 0 then
    perform public.write_audit(
      'report.critical_acknowledged', 'critical_report_acks', p_report_id::text, null,
      jsonb_build_object('admin_id', auth.uid())
    );
  end if;
  return v_inserted > 0;
end;
$$;

revoke execute on function public.unseen_critical_reports() from public, anon;
revoke execute on function public.acknowledge_critical_report(uuid) from public, anon;
grant execute on function public.unseen_critical_reports() to authenticated;
grant execute on function public.acknowledge_critical_report(uuid) to authenticated;

-------------------------------------------------------------------------------
-- Push recipients and delivery log (service role only)
-------------------------------------------------------------------------------
create function public.critical_push_recipients(p_report_id uuid)
returns table (
  subscription_id bigint,
  endpoint text,
  p256dh text,
  auth_key text,
  language text,
  report_id uuid,
  main_category public.report_category,
  barangay_name text
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.endpoint, s.p256dh, s.auth_key,
         case when p.language = 'fil' then 'fil' else 'en' end,
         r.id, r.categories[1], b.name
  from public.reports r
  left join public.barangays b on b.id = r.barangay_id
  join public.profiles p on p.role = 'admin'
  join auth.users u on u.id = p.id
  join public.push_subscriptions s on s.user_id = p.id
  where r.id = p_report_id
    and r.is_critical
    and u.deleted_at is null
    and (u.banned_until is null or u.banned_until <= now())
  order by s.id
$$;

revoke execute on function public.critical_push_recipients(uuid) from public, anon, authenticated;
grant execute on function public.critical_push_recipients(uuid) to service_role;

create table public.critical_push_deliveries (
  id bigint generated always as identity primary key,
  report_id uuid not null references public.reports (id) on delete cascade,
  -- Kept as a number: the subscription may be deleted (gone) afterwards.
  subscription_id bigint not null,
  status text not null check (status in ('sent', 'gone', 'failed')),
  http_status integer,
  created_at timestamptz not null default now()
);

create index critical_push_deliveries_report_idx on public.critical_push_deliveries (report_id);

revoke all on public.critical_push_deliveries from anon, authenticated;
alter table public.critical_push_deliveries enable row level security;
-- Explicitly closed to every signed-in user (service role only).
create policy critical_push_deliveries_no_access on public.critical_push_deliveries
  for all to authenticated using (false) with check (false);

create function public.record_critical_push_delivery(
  p_report_id uuid,
  p_subscription_id bigint,
  p_status text,
  p_http_status integer default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.critical_push_deliveries (report_id, subscription_id, status, http_status)
  values (p_report_id, p_subscription_id, p_status, p_http_status);
  perform public.apply_push_delivery_result(p_subscription_id, p_status);
end;
$$;

revoke execute on function public.record_critical_push_delivery(uuid, bigint, text, integer) from public, anon, authenticated;
grant execute on function public.record_critical_push_delivery(uuid, bigint, text, integer) to service_role;

-------------------------------------------------------------------------------
-- Critical report -> Edge Function (pg_net), configured through Vault
-------------------------------------------------------------------------------
create function public.notify_critical_report_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  select c.url, c.secret into v_url, v_secret from public.push_function_config('report_push_function_url') c;
  if v_url is null or v_secret is null then
    raise notice 'Web Push is not configured (Vault secrets report_push_function_url and alert_push_secret); critical report % was not pushed to admins', new.id;
    return null;
  end if;
  -- pg_net sends after commit; the Edge Function then reads the final
  -- categories and barangay through critical_push_recipients.
  perform public.alert_push_post(
    v_url,
    jsonb_build_object('kind', 'critical_report', 'report_id', new.id),
    jsonb_build_object('Content-Type', 'application/json', 'x-alert-push-secret', v_secret)
  );
  return null;
end;
$$;

revoke execute on function public.notify_critical_report_push() from public, anon, authenticated;

-- Two triggers, because a re-triage turns is_critical on through a BEFORE
-- trigger without naming it in the UPDATE (UPDATE OF would not fire).
create trigger reports_critical_push_insert
  after insert on public.reports
  for each row when (new.is_critical)
  execute function public.notify_critical_report_push();

create trigger reports_critical_push_update
  after update on public.reports
  for each row when (new.is_critical and not old.is_critical)
  execute function public.notify_critical_report_push();
