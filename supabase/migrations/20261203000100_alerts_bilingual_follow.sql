-- Batch 6 (part 1): alerts in English and Filipino, a personal-data warning
-- for alert text, and followed barangays.
--
-- Rules enforced here:
--   * Alert text: English title and message are required; the Filipino
--     title and message are optional, but both or neither, with the same
--     length and character rules. ended_at records when an alert was ended
--     (deactivated); it is set by trigger.
--   * Every signed-in user, verified or not, can read every active alert
--     (the app shows the user's own and followed barangays first). Only
--     admins write alerts.
--   * detect_personal_data(text) lists the kinds of personal data it finds
--     (phone, email, address, name). alert_text_warnings() runs it on an
--     alert's text for the admin form: it WARNS, it does not block.
--   * followed_barangays: any signed-in user may follow up to 5 barangays
--     besides their own, and manages only their own rows.

-------------------------------------------------------------------------------
-- Bilingual alert text
-------------------------------------------------------------------------------
alter table public.alerts rename column title to title_en;
alter table public.alerts rename column body to body_en;

alter table public.alerts
  add column title_fil text check (title_fil is null or char_length(btrim(title_fil)) between 3 and 120),
  add column body_fil text check (body_fil is null or char_length(btrim(body_fil)) between 3 and 2000),
  add column ended_at timestamptz,
  add constraint alerts_fil_both_or_neither check ((title_fil is null) = (body_fil is null)),
  add constraint alerts_title_fil_printable check (title_fil is null or title_fil !~ '[[:cntrl:]]');

comment on column public.alerts.title_fil is 'Optional Filipino title; residents without it see the English text.';
comment on column public.alerts.ended_at is 'When the alert was ended (deactivated); set by trigger.';

create function public.record_alert_end()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.is_active then
    new.ended_at := null;
  elsif tg_op = 'INSERT' or old.is_active then
    new.ended_at := now();
  else
    new.ended_at := old.ended_at;
  end if;
  return new;
end;
$$;

create trigger alerts_record_end
  before insert or update on public.alerts
  for each row execute function public.record_alert_end();

-- Every signed-in user reads every active alert.
drop policy alerts_select_targeted on public.alerts;
create policy alerts_select_active on public.alerts
  for select to authenticated
  using (is_active and starts_at <= now() and (expires_at is null or expires_at > now()));

-------------------------------------------------------------------------------
-- Personal-data warning
-------------------------------------------------------------------------------
-- Words that often start capitalized in alert titles and are not names.
create function public.personal_data_stopwords()
returns text[]
language sql
immutable
set search_path = ''
as $$
  select array[
    'advisory', 'alert', 'warning', 'emergency', 'flood', 'fire', 'road', 'closure', 'closed', 'water',
    'power', 'interruption', 'typhoon', 'storm', 'signal', 'heavy', 'rain', 'rainfall', 'evacuation',
    'barangay', 'barangays', 'municipal', 'municipality', 'cuenca', 'batangas', 'office', 'hall', 'church',
    'market', 'bridge', 'school', 'plaza', 'health', 'center', 'national', 'highway', 'provincial',
    'all', 'residents', 'please', 'the', 'for', 'and', 'of', 'in', 'on', 'at', 'to', 'from', 'with',
    'sunog', 'baha', 'babala', 'paalala', 'brownout', 'walang', 'tubig', 'kuryente', 'daan', 'sarado',
    'mga', 'sa', 'ng', 'ang', 'lahat', 'paglikas', 'bagyo', 'lindol', 'earthquake', 'poblacion',
    'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday',
    'lunes', 'martes', 'miyerkules', 'huwebes', 'biyernes', 'sabado', 'linggo',
    'january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september',
    'october', 'november', 'december', 'enero', 'pebrero', 'marso', 'abril', 'mayo', 'hunyo', 'hulyo',
    'agosto', 'setyembre', 'oktubre', 'nobyembre', 'disyembre'
  ]::text[]
$$;

create function public.detect_personal_data(p_text text)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_text text := coalesce(p_text, '');
  v_kinds text[] := '{}';
  v_match text;
  v_words text[];
begin
  -- Philippine mobile (09xx / +639xx) and landline numbers.
  if v_text ~ '(\+?63|\m0)9\d{2}[ .-]?\d{3}[ .-]?\d{4}'
     or v_text ~ '\(0\d{1,3}\)\s?\d{3}[ .-]?\d{4}'
     or v_text ~ '\m0\d{1,3}[ .-]\d{3}[ .-]?\d{4}' then
    v_kinds := array_append(v_kinds, 'phone');
  end if;

  if v_text ~ '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}' then
    v_kinds := array_append(v_kinds, 'email');
  end if;

  -- Address markers: Blk/Block/Lot/Purok/Sitio/Phase/Unit + number, "#12", "12 Rizal St."
  if v_text ~* '\m(blk|block|lot|purok|sitio|phase|unit)\.?\s*\d+'
     or v_text ~ '#\s?\d+'
     or v_text ~* '\m\d+\s+[a-z]+\s+(st|street|kalye|ave|avenue|road|rd)\M' then
    v_kinds := array_append(v_kinds, 'address');
  end if;

  -- Names: an honorific followed by a capitalized word ...
  if v_text ~ '\m(Mr|Mrs|Ms|Dr|Engr|Atty|Hon|Kap|Kapitan|Kagawad|Gng|Bb|Aling|Mang|Lola|Lolo|Tita|Tito|Ate|Kuya)\.?\s+[A-Z][a-z]+' then
    v_kinds := array_append(v_kinds, 'name');
  else
    -- ... or 2 to 3 capitalized words that are not a barangay, an office, or
    -- common alert words.
    for v_match in
      select m[1] from regexp_matches(v_text, '([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2})', 'g') as m
    loop
      v_words := regexp_split_to_array(lower(v_match), '\s+');
      continue when v_words <@ public.personal_data_stopwords();
      continue when exists (select 1 from public.barangays b where b.name ilike '%' || v_match || '%');
      continue when exists (select 1 from public.offices o where o.name ilike '%' || v_match || '%');
      v_kinds := array_append(v_kinds, 'name');
      exit;
    end loop;
  end if;
  return v_kinds;
end;
$$;

revoke execute on function public.detect_personal_data(text) from public, anon, authenticated;

create function public.alert_text_warnings(
  p_title_en text,
  p_body_en text,
  p_title_fil text default null,
  p_body_fil text default null
)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can check alert text' using errcode = 'insufficient_privilege';
  end if;
  return array(
    select distinct k
    from unnest(
      public.detect_personal_data(p_title_en) || public.detect_personal_data(p_body_en)
      || public.detect_personal_data(p_title_fil) || public.detect_personal_data(p_body_fil)
    ) as k
    order by k
  );
end;
$$;

revoke execute on function public.alert_text_warnings(text, text, text, text) from public, anon;
grant execute on function public.alert_text_warnings(text, text, text, text) to authenticated;

-------------------------------------------------------------------------------
-- Followed barangays
-------------------------------------------------------------------------------
create table public.followed_barangays (
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  barangay_id smallint not null references public.barangays (id),
  created_at timestamptz not null default now(),
  primary key (user_id, barangay_id)
);

create function public.check_followed_barangay()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.barangay_id = (select p.barangay_id from public.profiles p where p.id = new.user_id) then
    raise exception 'You already receive alerts for your own barangay' using errcode = 'check_violation';
  end if;
  if (select count(*) from public.followed_barangays f where f.user_id = new.user_id) >= 5 then
    raise exception 'You can follow at most 5 barangays' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger followed_barangays_check
  before insert on public.followed_barangays
  for each row execute function public.check_followed_barangay();

revoke all on public.followed_barangays from anon, authenticated;
grant select, insert, delete on public.followed_barangays to authenticated;
alter table public.followed_barangays enable row level security;

create policy followed_barangays_select_own on public.followed_barangays
  for select to authenticated
  using (user_id = (select auth.uid()));
create policy followed_barangays_insert_own on public.followed_barangays
  for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy followed_barangays_delete_own on public.followed_barangays
  for delete to authenticated
  using (user_id = (select auth.uid()));

-- The user's own barangay followed by the barangays they follow.
create function public.my_alert_barangay_ids()
returns smallint[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_remove(array[public.my_barangay_id()], null), '{}')
      || coalesce((select array_agg(f.barangay_id order by f.created_at)
                   from public.followed_barangays f where f.user_id = auth.uid()), '{}')
$$;

revoke execute on function public.my_alert_barangay_ids() from public, anon;
grant execute on function public.my_alert_barangay_ids() to authenticated;
