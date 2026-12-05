-- Batch 7b: Project Transparency Board.
--
-- Rules:
--   * Every signed-in user, verified or not, reads published projects with
--     their photos and progress updates. Office staff also read their own
--     office's unpublished projects. Only admins create, edit, and delete
--     projects, photos, and updates; every admin change is written to
--     audit_log (audit_row_change).
--   * Projects have NO comments. A resident may give a project one rating
--     from 1 to 5 (primary key project_id, user_id) and may change it, but
--     only when ID-verified, with the current privacy notice, and only for a
--     published project whose work has started (ongoing, delayed, or
--     completed). Individual ratings are private to the resident who gave
--     them (not even admins read them); project_rating_summary() returns
--     only the average and the count.
--   * Any signed-in user may follow a project they can see (own rows only).
--   * The project location must be inside the municipality (the same
--     bounding box as reports, is_within_cuenca).
--   * The latest progress update (by date) sets projects.percent_complete.

create type public.project_status as enum ('planned', 'ongoing', 'completed', 'delayed');

-------------------------------------------------------------------------------
-- Projects
-------------------------------------------------------------------------------
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null
    check (char_length(btrim(name)) between 3 and 150 and name !~ '[\r\n]'),
  description text not null
    check (char_length(btrim(description)) between 10 and 3000),
  office_id smallint not null references public.offices (id),
  barangay_id smallint references public.barangays (id),
  lat double precision not null,
  lng double precision not null,
  budget numeric(14, 2) check (budget is null or budget >= 0),
  fund_source text
    check (fund_source is null or (char_length(btrim(fund_source)) between 2 and 150 and fund_source !~ '[\r\n]')),
  contractor text
    check (contractor is null or (char_length(btrim(contractor)) between 2 and 150 and contractor !~ '[\r\n]')),
  start_date date,
  target_end_date date,
  actual_end_date date,
  status public.project_status not null default 'planned',
  percent_complete smallint not null default 0 check (percent_complete between 0 and 100),
  is_published boolean not null default false,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint projects_within_cuenca check (public.is_within_cuenca(lat, lng)),
  constraint projects_target_after_start
    check (target_end_date is null or start_date is null or target_end_date >= start_date),
  constraint projects_end_after_start
    check (actual_end_date is null or start_date is null or actual_end_date >= start_date)
);

create index projects_office_idx on public.projects (office_id);
create index projects_published_idx on public.projects (is_published, status);

create function public.touch_project()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.created_by := coalesce(auth.uid(), new.created_by);
  end if;
  return new;
end;
$$;

create trigger projects_touch
  before insert or update on public.projects
  for each row execute function public.touch_project();

create trigger projects_audit
  after insert or update or delete on public.projects
  for each row execute function public.audit_row_change();

-------------------------------------------------------------------------------
-- Photos (at most 10 per project) and progress updates
-------------------------------------------------------------------------------
create table public.project_photos (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  storage_path text not null unique
    check (char_length(storage_path) <= 300 and storage_path ~ '^projects/[A-Za-z0-9-]+\.(jpg|jpeg|png|webp)$'),
  caption text
    check (caption is null or (char_length(caption) <= 200 and caption !~ '[\r\n]')),
  sort_order smallint not null default 0 check (sort_order between 0 and 999),
  created_at timestamptz not null default now()
);

create index project_photos_project_idx on public.project_photos (project_id, sort_order);

create function public.check_project_photo_limit()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  -- Lock the project so two uploads at once cannot both pass the count.
  perform 1 from public.projects where id = new.project_id for update;
  if (select count(*) from public.project_photos where project_id = new.project_id) >= 10 then
    raise exception 'A project can have at most 10 photos.' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

create trigger project_photos_limit
  before insert on public.project_photos
  for each row execute function public.check_project_photo_limit();

create trigger project_photos_audit
  after insert or update or delete on public.project_photos
  for each row execute function public.audit_row_change();

create table public.project_updates (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  update_date date not null default current_date,
  note text not null check (char_length(btrim(note)) between 3 and 1000),
  percent_complete smallint not null check (percent_complete between 0 and 100),
  photo_path text
    check (photo_path is null or (char_length(photo_path) <= 300
      and photo_path ~ '^project-updates/[A-Za-z0-9-]+\.(jpg|jpeg|png|webp)$')),
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

create index project_updates_project_idx on public.project_updates (project_id, update_date desc, created_at desc);

-- The latest update (by date, then by entry time) sets the project's progress.
create function public.sync_project_progress()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_project uuid := case when tg_op = 'DELETE' then old.project_id else new.project_id end;
  v_percent smallint;
begin
  select u.percent_complete into v_percent
  from public.project_updates u
  where u.project_id = v_project
  order by u.update_date desc, u.created_at desc, u.id desc
  limit 1;
  if v_percent is not null then
    update public.projects set percent_complete = v_percent
    where id = v_project and percent_complete is distinct from v_percent;
  end if;
  return null;
end;
$$;

create trigger project_updates_progress
  after insert or update or delete on public.project_updates
  for each row execute function public.sync_project_progress();

create trigger project_updates_audit
  after insert or update or delete on public.project_updates
  for each row execute function public.audit_row_change();

-------------------------------------------------------------------------------
-- Follows and ratings (residents' own rows)
-------------------------------------------------------------------------------
create table public.project_follows (
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, project_id)
);

create index project_follows_project_idx on public.project_follows (project_id);

create table public.project_ratings (
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- One rating per resident per project.
  primary key (project_id, user_id)
);

-- Ratings: only for a published project whose work has started; the rater
-- must be ID-verified and have accepted the current privacy notice. Seed
-- scripts run without a signed-in user (auth.uid() is null) and skip the
-- rater checks; the project checks always apply.
create function public.check_project_rating()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_project public.projects%rowtype;
begin
  select * into v_project from public.projects where id = new.project_id;
  if not found or not v_project.is_published then
    raise exception 'This project is not open for ratings.' using errcode = 'check_violation';
  end if;
  if v_project.status = 'planned' then
    raise exception 'Ratings open when work on the project starts.' using errcode = 'check_violation';
  end if;
  if auth.uid() is not null then
    if new.user_id is distinct from auth.uid() then
      raise exception 'You can rate only for yourself.' using errcode = 'insufficient_privilege';
    end if;
    if not public.is_verified() then
      raise exception 'ID verification is required first.' using errcode = 'insufficient_privilege';
    end if;
    if not public.has_current_consent() then
      raise exception 'Accept the updated privacy notice first.' using errcode = 'insufficient_privilege';
    end if;
  end if;
  new.updated_at := now();
  if tg_op = 'INSERT' then
    new.created_at := now();
  end if;
  return new;
end;
$$;

create trigger project_ratings_check
  before insert or update on public.project_ratings
  for each row execute function public.check_project_rating();

revoke execute on function public.touch_project() from public, anon, authenticated;
revoke execute on function public.check_project_photo_limit() from public, anon, authenticated;
revoke execute on function public.sync_project_progress() from public, anon, authenticated;
revoke execute on function public.check_project_rating() from public, anon, authenticated;

-------------------------------------------------------------------------------
-- Row Level Security
-------------------------------------------------------------------------------
revoke all on public.projects, public.project_photos, public.project_updates,
  public.project_follows, public.project_ratings from anon, authenticated;
grant select, insert, update, delete on public.projects, public.project_photos, public.project_updates to authenticated;
grant select, insert, delete on public.project_follows to authenticated;
grant select, insert on public.project_ratings to authenticated;
grant update (rating) on public.project_ratings to authenticated;

alter table public.projects enable row level security;
alter table public.project_photos enable row level security;
alter table public.project_updates enable row level security;
alter table public.project_follows enable row level security;
alter table public.project_ratings enable row level security;

create policy projects_select on public.projects
  for select to authenticated
  using (
    is_published
    or (select public.is_admin())
    or ((select public.is_office_staff()) and office_id = (select public.my_office_id()))
  );
create policy projects_insert_admin on public.projects
  for insert to authenticated with check ((select public.is_admin()));
create policy projects_update_admin on public.projects
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy projects_delete_admin on public.projects
  for delete to authenticated using ((select public.is_admin()));

-- Photos and updates follow the visibility of their project.
create policy project_photos_select on public.project_photos
  for select to authenticated
  using (exists (select 1 from public.projects p where p.id = project_id));
create policy project_photos_insert_admin on public.project_photos
  for insert to authenticated with check ((select public.is_admin()));
create policy project_photos_update_admin on public.project_photos
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy project_photos_delete_admin on public.project_photos
  for delete to authenticated using ((select public.is_admin()));

create policy project_updates_select on public.project_updates
  for select to authenticated
  using (exists (select 1 from public.projects p where p.id = project_id));
create policy project_updates_insert_admin on public.project_updates
  for insert to authenticated with check ((select public.is_admin()));
create policy project_updates_update_admin on public.project_updates
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy project_updates_delete_admin on public.project_updates
  for delete to authenticated using ((select public.is_admin()));

create policy project_follows_select_own on public.project_follows
  for select to authenticated using (user_id = (select auth.uid()));
create policy project_follows_insert_own on public.project_follows
  for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.projects p where p.id = project_id));
create policy project_follows_delete_own on public.project_follows
  for delete to authenticated using (user_id = (select auth.uid()));

-- Ratings: own rows only (admins have no policy, so individual ratings stay
-- private); no delete. The trigger checks verification, consent, and the
-- project's state.
create policy project_ratings_select_own on public.project_ratings
  for select to authenticated using (user_id = (select auth.uid()));
create policy project_ratings_insert_own on public.project_ratings
  for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.projects p where p.id = project_id));
create policy project_ratings_update_own on public.project_ratings
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-------------------------------------------------------------------------------
-- RPCs and the list view
-------------------------------------------------------------------------------
-- Gives (or changes) the caller's rating; one row per resident per project.
create function public.rate_project(p_project_id uuid, p_rating smallint)
returns smallint
language sql
security invoker
set search_path = ''
as $$
  insert into public.project_ratings (project_id, rating)
  values (p_project_id, p_rating)
  on conflict (project_id, user_id) do update set rating = excluded.rating
  returning rating
$$;

-- The average and count of a project's ratings, without any individual
-- rating. Returns nothing for a project the caller cannot see.
create function public.project_rating_summary(p_project_id uuid)
returns table (average numeric, total integer)
language sql
stable
security definer
set search_path = ''
as $$
  select round(avg(r.rating), 1), count(r.rating)::integer
  from public.projects p
  left join public.project_ratings r on r.project_id = p.id
  where p.id = p_project_id
    and auth.uid() is not null
    and (
      p.is_published
      or public.is_admin()
      or (public.is_office_staff() and p.office_id = public.my_office_id())
    )
  group by p.id
$$;

revoke execute on function public.rate_project(uuid, smallint) from public, anon;
grant execute on function public.rate_project(uuid, smallint) to authenticated;
revoke execute on function public.project_rating_summary(uuid) from public, anon;
grant execute on function public.project_rating_summary(uuid) to authenticated;

-- Runs with the caller's rights, so the projects policy decides what is listed.
create view public.project_list
with (security_invoker = true)
as
select
  p.id, p.name, p.description, p.office_id, o.name as office_name, o.code as office_code,
  p.barangay_id, b.name as barangay_name, p.lat, p.lng, p.budget, p.fund_source, p.contractor,
  p.start_date, p.target_end_date, p.actual_end_date, p.status, p.percent_complete, p.is_published,
  p.updated_at,
  s.average as rating_average,
  coalesce(s.total, 0) as rating_count,
  (select count(*)::integer from public.project_photos ph where ph.project_id = p.id) as photo_count,
  (select ph.storage_path from public.project_photos ph where ph.project_id = p.id
   order by ph.sort_order, ph.created_at limit 1) as cover_path,
  exists (
    select 1 from public.project_follows f where f.project_id = p.id and f.user_id = (select auth.uid())
  ) as is_following
from public.projects p
join public.offices o on o.id = p.office_id
left join public.barangays b on b.id = p.barangay_id
left join lateral public.project_rating_summary(p.id) s on true;

revoke all on public.project_list from anon, authenticated;
grant select on public.project_list to authenticated;
