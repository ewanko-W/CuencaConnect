-- Batch 6 (part 2): Web Push for alerts.
--
-- Rules enforced here:
--   * push_subscriptions holds one row per browser push endpoint, owned by
--     the signed-in user who turned push on. Users see and remove only
--     their own; they add or take over an endpoint (a shared phone) only
--     through save_push_subscription(). Turning push off deletes the row.
--   * alert_push_recipients(alert) decides who receives an alert, and is
--     callable only by the service role (the Edge Function):
--       - municipality-wide alert: everyone with a subscription;
--       - barangay alert: VERIFIED users whose barangay is a target, and
--         anyone (verified or not) who follows a target barangay;
--       - each recipient gets the alert in their language, falling back
--         to English when the alert has no Filipino text;
--       - one row per endpoint (endpoints are unique).
--   * alert_push_deliveries logs each attempt; record_push_delivery()
--     deletes subscriptions the push service reports as gone (404/410).
--   * Inserting an active alert calls the send-alert-push Edge Function
--     through pg_net, with the function URL and a shared secret read from
--     Supabase Vault. When they are not configured (e.g., local
--     development without push), the alert is saved and a notice is
--     raised instead. Device location is never sent or stored.

do $$
begin
  create extension if not exists pg_net;
exception when others then
  raise notice 'pg_net is not available here (%); alerts will not trigger Web Push', sqlerrm;
end;
$$;

-------------------------------------------------------------------------------
-- Subscriptions
-------------------------------------------------------------------------------
create table public.push_subscriptions (
  id bigint generated always as identity primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  endpoint text not null unique check (endpoint ~ '^https://' and char_length(endpoint) <= 1000),
  p256dh text not null check (char_length(p256dh) between 20 and 200),
  auth_key text not null check (char_length(auth_key) between 10 and 100),
  created_at timestamptz not null default now(),
  last_success_at timestamptz,
  failure_count integer not null default 0 check (failure_count >= 0)
);

create index push_subscriptions_user_idx on public.push_subscriptions (user_id);

revoke all on public.push_subscriptions from anon, authenticated;
grant select, delete on public.push_subscriptions to authenticated;
alter table public.push_subscriptions enable row level security;
create policy push_subscriptions_select_own on public.push_subscriptions
  for select to authenticated
  using (user_id = (select auth.uid()));
create policy push_subscriptions_delete_own on public.push_subscriptions
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- Turning push on (or re-subscribing): the endpoint now belongs to the caller.
create function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Sign in to turn on notifications' using errcode = 'insufficient_privilege';
  end if;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth_key)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth)
  on conflict (endpoint) do update
    set user_id = excluded.user_id, p256dh = excluded.p256dh, auth_key = excluded.auth_key,
        created_at = now(), failure_count = 0;
end;
$$;

create function public.delete_push_subscription(p_endpoint text)
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.push_subscriptions where endpoint = p_endpoint and user_id = auth.uid()
$$;

revoke execute on function public.save_push_subscription(text, text, text) from public, anon;
revoke execute on function public.delete_push_subscription(text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text) to authenticated;
grant execute on function public.delete_push_subscription(text) to authenticated;

-------------------------------------------------------------------------------
-- Recipients (service role only)
-------------------------------------------------------------------------------
create function public.alert_push_recipients(p_alert_id uuid)
returns table (
  subscription_id bigint,
  endpoint text,
  p256dh text,
  auth_key text,
  language text,
  title text,
  body text,
  level public.alert_level
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.endpoint, s.p256dh, s.auth_key,
         case when p.language = 'fil' and a.title_fil is not null then 'fil' else 'en' end,
         case when p.language = 'fil' and a.title_fil is not null then a.title_fil else a.title_en end,
         case when p.language = 'fil' and a.body_fil is not null then a.body_fil else a.body_en end,
         a.level
  from public.alerts a
  join public.push_subscriptions s on true
  join public.profiles p on p.id = s.user_id
  where a.id = p_alert_id
    and a.is_active
    and (a.expires_at is null or a.expires_at > now())
    and (
      a.scope = 'municipality'
      or (p.verification_status = 'approved' and p.barangay_id = any (a.target_barangay_ids))
      or exists (select 1 from public.followed_barangays f
                 where f.user_id = s.user_id and f.barangay_id = any (a.target_barangay_ids))
    )
  order by s.id
$$;

revoke execute on function public.alert_push_recipients(uuid) from public, anon, authenticated;
grant execute on function public.alert_push_recipients(uuid) to service_role;

-------------------------------------------------------------------------------
-- Delivery log (service role writes; admins read)
-------------------------------------------------------------------------------
create table public.alert_push_deliveries (
  id bigint generated always as identity primary key,
  alert_id uuid not null references public.alerts (id) on delete cascade,
  -- Kept as a number: the subscription may be deleted (gone) afterwards.
  subscription_id bigint not null,
  status text not null check (status in ('sent', 'gone', 'failed')),
  http_status integer,
  created_at timestamptz not null default now()
);

create index alert_push_deliveries_alert_idx on public.alert_push_deliveries (alert_id);

revoke all on public.alert_push_deliveries from anon, authenticated;
grant select on public.alert_push_deliveries to authenticated;
alter table public.alert_push_deliveries enable row level security;
create policy alert_push_deliveries_select_admin on public.alert_push_deliveries
  for select to authenticated
  using ((select public.is_admin()));

create function public.record_push_delivery(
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

revoke execute on function public.record_push_delivery(uuid, bigint, text, integer) from public, anon, authenticated;
grant execute on function public.record_push_delivery(uuid, bigint, text, integer) to service_role;

-------------------------------------------------------------------------------
-- New alert -> Edge Function (pg_net), configured through Vault
-------------------------------------------------------------------------------
create function public.notify_alert_push()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_url text;
  v_secret text;
begin
  if not new.is_active or new.starts_at > now() + interval '1 minute' then
    return null;
  end if;
  if to_regclass('vault.decrypted_secrets') is null
     or not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'net' and p.proname = 'http_post') then
    raise notice 'Web Push is not available (pg_net or Vault missing); alert % was not pushed', new.id;
    return null;
  end if;

  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1'
    into v_url using 'alert_push_function_url';
  execute 'select decrypted_secret from vault.decrypted_secrets where name = $1'
    into v_secret using 'alert_push_secret';
  if v_url is null or v_secret is null then
    raise notice 'Web Push is not configured (Vault secrets alert_push_function_url and alert_push_secret); alert % was not pushed', new.id;
    return null;
  end if;

  execute 'select net.http_post(url := $1, body := $2, headers := $3)'
    using v_url,
          jsonb_build_object('alert_id', new.id),
          jsonb_build_object('Content-Type', 'application/json', 'x-alert-push-secret', v_secret);
  return null;
end;
$$;

revoke execute on function public.notify_alert_push() from public, anon, authenticated;

create trigger alerts_notify_push
  after insert on public.alerts
  for each row execute function public.notify_alert_push();
