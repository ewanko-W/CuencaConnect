-- Batch 3: a report can have one to three categories.
--
-- Rules enforced here (see CLAUDE.md and docs/batch-plan.md):
--   * categories is the reference table of the 8 categories, with the
--     sensitivity flag (medical and crime) and the baseline severity used
--     by triage. Labels live in the translation files, not here.
--   * report_categories (report_id, category) is the source of truth. Every
--     report has at least one category (deferred constraint trigger, checked
--     at commit) and at most three (trigger), with no duplicates (primary key).
--   * reports.categories is a read-only copy kept in category order by
--     trigger, for filtering and the map. Nobody can write it directly.
--   * Triage: the baseline is the most severe category; keywords can raise
--     it; it stays escalate-only. Triage suggests one office per category
--     (reports.suggested_office_ids) and never routes.
--   * submit_report takes p_categories (1 to 3 distinct categories).

-------------------------------------------------------------------------------
-- Reference table
-------------------------------------------------------------------------------
create table public.categories (
  code public.report_category primary key,
  is_sensitive boolean not null default false,
  base_severity public.report_severity not null,
  sort_order smallint not null unique
);

comment on column public.categories.is_sensitive is
  'Sensitive categories (medical, crime) get extra privacy on the public map (Batch 6).';

insert into public.categories (code, is_sensitive, base_severity, sort_order) values
  ('fire',      false, 'high',   1),
  ('flood',     false, 'medium', 2),
  ('medical',   true,  'high',   3),
  ('crime',     true,  'high',   4),
  ('road',      false, 'low',    5),
  ('utilities', false, 'low',    6),
  ('waste',     false, 'low',    7),
  ('other',     false, 'low',    8);

revoke all on public.categories from anon, authenticated;
grant select on public.categories to authenticated;
alter table public.categories enable row level security;
create policy categories_select on public.categories
  for select to authenticated
  using (true);

-- The baseline now comes from the table (same values as before).
create or replace function public.category_base_severity(c public.report_category)
returns public.report_severity
language sql
stable
set search_path = ''
as $$
  select k.base_severity from public.categories k where k.code = c
$$;

-------------------------------------------------------------------------------
-- Junction table
-------------------------------------------------------------------------------
create table public.report_categories (
  report_id uuid not null references public.reports (id) on delete cascade,
  category public.report_category not null references public.categories (code),
  -- Order chosen by the resident; position 1 is the main category (map pin).
  position smallint not null check (position between 1 and 3),
  primary key (report_id, category),
  constraint report_categories_position_unique unique (report_id, position)
);

create index report_categories_category_idx on public.report_categories (category);

alter table public.reports
  add column categories public.report_category[] not null default '{}',
  add column suggested_office_ids smallint[] not null default '{}';

comment on column public.reports.categories is
  'Read-only copy of report_categories in position order, maintained by trigger.';
comment on column public.reports.suggested_office_ids is
  'Set by triage: one suggested office per category. Never routes the report.';

create index reports_categories_idx on public.reports using gin (categories);

-- At most three categories per report.
create function public.limit_report_categories()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.report_categories c where c.report_id = new.report_id) >= 3 then
    raise exception 'A report can have at most 3 categories' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger report_categories_limit
  before insert on public.report_categories
  for each row execute function public.limit_report_categories();

-- reports.categories is always derived from report_categories: it is reset
-- on insert and rebuilt whenever an update touches it, so a direct write
-- cannot make it disagree with the junction table.
create function public.derive_report_categories()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.categories := '{}';
  else
    new.categories := coalesce(
      (select array_agg(c.category order by c.position)
       from public.report_categories c where c.report_id = new.id),
      '{}');
  end if;
  return new;
end;
$$;

-- Named to fire before reports_triage (triggers fire in name order).
create trigger reports_a_derive_categories
  before insert or update of categories on public.reports
  for each row execute function public.derive_report_categories();

create function public.sync_report_categories()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Touching the column rebuilds it (trigger above) and re-runs triage.
  update public.reports r set categories = r.categories
  where r.id = coalesce(new.report_id, old.report_id);
  if tg_op = 'UPDATE' and new.report_id <> old.report_id then
    update public.reports r set categories = r.categories where r.id = old.report_id;
  end if;
  return null;
end;
$$;

create trigger report_categories_sync
  after insert or update or delete on public.report_categories
  for each row execute function public.sync_report_categories();

-- At least one category, checked at commit so a report and its categories
-- can be inserted in the same transaction.
create function public.check_report_has_category(p_report_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if exists (select 1 from public.reports r where r.id = p_report_id)
     and not exists (select 1 from public.report_categories c where c.report_id = p_report_id) then
    raise exception 'A report needs at least one category' using errcode = 'check_violation';
  end if;
end;
$$;

revoke execute on function public.check_report_has_category(uuid) from public, anon, authenticated;

create function public.require_category_on_report()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.check_report_has_category(new.id);
  return null;
end;
$$;

create function public.require_category_after_removal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.check_report_has_category(old.report_id);
  return null;
end;
$$;

create constraint trigger reports_require_category
  after insert on public.reports
  deferrable initially deferred
  for each row execute function public.require_category_on_report();

create constraint trigger report_categories_keep_one
  after delete or update on public.report_categories
  deferrable initially deferred
  for each row execute function public.require_category_after_removal();

-- Visible exactly when the report is visible to the caller (reports RLS).
revoke all on public.report_categories from anon, authenticated;
grant select on public.report_categories to authenticated;
alter table public.report_categories enable row level security;
create policy report_categories_select on public.report_categories
  for select to authenticated
  using (exists (select 1 from public.reports r where r.id = report_id));

-------------------------------------------------------------------------------
-- Triage with several categories
-------------------------------------------------------------------------------
drop trigger reports_triage on public.reports;
drop function public.preview_triage(text, public.report_category);
drop function public.triage_text(text, public.report_category);

create function public.triage_text(p_text text, p_categories public.report_category[])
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

  -- The most severe category sets the baseline.
  select max(c.base_severity) into v_base
  from public.categories c
  where c.code = any (coalesce(p_categories, '{}'));

  severity := greatest(v_base, v_max);
  is_critical := coalesce(severity = 'critical', false);
  matched_keywords := v_terms;

  -- One office per category, in the resident's order, without repeats.
  -- "other" uses the category hint of the strongest matched keyword.
  select coalesce(array_agg(s.office_id order by s.first_pos), '{}')
    into suggested_office_ids
  from (
    select o.office_id, min(u.pos) as first_pos
    from unnest(coalesce(p_categories, '{}')) with ordinality as u (category, pos)
    cross join lateral (
      select f.id as office_id
      from public.offices f
      where f.is_active
        and (case when u.category = 'other' then coalesce(v_hint, 'other') else u.category end)
            = any (f.handles_categories)
      order by f.id
      limit 1
    ) o
    group by o.office_id
  ) s;
  return next;
end;
$$;

revoke execute on function public.triage_text(text, public.report_category[]) from public, anon, authenticated;

-- Escalate-only on re-triage. Suggestions follow the current categories.
create or replace function public.triage_report()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  t record;
begin
  select * into t from public.triage_text(new.description, new.categories);

  if tg_op = 'INSERT' then
    new.severity := t.severity;
    new.is_critical := t.is_critical;
    new.matched_keywords := t.matched_keywords;
    new.suggested_office_ids := t.suggested_office_ids;
  else
    new.severity := greatest(old.severity, t.severity);
    new.is_critical := old.is_critical or t.is_critical;
    new.matched_keywords := array(
      select distinct term from unnest(old.matched_keywords || t.matched_keywords) as term order by term
    );
    new.suggested_office_ids := case
      when cardinality(t.suggested_office_ids) > 0 then t.suggested_office_ids
      else old.suggested_office_ids
    end;
  end if;
  -- assigned_office_id is deliberately untouched: routing is an admin decision.
  return new;
end;
$$;

create trigger reports_triage
  before insert or update of description, categories on public.reports
  for each row execute function public.triage_report();

-- Admin keyword screen: test a text against the current lists.
create function public.preview_triage(
  p_text text,
  p_categories public.report_category[] default array['other']::public.report_category[]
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

create or replace function public.retriage_after_keyword_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids uuid[];
  v_newly_critical integer;
begin
  select coalesce(array_agg(r.id), '{}'),
         count(*) filter (where x.is_critical and not r.is_critical)
    into v_ids, v_newly_critical
  from public.reports r
  cross join lateral public.triage_text(r.description, r.categories) x
  where public.is_active_report_status(r.status)
    and public.severity_rank(x.severity) > public.severity_rank(r.severity);

  if cardinality(v_ids) > 0 then
    update public.reports set description = description where id = any (v_ids);
    perform public.write_audit(
      'reports.retriaged', 'reports', null, null,
      jsonb_build_object('escalated', cardinality(v_ids), 'newly_critical', v_newly_critical, 'report_ids', to_jsonb(v_ids))
    );
  end if;
  return null;
end;
$$;

-------------------------------------------------------------------------------
-- Move existing reports to the junction table, then drop the old columns.
-------------------------------------------------------------------------------
insert into public.report_categories (report_id, category, position)
select r.id, r.category, 1 from public.reports r;

alter table public.reports drop column category;
alter table public.reports drop column suggested_office_id;

-------------------------------------------------------------------------------
-- submit_report with 1 to 3 categories
-------------------------------------------------------------------------------
drop function public.submit_report(uuid, public.report_category, text, double precision, double precision, real, text, smallint);

create function public.submit_report(
  p_client_uuid uuid,
  p_categories public.report_category[],
  p_description text,
  p_lat double precision,
  p_lng double precision,
  p_accuracy_m real default null,
  p_location_source text default 'gps',
  p_barangay_id smallint default null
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

  -- Idempotent retry from the offline outbox (checked before the rate limit).
  select r.id into v_id from public.reports r
  where r.client_uuid = p_client_uuid and r.reporter_id = v_uid;
  if v_id is not null then
    return v_id;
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
    (client_uuid, reporter_id, description, lat, lng, gps_accuracy_m, location_source, barangay_id)
  values
    (p_client_uuid, v_uid, btrim(p_description), p_lat, p_lng, p_accuracy_m, p_location_source,
     coalesce(p_barangay_id, public.my_barangay_id()))
  returning id into v_id;

  insert into public.report_categories (report_id, category, position)
  select v_id, u.category, u.pos
  from unnest(p_categories) with ordinality as u (category, pos);

  return v_id;
end;
$$;

revoke execute on function public.submit_report(uuid, public.report_category[], text, double precision, double precision, real, text, smallint) from public, anon;
grant execute on function public.submit_report(uuid, public.report_category[], text, double precision, double precision, real, text, smallint) to authenticated;

-------------------------------------------------------------------------------
-- route_report: audit the suggested offices (array) instead of one office.
-------------------------------------------------------------------------------
create or replace function public.route_report(p_report_id uuid, p_office_id smallint, p_note text default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_report public.reports;
  v_office public.offices;
  v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
  if not public.is_admin() then
    raise exception 'Only admins can route reports' using errcode = 'insufficient_privilege';
  end if;

  select * into v_report from public.reports where id = p_report_id for update;
  if not found then
    raise exception 'Report not found' using errcode = 'no_data_found';
  end if;
  if not public.is_active_report_status(v_report.status) then
    raise exception 'Closed reports cannot be routed. Reopen the report first.' using errcode = 'invalid_parameter_value';
  end if;

  select * into v_office from public.offices where id = p_office_id and is_active;
  if not found then
    raise exception 'Choose an active office' using errcode = 'invalid_parameter_value';
  end if;
  if v_report.assigned_office_id = p_office_id then
    raise exception 'The report is already assigned to this office' using errcode = 'invalid_parameter_value';
  end if;
  if char_length(v_note) > 500 then
    raise exception 'The note must be at most 500 characters' using errcode = 'invalid_parameter_value';
  end if;

  -- Resident-facing timeline note: only the office name (admin notes stay internal).
  perform set_config('cc.status_note', 'Sent to ' || v_office.name || '.', true);
  update public.reports
    set assigned_office_id = p_office_id, status = 'routed', resolved_at = null
    where id = p_report_id;
  if v_report.status = 'routed' then
    -- Re-routing keeps the same status, so the status trigger does not fire.
    insert into public.report_status_history (report_id, status, note)
    values (p_report_id, 'routed', 'Sent to ' || v_office.name || '.');
  end if;
  perform set_config('cc.status_note', '', true);

  insert into public.routing_history (report_id, from_office_id, to_office_id, routed_by, note)
  values (p_report_id, v_report.assigned_office_id, p_office_id, auth.uid(), v_note);

  perform public.write_audit(
    'report.routed', 'reports', p_report_id::text,
    jsonb_build_object('status', v_report.status, 'assigned_office_id', v_report.assigned_office_id),
    jsonb_build_object('status', 'routed', 'assigned_office_id', p_office_id,
                       'suggested_office_ids', to_jsonb(v_report.suggested_office_ids), 'note', v_note)
  );
end;
$$;

-------------------------------------------------------------------------------
-- nearby_reports returns the categories (main category first).
-------------------------------------------------------------------------------
drop function public.nearby_reports(double precision, double precision, integer);

create function public.nearby_reports(
  p_lat double precision,
  p_lng double precision,
  p_radius_m integer default 3000
)
returns table (
  id uuid,
  categories public.report_category[],
  status public.report_status,
  approx_lat double precision,
  approx_lng double precision,
  distance_m integer,
  created_at timestamptz,
  confirm_count integer,
  dispute_count integer,
  my_vote public.vote_type,
  is_mine boolean,
  is_critical boolean,
  community_status public.community_status
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_center extensions.geography :=
    extensions.st_setsrid(extensions.st_makepoint(p_lng, p_lat), 4326)::extensions.geography;
  v_radius integer := least(greatest(coalesce(p_radius_m, 3000), 100), 10000);
begin
  if not (public.is_verified() or public.is_admin() or public.is_office_staff()) then
    raise exception 'ID verification is required to view nearby incidents'
      using errcode = 'insufficient_privilege';
  end if;

  return query
    select
      r.id,
      r.categories,
      r.status,
      round(r.lat * 2000) / 2000.0,
      round(r.lng * 2000) / 2000.0,
      extensions.st_distance(r.location, v_center)::integer,
      r.created_at,
      r.confirm_count,
      r.dispute_count,
      (select v.vote from public.report_votes v where v.report_id = r.id and v.voter_id = v_uid),
      r.reporter_id = v_uid,
      r.is_critical,
      r.community_status
    from public.reports r
    where public.is_active_report_status(r.status)
      and extensions.st_dwithin(r.location, v_center, v_radius)
      and (r.community_status <> 'disputed' or r.is_critical or r.reporter_id = v_uid)
    order by r.is_critical desc, r.created_at desc
    limit 200;
end;
$$;

revoke execute on function public.nearby_reports(double precision, double precision, integer) from public, anon;
grant execute on function public.nearby_reports(double precision, double precision, integer) to authenticated;
