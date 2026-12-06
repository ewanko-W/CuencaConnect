-- Simulated reports for demos and load testing (fictitious data only).
--
-- * Creates 12 simulated residents (sim-01..sim-12@example.test) that
--   CANNOT sign in (no password), verified, with recorded consent.
-- * Creates 60 reports in English, Filipino, and Taglish across all
--   categories of both report types (Emergency and Community Issue; the
--   template's category sets the type, about half each), spread over the last 14 days around the town center, with
--   realistic statuses (routed, received, in progress, resolved, rejected),
--   routes to the suggested offices of the report's type (several for
--   multi-category reports), a few critical community issues,
--   timelines, routing history, and Confirm/Dispute votes.
-- * Deterministic (fixed random seed) and idempotent: it does nothing if the
--   simulated residents already exist.
-- * Safe for the hosted demo: no known passwords, no real people.
-- * Requires supabase/seed/reference_data.sql (offices and keywords) first.
--
-- Remove everything it created with supabase/seed/remove_simulated_reports.sql.

do $$
declare
  v_landmarks text[] := array[
    'palengke', 'simbahan', 'plaza', 'paaralan', 'barangay hall', 'health center',
    'tulay', 'kanto ng national highway', 'waiting shed', 'basketball court'];
  v_templates text[][] := array[
    -- category, text ("{place}" is replaced with a landmark)
    array['fire', 'May sunog malapit sa {place}, tumawag na kayo ng bumbero!'],
    array['fire', 'There is a fire near the {place}, thick smoke everywhere.'],
    array['fire', 'May usok galing sa likod ng {place}, parang may nasusunog.'],
    array['fire', 'Grass burning near the {place}, still small.'],
    array['flood', 'Bumabaha na sa kalsada malapit sa {place}.'],
    array['flood', 'Flooded street near the {place}, knee-deep water.'],
    array['flood', 'Tumataas ang tubig sa ilog sa may {place}, pls check.'],
    array['medical', 'May matandang walang malay sa {place}, kailangan ng ambulansya.'],
    array['medical', 'Someone fainted near the {place}, they are conscious now.'],
    array['medical', 'Pls help, may sugatan sa {place} after mahulog sa hagdan.'],
    array['crime', 'May nakawan sa tindahan malapit sa {place} kagabi.'],
    array['crime', 'Suspicious persons loitering near the {place} at night.'],
    array['road', 'Malaking lubak sa daan papunta sa {place}.'],
    array['accident', 'Motorcycle accident near the {place}, rider is injured.'],
    array['accident', 'Banggaan ng tricycle at jeep sa {place}.'],
    array['other_emergency', 'May naipit sa gumuhong pader sa {place}, tulong!'],
    array['road', 'Fallen tree branch blocking the road near the {place}.'],
    array['utilities', 'Walang ilaw ang poste malapit sa {place} for three nights.'],
    array['utilities', 'May nakalaylay na kawad ng kuryente sa {place}, delikado.'],
    array['utilities', 'Leaking water pipe near the {place}, sayang ang tubig.'],
    array['utilities', 'Live wire sa {place}, may nakuryente na aso!'],
    array['waste', 'Hindi nakolekta ang basura sa tabi ng {place}.'],
    array['waste', 'Uncollected garbage piling up near the {place}, mabaho na.'],
    array['health_sanitation', 'Stray dogs chasing children near the {place}.'],
    array['health_sanitation', 'Stagnant water sa kanal malapit sa {place}, maraming lamok.'],
    array['other_issue', 'Sirang upuan at bubong sa {place}.'],
    array['other_issue', 'May naipit na pusa sa kanal sa {place}.']
  ];
  v_names text[] := array['Andrea', 'Benjie', 'Carmela', 'Dindo', 'Ellen', 'Ferdie',
                          'Gina', 'Hector', 'Ivy', 'Jomar', 'Karla', 'Lito'];
  v_user uuid;
  v_report uuid;
  v_template text[];
  v_status_roll double precision;
  v_target text;
  v_offices smallint[];
  v_created timestamptz;
  v_barangay smallint;
  v_voter uuid;
  i integer;
  j integer;
begin
  if exists (select 1 from auth.users where email = 'sim-01@example.test') then
    raise notice 'Simulated reports already exist; nothing to do.';
    return;
  end if;
  if not exists (select 1 from public.keywords) then
    raise exception 'Load supabase/seed/reference_data.sql first (offices and keywords).';
  end if;

  perform setseed(0.2026);

  -- Simulated residents (cannot sign in: no password).
  for i in 1..12 loop
    v_user := ('5100' || lpad(i::text, 4, '0') || '-0000-4000-8000-000000000000')::uuid;
    insert into auth.users (
      instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
      raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
      confirmation_token, email_change, email_change_token_new, recovery_token
    ) values (
      '00000000-0000-0000-0000-000000000000', v_user, 'authenticated', 'authenticated',
      'sim-' || lpad(i::text, 2, '0') || '@example.test', '', now(),
      '{"provider":"email","providers":["email"]}'::jsonb,
      jsonb_build_object(
        'display_name', v_names[i] || ' (Simulated)',
        'barangay_id', (1 + floor(random() * 21))::int::text,
        'consent_given', 'true',
        'consent_version', public.current_consent_version()),
      now(), now(), '', '', '', ''
    );
  end loop;
  update public.profiles set verification_status = 'approved'
  where id::text like '5100____-0000-4000-8000-000000000000';

  -- Each simulated resident follows 3 other barangays (residents confirm or
  -- dispute only reports in their own or followed barangays).
  insert into public.followed_barangays (user_id, barangay_id)
  select p.id, f.id
  from public.profiles p
  cross join lateral (
    select b.id from public.barangays b
    where b.id is distinct from p.barangay_id
    order by random() limit 3
  ) f
  where p.id::text like '5100____-0000-4000-8000-000000000000';

  -- Reports.
  for i in 1..60 loop
    j := 1 + floor(random() * array_length(v_templates, 1))::int;
    v_template := array[v_templates[j][1], v_templates[j][2]];
    v_created := now() - (random() * interval '14 days');
    v_user := ('5100' || lpad((1 + floor(random() * 12))::int::text, 4, '0') || '-0000-4000-8000-000000000000')::uuid;

    insert into public.reports
      (client_uuid, reporter_id, report_type, description, lat, lng, gps_accuracy_m, location_source,
       barangay_id, created_at)
    values (
      md5('cuencaconnect-simulated-' || i)::uuid,
      v_user,
      (select k.report_type from public.categories k where k.code = v_template[1]::public.report_category),
      replace(v_template[2], '{place}', v_landmarks[1 + floor(random() * array_length(v_landmarks, 1))::int]),
      13.9094 + (random() - 0.5) * 0.04,
      121.0503 + (random() - 0.5) * 0.04,
      (5 + random() * 40)::real,
      case when random() < 0.8 then 'gps' else 'adjusted' end,
      (1 + floor(random() * 21))::smallint,
      v_created
    )
    returning id, barangay_id into v_report, v_barangay;

    -- Categories: the template's category; road accidents are also medical
    -- (both Emergency categories).
    insert into public.report_categories (report_id, category, position)
    values (v_report, v_template[1]::public.report_category, 1);
    if v_template[1] = 'accident' then
      insert into public.report_categories (report_id, category, position) values (v_report, 'medical', 2);
    end if;
    -- The suggested offices (of the report's type), or the MDRRMO for an
    -- emergency and the Engineering Office for a community issue.
    select coalesce(nullif(r.suggested_office_ids, '{}'),
                    case when r.report_type = 'emergency' then array[1]::smallint[] else array[5]::smallint[] end)
      into v_offices
    from public.reports r where r.id = v_report;

    -- Status: 35% new, 15% routed, 15% received, 10% in progress, 20% resolved, 5% rejected.
    v_status_roll := random();
    v_target := case
      when v_status_roll < 0.35 then 'submitted'
      when v_status_roll < 0.50 then 'routed'
      when v_status_roll < 0.65 then 'acknowledged'
      when v_status_roll < 0.75 then 'in_progress'
      when v_status_roll < 0.95 then 'resolved'
      else 'rejected'
    end;

    if v_target = 'rejected' then
      perform set_config('cc.status_note', 'Not an incident that the municipality handles (simulated).', true);
      update public.reports
        set review_status = 'rejected', reviewed_at = v_created + interval '30 minutes',
            review_reason = 'Not an incident that the municipality handles (simulated).'
        where id = v_report;
      insert into public.report_route_history (report_id, event, from_status, to_status, note, created_at)
      values (v_report, 'rejected', 'pending', 'rejected', 'Not an incident that the municipality handles (simulated).',
              v_created + interval '30 minutes');
    elsif v_target <> 'submitted' then
      insert into public.report_routes (report_id, office_id, routed_at)
      select v_report, o, v_created + interval '20 minutes' from unnest(v_offices) o;
      perform set_config('cc.status_note', 'Sent to ' ||
        (select string_agg(name, ', ' order by name) from public.offices where id = any (v_offices)) || '.', true);
      update public.reports set review_status = 'accepted', reviewed_at = v_created + interval '20 minutes'
      where id = v_report;
      insert into public.report_route_history (report_id, office_id, event, from_status, to_status, note, created_at)
      select v_report, null, 'accepted', 'pending', 'accepted', null, v_created + interval '20 minutes'
      union all
      select v_report, o, 'routed', null, 'new', 'Simulated routing', v_created + interval '20 minutes'
      from unnest(v_offices) o;

      if v_target in ('acknowledged', 'in_progress', 'resolved') then
        perform set_config('cc.status_note', 'The office received the report.', true);
        update public.report_routes set status = 'acknowledged' where report_id = v_report;
      end if;
      if v_target in ('in_progress', 'resolved') then
        perform set_config('cc.status_note', 'A team is working on it.', true);
        update public.report_routes set status = 'in_progress' where report_id = v_report;
      end if;
      if v_target = 'resolved' then
        perform set_config('cc.status_note', 'Resolved (simulated).', true);
        update public.report_routes set status = 'resolved' where report_id = v_report;
      end if;
    end if;
    perform set_config('cc.status_note', '', true);

    -- Spread the timeline after the report time (one step every ~2 hours).
    update public.report_status_history h
      set created_at = v_created + (h.id - (select min(id) from public.report_status_history where report_id = v_report))
                                   * interval '2 hours'
    where h.report_id = v_report;

    -- Votes on open reports (75% confirm) from other simulated residents
    -- whose own or followed barangays include the report's barangay.
    if v_target not in ('resolved', 'rejected') then
      for j in 1..12 loop
        v_voter := ('5100' || lpad(j::text, 4, '0') || '-0000-4000-8000-000000000000')::uuid;
        continue when v_voter = v_user;
        continue when not (v_barangay = any (public.user_barangay_ids(v_voter)));
        continue when random() > 0.8;
        insert into public.report_votes (report_id, voter_id, vote)
        values (v_report, v_voter, case when random() < 0.75 then 'confirm' else 'dispute' end::public.vote_type)
        on conflict do nothing;
      end loop;
    end if;
  end loop;

  raise notice 'Created 12 simulated residents and 60 simulated reports.';
end;
$$;
