-- Batch 5: office dashboard.
--
-- Rules enforced here:
--   * office_status_counts() and office_reports() are for office staff
--     only, and cover only their own office's routes that were not
--     removed (a returned route stays listed, read-only).
--   * Both run with the caller's permissions (SECURITY INVOKER), so the
--     Row Level Security on reports and report_routes still applies: an
--     office can never list a report that is not routed to it.
--   * office_reports() filters by the office's own route status, a
--     category, and a date range (dates in Philippine time), newest first,
--     with the critical flag. It returns no reporter identity: office staff
--     cannot read residents' profiles (data minimization).
--   * Office actions (set_route_status, return_report, add_route_remark)
--     were added in 20261201000200_report_routes.sql.

create function public.office_status_counts()
returns table (route_status public.route_status, total integer)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not public.is_office_staff() then
    raise exception 'Only office staff can open the office dashboard' using errcode = 'insufficient_privilege';
  end if;
  return query
    select s.value, coalesce(c.total, 0)::integer
    from unnest(enum_range(null::public.route_status)) with ordinality as s (value, pos)
    left join (
      select rr.status, count(*) as total
      from public.report_routes rr
      where rr.office_id = public.my_office_id() and rr.removed_at is null
      group by rr.status
    ) c on c.status = s.value
    order by s.pos;
end;
$$;

create function public.office_reports(
  p_status public.route_status default null,
  p_category public.report_category default null,
  p_from date default null,
  p_to date default null
)
returns table (
  id uuid,
  categories public.report_category[],
  description text,
  overall_status public.report_status,
  route_status public.route_status,
  is_critical boolean,
  severity public.report_severity,
  barangay_name text,
  created_at timestamptz,
  routed_at timestamptz,
  route_updated_at timestamptz,
  confirm_count integer,
  dispute_count integer
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if not public.is_office_staff() then
    raise exception 'Only office staff can open the office dashboard' using errcode = 'insufficient_privilege';
  end if;
  return query
    select r.id, r.categories, r.description, r.status, rr.status, r.is_critical, r.severity, b.name,
           r.created_at, rr.routed_at, rr.updated_at, r.confirm_count, r.dispute_count
    from public.report_routes rr
    join public.reports r on r.id = rr.report_id
    left join public.barangays b on b.id = r.barangay_id
    where rr.office_id = public.my_office_id()
      and rr.removed_at is null
      and (p_status is null or rr.status = p_status)
      and (p_category is null or p_category = any (r.categories))
      and (p_from is null or r.created_at >= (p_from::timestamp at time zone 'Asia/Manila'))
      and (p_to is null or r.created_at < ((p_to + 1)::timestamp at time zone 'Asia/Manila'))
    order by r.created_at desc
    limit 500;
end;
$$;

revoke execute on function public.office_status_counts() from public, anon;
revoke execute on function public.office_reports(public.route_status, public.report_category, date, date) from public, anon;
grant execute on function public.office_status_counts() to authenticated;
grant execute on function public.office_reports(public.route_status, public.report_category, date, date) to authenticated;
