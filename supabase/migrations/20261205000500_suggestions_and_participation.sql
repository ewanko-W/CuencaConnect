-- Batch 7c: Suggestion Box and "My participation".
--
-- Rules:
--   * An ID-verified resident with the current privacy notice may send a
--     suggestion (category and message), at most 5 in any 24 hours. The
--     sender's barangay is copied from the profile; the name is never shown
--     in the admin inbox.
--   * Suggestions are visible only to their author and to admins (office
--     staff see none). Residents cannot change or delete them. Admins may
--     change only the status and the reply; "answered" requires a reply.
--     Admin changes are written to audit_log (audit_admin_change), so
--     residents' own suggestions stay out of it.
--   * my_participation() returns the signed-in user's own counts only:
--     reports sent, confirmations given, polls answered, suggestions sent.

create type public.suggestion_category as enum (
  'infrastructure', 'environment', 'health_sanitation', 'peace_order',
  'permits_business', 'events_tourism', 'app_feedback', 'other'
);
create type public.suggestion_status as enum ('received', 'under_review', 'answered');

create table public.suggestions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  barangay_id smallint references public.barangays (id),
  category public.suggestion_category not null,
  message text not null check (char_length(btrim(message)) between 10 and 2000),
  status public.suggestion_status not null default 'received',
  reply text check (reply is null or char_length(btrim(reply)) between 1 and 2000),
  replied_by uuid references public.profiles (id) on delete set null,
  replied_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint suggestions_answered_needs_reply check (status <> 'answered' or reply is not null)
);

create index suggestions_user_idx on public.suggestions (user_id, created_at desc);
create index suggestions_status_idx on public.suggestions (status, created_at desc);

-- New suggestions: the sender must be the signed-in user, ID-verified, with
-- the current privacy notice, and under the daily limit. The status starts
-- at received with no reply. Seed scripts run without a signed-in user
-- (auth.uid() is null) and skip the sender checks.
create function public.check_new_suggestion()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    if new.user_id is distinct from auth.uid() then
      raise exception 'You can send suggestions only for yourself.' using errcode = 'insufficient_privilege';
    end if;
    if not public.is_verified() then
      raise exception 'ID verification is required first.' using errcode = 'insufficient_privilege';
    end if;
    if not public.has_current_consent() then
      raise exception 'Accept the updated privacy notice first.' using errcode = 'insufficient_privilege';
    end if;
    -- Serialize one user's sends so two at once cannot both pass the count.
    perform pg_advisory_xact_lock(hashtext('suggestions:' || new.user_id::text));
    if (select count(*) from public.suggestions s
        where s.user_id = new.user_id and s.created_at > now() - interval '24 hours') >= 5 then
      raise exception 'You can send up to 5 suggestions a day.' using errcode = 'check_violation';
    end if;
    new.status := 'received';
    new.reply := null;
    new.replied_by := null;
    new.replied_at := null;
    new.created_at := now();
  end if;
  new.barangay_id := (select p.barangay_id from public.profiles p where p.id = new.user_id);
  new.updated_at := now();
  return new;
end;
$$;

-- Replies record who answered and when.
create function public.touch_suggestion()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  if new.reply is distinct from old.reply then
    new.replied_by := case when new.reply is null then null else auth.uid() end;
    new.replied_at := case when new.reply is null then null else now() end;
  end if;
  return new;
end;
$$;

create trigger suggestions_check
  before insert on public.suggestions
  for each row execute function public.check_new_suggestion();
create trigger suggestions_touch
  before update on public.suggestions
  for each row execute function public.touch_suggestion();
create trigger suggestions_audit
  after insert or update or delete on public.suggestions
  for each row execute function public.audit_admin_change();

revoke execute on function public.check_new_suggestion() from public, anon, authenticated;
revoke execute on function public.touch_suggestion() from public, anon, authenticated;

revoke all on public.suggestions from anon, authenticated;
grant select, insert on public.suggestions to authenticated;
grant update (status, reply) on public.suggestions to authenticated;

alter table public.suggestions enable row level security;

create policy suggestions_select on public.suggestions
  for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));
create policy suggestions_insert_own on public.suggestions
  for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy suggestions_update_admin on public.suggestions
  for update to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

-------------------------------------------------------------------------------
-- My participation: the caller's own counts only
-------------------------------------------------------------------------------
create function public.my_participation()
returns table (reports_sent integer, confirmations_given integer, polls_answered integer, suggestions_sent integer)
language sql
stable
security definer
set search_path = ''
as $$
  select
    (select count(*)::integer from public.reports r where r.reporter_id = auth.uid()),
    (select count(*)::integer from public.report_votes v where v.voter_id = auth.uid() and v.vote = 'confirm'),
    (select count(*)::integer from public.poll_votes pv where pv.voter_id = auth.uid()),
    (select count(*)::integer from public.suggestions s where s.user_id = auth.uid())
  where auth.uid() is not null
$$;

revoke execute on function public.my_participation() from public, anon;
grant execute on function public.my_participation() to authenticated;
