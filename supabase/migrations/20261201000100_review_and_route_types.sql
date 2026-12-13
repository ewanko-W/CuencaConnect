-- Batch 4 (part 1): types for multi-office routing.
--
-- A new enum value cannot be used in the transaction that adds it, so the
-- types are created in their own migration before 20261201000200.

-- Overall status shown to residents and admins. 'accepted' means an admin
-- accepted the report but no office is (or is still) working on it.
alter type public.report_status add value if not exists 'accepted' after 'submitted';

-- The admin's decision about a report.
create type public.review_status as enum ('pending', 'accepted', 'rejected', 'duplicate');

-- One office's work on a report.
create type public.route_status as enum ('new', 'acknowledged', 'in_progress', 'resolved', 'returned');
