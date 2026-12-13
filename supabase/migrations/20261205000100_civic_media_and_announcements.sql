-- Batch 7a: Announcements and News, plus shared pieces for the civic
-- engagement features (Batch 7).
--
-- Rules:
--   * Every signed-in user, verified or not, reads published announcements
--     aimed at all barangays or at their own barangay. Office staff read
--     every published announcement. Only admins create, edit, publish, pin,
--     archive, and delete.
--   * Every admin change is written to audit_log (audit_row_change).
--   * civic-media is a PUBLIC bucket for photos of public information
--     (announcements, projects). Only admins upload, replace, or delete.
--     Photos must not show faces or personal data (the admin forms warn).
--   * audit_admin_change() logs a row change only when an admin makes it;
--     it is used on tables that residents also write (Batch 7b and 7c), so
--     residents' own entries stay out of the audit log.

-------------------------------------------------------------------------------
-- Shared helpers
-------------------------------------------------------------------------------
create function public.audit_admin_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
begin
  if not public.is_admin() then
    return null;
  end if;
  insert into public.audit_log (actor_id, action, table_name, record_id, old_data, new_data)
  values (
    auth.uid(),
    tg_table_name || '.' || lower(tg_op),
    tg_table_name,
    coalesce(v_row ->> 'id', v_row ->> 'project_id'),
    case when tg_op <> 'INSERT' then to_jsonb(old) end,
    case when tg_op <> 'DELETE' then to_jsonb(new) end
  );
  return null;
end;
$$;

-- Barangay targets (empty = all barangays) must name existing barangays.
create function public.check_barangay_targets()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if exists (
    select 1 from unnest(new.target_barangay_ids) t(id)
    where not exists (select 1 from public.barangays b where b.id = t.id)
  ) then
    raise exception 'Unknown barangay in targets' using errcode = 'foreign_key_violation';
  end if;
  new.target_barangay_ids := array(select distinct t.id from unnest(new.target_barangay_ids) t(id) order by t.id);
  return new;
end;
$$;

-- True when a target list (empty = all barangays) includes the user's barangay.
create function public.targets_my_barangay(p_targets smallint[])
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select cardinality(p_targets) = 0 or public.my_barangay_id() = any (p_targets)
$$;

revoke execute on function public.audit_admin_change() from public, anon, authenticated;
revoke execute on function public.check_barangay_targets() from public, anon, authenticated;
revoke execute on function public.targets_my_barangay(smallint[]) from public, anon;
grant execute on function public.targets_my_barangay(smallint[]) to authenticated;

-------------------------------------------------------------------------------
-- civic-media bucket (public read; admins write)
-------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('civic-media', 'civic-media', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- Files live under "announcements/...", "projects/...", or "project-updates/...".
create policy civic_media_read on storage.objects
  for select to authenticated
  using (bucket_id = 'civic-media');

create policy civic_media_insert_admin on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'civic-media'
    and (storage.foldername(name))[1] in ('announcements', 'projects', 'project-updates')
    and (select public.is_admin())
  );

create policy civic_media_update_admin on storage.objects
  for update to authenticated
  using (bucket_id = 'civic-media' and (select public.is_admin()))
  with check (
    bucket_id = 'civic-media'
    and (storage.foldername(name))[1] in ('announcements', 'projects', 'project-updates')
    and (select public.is_admin())
  );

create policy civic_media_delete_admin on storage.objects
  for delete to authenticated
  using (bucket_id = 'civic-media' and (select public.is_admin()));

-------------------------------------------------------------------------------
-- Announcements
-------------------------------------------------------------------------------
create type public.announcement_category as enum ('advisory', 'news', 'event', 'ordinance');
create type public.announcement_status as enum ('draft', 'published', 'archived');

create table public.announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null
    check (char_length(btrim(title)) between 3 and 150 and title !~ '[\r\n]'),
  body text not null
    check (char_length(btrim(body)) between 1 and 5000),
  category public.announcement_category not null default 'news',
  image_path text
    check (image_path is null or (char_length(image_path) <= 300 and image_path ~ '^announcements/[A-Za-z0-9._/-]+$')),
  event_date timestamptz,
  target_barangay_ids smallint[] not null default '{}',
  is_pinned boolean not null default false,
  status public.announcement_status not null default 'draft',
  published_at timestamptz,
  archived_at timestamptz,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint announcements_only_published_pinned check (not is_pinned or status = 'published')
);

create index announcements_feed_idx on public.announcements (status, is_pinned desc, published_at desc);

-- Keeps the publication dates, the editor, and the pin consistent.
create function public.touch_announcement()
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
  if new.status = 'published' and (tg_op = 'INSERT' or old.status <> 'published') then
    new.published_at := coalesce(new.published_at, now());
    new.archived_at := null;
  elsif new.status = 'archived' and (tg_op = 'INSERT' or old.status <> 'archived') then
    new.archived_at := now();
    new.is_pinned := false;
  elsif new.status = 'draft' then
    new.published_at := null;
    new.archived_at := null;
    -- Unpublishing unpins; creating a pinned draft is rejected by the check.
    if tg_op = 'UPDATE' and old.status <> 'draft' then
      new.is_pinned := false;
    end if;
  end if;
  return new;
end;
$$;

create trigger announcements_touch
  before insert or update on public.announcements
  for each row execute function public.touch_announcement();

create trigger announcements_check_targets
  before insert or update of target_barangay_ids on public.announcements
  for each row execute function public.check_barangay_targets();

create trigger announcements_audit
  after insert or update or delete on public.announcements
  for each row execute function public.audit_row_change();

revoke all on public.announcements from anon, authenticated;
grant select, insert, update, delete on public.announcements to authenticated;
alter table public.announcements enable row level security;

create policy announcements_select on public.announcements
  for select to authenticated
  using (
    (select public.is_admin())
    or (
      status = 'published'
      and ((select public.is_office_staff()) or public.targets_my_barangay(target_barangay_ids))
    )
  );

create policy announcements_insert_admin on public.announcements
  for insert to authenticated
  with check ((select public.is_admin()));

create policy announcements_update_admin on public.announcements
  for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

create policy announcements_delete_admin on public.announcements
  for delete to authenticated
  using ((select public.is_admin()));
