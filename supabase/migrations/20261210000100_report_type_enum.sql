-- Two report types (Emergency Report and Community Issue Report), part 1.
--
-- New enum values cannot be used in the transaction that adds them, so the
-- types are created here and used in 20261210000200_report_types.sql.
--   * report_type: 'emergency' (MDRRMO, BFP, PNP) or 'community_issue'
--     (MHO, MEO, MENRO).
--   * New categories: accident (Road Accident), health_sanitation (Health
--     and Sanitation), other_emergency, and other_issue. The old "other"
--     value stays in the enum (Postgres cannot drop enum values) but is
--     removed from public.categories, so no report or keyword can use it.

create type public.report_type as enum ('emergency', 'community_issue');

alter type public.report_category add value if not exists 'accident';
alter type public.report_category add value if not exists 'health_sanitation';
alter type public.report_category add value if not exists 'other_emergency';
alter type public.report_category add value if not exists 'other_issue';
