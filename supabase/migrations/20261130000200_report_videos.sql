-- Batch 3: one short video per report, next to up to three photos.
--
-- Rules enforced here:
--   * report_media.media_type is 'photo' or 'video'.
--   * Photos: JPEG, PNG, or WebP, at most 5 MB, at most 3 per report.
--   * Videos: MP4, MOV (video/quicktime), or WebM, at most 50 MB, at most
--     60 seconds, at most 1 per report.
--   * The duration is read from the video's metadata on the phone and
--     stored here; the database checks it is between 0 and 60 seconds.
--     Supabase has no server-side media processing on the free tier, so the
--     stored value is the phone's report, not an independent measurement.
--   * Videos live in the private "report-videos" bucket under
--     "<user id>/<client uuid of an OWN report still 'submitted'>/<file>".
--     Only the reporter and admins can read them (Batch 4 adds routed
--     offices). There are no UPDATE or DELETE policies: evidence cannot be
--     replaced or removed through the API.

-------------------------------------------------------------------------------
-- report_media: photo or video
-------------------------------------------------------------------------------
alter table public.report_media
  add column media_type text not null default 'photo' check (media_type in ('photo', 'video')),
  add column duration_seconds numeric(4, 1);

alter table public.report_media
  drop constraint report_media_mime_type_check,
  drop constraint report_media_size_bytes_check;

alter table public.report_media
  add constraint report_media_type_rules check (
    (media_type = 'photo'
      and mime_type in ('image/jpeg', 'image/png', 'image/webp')
      and size_bytes between 1 and 5242880
      and duration_seconds is null)
    or
    (media_type = 'video'
      and mime_type in ('video/mp4', 'video/quicktime', 'video/webm')
      and size_bytes between 1 and 52428800
      -- "is not null" is needed: a CHECK that evaluates to null passes.
      and duration_seconds is not null and duration_seconds > 0 and duration_seconds <= 60)
  );

comment on column public.report_media.duration_seconds is
  'Video length from the phone''s metadata (0 to 60 seconds). Null for photos.';

-- Per-report limits by type (replaces the 3-file limit).
create or replace function public.limit_report_media()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.media_type = 'photo'
     and (select count(*) from public.report_media m
          where m.report_id = new.report_id and m.media_type = 'photo') >= 3 then
    raise exception 'A report can have at most 3 photos' using errcode = 'check_violation';
  end if;
  if new.media_type = 'video'
     and (select count(*) from public.report_media m
          where m.report_id = new.report_id and m.media_type = 'video') >= 1 then
    raise exception 'A report can have at most 1 video' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-------------------------------------------------------------------------------
-- Private bucket for videos
-------------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('report-videos', 'report-videos', false, 52428800, array['video/mp4', 'video/quicktime', 'video/webm'])
on conflict (id) do nothing;

create function public.can_upload_report_video(p_object_name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_verified()
    and array_length(storage.foldername(p_object_name), 1) = 2
    and (storage.foldername(p_object_name))[1] = auth.uid()::text
    and exists (
      select 1 from public.reports r
      where r.client_uuid::text = (storage.foldername(p_object_name))[2]
        and r.reporter_id = auth.uid()
        and r.status = 'submitted'
    )
    and not exists (
      select 1 from storage.objects o
      where o.bucket_id = 'report-videos'
        and (storage.foldername(o.name))[1] = auth.uid()::text
        and (storage.foldername(o.name))[2] = (storage.foldername(p_object_name))[2]
    )
$$;

revoke execute on function public.can_upload_report_video(text) from public, anon;
grant execute on function public.can_upload_report_video(text) to authenticated;

create policy report_videos_upload_own on storage.objects
  for insert to authenticated
  with check (bucket_id = 'report-videos' and (select public.can_upload_report_video(name)));

create policy report_videos_read_own_or_admin on storage.objects
  for select to authenticated
  using (
    bucket_id = 'report-videos'
    and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_admin()))
  );
