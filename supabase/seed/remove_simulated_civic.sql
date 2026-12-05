-- Removes everything created by simulated_civic.sql: the simulated
-- announcements, the sample Citizen's Charter (requirements and steps are
-- removed with their services), and the sample office hours and contact
-- numbers, and the simulated projects (their photos, updates, follows,
-- and ratings are removed with them). Audit log entries are kept (the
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
end $$;

delete from public.announcements where id::text like '5e7a0000-%';
delete from public.office_services where id::text like '5e7b0000-%';
update public.offices
set office_hours = null, contact_numbers = '{}'
where id between 1 and 6
  and cardinality(contact_numbers) > 0
  and contact_numbers <@ array['(043) 000-0001', '(043) 000-0002', '(043) 000-0003', '(043) 000-0004',
                               '(043) 000-0005', '(043) 000-0006', '0900 000 0001', '0900 000 0002', '0900 000 0003'];
