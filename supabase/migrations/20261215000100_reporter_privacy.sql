-- Reporter privacy: only municipal administrators can learn who sent a
-- report. Residents already get only anonymous summaries and office staff
-- cannot read profiles, but the reporter's profile id still reached office
-- staff in three ways, closed here:
--   1. reports.reporter_id was selectable (table-level SELECT);
--   2. report_media.uploaded_by was selectable;
--   3. evidence paths were "<reporter id>/<client uuid>/<file>", so the id
--      appeared in storage_path and in every signed URL.
-- New evidence is stored as "<client uuid>/<file>" (client_uuid is random
-- per report). Older "<reporter id>/..." files stay readable by admins and
-- the reporter only; office staff no longer see those rows or objects.
-- Admins read the reporter's name through admin_report_reporter().

-------------------------------------------------------------------------------
-- 1. and 2. Column grants: every column except the reporter's id
-------------------------------------------------------------------------------
do $$
declare
  v_cols text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into v_cols
  from information_schema.columns
  where table_schema = 'public' and table_name = 'reports' and column_name <> 'reporter_id';
  execute 'revoke select on public.reports from authenticated';
  execute format('grant select (%s) on public.reports to authenticated', v_cols);

  select string_agg(quote_ident(column_name), ', ' order by ordinal_position) into v_cols
  from information_schema.columns
  where table_schema = 'public' and table_name = 'report_media' and column_name <> 'uploaded_by';
  execute 'revoke select on public.report_media from authenticated';
  execute format('grant select (%s) on public.report_media to authenticated', v_cols);
end $$;

comment on column public.reports.reporter_id is
  'Who sent the report. Not selectable by clients (column grants): admins read the name through admin_report_reporter(). New columns on reports need an explicit SELECT grant.';
comment on column public.report_media.uploaded_by is
  'The reporter''s id. Not selectable by clients (column grants).';

-------------------------------------------------------------------------------
-- Admins: the reporter's name
-------------------------------------------------------------------------------
create function public.admin_report_reporter(p_report_id uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can see who sent a report' using errcode = 'insufficient_privilege';
  end if;
  return (
    select p.display_name
    from public.reports r
    join public.profiles p on p.id = r.reporter_id
    where r.id = p_report_id
  );
end;
$$;

revoke execute on function public.admin_report_reporter(uuid) from public, anon;
grant execute on function public.admin_report_reporter(uuid) to authenticated;

-------------------------------------------------------------------------------
-- 3. Evidence paths: "<client uuid>/<file>"
-------------------------------------------------------------------------------
-- True when the path is in the folder of a report of the caller that is
-- still open for evidence (status submitted).
create function public.is_own_open_report_folder(p_object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select array_length(storage.foldername(p_object_name), 1) = 1
    and exists (
      select 1 from public.reports r
      where r.client_uuid::text = (storage.foldername(p_object_name))[1]
        and r.reporter_id = auth.uid()
        and r.status = 'submitted'
    )
$$;

create or replace function public.can_upload_report_photo(p_object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_verified()
    and public.is_own_open_report_folder(p_object_name)
    and (
      select count(*) from storage.objects o
      where o.bucket_id = 'report-media'
        and array_length(storage.foldername(o.name), 1) = 1
        and (storage.foldername(o.name))[1] = (storage.foldername(p_object_name))[1]
    ) < 3
$$;

create or replace function public.can_upload_report_video(p_object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_verified()
    and public.is_own_open_report_folder(p_object_name)
    and not exists (
      select 1 from storage.objects o
      where o.bucket_id = 'report-videos'
        and array_length(storage.foldername(o.name), 1) = 1
        and (storage.foldername(o.name))[1] = (storage.foldername(p_object_name))[1]
    )
$$;

-- Who may read an evidence file. New paths ("<client uuid>/<file>"): anyone
-- who can see the report. Older paths ("<reporter id>/<client uuid>/<file>")
-- carry the reporter's id, so only admins and the reporter read them.
create or replace function public.can_view_report_media(p_object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case array_length(storage.foldername(p_object_name), 1)
    when 1 then exists (
      select 1 from public.reports r
      where r.client_uuid::text = (storage.foldername(p_object_name))[1]
        and public.can_view_report(r.id)
    )
    when 2 then exists (
      select 1 from public.reports r
      where r.client_uuid::text = (storage.foldername(p_object_name))[2]
        and r.reporter_id::text = (storage.foldername(p_object_name))[1]
        and (public.is_admin() or r.reporter_id = auth.uid())
    )
    else false
  end
$$;

-- report_media rows: a path must be in the report's own folder.
create function public.report_media_path_ok(p_report_id uuid, p_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.reports r
    where r.id = p_report_id and p_path like r.client_uuid::text || '/%'
  )
$$;

-- A row whose path still holds the reporter's id (older format).
create function public.is_legacy_media_path(p_path text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_path ~ '^[^/]+/[^/]+/'
$$;

revoke execute on function public.is_own_open_report_folder(text) from public, anon;
revoke execute on function public.report_media_path_ok(uuid, text) from public, anon;
revoke execute on function public.is_legacy_media_path(text) from public, anon;
grant execute on function public.is_own_open_report_folder(text) to authenticated;
grant execute on function public.report_media_path_ok(uuid, text) to authenticated;
grant execute on function public.is_legacy_media_path(text) to authenticated;

drop policy report_media_insert_own on public.report_media;
create policy report_media_insert_own on public.report_media
  for insert to authenticated
  with check (
    (select public.is_verified())
    and uploaded_by = (select auth.uid())
    and public.is_own_open_report(report_id)
    and public.report_media_path_ok(report_id, storage_path)
    and not public.is_legacy_media_path(storage_path)
  );

-- Office staff never get an older path (it contains the reporter's id).
drop policy report_media_select on public.report_media;
create policy report_media_select on public.report_media
  for select to authenticated
  using (
    public.can_view_report(report_id)
    and (
      not public.is_legacy_media_path(storage_path)
      or (select public.is_admin())
      or uploaded_by = (select auth.uid())
    )
  );

-- Storage reads follow can_view_report_media (the reporter is covered by
-- can_view_report, so the "own folder" branch is no longer needed).
drop policy report_media_read on storage.objects;
create policy report_media_read on storage.objects
  for select to authenticated
  using (bucket_id = 'report-media' and public.can_view_report_media(name));

drop policy report_videos_read on storage.objects;
create policy report_videos_read on storage.objects
  for select to authenticated
  using (bucket_id = 'report-videos' and public.can_view_report_media(name));
