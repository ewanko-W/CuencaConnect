-- Removes everything created by simulated_civic.sql: the simulated
-- announcements, the sample Citizen's Charter (requirements and steps are
-- removed with their services), and the sample office hours and contact
-- numbers. Audit log entries are kept (the audit log is append-only).
delete from public.announcements where id::text like '5e7a0000-%';
delete from public.office_services where id::text like '5e7b0000-%';
update public.offices
set office_hours = null, contact_numbers = '{}'
where id between 1 and 6
  and cardinality(contact_numbers) > 0
  and contact_numbers <@ array['(043) 000-0001', '(043) 000-0002', '(043) 000-0003', '(043) 000-0004',
                               '(043) 000-0005', '(043) 000-0006', '0900 000 0001', '0900 000 0002', '0900 000 0003'];
