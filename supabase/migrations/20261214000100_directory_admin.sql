-- Directory administration.
--
--   * offices stays the single source of the responding offices in the
--     directory. Admins edit only the name, hotline, contact information,
--     and the active flag, through update_office(). The office code and
--     report type (handles_type) are never edited here: routing and report
--     types depend on them. Signed-in users keep a column-level UPDATE grant
--     only for the Citizen's Charter fields (office hours, contact numbers)
--     and handles_categories, so the API cannot bypass update_office().
--   * An office that still has open reports cannot be deactivated.
--   * directory_contacts holds other numbers for the directory (municipal
--     hall, barangay halls, hospitals, utilities). They are not offices, so
--     they never appear in the office picker or in routing. Signed-in users
--     read active rows; admins write only through RPCs, which are audited.

-------------------------------------------------------------------------------
-- Offices: no direct edits of name, hotline, contact_info, is_active, code,
-- or handles_type through the API
-------------------------------------------------------------------------------
revoke update on public.offices from authenticated;
grant update (office_hours, contact_numbers, handles_categories) on public.offices to authenticated;

-- update_office() writes its own audit row with only the changed fields, so
-- the generic row audit skips that one update (transaction-local setting).
drop trigger offices_audit on public.offices;
create trigger offices_audit after insert or update or delete on public.offices
  for each row
  when (coalesce(current_setting('cc.office_audit', true), '') <> 'update_office')
  execute function public.audit_row_change();

-- Open = a route that was not removed and is still being worked on, on a
-- report that is not closed.
create function public.office_open_route_count(p_office_id smallint)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::int
  from public.report_routes rr
  join public.reports r on r.id = rr.report_id
  where rr.office_id = p_office_id
    and rr.removed_at is null
    and rr.status in ('new', 'acknowledged', 'in_progress')
    and r.status not in ('resolved', 'rejected', 'duplicate')
$$;

revoke execute on function public.office_open_route_count(smallint) from public, anon, authenticated;

-- A phone number as shown in the directory: digits, spaces, ( ) + -.
create function public.valid_directory_phone(p_phone text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p_phone is not null
     and char_length(p_phone) between 3 and 40
     and p_phone ~ '^[0-9(+][0-9 ()+-]*[0-9]$'
$$;

create function public.update_office(
  p_office_id smallint,
  p_name text,
  p_hotline text,
  p_contact_info text,
  p_is_active boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.offices%rowtype;
  v_name text := btrim(coalesce(p_name, ''));
  v_hotline text := nullif(btrim(coalesce(p_hotline, '')), '');
  v_contact text := nullif(btrim(coalesce(p_contact_info, '')), '');
  v_old_json jsonb := '{}';
  v_new_json jsonb := '{}';
begin
  if not public.is_admin() then
    raise exception 'Only admins can edit the directory' using errcode = 'insufficient_privilege';
  end if;
  if p_is_active is null then
    raise exception 'Choose whether the office is active' using errcode = 'invalid_parameter_value';
  end if;

  select * into v_old from public.offices where id = p_office_id for update;
  if not found then
    raise exception 'Office not found' using errcode = 'no_data_found';
  end if;

  if char_length(v_name) not between 2 and 120 or v_name ~ '[[:cntrl:]]' then
    raise exception 'The office name must be 2 to 120 characters.' using errcode = 'invalid_parameter_value';
  end if;
  if v_hotline is not null and not public.valid_directory_phone(v_hotline) then
    raise exception 'Enter the hotline as a phone number of at most 40 characters (digits, spaces, and ( ) + - only).'
      using errcode = 'invalid_parameter_value';
  end if;
  if v_contact is not null and (char_length(v_contact) > 500 or v_contact ~ '[\x01-\x09\x0B-\x1F\x7F]') then
    raise exception 'The contact information must be at most 500 characters.' using errcode = 'invalid_parameter_value';
  end if;
  if exists (select 1 from public.offices where lower(name) = lower(v_name) and id <> p_office_id) then
    raise exception 'Another office already has this name.' using errcode = 'unique_violation';
  end if;
  if v_old.is_active and not p_is_active and public.office_open_route_count(p_office_id) > 0 then
    raise exception 'This office still has open reports. Resolve, return, or remove them first.'
      using errcode = 'object_not_in_prerequisite_state';
  end if;

  if v_old.name is distinct from v_name then
    v_old_json := v_old_json || jsonb_build_object('name', v_old.name);
    v_new_json := v_new_json || jsonb_build_object('name', v_name);
  end if;
  if v_old.hotline is distinct from v_hotline then
    v_old_json := v_old_json || jsonb_build_object('hotline', v_old.hotline);
    v_new_json := v_new_json || jsonb_build_object('hotline', v_hotline);
  end if;
  if v_old.contact_info is distinct from v_contact then
    v_old_json := v_old_json || jsonb_build_object('contact_info', v_old.contact_info);
    v_new_json := v_new_json || jsonb_build_object('contact_info', v_contact);
  end if;
  if v_old.is_active is distinct from p_is_active then
    v_old_json := v_old_json || jsonb_build_object('is_active', v_old.is_active);
    v_new_json := v_new_json || jsonb_build_object('is_active', p_is_active);
  end if;
  if v_new_json = '{}'::jsonb then
    return; -- nothing changed
  end if;

  perform set_config('cc.office_audit', 'update_office', true);
  update public.offices
  set name = v_name, hotline = v_hotline, contact_info = v_contact, is_active = p_is_active, updated_at = now()
  where id = p_office_id;
  perform set_config('cc.office_audit', '', true);

  perform public.write_audit('offices.edited', 'offices', p_office_id::text,
    v_old_json || jsonb_build_object('code', v_old.code),
    v_new_json || jsonb_build_object('code', v_old.code));
end;
$$;

revoke execute on function public.update_office(smallint, text, text, text, boolean) from public, anon;
grant execute on function public.update_office(smallint, text, text, text, boolean) to authenticated;

-------------------------------------------------------------------------------
-- Other directory contacts (not offices; never routed)
-------------------------------------------------------------------------------
create table public.directory_contacts (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 2 and 120 and name !~ '[[:cntrl:]]'),
  category text not null
    check (category in ('emergency', 'government', 'barangay', 'health', 'utility', 'other')),
  phone text not null check (public.valid_directory_phone(phone)),
  address text check (address is null or (char_length(btrim(address)) between 2 and 300 and address !~ '[[:cntrl:]]')),
  is_active boolean not null default true,
  sort_order smallint not null default 100 check (sort_order between 0 and 999),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

comment on table public.directory_contacts is
  'Directory numbers that are not responding offices (municipal hall, barangay halls, hospitals, utilities). Never used for routing.';

create index directory_contacts_order_idx on public.directory_contacts (sort_order, name);

create trigger directory_contacts_touch_updated_at
  before update on public.directory_contacts
  for each row execute function public.touch_updated_at();

revoke all on public.directory_contacts from anon, authenticated;
grant select on public.directory_contacts to authenticated;
alter table public.directory_contacts enable row level security;

create policy directory_contacts_select on public.directory_contacts
  for select to authenticated
  using (is_active or (select public.is_admin()));

-- Adds a contact (p_id null) or edits one; returns its id.
create function public.save_directory_contact(
  p_id uuid,
  p_name text,
  p_category text,
  p_phone text,
  p_address text,
  p_sort_order smallint
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.directory_contacts%rowtype;
  v_row public.directory_contacts%rowtype;
  v_name text := btrim(coalesce(p_name, ''));
  v_phone text := btrim(coalesce(p_phone, ''));
  v_address text := nullif(btrim(coalesce(p_address, '')), '');
begin
  if not public.is_admin() then
    raise exception 'Only admins can edit the directory' using errcode = 'insufficient_privilege';
  end if;
  if char_length(v_name) not between 2 and 120 or v_name ~ '[[:cntrl:]]' then
    raise exception 'The contact name must be 2 to 120 characters.' using errcode = 'invalid_parameter_value';
  end if;
  if p_category is null or p_category not in ('emergency', 'government', 'barangay', 'health', 'utility', 'other') then
    raise exception 'Choose a category for the contact.' using errcode = 'invalid_parameter_value';
  end if;
  if not public.valid_directory_phone(v_phone) then
    raise exception 'Enter the phone number with 3 to 40 characters (digits, spaces, and ( ) + - only).'
      using errcode = 'invalid_parameter_value';
  end if;
  if v_address is not null and (char_length(v_address) not between 2 and 300 or v_address ~ '[[:cntrl:]]') then
    raise exception 'The address must be at most 300 characters.' using errcode = 'invalid_parameter_value';
  end if;
  if p_sort_order is null or p_sort_order not between 0 and 999 then
    raise exception 'The order must be a whole number from 0 to 999.' using errcode = 'invalid_parameter_value';
  end if;

  if p_id is null then
    insert into public.directory_contacts (name, category, phone, address, sort_order)
    values (v_name, p_category, v_phone, v_address, p_sort_order)
    returning * into v_row;
    perform public.write_audit('directory_contacts.created', 'directory_contacts', v_row.id::text,
      null, to_jsonb(v_row) - 'created_at' - 'updated_at');
  else
    select * into v_old from public.directory_contacts where id = p_id for update;
    if not found then
      raise exception 'Contact not found' using errcode = 'no_data_found';
    end if;
    update public.directory_contacts
    set name = v_name, category = p_category, phone = v_phone, address = v_address, sort_order = p_sort_order
    where id = p_id
    returning * into v_row;
    perform public.write_audit('directory_contacts.updated', 'directory_contacts', v_row.id::text,
      to_jsonb(v_old) - 'created_at' - 'updated_at', to_jsonb(v_row) - 'created_at' - 'updated_at');
  end if;
  return v_row.id;
end;
$$;

create function public.set_directory_contact_active(p_id uuid, p_is_active boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old boolean;
begin
  if not public.is_admin() then
    raise exception 'Only admins can edit the directory' using errcode = 'insufficient_privilege';
  end if;
  if p_is_active is null then
    raise exception 'Choose whether the contact is active' using errcode = 'invalid_parameter_value';
  end if;
  select is_active into v_old from public.directory_contacts where id = p_id for update;
  if not found then
    raise exception 'Contact not found' using errcode = 'no_data_found';
  end if;
  if v_old = p_is_active then
    return;
  end if;
  update public.directory_contacts set is_active = p_is_active where id = p_id;
  perform public.write_audit(
    case when p_is_active then 'directory_contacts.activated' else 'directory_contacts.deactivated' end,
    'directory_contacts', p_id::text,
    jsonb_build_object('is_active', v_old), jsonb_build_object('is_active', p_is_active));
end;
$$;

create function public.delete_directory_contact(p_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old public.directory_contacts%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Only admins can edit the directory' using errcode = 'insufficient_privilege';
  end if;
  delete from public.directory_contacts where id = p_id returning * into v_old;
  if not found then
    raise exception 'Contact not found' using errcode = 'no_data_found';
  end if;
  perform public.write_audit('directory_contacts.deleted', 'directory_contacts', p_id::text,
    to_jsonb(v_old) - 'created_at' - 'updated_at', null);
end;
$$;

revoke execute on function public.save_directory_contact(uuid, text, text, text, text, smallint) from public, anon;
revoke execute on function public.set_directory_contact_active(uuid, boolean) from public, anon;
revoke execute on function public.delete_directory_contact(uuid) from public, anon;
revoke execute on function public.valid_directory_phone(text) from public, anon;
grant execute on function public.save_directory_contact(uuid, text, text, text, text, smallint) to authenticated;
grant execute on function public.set_directory_contact_active(uuid, boolean) to authenticated;
grant execute on function public.delete_directory_contact(uuid) to authenticated;
grant execute on function public.valid_directory_phone(text) to authenticated;
