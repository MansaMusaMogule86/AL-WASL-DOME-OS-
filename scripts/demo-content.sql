-- =============================================================================
-- DEMO sample content for a DEMO organization (rule 12): customers, memberships, packages, guardians, bookings
-- (past, today, upcoming), games, teams, a league with results, a ticketed event and a party.
--
-- Runs exactly like the app: role `authenticated` with the DEMO owner's aal2 claims, so every write goes through the
-- same functions, policies, booking engine and audit trail. Refuses to run on a non-DEMO organization and does nothing
-- if the organization already has DEMO customers (idempotent). All names start with "DEMO"; phones are +97150000xxxx.
-- Usage: psql "$ADMIN_DATABASE_URL" -v ON_ERROR_STOP=1 -f scripts/demo-content.sql   (slug below)
-- =============================================================================
do $demo$
declare
  v_slug  constant text := 'demo-al-wasl-dome';
  v_org   uuid; v_owner uuid; v_demo boolean;
  d0      date := (now() at time zone 'Asia/Dubai')::date;
  p1 uuid; p2 uuid; p3 uuid; full_dome uuid; outdoor uuid; party uuid;
  c uuid[] := '{}'; v uuid; v2 uuid; i int;
  gold uuid; silver uuid; m uuid; pk uuid; pkg uuid;
  t uuid[] := '{}'; lg uuid; mt record; g uuid; ev uuid; tt uuid; b uuid;
  names text[] := array['DEMO Ahmed Al Mansoori','DEMO Sara Haddad','DEMO Omar Khalil','DEMO Fatima Noor',
                        'DEMO James Carter','DEMO Priya Nair','DEMO Yousef Al Zaabi','DEMO Layla Hassan',
                        'DEMO Lucas Silva','DEMO Mariam Al Shamsi','DEMO Adam Al Shamsi','DEMO Noah Carter'];
  teams text[] := array['DEMO Desert Falcons','DEMO Marina Strikers','DEMO Jumeirah United','DEMO Creek Rovers'];
  colors text[] := array['#C8A24A','#1E6FB8','#2E8B57','#B23A48'];
  at_ timestamptz;
begin
  select id, is_demo into v_org, v_demo from app.organizations where slug = v_slug;
  if v_org is null then raise exception 'organization % not found', v_slug; end if;
  if not v_demo then raise exception 'refusing: % is not a DEMO organization', v_slug; end if;
  if exists (select 1 from app.customers where organization_id = v_org and full_name like 'DEMO %') then
    raise notice 'DEMO content already present — nothing to do'; return;
  end if;
  select m2.user_id into v_owner from app.organization_members m2 join app.roles r on r.id = m2.role_id
   where m2.organization_id = v_org and r.key = 'owner' and m2.status = 'active' order by m2.created_at limit 1;
  select id into p1 from app.facility_resources where organization_id = v_org and code = 'PITCH-1';
  select id into p2 from app.facility_resources where organization_id = v_org and code = 'PITCH-2';
  select id into p3 from app.facility_resources where organization_id = v_org and code = 'PITCH-3';
  select id into full_dome from app.facility_resources where organization_id = v_org and code = 'FULL-DOME';
  select id into outdoor from app.facility_resources where organization_id = v_org and code = 'OUTDOOR-5';
  select id into party from app.facility_resources where organization_id = v_org and code = 'PARTY';

  -- act as the DEMO owner, exactly like a request through withRls()
  execute 'set local role authenticated';
  perform set_config('request.jwt.claims', json_build_object('sub', v_owner, 'aal', 'aal2', 'role', 'authenticated')::text, true);
  perform set_config('app.request_id', 'demo-content', true);

  -- ------------------------------------------------------------- customers
  for i in 1..array_length(names, 1) loop
    insert into app.customers (organization_id, full_name, phone, email, notes, marketing_consent, consent_at, created_by)
    values (v_org, names[i], case when i <= 10 then '+9715000001' || lpad(i::text, 2, '0') end,
            case when i <= 10 then 'demo' || i || '@example.com' end,
            case when i = 1 then 'DEMO regular — Tuesday evenings' end, i % 2 = 0, case when i % 2 = 0 then now() end, v_owner)
    returning id into v;
    c := c || v;
  end loop;
  -- guardians: parents → children
  insert into app.customer_guardians (organization_id, guardian_id, dependent_id, relation, created_by)
  values (v_org, c[10], c[11], 'parent', v_owner), (v_org, c[5], c[12], 'parent', v_owner);

  -- --------------------------------------------------------- memberships
  insert into app.membership_plans (organization_id, name_en, name_ar, billing_period, price_minor, booking_window_days,
                                    free_hours_per_month, guest_passes_per_month, member_only_games, party_priority, perks_note, color)
  values (v_org, 'DEMO Gold', 'ذهبي (تجريبي)', 'monthly', 75000, 14, 2, 2, true, true, 'DEMO priority booking + member nights', '#C8A24A')
  returning id into gold;
  insert into app.membership_plans (organization_id, name_en, name_ar, billing_period, price_minor, booking_window_days,
                                    free_hours_per_month, guest_passes_per_month, member_only_games, party_priority, perks_note, color)
  values (v_org, 'DEMO Silver', 'فضي (تجريبي)', 'monthly', 40000, 7, 1, 1, false, false, 'DEMO one free hour a month', '#9AA4B2')
  returning id into silver;
  m := app.issue_membership(c[1], gold, d0 - 10);
  perform app.link_membership_card(m, '04A1B2C3D4E5F6');
  perform app.use_membership_perk(m, 'free_hour', 1, 'DEMO free hour used');
  perform app.issue_membership(c[2], gold, d0 - 3);
  perform app.issue_membership(c[3], silver, d0 - 20);
  perform app.issue_membership(c[6], silver, d0);

  -- ------------------------------------------------------------ packages
  insert into app.package_products (organization_id, name_en, name_ar, kind, sessions, valid_days, price_minor)
  values (v_org, 'DEMO 10 pitch hours', '10 ساعات ملعب (تجريبي)', 'pitch_hours', 10, 90, 400000) returning id into pkg;
  pk := app.sell_package(c[4], pkg, d0 - 5);
  perform app.redeem_package(pk, 2, 'DEMO two hours played');
  perform app.sell_package(c[9], pkg, d0);

  -- ------------------------------------------------------------- bookings
  -- history (yesterday / two days ago): completed and one no-show
  for i in 1..2 loop
    at_ := ((d0 - i) + time '19:00') at time zone 'Asia/Dubai';
    b := app.create_booking(p1, at_, at_ + interval '1 hour', 'customer', 'reception', null, null, names[i], '+9715000001' || lpad(i::text, 2, '0'),
                            'DEMO past booking', 'DEMO history entry');
    perform app.transition_booking(b, 'completed');
    at_ := ((d0 - i) + time '20:00') at time zone 'Asia/Dubai';
    b := app.create_booking(p2, at_, at_ + interval '90 minutes', 'customer', 'phone', null, null, names[i + 4], null,
                            'DEMO past booking', 'DEMO history entry');
    perform app.transition_booking(b, case when i = 1 then 'no_show' else 'completed' end);
  end loop;
  -- today (only slots still ahead) and the next six days
  for i in 0..6 loop
    foreach v in array array[p1, p2, p3, outdoor] loop
      at_ := ((d0 + i) + case v when p1 then time '18:00' when p2 then time '17:00' when p3 then time '19:00' else time '16:00' end)
             at time zone 'Asia/Dubai';
      if at_ > now() + interval '10 minutes' then
        perform app.create_booking(v, at_, at_ + case when v = p2 then interval '90 minutes' else interval '1 hour' end,
                                   'customer', case when i % 3 = 0 then 'phone' else 'reception' end, null, null,
                                   names[1 + (i * 4 + array_position(array[p1, p2, p3, outdoor], v)) % 10],
                                   '+9715000001' || lpad((1 + (i * 4 + array_position(array[p1, p2, p3, outdoor], v)) % 10)::text, 2, '0'),
                                   'DEMO booking', null);
      end if;
    end loop;
    at_ := ((d0 + i) + time '20:00') at time zone 'Asia/Dubai';
    if i between 1 and 6 then
      perform app.create_booking(p1, at_, at_ + interval '90 minutes', 'customer', 'reception', null, null,
                                 'DEMO Corporate league night', '+971500000150', 'DEMO corporate booking', null);
    end if;
    if i in (2, 4) then
      at_ := ((d0 + i) + time '22:00') at time zone 'Asia/Dubai';
      perform app.create_booking(full_dome, at_, at_ + interval '90 minutes', 'customer', 'reception', null, null,
                                 'DEMO Full dome 9-a-side', '+971500000151', 'DEMO full dome', null);
    end if;
  end loop;

  -- ------------------------------------------------------------------ teams
  for i in 1..4 loop
    insert into app.teams (organization_id, name, short_name, category, captain_name, captain_phone, color, created_by)
    values (v_org, teams[i], upper(left(split_part(teams[i], ' ', 2), 3)), case when i = 4 then 'corporate' else 'community' end,
            'DEMO Captain ' || i, '+97150000020' || i, colors[i], v_owner)
    returning id into v;
    t := t || v;
    insert into app.team_members (organization_id, team_id, player_name, shirt_number, role)
    select v_org, v, 'DEMO Player ' || i || '-' || n, n, case when n = 1 then 'captain' else 'player' end
      from generate_series(1, 7) n;
  end loop;

  -- ------------------------------------------------------- league + results
  insert into app.competitions (organization_id, name, format, season_label, starts_on, entry_fee_minor, created_by)
  values (v_org, 'DEMO Winter League', 'league', 'Winter 2026', d0 - 7, 150000, v_owner) returning id into lg;
  insert into app.competition_teams (organization_id, competition_id, team_id, seed)
  select v_org, lg, t[n], n from generate_series(1, 4) n;
  perform app.generate_fixtures(lg);
  i := 0;
  for mt in select id, home_team_id, away_team_id from app.matches where competition_id = lg and round = 1 order by match_no loop
    i := i + 1;
    perform app.record_match_result(mt.id, (case when i = 1 then 3 else 1 end)::smallint, (case when i = 1 then 1 else 1 end)::smallint);
    insert into app.match_events (organization_id, match_id, team_id, player_name, kind, minute, created_by)
    values (v_org, mt.id, mt.home_team_id, 'DEMO Player ' || array_position(t, mt.home_team_id) || '-9', 'goal', 12, v_owner);
  end loop;
  i := 0;
  for mt in select id from app.matches where competition_id = lg and round = 2 order by match_no loop
    i := i + 1;
    perform app.schedule_match(mt.id, outdoor, ((d0 + 2) + case i when 1 then time '18:00' else time '19:30' end) at time zone 'Asia/Dubai');
  end loop;

  -- ------------------------------------------------------------------ games
  g := app.create_game(p2, ((d0 + 1) + time '20:00') at time zone 'Asia/Dubai', ((d0 + 1) + time '21:00') at time zone 'Asia/Dubai',
                       'DEMO Open 6-a-side', '6v6', 'open', 12, 4000, 'DEMO Organizer Hamad', '+971500000300', 'DEMO pickup game');
  for i in 1..9 loop perform app.register_game_player(g, names[1 + (i - 1) % 10], '+9715000001' || lpad(i::text, 2, '0')); end loop;
  g := app.create_game(p3, ((d0 + 3) + time '21:00') at time zone 'Asia/Dubai', ((d0 + 3) + time '22:00') at time zone 'Asia/Dubai',
                       'DEMO Intermediate night', '6v6', 'intermediate', 12, 4500, null, null, null);
  for i in 3..8 loop perform app.register_game_player(g, names[i], '+9715000001' || lpad(i::text, 2, '0')); end loop;
  g := app.create_game(p2, ((d0 + 5) + time '19:00') at time zone 'Asia/Dubai', ((d0 + 5) + time '20:00') at time zone 'Asia/Dubai',
                       'DEMO Gold members night', '6v6', 'open', 12, 0, null, null, 'DEMO member-only game');
  perform app.set_game_members_only(g, true);
  perform app.register_game_player(g, names[1], '+971500000101');
  perform app.register_game_player(g, names[2], '+971500000102');

  -- ---------------------------------------------------------------- event
  insert into app.events (organization_id, title, kind, description, starts_at, ends_at, capacity, is_ticketed,
                          organizer_name, organizer_phone, created_by)
  values (v_org, 'DEMO Family Football Day', 'community', 'DEMO open day: kids skills, 5-a-side cup, food trucks.',
          ((d0 + 6) + time '10:00') at time zone 'Asia/Dubai', ((d0 + 6) + time '13:00') at time zone 'Asia/Dubai',
          300, true, 'DEMO Events team', '+971500000400', v_owner)
  returning id into ev;
  insert into app.event_ticket_types (organization_id, event_id, name, price_minor, quantity)
  values (v_org, ev, 'DEMO General', 2500, 250) returning id into tt;
  insert into app.event_ticket_types (organization_id, event_id, name, price_minor, quantity)
  values (v_org, ev, 'DEMO Kids (free)', 0, 50);
  perform app.add_event_resource(ev, p1);
  perform app.add_event_resource(ev, p3);
  perform app.transition_event(ev, 'published');
  perform app.issue_event_tickets(tt, 4, names[5], '+971500000105');
  perform app.issue_event_tickets(tt, 2, names[8], '+971500000108');

  -- ---------------------------------------------------------------- party
  insert into app.party_packages (organization_id, name_en, name_ar, duration_minutes, max_guests, inclusions, price_minor)
  values (v_org, 'DEMO Birthday Classic', 'عيد ميلاد كلاسيك (تجريبي)', 120, 25, 'DEMO pitch hour, coach games, party area', 150000)
  returning id into v2;
  perform app.create_party(party, ((d0 + 4) + time '15:00') at time zone 'Asia/Dubai', v2, null, names[10], '+971500000110',
                           'DEMO Adam', 9, 18, 'DEMO chocolate cake, football theme');
end $demo$;
