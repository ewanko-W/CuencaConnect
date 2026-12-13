-- Batch 7c: Polls (secret ballot).
--
-- Rules:
--   * Every signed-in user, verified or not, reads the questions of published
--     polls for their barangay (empty targets = all of Cuenca); office staff
--     read every published poll; admins read and write everything. Admin
--     changes to polls and options are written to audit_log.
--   * A poll has 2 to 6 options. Once it has a vote, its question, options,
--     targets, opening time, and publication are locked; an admin may only
--     close it early (closes_at moved earlier, not into the past), and it
--     can no longer be deleted.
--   * One vote per resident per poll (primary key poll_id, voter_id). Only
--     ID-verified residents with the current privacy notice vote, only while
--     the poll is open, and only on polls for their barangay. A vote cannot
--     be changed or withdrawn (no update or delete policy).
--   * Secret ballot: residents read only their own vote; admins cannot read
--     poll_votes at all and votes are never written to audit_log. Results
--     are totals only (poll_results); residents see them after voting or
--     once the poll closes. Admins also see totals per barangay, where
--     barangays with fewer than 3 votes are grouped together so a single
--     vote cannot be singled out.

-------------------------------------------------------------------------------
-- Polls and options
-------------------------------------------------------------------------------
create table public.polls (
  id uuid primary key default gen_random_uuid(),
  question text not null
    check (char_length(btrim(question)) between 5 and 300 and question !~ '[\r\n]'),
  description text
    check (description is null or char_length(btrim(description)) between 1 and 1000),
  target_barangay_ids smallint[] not null default '{}',
  opens_at timestamptz not null default now(),
  closes_at timestamptz not null,
  is_published boolean not null default false,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint polls_closes_after_opens check (closes_at > opens_at)
);

create index polls_published_idx on public.polls (is_published, closes_at desc);

create table public.poll_options (
  id uuid primary key default gen_random_uuid(),
  poll_id uuid not null references public.polls (id) on delete cascade,
  position smallint not null check (position between 1 and 6),
  label text not null
    check (char_length(btrim(label)) between 1 and 150 and label !~ '[\r\n]'),
  unique (poll_id, position),
  -- Lets a vote reference the option together with its poll.
  unique (id, poll_id)
);

create unique index poll_options_label_unique on public.poll_options (poll_id, lower(btrim(label)));

create table public.poll_votes (
  poll_id uuid not null references public.polls (id) on delete cascade,
  option_id uuid not null,
  voter_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  barangay_id smallint references public.barangays (id),
  created_at timestamptz not null default now(),
  -- One vote per resident per poll.
  primary key (poll_id, voter_id),
  -- The option must belong to the same poll.
  constraint poll_votes_option_fkey foreign key (option_id, poll_id)
    references public.poll_options (id, poll_id) on delete cascade
);

create index poll_votes_option_idx on public.poll_votes (option_id);
create index poll_votes_voter_idx on public.poll_votes (voter_id);

-------------------------------------------------------------------------------
-- Triggers
-------------------------------------------------------------------------------
create function public.touch_poll()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.created_by := coalesce(auth.uid(), new.created_by);
  end if;
  return new;
end;
$$;

-- Once a poll has a vote, only closing it early is allowed.
create function public.lock_voted_poll()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (select 1 from public.poll_votes v where v.poll_id = old.id) then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  if tg_op = 'DELETE' then
    raise exception 'This poll already has votes; it can no longer be deleted.' using errcode = 'check_violation';
  end if;
  if (new.question, new.description, new.target_barangay_ids, new.opens_at, new.is_published)
     is distinct from (old.question, old.description, old.target_barangay_ids, old.opens_at, old.is_published)
     or (new.closes_at is distinct from old.closes_at and (new.closes_at > old.closes_at or new.closes_at < now())) then
    raise exception 'This poll already has votes; it can no longer be changed.' using errcode = 'check_violation';
  end if;
  return new;
end;
$$;

-- At most 6 options, and no option changes once the poll has a vote.
create function public.check_poll_option_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_poll uuid := case when tg_op = 'DELETE' then old.poll_id else new.poll_id end;
begin
  -- Lock the poll so two editors cannot both pass the count.
  perform 1 from public.polls where id = v_poll for update;
  if exists (select 1 from public.poll_votes v where v.poll_id = v_poll)
     or (tg_op = 'UPDATE' and exists (select 1 from public.poll_votes v where v.poll_id = old.poll_id)) then
    raise exception 'This poll already has votes; it can no longer be changed.' using errcode = 'check_violation';
  end if;
  if tg_op = 'INSERT' and (select count(*) from public.poll_options o where o.poll_id = v_poll) >= 6 then
    raise exception 'A poll can have at most 6 options.' using errcode = 'check_violation';
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

-- A published poll needs 2 to 6 options (checked at commit, so a poll and
-- its options can be written in any order).
create function public.check_published_poll_options()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_poll uuid;
begin
  if tg_table_name = 'polls' then
    v_poll := new.id;
  elsif tg_op = 'DELETE' then
    v_poll := old.poll_id;
  else
    v_poll := new.poll_id;
  end if;
  if exists (select 1 from public.polls p where p.id = v_poll and p.is_published)
     and (select count(*) from public.poll_options o where o.poll_id = v_poll) not between 2 and 6 then
    raise exception 'A published poll needs 2 to 6 options.' using errcode = 'check_violation';
  end if;
  return null;
end;
$$;

-- Votes: only on a published poll; the voter must be the signed-in user,
-- ID-verified, with the current privacy notice, while the poll is open, and
-- in the poll's barangays. Seed scripts run without a signed-in user
-- (auth.uid() is null) and skip the voter and date checks.
create function public.check_poll_vote()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_poll public.polls%rowtype;
begin
  select * into v_poll from public.polls where id = new.poll_id;
  if not found or not v_poll.is_published then
    raise exception 'This poll is not open for voting.' using errcode = 'check_violation';
  end if;
  if auth.uid() is not null then
    if new.voter_id is distinct from auth.uid() then
      raise exception 'You can vote only for yourself.' using errcode = 'insufficient_privilege';
    end if;
    if not public.is_verified() then
      raise exception 'ID verification is required first.' using errcode = 'insufficient_privilege';
    end if;
    if not public.has_current_consent() then
      raise exception 'Accept the updated privacy notice first.' using errcode = 'insufficient_privilege';
    end if;
    if not public.targets_my_barangay(v_poll.target_barangay_ids) then
      raise exception 'This poll is not for your barangay.' using errcode = 'insufficient_privilege';
    end if;
    if now() < v_poll.opens_at then
      raise exception 'This poll is not open yet.' using errcode = 'check_violation';
    end if;
    if now() >= v_poll.closes_at then
      raise exception 'This poll is closed.' using errcode = 'check_violation';
    end if;
    new.created_at := now();
  end if;
  new.barangay_id := (select p.barangay_id from public.profiles p where p.id = new.voter_id);
  return new;
end;
$$;

create trigger polls_targets
  before insert or update of target_barangay_ids on public.polls
  for each row execute function public.check_barangay_targets();
create trigger polls_touch
  before insert or update on public.polls
  for each row execute function public.touch_poll();
-- Named to run after the triggers above (BEFORE triggers run in name order).
create trigger polls_votes_lock
  before update or delete on public.polls
  for each row execute function public.lock_voted_poll();
create trigger polls_audit
  after insert or update or delete on public.polls
  for each row execute function public.audit_row_change();
create constraint trigger polls_option_count
  after insert or update on public.polls
  deferrable initially deferred
  for each row execute function public.check_published_poll_options();

create trigger poll_options_change
  before insert or update or delete on public.poll_options
  for each row execute function public.check_poll_option_change();
create trigger poll_options_audit
  after insert or update or delete on public.poll_options
  for each row execute function public.audit_row_change();
create constraint trigger poll_options_count
  after insert or update or delete on public.poll_options
  deferrable initially deferred
  for each row execute function public.check_published_poll_options();

create trigger poll_votes_check
  before insert on public.poll_votes
  for each row execute function public.check_poll_vote();

revoke execute on function public.touch_poll() from public, anon, authenticated;
revoke execute on function public.lock_voted_poll() from public, anon, authenticated;
revoke execute on function public.check_poll_option_change() from public, anon, authenticated;
revoke execute on function public.check_published_poll_options() from public, anon, authenticated;
revoke execute on function public.check_poll_vote() from public, anon, authenticated;

-------------------------------------------------------------------------------
-- Row Level Security
-------------------------------------------------------------------------------
revoke all on public.polls, public.poll_options, public.poll_votes from anon, authenticated;
grant select, insert, update, delete on public.polls, public.poll_options to authenticated;
grant select, insert on public.poll_votes to authenticated;

alter table public.polls enable row level security;
alter table public.poll_options enable row level security;
alter table public.poll_votes enable row level security;

create policy polls_select on public.polls
  for select to authenticated
  using (
    (select public.is_admin())
    or (
      is_published
      and ((select public.is_office_staff()) or public.targets_my_barangay(target_barangay_ids))
    )
  );
create policy polls_insert_admin on public.polls
  for insert to authenticated with check ((select public.is_admin()));
create policy polls_update_admin on public.polls
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy polls_delete_admin on public.polls
  for delete to authenticated using ((select public.is_admin()));

-- Options follow the visibility of their poll.
create policy poll_options_select on public.poll_options
  for select to authenticated
  using (exists (select 1 from public.polls p where p.id = poll_id));
create policy poll_options_insert_admin on public.poll_options
  for insert to authenticated with check ((select public.is_admin()));
create policy poll_options_update_admin on public.poll_options
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy poll_options_delete_admin on public.poll_options
  for delete to authenticated using ((select public.is_admin()));

-- Votes: own rows only. Admins have no policy (secret ballot); there is no
-- update or delete policy, so a vote cannot be changed or withdrawn.
create policy poll_votes_select_own on public.poll_votes
  for select to authenticated using (voter_id = (select auth.uid()));
create policy poll_votes_insert_own on public.poll_votes
  for insert to authenticated
  with check (voter_id = (select auth.uid()) and exists (select 1 from public.polls p where p.id = poll_id));

-------------------------------------------------------------------------------
-- RPCs and the list view
-------------------------------------------------------------------------------
-- Admins save a poll with its 2 to 6 options in one step; returns its id.
create function public.save_poll(
  p_id uuid,
  p_question text,
  p_description text,
  p_targets smallint[],
  p_opens_at timestamptz,
  p_closes_at timestamptz,
  p_published boolean,
  p_options text[]
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
  v_options text[] := array(select btrim(o) from unnest(coalesce(p_options, '{}')) o);
begin
  if not public.is_admin() then
    raise exception 'Only admins can save polls.' using errcode = 'insufficient_privilege';
  end if;
  if cardinality(v_options) not between 2 and 6 or exists (select 1 from unnest(v_options) o where o = '') then
    raise exception 'A poll needs 2 to 6 options.' using errcode = 'check_violation';
  end if;
  if (select count(distinct lower(o)) from unnest(v_options) o) <> cardinality(v_options) then
    raise exception 'Each option must be different.' using errcode = 'check_violation';
  end if;

  if p_id is null then
    insert into public.polls (question, description, target_barangay_ids, opens_at, closes_at, is_published)
    values (btrim(p_question), nullif(btrim(p_description), ''), coalesce(p_targets, '{}'), p_opens_at, p_closes_at, p_published)
    returning id into v_id;
  else
    update public.polls
    set question = btrim(p_question),
        description = nullif(btrim(p_description), ''),
        target_barangay_ids = coalesce(p_targets, '{}'),
        opens_at = p_opens_at,
        closes_at = p_closes_at,
        is_published = p_published
    where id = p_id
    returning id into v_id;
    if v_id is null then
      raise exception 'This poll was not found.' using errcode = 'no_data_found';
    end if;
    delete from public.poll_options where poll_id = v_id;
  end if;

  insert into public.poll_options (poll_id, position, label)
  select v_id, o.n::smallint, o.label
  from unnest(v_options) with ordinality as o(label, n);
  return v_id;
end;
$$;

-- Admins close an open poll now (the only change allowed after votes).
create function public.close_poll_now(p_poll_id uuid)
returns timestamptz
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_poll public.polls%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Only admins can close polls.' using errcode = 'insufficient_privilege';
  end if;
  select * into v_poll from public.polls where id = p_poll_id;
  if not found then
    raise exception 'This poll was not found.' using errcode = 'no_data_found';
  end if;
  if now() >= v_poll.closes_at then
    raise exception 'This poll is closed.' using errcode = 'check_violation';
  end if;
  if now() <= v_poll.opens_at then
    raise exception 'This poll has not opened yet; change its dates instead.' using errcode = 'check_violation';
  end if;
  update public.polls set closes_at = now() where id = p_poll_id;
  return now();
end;
$$;

-- The number of votes in a poll, for admins only (null for everyone else).
create function public.poll_vote_count(p_poll_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case when public.is_admin()
    then (select count(*)::integer from public.poll_votes v where v.poll_id = p_poll_id) end
$$;

-- Totals per option. Admins always; others only for a poll they can see,
-- after they have voted or once the poll has closed. Never lists voters.
create function public.poll_results(p_poll_id uuid)
returns table (option_id uuid, "position" smallint, label text, votes integer, total integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_poll public.polls%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Sign in first.' using errcode = 'insufficient_privilege';
  end if;
  select * into v_poll from public.polls p where p.id = p_poll_id;
  if not found or (
    not public.is_admin()
    and not (v_poll.is_published and (public.is_office_staff() or public.targets_my_barangay(v_poll.target_barangay_ids)))
  ) then
    raise exception 'This poll was not found.' using errcode = 'no_data_found';
  end if;
  if not public.is_admin()
     and now() < v_poll.closes_at
     and not exists (select 1 from public.poll_votes v where v.poll_id = p_poll_id and v.voter_id = auth.uid()) then
    raise exception 'Results appear after you vote or when the poll closes.' using errcode = 'insufficient_privilege';
  end if;
  return query
    select o.id, o.position, o.label,
           (select count(*)::integer from public.poll_votes v where v.option_id = o.id),
           (select count(*)::integer from public.poll_votes v where v.poll_id = p_poll_id)
    from public.poll_options o
    where o.poll_id = p_poll_id
    order by o.position;
end;
$$;

-- Admins only: totals per barangay and option. Barangays with fewer than 3
-- votes in this poll are grouped together (barangay_id and name are null).
create function public.poll_results_by_barangay(p_poll_id uuid)
returns table (barangay_id smallint, barangay_name text, option_id uuid, votes integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not public.is_admin() then
    raise exception 'Only admins can view results by barangay.' using errcode = 'insufficient_privilege';
  end if;
  return query
    with counts as (
      select v.barangay_id as b_id, v.option_id as o_id, count(*)::integer as n
      from public.poll_votes v
      where v.poll_id = p_poll_id
      group by v.barangay_id, v.option_id
    ), sizes as (
      select c.b_id, sum(c.n) as size from counts c group by c.b_id
    ), grouped as (
      select case when s.size >= 3 then c.b_id end as b_id, c.o_id, c.n
      from counts c join sizes s on s.b_id is not distinct from c.b_id
    )
    select g.b_id, b.name, g.o_id, sum(g.n)::integer
    from grouped g
    left join public.barangays b on b.id = g.b_id
    group by g.b_id, b.name, g.o_id
    order by b.name nulls last, g.o_id;
end;
$$;

revoke execute on function public.save_poll(uuid, text, text, smallint[], timestamptz, timestamptz, boolean, text[]) from public, anon;
grant execute on function public.save_poll(uuid, text, text, smallint[], timestamptz, timestamptz, boolean, text[]) to authenticated;
revoke execute on function public.close_poll_now(uuid) from public, anon;
grant execute on function public.close_poll_now(uuid) to authenticated;
revoke execute on function public.poll_vote_count(uuid) from public, anon;
grant execute on function public.poll_vote_count(uuid) to authenticated;
revoke execute on function public.poll_results(uuid) from public, anon;
grant execute on function public.poll_results(uuid) to authenticated;
revoke execute on function public.poll_results_by_barangay(uuid) from public, anon;
grant execute on function public.poll_results_by_barangay(uuid) to authenticated;

-- Runs with the caller's rights, so the polls policy decides what is listed.
create view public.poll_list
with (security_invoker = true)
as
select
  p.id, p.question, p.description, p.target_barangay_ids, p.opens_at, p.closes_at, p.is_published,
  p.created_at, p.updated_at,
  case when now() < p.opens_at then 'upcoming' when now() >= p.closes_at then 'closed' else 'open' end as phase,
  (select count(*)::integer from public.poll_options o where o.poll_id = p.id) as option_count,
  (select v.option_id from public.poll_votes v where v.poll_id = p.id and v.voter_id = (select auth.uid())) as my_option_id,
  public.poll_vote_count(p.id) as vote_count
from public.polls p;

revoke all on public.poll_list from anon, authenticated;
grant select on public.poll_list to authenticated;
