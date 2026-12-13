-- Two report types (Emergency Report and Community Issue Report), part 2:
-- categories, offices, the migration of existing reports, submit_report,
-- and triage.
--
-- Rules enforced here (see CLAUDE.md, "Report types"):
--   * Every category belongs to exactly one report type
--     (categories.report_type):
--       emergency:       fire, flood, medical, accident, crime, other_emergency
--       community_issue: road, utilities, waste, health_sanitation, other_issue
--     Medical and crime stay sensitive. health_sanitation is not sensitive:
--     it describes public places (canals, stagnant water, food stalls), not a
--     person's health; a person's health belongs under Medical Emergency.
--   * Every office handles one report type (offices.handles_type), and its
--     handles_categories are all of that type (trigger).
--   * reports.report_type is not null and every category of a report is of
--     that type (trigger on report_categories). When a report receives its
--     first category, the type follows it (direct inserts by seeds and
--     tests); submit_report checks the type before inserting anything.
--   * The type never changes by a direct update: only reclassify_report
--     (20261210000300) may change it.
--   * submit_report takes p_report_type; every category must be of that type.
--   * Triage suggests every active office of the report's type whose
--     handles_categories contain the category (Road Accident: MDRRMO and
--     PNP). Other Emergency and Other Community Issue use the strongest
--     keyword's category when it is of the same type; otherwise Other
--     Emergency suggests MDRRMO and Other Community Issue suggests nobody
--     (the admin decides). Severity and critical flags are unchanged and
--     apply to both types, so a community issue can be critical.
--   * Existing reports: the type is Emergency when any category is fire,
--     flood, medical, or crime, or when the report is critical and has
--     "other"; otherwise Community Issue ("Emergency wins"). "other" becomes
--     other_emergency or other_issue, categories of the other type are
--     removed, and each changed report gets an audit_log row
--     (report.type_migrated) with its old categories. Routes and their
--     history are never changed.

-------------------------------------------------------------------------------
-- Categories belong to one report type
-------------------------------------------------------------------------------
alter table public.categories add column report_type public.report_type;

update public.categories
  set report_type = case when code in ('fire', 'flood', 'medical', 'crime') then 'emergency'::public.report_type
                         else 'community_issue'::public.report_type end,
      sort_order = sort_order + 100;

insert into public.categories (code, is_sensitive, base_severity, sort_order, report_type) values
  ('accident',          false, 'high',   201, 'emergency'),
  ('other_emergency',   false, 'medium', 202, 'emergency'),
  ('health_sanitation', false, 'low',    203, 'community_issue'),
  ('other_issue',       false, 'low',    204, 'community_issue');

update public.categories c set sort_order = s.sort_order
from (values ('fire', 1), ('flood', 2), ('medical', 3), ('accident', 4), ('crime', 5), ('other_emergency', 6),
             ('road', 7), ('utilities', 8), ('waste', 9), ('health_sanitation', 10), ('other_issue', 11),
             ('other', 99)) as s (code, sort_order)
where c.code = s.code::public.report_category;

alter table public.categories alter column report_type set not null;

comment on column public.categories.report_type is
  'Each category belongs to exactly one report type: Emergency Report or Community Issue Report.';
comment on column public.categories.is_sensitive is
  'Sensitive categories (medical, crime) get extra privacy on the map and in similar reports. '
  'health_sanitation is not sensitive: it describes public places, not a person''s health.';

-------------------------------------------------------------------------------
-- Offices handle one report type
-------------------------------------------------------------------------------
alter table public.offices add column handles_type public.report_type;

update public.offices o set handles_type = case
  when o.code in ('MDRRMO', 'BFP', 'PNP') then 'emergency'::public.report_type
  when o.code in ('MHO', 'MEO', 'MENRO') then 'community_issue'::public.report_type
  when o.handles_categories && array['fire', 'flood', 'medical', 'crime']::public.report_category[]
    then 'emergency'::public.report_type
  else 'community_issue'::public.report_type
end;

update public.offices o set handles_categories = s.cats::public.report_category[]
from (values ('MDRRMO', '{flood,medical,accident,other_emergency}'),
             ('BFP',    '{fire}'),
             ('PNP',    '{crime,accident}'),
             ('MHO',    '{health_sanitation}'),
             ('MEO',    '{road,utilities}'),
             ('MENRO',  '{waste}')) as s (code, cats)
where o.code = s.code;

-- Any other office keeps only the categories of its own type.
update public.offices o set handles_categories = array(
  select c from unnest(o.handles_categories) with ordinality as u (c, pos)
  join public.categories k on k.code = u.c
  where k.report_type = o.handles_type and u.c <> 'other'
  order by u.pos)
where o.code not in ('MDRRMO', 'BFP', 'PNP', 'MHO', 'MEO', 'MENRO');

alter table public.offices alter column handles_type set not null;

comment on column public.offices.handles_type is
  'The report type this office handles. route_report sends an office only reports of this type.';

create function public.check_office_categories()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from unnest(new.handles_categories) c
             where not exists (select 1 from public.categories k
                               where k.code = c and k.report_type = new.handles_type)) then
    raise exception 'An office can handle only categories of its report type' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

revoke execute on function public.check_office_categories() from public, anon, authenticated;

create trigger offices_check_categories
  before insert or update of handles_type, handles_categories on public.offices
  for each row execute function public.check_office_categories();

-------------------------------------------------------------------------------
-- Triage: suggestions follow the report type
-------------------------------------------------------------------------------
create or replace function public.triage_text(p_text text, p_categories public.report_category[])
returns table (
  severity public.report_severity,
  is_critical boolean,
  matched_keywords text[],
  suggested_office_ids smallint[]
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_text text := public.triage_normalize(p_text);
  v_max public.report_severity;
  v_base public.report_severity;
  v_terms text[];
  v_hint public.report_category;
begin
  select max(k.severity),
         coalesce(array_agg(k.term order by public.severity_rank(k.severity) desc, k.term), '{}'),
         (array_agg(k.category order by public.severity_rank(k.severity) desc) filter (where k.category is not null))[1]
    into v_max, v_terms, v_hint
  from public.keywords k
  where k.is_active
    and v_text ~ ('\m' || public.triage_normalize(k.term) || '\M');

  -- The most severe category sets the baseline (both report types).
  select max(c.base_severity) into v_base
  from public.categories c
  where c.code = any (coalesce(p_categories, '{}'));

  severity := greatest(v_base, v_max);
  is_critical := coalesce(severity = 'critical', false);
  matched_keywords := v_terms;

  -- Every active office of the category's type that handles the category,
  -- in the resident's order, without repeats. "Other" categories use the
  -- strongest keyword's category when it is of the same type.
  select coalesce(array_agg(s.office_id order by s.first_pos, s.office_id), '{}')
    into suggested_office_ids
  from (
    select f.id as office_id, min(u.pos) as first_pos
    from unnest(coalesce(p_categories, '{}')) with ordinality as u (category, pos)
    join public.categories k on k.code = u.category
    join public.offices f
      on f.is_active
     and f.handles_type = k.report_type
     and (case
            when u.category in ('other_emergency', 'other_issue') and v_hint is not null
                 and exists (select 1 from public.categories h
                             where h.code = v_hint and h.report_type = k.report_type)
              then v_hint
            else u.category
          end) = any (f.handles_categories)
    group by f.id
  ) s;
  return next;
end;
$$;

drop function public.preview_triage(text, public.report_category[]);

create function public.preview_triage(
  p_text text,
  p_categories public.report_category[] default array['other_emergency']::public.report_category[]
)
returns table (
  severity public.report_severity,
  is_critical boolean,
  matched_keywords text[],
  suggested_office_ids smallint[],
  suggested_office_names text[]
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can preview triage' using errcode = 'insufficient_privilege';
  end if;
  return query
    select t.severity, t.is_critical, t.matched_keywords, t.suggested_office_ids,
           coalesce((select array_agg(o.name order by u.pos)
                     from unnest(t.suggested_office_ids) with ordinality as u (id, pos)
                     join public.offices o on o.id = u.id), '{}')
    from public.triage_text(p_text, p_categories) t;
end;
$$;

revoke execute on function public.preview_triage(text, public.report_category[]) from public, anon;
grant execute on function public.preview_triage(text, public.report_category[]) to authenticated;

-------------------------------------------------------------------------------
-- Migration of existing reports ("Emergency wins")
-------------------------------------------------------------------------------
-- Internal helpers on text codes, so the old code "other" can be tested.
create function public.legacy_report_type(p_categories text[], p_is_critical boolean)
returns public.report_type
language sql
immutable
set search_path = ''
as $$
  select case
    when coalesce(p_categories, '{}') && array['fire', 'flood', 'medical', 'crime', 'accident', 'other_emergency']
         or ('other' = any (coalesce(p_categories, '{}')) and coalesce(p_is_critical, false))
      then 'emergency'::public.report_type
    else 'community_issue'::public.report_type
  end
$$;

create function public.legacy_category_code(p_code text, p_type public.report_type)
returns public.report_category
language sql
immutable
set search_path = ''
as $$
  select case
    when p_code = 'other' and p_type = 'emergency' then 'other_emergency'::public.report_category
    when p_code = 'other' then 'other_issue'::public.report_category
    else p_code::public.report_category
  end
$$;

-- The categories a legacy report keeps: mapped, of its type, in its order.
create function public.legacy_report_categories(p_categories text[], p_is_critical boolean)
returns public.report_category[]
language sql
stable
set search_path = ''
as $$
  with t as (select public.legacy_report_type(p_categories, p_is_critical) as report_type)
  select coalesce(array_agg(m.code order by m.pos), '{}')
  from (
    select distinct on (public.legacy_category_code(u.code, t.report_type))
           public.legacy_category_code(u.code, t.report_type) as code, u.pos
    from t, unnest(coalesce(p_categories, '{}')) with ordinality as u (code, pos)
    order by public.legacy_category_code(u.code, t.report_type), u.pos
  ) m
  join public.categories k on k.code = m.code
  where k.report_type = (select report_type from t)
$$;

revoke execute on function public.legacy_report_type(text[], boolean) from public, anon, authenticated;
revoke execute on function public.legacy_category_code(text, public.report_type) from public, anon, authenticated;
revoke execute on function public.legacy_report_categories(text[], boolean) from public, anon, authenticated;

alter table public.reports add column report_type public.report_type;

do $$
declare
  r record;
  v_type public.report_type;
  v_new public.report_category[];
begin
  for r in
    select x.id, x.is_critical,
           coalesce((select array_agg(c.category::text order by c.position)
                     from public.report_categories c where c.report_id = x.id), '{}') as cats
    from public.reports x
  loop
    v_type := public.legacy_report_type(r.cats, r.is_critical);
    v_new := public.legacy_report_categories(r.cats, r.is_critical);
    update public.reports set report_type = v_type where id = r.id;
    if v_new::text[] is distinct from r.cats and cardinality(v_new) > 0 then
      delete from public.report_categories where report_id = r.id;
      insert into public.report_categories (report_id, category, position)
      select r.id, u.category, u.pos from unnest(v_new) with ordinality as u (category, pos);
      perform public.write_audit(
        'report.type_migrated', 'reports', r.id::text,
        jsonb_build_object('categories', to_jsonb(r.cats)),
        jsonb_build_object('report_type', v_type, 'categories', to_jsonb(v_new)));
    end if;
  end loop;
end;
$$;

-- Direct inserts (seeds, tests) get a provisional type; the first category
-- sets the real one (trigger below). submit_report always passes the type.
alter table public.reports
  alter column report_type set default 'emergency',
  alter column report_type set not null;

comment on column public.reports.report_type is
  'Emergency Report or Community Issue Report. All categories are of this type. Changed only by reclassify_report.';

create index reports_type_status_idx on public.reports (report_type, status);

-- Suggestions of open reports follow the new offices (escalate-only triage).
update public.reports set categories = categories where public.is_active_report_status(status);

-------------------------------------------------------------------------------
-- Keywords: "other" hints move to concrete categories, then "other" goes
-------------------------------------------------------------------------------
update public.keywords set category = 'flood'
  where category = 'other' and term in ('landslide', 'mudslide', 'guho', 'pagguho ng lupa', 'pagguho');
update public.keywords set category = 'accident'
  where category = 'road' and term in ('accident', 'collision', 'aksidente', 'naaksidente', 'banggaan', 'nabangga', 'bumangga');
update public.keywords set category = 'other_emergency' where category = 'other';

delete from public.categories where code = 'other';

alter table public.keywords
  add constraint keywords_category_fkey foreign key (category) references public.categories (code);

-------------------------------------------------------------------------------
-- Invariants: one type per report
-------------------------------------------------------------------------------
create function public.check_report_category_type()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_category_type public.report_type;
  v_report_type public.report_type;
  v_has_others boolean;
begin
  select k.report_type into v_category_type from public.categories k where k.code = new.category;
  if v_category_type is null then
    return new; -- the foreign key refuses unknown categories
  end if;
  select r.report_type into v_report_type from public.reports r where r.id = new.report_id;
  select exists (select 1 from public.report_categories c
                 where c.report_id = new.report_id
                   and (tg_op = 'INSERT' or c.category <> old.category))
    into v_has_others;

  if v_report_type is distinct from v_category_type then
    if v_has_others then
      raise exception 'Every category must match the report type' using errcode = 'check_violation';
    end if;
    -- The first category of a report sets its type.
    perform set_config('cc.report_type_change', 'on', true);
    update public.reports set report_type = v_category_type where id = new.report_id;
    perform set_config('cc.report_type_change', '', true);
  end if;
  return new;
end;
$$;

revoke execute on function public.check_report_category_type() from public, anon, authenticated;

-- Named to run after report_categories_limit (triggers fire in name order).
create trigger report_categories_match_type
  before insert or update of category, report_id on public.report_categories
  for each row execute function public.check_report_category_type();

create function public.guard_report_type()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.report_type is distinct from old.report_type
     and coalesce(current_setting('cc.report_type_change', true), '') <> 'on' then
    raise exception 'The report type can be changed only by reclassifying the report'
      using errcode = 'insufficient_privilege';
  end if;
  return new;
end;
$$;

revoke execute on function public.guard_report_type() from public, anon, authenticated;

create trigger reports_guard_type
  before update of report_type on public.reports
  for each row execute function public.guard_report_type();

-------------------------------------------------------------------------------
-- submit_report takes the report type
-------------------------------------------------------------------------------
drop function public.submit_report(uuid, public.report_category[], text, double precision, double precision, real, text, smallint, boolean);

create function public.submit_report(
  p_client_uuid uuid,
  p_report_type public.report_type,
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

  if p_report_type is null then
    raise exception 'Choose a report type' using errcode = 'check_violation';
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
  if exists (select 1 from unnest(p_categories) c
             where not exists (select 1 from public.categories k
                               where k.code = c and k.report_type = p_report_type)) then
    if p_report_type = 'emergency' then
      raise exception 'Choose only Emergency categories for an emergency report.' using errcode = 'check_violation';
    end if;
    raise exception 'Choose only Community Issue categories for a community issue report.' using errcode = 'check_violation';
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
    (client_uuid, reporter_id, report_type, description, lat, lng, gps_accuracy_m, location_source, barangay_id,
     similar_warning_shown)
  values
    (p_client_uuid, v_uid, p_report_type, btrim(p_description), p_lat, p_lng, p_accuracy_m, p_location_source,
     coalesce(p_barangay_id, public.my_barangay_id()), coalesce(p_similar_warning_shown, false))
  returning id into v_id;

  insert into public.report_categories (report_id, category, position)
  select v_id, u.category, u.pos
  from unnest(p_categories) with ordinality as u (category, pos);

  return v_id;
end;
$$;

revoke execute on function public.submit_report(uuid, public.report_type, public.report_category[], text, double precision, double precision, real, text, smallint, boolean) from public, anon;
grant execute on function public.submit_report(uuid, public.report_type, public.report_category[], text, double precision, double precision, real, text, smallint, boolean) to authenticated;

-------------------------------------------------------------------------------
-- Residents: the type of their own reports, and whether one is critical
-------------------------------------------------------------------------------
drop function public.my_reports();

create function public.my_reports()
returns table (
  id uuid,
  report_type public.report_type,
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
  select r.id, r.report_type, r.categories, r.description, r.status, r.created_at, r.updated_at,
         r.confirm_count, r.dispute_count
  from public.reports r
  where r.reporter_id = auth.uid()
  order by r.created_at desc
$$;

revoke execute on function public.my_reports() from public, anon;
grant execute on function public.my_reports() to authenticated;

create or replace function public.my_report_detail(p_report_id uuid)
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
    'report_type', r.report_type,
    -- The resident's own report: used to advise calling a hotline.
    'is_critical', r.is_critical,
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
