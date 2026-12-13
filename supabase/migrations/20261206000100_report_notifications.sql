-- Report status notifications: tell residents when their report changes.
--
-- Rules enforced here (see CLAUDE.md, "Report status notifications"):
--   * report_notifications holds one row per real change of a report's
--     overall status (reports.status, derived by trigger) or review
--     outcome, for the reporter only. Events: accepted, routed,
--     acknowledged, in_progress, resolved, rejected, duplicate, reopened.
--     "routed" lists the offices working on it (not returned or removed); "acknowledged" is an in_progress
--     report whose offices have only acknowledged it so far.
--   * Only the trigger inserts. The change is detected at commit (a
--     deferred constraint trigger), so a report routed to several offices
--     gives one row listing all of them, and nothing is recorded when the
--     overall status and review end up unchanged. Route-only changes that
--     keep the overall status (a second office, an office moving from
--     acknowledged to in progress, a remark) are not notified.
--   * Residents read their own rows and may only mark them as read
--     (read_at can be set, never cleared). Nobody else reads them, not even
--     admins. The table is in supabase_realtime so the app updates live.
--   * profiles.notify_report_updates (default true): the user's choice to
--     receive report updates as Web Push. In-app updates always appear.
--   * report_push_recipients(notification) gives the reporter's push
--     subscriptions and language, only when notify_report_updates is true.
--     It never returns the description, remarks, reasons, or any name
--     except office names. Service role only.
--   * report_push_deliveries logs each push attempt (service role only);
--     record_report_push_delivery() removes subscriptions the push service
--     reports as gone, through the same helper as alert deliveries.
--   * A new notification calls the send-report-push Edge Function through
--     pg_net, with the URL (Vault secret report_push_function_url) and the
--     shared secret alert_push_secret. Without them, a notice is raised and
--     the in-app update still appears.

-------------------------------------------------------------------------------
-- Notifications
-------------------------------------------------------------------------------
create table public.report_notifications (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.reports (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  event text not null check (event in
    ('accepted', 'routed', 'acknowledged', 'in_progress', 'resolved', 'rejected', 'duplicate', 'reopened')),
  office_ids smallint[] not null default '{}',
  -- clock_timestamp(): several changes in one session keep their order.
  created_at timestamptz not null default clock_timestamp(),
  read_at timestamptz
);

comment on table public.report_notifications is
  'One row per change of a report''s overall status, for the reporter. Inserted only by trigger.';

create index report_notifications_user_idx on public.report_notifications (user_id, read_at);
create index report_notifications_report_idx on public.report_notifications (report_id);

revoke all on public.report_notifications from anon, authenticated;
grant select on public.report_notifications to authenticated;
grant update (read_at) on public.report_notifications to authenticated;
alter table public.report_notifications enable row level security;
create policy report_notifications_select_own on public.report_notifications
  for select to authenticated
  using (user_id = (select auth.uid()));
create policy report_notifications_update_own on public.report_notifications
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));
-- No INSERT or DELETE policies: rows come only from the trigger below.

-- read_at can be set (stamped with the current time) but never cleared;
-- nothing else changes.
create function public.guard_report_notification_update()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.id := old.id;
  new.report_id := old.report_id;
  new.user_id := old.user_id;
  new.event := old.event;
  new.office_ids := old.office_ids;
  new.created_at := old.created_at;
  new.read_at := case
    when old.read_at is not null then old.read_at
    when new.read_at is not null then now()
  end;
  return new;
end;
$$;

create trigger report_notifications_guard_update
  before update on public.report_notifications
  for each row execute function public.guard_report_notification_update();

-- Marks the caller's unread notifications for one report as read
-- (SECURITY INVOKER: RLS limits it to the caller's own rows).
create function public.mark_report_notifications_read(p_report_id uuid)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_count integer;
begin
  update public.report_notifications
    set read_at = now()
    where report_id = p_report_id and user_id = auth.uid() and read_at is null;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

revoke execute on function public.mark_report_notifications_read(uuid) from public, anon;
grant execute on function public.mark_report_notifications_read(uuid) to authenticated;

alter publication supabase_realtime add table public.report_notifications;

-------------------------------------------------------------------------------
-- Detecting a real change (at commit)
-------------------------------------------------------------------------------
-- The last state the reporter was told about. Internal: no grants, no policies.
create table public.report_notify_state (
  report_id uuid primary key references public.reports (id) on delete cascade,
  status public.report_status not null,
  review_status public.review_status not null
);

revoke all on public.report_notify_state from anon, authenticated;
alter table public.report_notify_state enable row level security;
-- Explicitly closed to every signed-in user (service role and triggers only).
create policy report_notify_state_no_access on public.report_notify_state
  for all to authenticated using (false) with check (false);

-- Existing reports start from their current state (no notifications for
-- changes made before this migration).
insert into public.report_notify_state (report_id, status, review_status)
select r.id, r.status, r.review_status from public.reports r;

create function public.notify_report_status()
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
    insert into public.report_notify_state (report_id, status, review_status)
    values (v_report.id, v_report.status, v_report.review_status)
    on conflict (report_id) do nothing;
    return null;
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

revoke execute on function public.notify_report_status() from public, anon, authenticated;

create constraint trigger reports_notify_status
  after insert or update of status, review_status on public.reports
  deferrable initially deferred
  for each row execute function public.notify_report_status();

-------------------------------------------------------------------------------
-- The resident's choice
-------------------------------------------------------------------------------
alter table public.profiles
  add column notify_report_updates boolean not null default true;

comment on column public.profiles.notify_report_updates is
  'Send report status updates as Web Push (in-app updates always appear).';

grant update (notify_report_updates) on public.profiles to authenticated;

-------------------------------------------------------------------------------
-- Recipients (service role only)
-------------------------------------------------------------------------------
create function public.report_push_recipients(p_notification_id uuid)
returns table (
  subscription_id bigint,
  endpoint text,
  p256dh text,
  auth_key text,
  language text,
  event text,
  report_id uuid,
  office_names text[]
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.endpoint, s.p256dh, s.auth_key,
         case when p.language = 'fil' then 'fil' else 'en' end,
         n.event,
         n.report_id,
         coalesce(array(
           select o.name from unnest(n.office_ids) with ordinality u (office_id, ord)
           join public.offices o on o.id = u.office_id
           order by u.ord), '{}')
  from public.report_notifications n
  join public.profiles p on p.id = n.user_id
  join public.push_subscriptions s on s.user_id = n.user_id
  where n.id = p_notification_id
    and p.notify_report_updates
  order by s.id
$$;

revoke execute on function public.report_push_recipients(uuid) from public, anon, authenticated;
grant execute on function public.report_push_recipients(uuid) to service_role;

-------------------------------------------------------------------------------
-- Delivery log (service role only)
-------------------------------------------------------------------------------
create table public.report_push_deliveries (
  id bigint generated always as identity primary key,
  notification_id uuid not null references public.report_notifications (id) on delete cascade,
  -- Kept as a number: the subscription may be deleted (gone) afterwards.
  subscription_id bigint not null,
  status text not null check (status in ('sent', 'gone', 'failed')),
  http_status integer,
  created_at timestamptz not null default now()
);

create index report_push_deliveries_notification_idx on public.report_push_deliveries (notification_id);

revoke all on public.report_push_deliveries from anon, authenticated;
alter table public.report_push_deliveries enable row level security;
create policy report_push_deliveries_no_access on public.report_push_deliveries
  for all to authenticated using (false) with check (false);

-- Shared by alert and report deliveries: keep the subscription healthy.
create function public.apply_push_delivery_result(p_subscription_id bigint, p_status text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_status = 'sent' then
    update public.push_subscriptions set last_success_at = now(), failure_count = 0 where id = p_subscription_id;
  elsif p_status = 'gone' then
    -- The browser unsubscribed or the endpoint expired: stop sending to it.
    delete from public.push_subscriptions where id = p_subscription_id;
  else
    update public.push_subscriptions set failure_count = failure_count + 1 where id = p_subscription_id;
  end if;
end;
$$;

revoke execute on function public.apply_push_delivery_result(bigint, text) from public, anon, authenticated;

-- Same behaviour as before, now through the shared helper.
create or replace function public.record_push_delivery(
  p_alert_id uuid,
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
  insert into public.alert_push_deliveries (alert_id, subscription_id, status, http_status)
  values (p_alert_id, p_subscription_id, p_status, p_http_status);
  perform public.apply_push_delivery_result(p_subscription_id, p_status);
end;
$$;

create function public.record_report_push_delivery(
  p_notification_id uuid,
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
  insert into public.report_push_deliveries (notification_id, subscription_id, status, http_status)
  values (p_notification_id, p_subscription_id, p_status, p_http_status);
  perform public.apply_push_delivery_result(p_subscription_id, p_status);
end;
$$;

revoke execute on function public.record_report_push_delivery(uuid, bigint, text, integer) from public, anon, authenticated;
grant execute on function public.record_report_push_delivery(uuid, bigint, text, integer) to service_role;

-------------------------------------------------------------------------------
-- New notification -> Edge Function (pg_net), configured through Vault
-------------------------------------------------------------------------------
-- The Edge Function URL stored under p_url_name and the shared secret
-- alert_push_secret (nulls when Vault or the secrets are missing).
create function public.push_function_config(p_url_name text)
returns table (url text, secret text)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if to_regclass('vault.decrypted_secrets') is null then
    return query select null::text, null::text;
    return;
  end if;
  return query execute
    'select (select decrypted_secret from vault.decrypted_secrets where name = $1),
            (select decrypted_secret from vault.decrypted_secrets where name = $2)'
    using p_url_name, 'alert_push_secret';
end;
$$;

revoke execute on function public.push_function_config(text) from public, anon, authenticated;

create function public.notify_report_push()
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
    raise notice 'Web Push is not configured (Vault secrets report_push_function_url and alert_push_secret); report update % was not pushed', new.id;
    return null;
  end if;
  perform public.alert_push_post(
    v_url,
    jsonb_build_object('kind', 'status_update', 'notification_id', new.id),
    jsonb_build_object('Content-Type', 'application/json', 'x-alert-push-secret', v_secret)
  );
  return null;
end;
$$;

revoke execute on function public.notify_report_push() from public, anon, authenticated;

create trigger report_notifications_push
  after insert on public.report_notifications
  for each row execute function public.notify_report_push();
