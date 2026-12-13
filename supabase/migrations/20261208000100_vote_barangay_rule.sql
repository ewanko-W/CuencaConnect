-- Confirm and Dispute only in the voter's own and followed barangays.
--
-- Residents see reports only in their own barangay and the barangays they
-- follow (nearby_reports), never by their current location. This migration
-- applies the same rule to votes (see CLAUDE.md, "Reports, routing, and
-- triage"):
--   * user_barangay_ids(user) returns a user's own barangay and the
--     barangays they follow. It is internal (not callable by clients), so
--     nobody can look up another person's barangays.
--   * my_alert_barangay_ids() now uses it for the signed-in user.
--   * check_report_vote(): inserting or changing a vote requires the
--     report's barangay to be the voter's own or a followed barangay. A
--     report with no barangay cannot be voted on (it is on no one's map).
--     The existing checks (consent, own report, closed report) run first,
--     unchanged.
--   * Withdrawing (deleting) a vote is always allowed. Unfollowing never
--     removes votes: a vote already cast stays counted, but it can no
--     longer be changed.
--   * The device location is never used.

create function public.user_barangay_ids(p_user uuid)
returns smallint[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select array_remove(array[p.barangay_id], null) from public.profiles p where p.id = p_user), '{}')
      || coalesce((select array_agg(f.barangay_id order by f.created_at)
                   from public.followed_barangays f where f.user_id = p_user), '{}')
$$;

comment on function public.user_barangay_ids(uuid) is
  'A user''s own barangay and followed barangays (internal: used by the vote rule and similar_reports).';

revoke execute on function public.user_barangay_ids(uuid) from public, anon, authenticated;

create or replace function public.my_alert_barangay_ids()
returns smallint[]
language sql
stable
security definer
set search_path = ''
as $$
  select public.user_barangay_ids(auth.uid())
$$;

create or replace function public.check_report_vote()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reporter uuid;
  v_status public.report_status;
  v_barangay smallint;
begin
  if tg_op = 'UPDATE' and (new.report_id <> old.report_id or new.voter_id <> old.voter_id) then
    raise exception 'A vote cannot be moved to another report or user' using errcode = 'check_violation';
  end if;

  select r.reporter_id, r.status, r.barangay_id into v_reporter, v_status, v_barangay
  from public.reports r where r.id = new.report_id;

  if not exists (select 1 from public.profiles p
                 where p.id = new.voter_id and p.consent_version = public.current_consent_version()) then
    raise exception 'Accept the updated privacy notice first' using errcode = 'insufficient_privilege';
  end if;
  if v_reporter = new.voter_id then
    raise exception 'You cannot vote on your own report' using errcode = 'check_violation';
  end if;
  if not public.is_active_report_status(v_status) then
    raise exception 'Voting is closed for this report' using errcode = 'check_violation';
  end if;
  if v_barangay is null or not (v_barangay = any (public.user_barangay_ids(new.voter_id))) then
    raise exception 'You can confirm or dispute only reports in your barangay or the barangays you follow.'
      using errcode = 'check_violation';
  end if;

  new.updated_at := now();
  return new;
end;
$$;
