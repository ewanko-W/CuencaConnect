-- Removes everything created by simulated_civic.sql: the simulated
-- announcements, the sample Citizen's Charter (requirements and steps are
-- removed with their services), and the sample office hours and contact
-- numbers, the simulated projects (their photos, updates, follows, and
-- ratings are removed with them), and the simulated polls (with their
-- options and votes) and suggestions. Audit log entries are kept (the
-- audit log is append-only).
-- Requires the Batch 7a migrations (20261205000100, 20261205000200); the
-- projects are removed when the Batch 7b migration (20261205000300) exists.
do $$
begin
  if to_regclass('public.announcements') is null or to_regclass('public.office_services') is null then
    raise exception 'Nothing to remove: the Batch 7a tables do not exist.';
  end if;
  if to_regclass('public.projects') is not null then
    delete from public.projects where id::text like '5e7c0000-%';
  end if;
  if to_regclass('public.polls') is not null then
    -- Votes first: a poll with votes cannot be deleted.
    delete from public.poll_votes where poll_id::text like '5e7d0000-%';
    delete from public.polls where id::text like '5e7d0000-%';
  end if;
  if to_regclass('public.suggestions') is not null then
    delete from public.suggestions where id::text like '5e7e0000-%';
  end if;
end $$;

delete from public.announcements where id::text like '5e7a0000-%';
delete from public.office_services where id::text like '5e7b0000-%';
update public.offices
set office_hours = null, contact_numbers = '{}'
where id between 1 and 6
  and cardinality(contact_numbers) > 0
  and contact_numbers <@ array['(043) 000-0001', '(043) 000-0002', '(043) 000-0003', '(043) 000-0004',
                               '(043) 000-0005', '(043) 000-0006', '0900 000 0001', '0900 000 0002', '0900 000 0003'];

do $$
begin
  if to_regclass('public.directory_contacts') is not null then
    delete from public.directory_contacts where id::text like '5e7f0000-%';
  end if;
end $$;
