-- Batch 6 (fix): the alert push trigger reads its configuration and sends
-- its request through two small functions, so the trigger's rules can be
-- tested the same way on a local Supabase stack (real pg_net and Vault,
-- where vault.decrypted_secrets is a read-only view) and without them.
-- Behavior is unchanged:
--   * alert_push_config() returns the Edge Function URL and shared secret
--     from Vault (nulls when Vault or the secrets are missing);
--   * alert_push_post() sends the request with pg_net (a notice when
--     pg_net is missing);
--   * notify_alert_push() pushes active alerts that start now, and only
--     when both values are configured.

create function public.alert_push_config()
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
    using 'alert_push_function_url', 'alert_push_secret';
end;
$$;

create function public.alert_push_post(p_url text, p_body jsonb, p_headers jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'net' and p.proname = 'http_post') then
    raise notice 'pg_net is not available; the alert push request was not sent';
    return;
  end if;
  execute 'select net.http_post(url := $1, body := $2, headers := $3)' using p_url, p_body, p_headers;
end;
$$;

revoke execute on function public.alert_push_config() from public, anon, authenticated;
revoke execute on function public.alert_push_post(text, jsonb, jsonb) from public, anon, authenticated;

create or replace function public.notify_alert_push()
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
  select c.url, c.secret into v_url, v_secret from public.alert_push_config() c;
  if v_url is null or v_secret is null then
    raise notice 'Web Push is not configured (Vault secrets alert_push_function_url and alert_push_secret); alert % was not pushed', new.id;
    return null;
  end if;
  perform public.alert_push_post(
    v_url,
    jsonb_build_object('alert_id', new.id),
    jsonb_build_object('Content-Type', 'application/json', 'x-alert-push-secret', v_secret)
  );
  return null;
end;
$$;
