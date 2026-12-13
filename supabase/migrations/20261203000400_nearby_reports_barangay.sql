-- Batch 6 (part 4): "Reports in my barangays". nearby_reports() no longer
-- takes a device location.
--
-- Rules enforced here:
--   * Only verified residents who accepted the current privacy notice may
--     call it; everyone else is refused. Residents still cannot read the
--     reports table directly.
--   * It lists OPEN, ACCEPTED reports from the last 14 days in the user's
--     own barangay and the barangays they follow; at most 50 rows,
--     critical reports first. Disputed routine reports stay hidden (except
--     the user's own); critical reports are never hidden by disputes.
--   * Never returned: the reporter's id, name, or contact details, the
--     description, or any photo or video.
--   * Non-sensitive reports: categories, overall status, the exact pin,
--     and the date and hour (Philippine time).
--   * Sensitive reports (any medical or crime category): categories,
--     status, the barangay name, the barangay's reference point (never the
--     real location), and the date only.
--   * When a barangay has fewer than 3 sensitive reports, they are not
--     listed one by one: a single 'sensitive_count' row gives the barangay
--     and the number, so a single report cannot be singled out.
--   * Report rows keep the report id so residents can Confirm or Dispute.
--
-- Barangay reference points: barangay_reference_point() uses a point on the
-- official boundary when one is loaded, otherwise barangays.reference_point.
-- Until either is provided, sensitive reports show the barangay name only.

alter table public.barangays add column reference_point extensions.geography(Point, 4326);

comment on column public.barangays.reference_point is
  'A public reference point (e.g., the barangay hall) used instead of the real location of sensitive reports.';

create function public.barangay_reference_point(p_barangay_id smallint)
returns extensions.geography
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(
    extensions.st_pointonsurface(b.boundary::extensions.geometry)::extensions.geography,
    b.reference_point)
  from public.barangays b
  where b.id = p_barangay_id
$$;

drop function public.nearby_reports(double precision, double precision, integer);

create function public.nearby_reports()
returns table (
  kind text,
  id uuid,
  categories public.report_category[],
  status public.report_status,
  is_sensitive boolean,
  is_critical boolean,
  community_status public.community_status,
  barangay_id smallint,
  barangay_name text,
  lat double precision,
  lng double precision,
  reported_date date,
  reported_hour smallint,
  confirm_count integer,
  dispute_count integer,
  my_vote public.vote_type,
  is_mine boolean,
  sensitive_count integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if not exists (select 1 from public.profiles p
                 where p.id = v_uid and p.role = 'resident' and p.verification_status = 'approved') then
    raise exception 'ID verification is required to view reports in your barangays'
      using errcode = 'insufficient_privilege';
  end if;
  if not public.has_current_consent() then
    raise exception 'Accept the updated privacy notice first' using errcode = 'insufficient_privilege';
  end if;

  return query
  with mine as (
    select unnest(public.my_alert_barangay_ids()) as barangay_id
  ),
  visible as (
    select r.id, r.categories, r.status, r.is_critical, r.community_status, r.barangay_id,
           r.lat, r.lng, r.created_at, r.confirm_count, r.dispute_count,
           r.reporter_id = v_uid as is_mine,
           exists (select 1 from public.categories c
                   where c.code = any (r.categories) and c.is_sensitive) as is_sensitive
    from public.reports r
    where r.review_status = 'accepted'
      and public.is_active_report_status(r.status)
      and r.created_at > now() - interval '14 days'
      and r.barangay_id in (select m.barangay_id from mine m)
      and (r.community_status <> 'disputed' or r.is_critical or r.reporter_id = v_uid)
  ),
  sensitive_totals as (
    select v.barangay_id, count(*)::integer as total
    from visible v where v.is_sensitive group by v.barangay_id
  ),
  listing as (
    -- Non-sensitive reports: exact pin, date and hour.
    select 'report'::text as kind, v.id, v.categories, v.status, false as is_sensitive, v.is_critical,
           v.community_status, v.barangay_id,
           v.lat, v.lng,
           (v.created_at at time zone 'Asia/Manila')::date as reported_date,
           extract(hour from v.created_at at time zone 'Asia/Manila')::smallint as reported_hour,
           v.confirm_count, v.dispute_count, v.is_mine, null::integer as sensitive_count, v.created_at
    from visible v
    where not v.is_sensitive
    union all
    -- Sensitive reports in barangays with at least 3: reference point, date only.
    select 'report', v.id, v.categories, v.status, true, v.is_critical, v.community_status, v.barangay_id,
           extensions.st_y(public.barangay_reference_point(v.barangay_id)::extensions.geometry),
           extensions.st_x(public.barangay_reference_point(v.barangay_id)::extensions.geometry),
           (v.created_at at time zone 'Asia/Manila')::date, null::smallint,
           v.confirm_count, v.dispute_count, v.is_mine, null::integer, v.created_at
    from visible v
    join sensitive_totals t on t.barangay_id = v.barangay_id
    where v.is_sensitive and t.total >= 3
    union all
    -- Fewer than 3: one count per barangay, nothing that identifies a report.
    select 'sensitive_count', null::uuid, null::public.report_category[], null::public.report_status, true, false,
           null::public.community_status, t.barangay_id,
           extensions.st_y(public.barangay_reference_point(t.barangay_id)::extensions.geometry),
           extensions.st_x(public.barangay_reference_point(t.barangay_id)::extensions.geometry),
           null::date, null::smallint, null::integer, null::integer, false, t.total, null::timestamptz
    from sensitive_totals t
    where t.total < 3
  )
  select x.kind, x.id, x.categories, x.status, x.is_sensitive, x.is_critical, x.community_status, x.barangay_id,
         b.name, x.lat, x.lng, x.reported_date, x.reported_hour, x.confirm_count, x.dispute_count,
         case when x.id is null then null
              else (select rv.vote from public.report_votes rv where rv.report_id = x.id and rv.voter_id = v_uid) end,
         x.is_mine, x.sensitive_count
  from listing x
  join public.barangays b on b.id = x.barangay_id
  order by x.is_critical desc, x.created_at desc nulls last
  limit 50;
end;
$$;

revoke execute on function public.nearby_reports() from public, anon;
grant execute on function public.nearby_reports() to authenticated;
revoke execute on function public.barangay_reference_point(smallint) from public, anon;
grant execute on function public.barangay_reference_point(smallint) to authenticated;
