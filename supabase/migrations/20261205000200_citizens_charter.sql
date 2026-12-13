-- Batch 7a: Citizen's Charter (service guide) for each office.
--
-- Rules:
--   * Every signed-in user reads published services with their
--     requirements and steps. Office staff also read their own office's
--     unpublished services. Only admins create, edit, and delete.
--   * Fees are for display only (no payments in this prototype).
--   * The person responsible for a step is a position or unit, never a
--     person's name (data minimization).
--   * Every admin change is written to audit_log (audit_row_change).

-------------------------------------------------------------------------------
-- Office hours and contact numbers
-------------------------------------------------------------------------------
create function public.valid_contact_numbers(p_numbers text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select cardinality(p_numbers) <= 5
     and not exists (
       select 1 from unnest(p_numbers) n
       where n is null or char_length(n) not between 3 and 40 or n !~ '^[0-9(+][0-9 ()+-]*[0-9]$'
     )
$$;

alter table public.offices
  add column office_hours text check (office_hours is null or char_length(btrim(office_hours)) between 3 and 200),
  add column contact_numbers text[] not null default '{}'
    constraint offices_contact_numbers_valid check (public.valid_contact_numbers(contact_numbers));

-------------------------------------------------------------------------------
-- Services, requirements, and steps
-------------------------------------------------------------------------------
create table public.office_services (
  id uuid primary key default gen_random_uuid(),
  office_id smallint not null references public.offices (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 3 and 150 and name !~ '[\r\n]'),
  description text not null check (char_length(btrim(description)) between 10 and 2000),
  who_may_avail text check (who_may_avail is null or char_length(btrim(who_may_avail)) between 3 and 500),
  fee_amount numeric(10, 2) check (fee_amount is null or fee_amount >= 0),
  fee_note text check (fee_note is null or char_length(btrim(fee_note)) between 2 and 300),
  processing_time text check (processing_time is null or char_length(btrim(processing_time)) between 2 and 100),
  is_published boolean not null default false,
  sort_order smallint not null default 0,
  created_by uuid default auth.uid() references public.profiles (id) on delete set null,
  updated_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint office_services_unique_name unique (office_id, name)
);

create index office_services_office_idx on public.office_services (office_id, sort_order, name);

create table public.service_requirements (
  id bigint generated always as identity primary key,
  service_id uuid not null references public.office_services (id) on delete cascade,
  position smallint not null check (position between 1 and 30),
  requirement text not null check (char_length(btrim(requirement)) between 2 and 300),
  where_to_secure text check (where_to_secure is null or char_length(btrim(where_to_secure)) between 2 and 200),
  constraint service_requirements_position unique (service_id, position) deferrable initially deferred
);

create table public.service_steps (
  id bigint generated always as identity primary key,
  service_id uuid not null references public.office_services (id) on delete cascade,
  position smallint not null check (position between 1 and 30),
  client_step text not null check (char_length(btrim(client_step)) between 2 and 500),
  office_action text check (office_action is null or char_length(btrim(office_action)) between 2 and 500),
  step_fee numeric(10, 2) check (step_fee is null or step_fee >= 0),
  duration text check (duration is null or char_length(btrim(duration)) between 2 and 100),
  responsible_unit text check (responsible_unit is null or char_length(btrim(responsible_unit)) between 2 and 150),
  constraint service_steps_position unique (service_id, position) deferrable initially deferred
);

create function public.touch_office_service()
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

create trigger office_services_touch
  before insert or update on public.office_services
  for each row execute function public.touch_office_service();

create trigger office_services_audit after insert or update or delete on public.office_services
  for each row execute function public.audit_row_change();
create trigger service_requirements_audit after insert or update or delete on public.service_requirements
  for each row execute function public.audit_row_change();
create trigger service_steps_audit after insert or update or delete on public.service_steps
  for each row execute function public.audit_row_change();

-------------------------------------------------------------------------------
-- Row Level Security
-------------------------------------------------------------------------------
revoke all on public.office_services, public.service_requirements, public.service_steps from anon, authenticated;
grant select, insert, update, delete on public.office_services, public.service_requirements, public.service_steps
  to authenticated;
alter table public.office_services enable row level security;
alter table public.service_requirements enable row level security;
alter table public.service_steps enable row level security;

create policy office_services_select on public.office_services
  for select to authenticated
  using (
    is_published
    or (select public.is_admin())
    or ((select public.is_office_staff()) and office_id = (select public.my_office_id()))
  );
create policy office_services_admin_insert on public.office_services
  for insert to authenticated with check ((select public.is_admin()));
create policy office_services_admin_update on public.office_services
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy office_services_admin_delete on public.office_services
  for delete to authenticated using ((select public.is_admin()));

-- Requirements and steps follow the visibility of their service (the
-- subquery runs with the caller's RLS on office_services).
create policy service_requirements_select on public.service_requirements
  for select to authenticated
  using (exists (select 1 from public.office_services s where s.id = service_id));
create policy service_requirements_admin_insert on public.service_requirements
  for insert to authenticated with check ((select public.is_admin()));
create policy service_requirements_admin_update on public.service_requirements
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy service_requirements_admin_delete on public.service_requirements
  for delete to authenticated using ((select public.is_admin()));

create policy service_steps_select on public.service_steps
  for select to authenticated
  using (exists (select 1 from public.office_services s where s.id = service_id));
create policy service_steps_admin_insert on public.service_steps
  for insert to authenticated with check ((select public.is_admin()));
create policy service_steps_admin_update on public.service_steps
  for update to authenticated using ((select public.is_admin())) with check ((select public.is_admin()));
create policy service_steps_admin_delete on public.service_steps
  for delete to authenticated using ((select public.is_admin()));

-------------------------------------------------------------------------------
-- Search (published services only; runs with the caller's RLS)
-------------------------------------------------------------------------------
create function public.search_services(p_query text default null, p_office_id smallint default null)
returns table (
  id uuid,
  office_id smallint,
  office_code text,
  office_name text,
  name text,
  description text,
  fee_amount numeric,
  fee_note text,
  processing_time text
)
language sql
stable
security invoker
set search_path = ''
as $$
  with q as (select lower(btrim(coalesce(p_query, ''))) as term)
  select s.id, s.office_id, o.code, o.name, s.name, s.description, s.fee_amount, s.fee_note, s.processing_time
  from public.office_services s
  join public.offices o on o.id = s.office_id
  cross join q
  where s.is_published
    and o.is_active
    and (p_office_id is null or s.office_id = p_office_id)
    and (
      q.term = ''
      or position(q.term in lower(s.name)) > 0
      or position(q.term in lower(s.description)) > 0
      or position(q.term in lower(coalesce(s.who_may_avail, ''))) > 0
      or position(q.term in lower(o.name)) > 0
      or position(q.term in lower(o.code)) > 0
      or exists (
        select 1 from public.service_requirements r
        where r.service_id = s.id and position(q.term in lower(r.requirement)) > 0
      )
    )
  order by o.name, s.sort_order, s.name
  limit 100
$$;

revoke execute on function public.search_services(text, smallint) from public, anon;
grant execute on function public.search_services(text, smallint) to authenticated;

-------------------------------------------------------------------------------
-- Saving a service with its requirements and steps in one transaction
-- (admins only; runs with the caller's RLS). Positions follow the order of
-- the arrays. Returns the service id.
-------------------------------------------------------------------------------
create function public.save_office_service(
  p_service jsonb,
  p_requirements jsonb default '[]',
  p_steps jsonb default '[]'
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid := nullif(p_service ->> 'id', '')::uuid;
begin
  if not public.is_admin() then
    raise exception 'Only admins can edit the Citizen''s Charter' using errcode = 'insufficient_privilege';
  end if;
  if jsonb_typeof(p_requirements) <> 'array' or jsonb_typeof(p_steps) <> 'array' then
    raise exception 'Requirements and steps must be lists' using errcode = 'invalid_parameter_value';
  end if;

  if v_id is null then
    insert into public.office_services
      (office_id, name, description, who_may_avail, fee_amount, fee_note, processing_time, is_published, sort_order)
    values (
      (p_service ->> 'office_id')::smallint,
      btrim(p_service ->> 'name'),
      btrim(p_service ->> 'description'),
      nullif(btrim(p_service ->> 'who_may_avail'), ''),
      nullif(p_service ->> 'fee_amount', '')::numeric,
      nullif(btrim(p_service ->> 'fee_note'), ''),
      nullif(btrim(p_service ->> 'processing_time'), ''),
      coalesce((p_service ->> 'is_published')::boolean, false),
      coalesce(nullif(p_service ->> 'sort_order', '')::smallint, 0)
    )
    returning id into v_id;
  else
    update public.office_services set
      office_id = (p_service ->> 'office_id')::smallint,
      name = btrim(p_service ->> 'name'),
      description = btrim(p_service ->> 'description'),
      who_may_avail = nullif(btrim(p_service ->> 'who_may_avail'), ''),
      fee_amount = nullif(p_service ->> 'fee_amount', '')::numeric,
      fee_note = nullif(btrim(p_service ->> 'fee_note'), ''),
      processing_time = nullif(btrim(p_service ->> 'processing_time'), ''),
      is_published = coalesce((p_service ->> 'is_published')::boolean, false),
      sort_order = coalesce(nullif(p_service ->> 'sort_order', '')::smallint, 0)
    where id = v_id;
    if not found then
      raise exception 'Service not found' using errcode = 'no_data_found';
    end if;
  end if;

  delete from public.service_requirements where service_id = v_id;
  insert into public.service_requirements (service_id, position, requirement, where_to_secure)
  select v_id, r.n::smallint, btrim(r.item ->> 'requirement'), nullif(btrim(r.item ->> 'where_to_secure'), '')
  from jsonb_array_elements(p_requirements) with ordinality as r (item, n);

  delete from public.service_steps where service_id = v_id;
  insert into public.service_steps (service_id, position, client_step, office_action, step_fee, duration, responsible_unit)
  select v_id, s.n::smallint, btrim(s.item ->> 'client_step'), nullif(btrim(s.item ->> 'office_action'), ''),
         nullif(s.item ->> 'step_fee', '')::numeric, nullif(btrim(s.item ->> 'duration'), ''),
         nullif(btrim(s.item ->> 'responsible_unit'), '')
  from jsonb_array_elements(p_steps) with ordinality as s (item, n);

  return v_id;
end;
$$;

revoke execute on function public.save_office_service(jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.save_office_service(jsonb, jsonb, jsonb) to authenticated;
