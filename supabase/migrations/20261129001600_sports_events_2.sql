-- =============================================================================
-- Sports & events, part 2 (D-051): match events and player statistics, group stage + knockout competitions, and the
-- game-organizer portal (organizers request games; staff approve, which books the pitch through the engine).
-- Builds on migration 1500. Money stays recorded-only.
-- =============================================================================

-- ------------------------------------------------------------- permissions
insert into app.permissions (key, module, description_en, description_ar, is_sensitive) values
  ('organizer.portal', 'sports', 'Game organizer portal: request games and run registrations for own games',
                                 'بوابة منظمي المباريات: طلب مباريات وإدارة تسجيل اللاعبين في مبارياتهم', false);
insert into app.role_permissions (role_id, permission_key)
select id, 'organizer.portal' from app.roles where organization_id is null and key = 'organizer';

-- Organizers (non-staff) may now be invited; every other non-staff role still may not.
create or replace function app_private.guard_role_assignment()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_role record;
  v_old_role_key text;
  v_is_owner_change boolean := false;
begin
  select id, organization_id, key, is_staff into v_role from app.roles where id = new.role_id;
  if v_role.organization_id is not null and v_role.organization_id <> new.organization_id then
    raise exception 'role % does not belong to organization %', new.role_id, new.organization_id
      using errcode = '23503';
  end if;

  if tg_table_name = 'organization_invitations' and not v_role.is_staff and v_role.key <> 'organizer' then
    raise exception 'invitations are for staff roles and game organizers only' using errcode = '22023';
  end if;

  if current_user = 'authenticated' then
    if tg_op = 'UPDATE' and tg_table_name = 'organization_members' then
      if old.user_id = app_private.current_user_id()
         and (new.role_id is distinct from old.role_id or new.status is distinct from old.status) then
        raise exception 'members cannot change their own role or status' using errcode = '42501';
      end if;
      select key into v_old_role_key from app.roles where id = old.role_id;
      v_is_owner_change := (v_old_role_key = 'owner' and (new.role_id <> old.role_id or new.status <> old.status));
    end if;
    if v_role.key = 'owner' and (tg_op = 'INSERT' or new.role_id is distinct from old.role_id) then
      v_is_owner_change := true;
    end if;
    if v_is_owner_change and not app_private.has_permission(new.organization_id, 'organization.ownership') then
      raise exception 'only owners may grant or revoke the owner role' using errcode = '42501';
    end if;
  end if;
  return new;
end $$;

-- =============================================================== match events
create table app.match_events (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  match_id        uuid not null,
  team_id         uuid not null,
  member_id       uuid,
  player_name     text not null check (length(trim(player_name)) between 1 and 120),
  kind            text not null check (kind in ('goal','own_goal','assist','yellow','red')),
  minute          smallint check (minute between 0 and 130),
  removed_at      timestamptz,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, match_id) references app.matches(organization_id, id),
  foreign key (organization_id, team_id) references app.teams(organization_id, id),
  foreign key (organization_id, member_id) references app.team_members(organization_id, id)
);
create index match_events_match_idx on app.match_events (match_id) where removed_at is null;

-- The team must play in the match, the player must belong to that team, and recorded goals can never exceed the score.
create or replace function app_private.guard_match_event()
returns trigger language plpgsql security definer set search_path = '' as $$
declare m app.matches; v_member app.team_members; v_goals int; v_score int;
begin
  select * into m from app.matches where id = new.match_id;
  if new.team_id is distinct from m.home_team_id and new.team_id is distinct from m.away_team_id then
    raise exception 'the team does not play in this match' using errcode = 'AW053';
  end if;
  if new.member_id is not null then
    select * into v_member from app.team_members where id = new.member_id;
    if v_member.team_id <> new.team_id then raise exception 'the player is not in this team' using errcode = 'AW053'; end if;
    new.player_name := v_member.player_name;
  end if;
  if new.removed_at is null and new.kind in ('goal','own_goal') and m.home_score is not null then
    -- goals credited to the scoring side: own goals count for the opponent
    select count(*) into v_goals from (
      select case when e.kind = 'goal' then e.team_id
                  else case when e.team_id = m.home_team_id then m.away_team_id else m.home_team_id end end as side
        from app.match_events e where e.match_id = m.id and e.removed_at is null and e.kind in ('goal','own_goal')
          and e.id is distinct from new.id
      union all
      select case when new.kind = 'goal' then new.team_id
                  else case when new.team_id = m.home_team_id then m.away_team_id else m.home_team_id end end) s
     where s.side = case when new.kind = 'goal' then new.team_id
                         else case when new.team_id = m.home_team_id then m.away_team_id else m.home_team_id end end;
    v_score := case when (case when new.kind = 'goal' then new.team_id
                               else case when new.team_id = m.home_team_id then m.away_team_id else m.home_team_id end end) = m.home_team_id
                    then m.home_score else m.away_score end;
    if v_goals > v_score then raise exception 'more goals than the recorded score' using errcode = 'AW053'; end if;
  end if;
  return new;
end $$;
create trigger match_events_guard before insert or update on app.match_events
  for each row execute function app_private.guard_match_event();

-- Player statistics per competition (derived).
create view app.competition_player_stats with (security_invoker = true) as
select e.organization_id, m.competition_id, e.team_id, t.name as team_name,
       coalesce(e.member_id::text, lower(trim(e.player_name))) as player_key,
       max(e.player_name) as player_name,
       count(*) filter (where e.kind = 'goal')::int as goals,
       count(*) filter (where e.kind = 'assist')::int as assists,
       count(*) filter (where e.kind = 'yellow')::int as yellow_cards,
       count(*) filter (where e.kind = 'red')::int as red_cards,
       count(*) filter (where e.kind = 'own_goal')::int as own_goals
  from app.match_events e
  join app.matches m on m.id = e.match_id
  join app.teams t on t.id = e.team_id
 where e.removed_at is null
 group by e.organization_id, m.competition_id, e.team_id, t.name, coalesce(e.member_id::text, lower(trim(e.player_name)));

-- ========================================================= group + knockout
alter table app.competitions drop constraint competitions_format_check;
alter table app.competitions add constraint competitions_format_check check (format in ('league','knockout','group_knockout'));
alter table app.competitions
  add column group_count smallint check (group_count between 2 and 8),
  add column advance_per_group smallint not null default 2 check (advance_per_group between 1 and 2),
  add constraint competitions_groups_check check ((format = 'group_knockout') = (group_count is not null));
alter table app.competition_teams add column group_label char(1) check (group_label between 'A' and 'H');
alter table app.matches
  add column stage text not null default 'league' check (stage in ('league','group','knockout')),
  add column group_label char(1) check (group_label between 'A' and 'H');
update app.matches m set stage = 'knockout' from app.competitions c where c.id = m.competition_id and c.format = 'knockout';
grant insert (group_count, advance_per_group) on app.competitions to authenticated;
grant update (group_count, advance_per_group) on app.competitions to authenticated;

-- Round robin among p_teams (circle method) from p_first_round; match numbers continue within each round.
create or replace function app_private.build_round_robin(c app.competitions, p_teams uuid[], p_stage text, p_group char(1), p_first_round int)
returns int language plpgsql security definer set search_path = '' as $$
declare v_ring uuid[] := p_teams; v_size int; v_rounds int; v_round int; v_i int; v_home uuid; v_away uuid; v_no int; n int := 0;
begin
  if cardinality(v_ring) % 2 = 1 then v_ring := v_ring || array[null::uuid]; end if;
  v_size := cardinality(v_ring);
  v_rounds := v_size - 1;
  for v_round in 1..v_rounds loop
    for v_i in 1..(v_size / 2) loop
      v_home := v_ring[v_i];
      v_away := v_ring[v_size + 1 - v_i];
      if v_home is not null and v_away is not null then
        if v_round % 2 = 0 and v_i = 1 then select v_away, v_home into v_home, v_away; end if;
        select coalesce(max(match_no), 0) + 1 into v_no from app.matches where competition_id = c.id and round = p_first_round + v_round - 1;
        insert into app.matches (organization_id, competition_id, round, match_no, home_team_id, away_team_id, stage, group_label)
        values (c.organization_id, c.id, p_first_round + v_round - 1, v_no, v_home, v_away, p_stage, p_group);
        n := n + 1;
        if c.double_round then
          select coalesce(max(match_no), 0) + 1 into v_no from app.matches where competition_id = c.id and round = p_first_round + v_round - 1 + v_rounds;
          insert into app.matches (organization_id, competition_id, round, match_no, home_team_id, away_team_id, stage, group_label)
          values (c.organization_id, c.id, p_first_round + v_round - 1 + v_rounds, v_no, v_away, v_home, p_stage, p_group);
          n := n + 1;
        end if;
      end if;
    end loop;
    v_ring := array[v_ring[1]] || array[v_ring[v_size]] || v_ring[2:v_size - 1];
  end loop;
  return n;
end $$;

-- Seeded knockout bracket for p_teams (already in seed order) starting at p_first_round; byes advance immediately.
create or replace function app_private.build_bracket(c app.competitions, p_teams uuid[], p_first_round int)
returns int language plpgsql security definer set search_path = '' as $$
declare n int := cardinality(p_teams); v_size int := 2; v_order int[] := array[1]; v_prev uuid[] := '{}'; v_cur uuid[];
        v_i int; v_round int; v_home uuid; v_away uuid; v_id uuid; v_count int := 0;
begin
  while v_size < n loop v_size := v_size * 2; end loop;
  while cardinality(v_order) < v_size loop
    v_order := (select array_agg(x order by ord) from (
                select o as x, (i * 2 - 1) as ord from unnest(v_order) with ordinality as u(o, i)
                union all
                select cardinality(v_order) * 2 + 1 - o, i * 2 from unnest(v_order) with ordinality as u(o, i)) s);
  end loop;
  for v_i in 1..(v_size / 2) loop
    v_home := case when v_order[2 * v_i - 1] <= n then p_teams[v_order[2 * v_i - 1]] end;
    v_away := case when v_order[2 * v_i] <= n then p_teams[v_order[2 * v_i]] end;
    insert into app.matches (organization_id, competition_id, round, match_no, home_team_id, away_team_id, is_bye, status,
                             winner_team_id, stage)
    values (c.organization_id, c.id, p_first_round, v_i, v_home, v_away, v_away is null,
            case when v_away is null then 'completed' else 'pending' end, case when v_away is null then v_home end, 'knockout')
    returning id into v_id;
    v_prev := v_prev || v_id;
    v_count := v_count + 1;
  end loop;
  v_round := p_first_round;
  while cardinality(v_prev) > 1 loop
    v_round := v_round + 1;
    v_cur := '{}';
    for v_i in 1..(cardinality(v_prev) / 2) loop
      insert into app.matches (organization_id, competition_id, round, match_no, stage)
      values (c.organization_id, c.id, v_round, v_i, 'knockout') returning id into v_id;
      update app.matches set next_match_id = v_id, next_slot = 'home' where id = v_prev[2 * v_i - 1];
      update app.matches set next_match_id = v_id, next_slot = 'away' where id = v_prev[2 * v_i];
      v_cur := v_cur || v_id;
      v_count := v_count + 1;
    end loop;
    v_prev := v_cur;
  end loop;
  -- One statement per slot (a match can be fed by two byes).
  update app.matches nm set home_team_id = b.winner_team_id from app.matches b
   where b.competition_id = c.id and b.is_bye and b.next_match_id = nm.id and b.next_slot = 'home';
  update app.matches nm set away_team_id = b.winner_team_id from app.matches b
   where b.competition_id = c.id and b.is_bye and b.next_match_id = nm.id and b.next_slot = 'away';
  return v_count;
end $$;

create or replace function app.generate_fixtures(p_competition uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare c app.competitions; v_teams uuid[]; n int; v_count int := 0; g int; v_label char(1); v_group uuid[]; i int;
begin
  select * into c from app.competitions where id = p_competition for update;
  if not found then raise exception 'competition not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(c.organization_id, 'sports.manage');
  if c.status <> 'draft' or exists (select 1 from app.matches where competition_id = c.id) then
    raise exception 'fixtures already exist' using errcode = 'AW052';
  end if;
  select array_agg(team_id order by seed nulls last, created_at, id) into v_teams
    from app.competition_teams where competition_id = c.id and status = 'registered';
  n := coalesce(cardinality(v_teams), 0);
  if n < 2 then raise exception 'at least two teams are required' using errcode = 'AW052'; end if;
  if n > c.max_teams then raise exception 'more teams than the competition allows' using errcode = 'AW052'; end if;

  if c.format = 'league' then
    v_count := app_private.build_round_robin(c, v_teams, 'league', null, 1);
  elsif c.format = 'knockout' then
    v_count := app_private.build_bracket(c, v_teams, 1);
  else
    if n < c.group_count * 2 then raise exception 'each group needs at least two teams' using errcode = 'AW052'; end if;
    -- Snake seeding into groups (A, B, … then back), so top seeds are spread across groups.
    for i in 1..n loop
      g := ((i - 1) % c.group_count);
      if ((i - 1) / c.group_count) % 2 = 1 then g := c.group_count - 1 - g; end if;
      update app.competition_teams set group_label = chr(65 + g)
       where competition_id = c.id and team_id = v_teams[i];
    end loop;
    for g in 0..(c.group_count - 1) loop
      v_label := chr(65 + g);
      select array_agg(ct.team_id order by ct.seed nulls last, ct.created_at, ct.id) into v_group
        from app.competition_teams ct where ct.competition_id = c.id and ct.status = 'registered' and ct.group_label = v_label;
      v_count := v_count + app_private.build_round_robin(c, v_group, 'group', v_label, 1);
    end loop;
  end if;
  update app.competitions set status = 'in_progress' where id = c.id;
  return v_count;
end $$;

-- League / group table (derived). Group-stage tables use only group-stage matches.
create or replace view app.competition_standings with (security_invoker = true) as
with played as (
  select m.organization_id, m.competition_id, m.home_team_id as team_id, m.home_score as gf, m.away_score as ga
    from app.matches m where m.status = 'completed' and not m.is_bye and m.stage in ('league','group')
  union all
  select m.organization_id, m.competition_id, m.away_team_id, m.away_score, m.home_score
    from app.matches m where m.status = 'completed' and not m.is_bye and m.stage in ('league','group')
)
select ct.organization_id, ct.competition_id, ct.team_id, t.name as team_name,
       count(p.team_id)::int as played,
       count(*) filter (where p.gf > p.ga)::int as won,
       count(*) filter (where p.gf = p.ga)::int as drawn,
       count(*) filter (where p.gf < p.ga)::int as lost,
       coalesce(sum(p.gf), 0)::int as goals_for,
       coalesce(sum(p.ga), 0)::int as goals_against,
       (coalesce(sum(p.gf), 0) - coalesce(sum(p.ga), 0))::int as goal_difference,
       (count(*) filter (where p.gf > p.ga) * c.points_win
        + count(*) filter (where p.gf = p.ga) * c.points_draw
        + count(*) filter (where p.gf < p.ga) * c.points_loss)::int as points,
       ct.group_label
  from app.competition_teams ct
  join app.competitions c on c.id = ct.competition_id
  join app.teams t on t.id = ct.team_id
  left join played p on p.competition_id = ct.competition_id and p.team_id = ct.team_id
 where c.format in ('league','group_knockout') and ct.status = 'registered'
 group by ct.organization_id, ct.competition_id, ct.team_id, t.name, c.points_win, c.points_draw, c.points_loss, ct.group_label;

-- After every group match has a result: the top 1–2 of each group enter a seeded bracket
-- (group winners first, then runners-up, both in group order — winners never meet their own runner-up in round one).
create or replace function app.advance_to_knockout(p_competition uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare c app.competitions; v_winners uuid[] := '{}'; v_runners uuid[] := '{}'; v_ranked uuid[]; g int; v_first int;
begin
  select * into c from app.competitions where id = p_competition for update;
  if not found then raise exception 'competition not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(c.organization_id, 'sports.manage');
  if c.format <> 'group_knockout' or c.status <> 'in_progress'
     or exists (select 1 from app.matches where competition_id = c.id and stage = 'knockout') then
    raise exception 'the knockout stage cannot be created now' using errcode = 'AW052';
  end if;
  if exists (select 1 from app.matches where competition_id = c.id and stage = 'group' and status not in ('completed','cancelled')) then
    raise exception 'every group match needs a result first' using errcode = 'AW052';
  end if;
  for g in 0..(c.group_count - 1) loop
    select array_agg(team_id order by points desc, goal_difference desc, goals_for desc, team_name) into v_ranked
      from app.competition_standings where competition_id = c.id and group_label = chr(65 + g);
    v_winners := v_winners || v_ranked[1];
    if c.advance_per_group = 2 then v_runners := v_runners || v_ranked[2]; end if;
  end loop;
  select coalesce(max(round), 0) + 1 into v_first from app.matches where competition_id = c.id;
  return app_private.build_bracket(c, v_winners || v_runners, v_first);
end $$;

create or replace function app.record_match_result(p_match uuid, p_home smallint, p_away smallint,
                                                   p_home_pen smallint default null, p_away_pen smallint default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare m app.matches; c app.competitions; nxt app.matches; v_winner uuid; v_old_winner uuid;
begin
  select * into m from app.matches where id = p_match for update;
  if not found then raise exception 'match not found' using errcode = 'AW023'; end if;
  select * into c from app.competitions where id = m.competition_id for update;
  perform app_private.require_permission(m.organization_id, 'sports.manage');
  if c.status <> 'in_progress' or m.is_bye or m.status = 'cancelled' or m.home_team_id is null or m.away_team_id is null then
    raise exception 'this match cannot take a result' using errcode = 'AW053';
  end if;
  if p_home is null or p_away is null or p_home < 0 or p_away < 0 then
    raise exception 'scores are required' using errcode = 'AW053';
  end if;
  -- A score cannot drop below the goals already recorded for a side.
  if exists (
    select 1 from (
      select case when e.kind = 'goal' then e.team_id
                  else case when e.team_id = m.home_team_id then m.away_team_id else m.home_team_id end end as side
        from app.match_events e where e.match_id = m.id and e.removed_at is null and e.kind in ('goal','own_goal')) s
     group by s.side
    having count(*) > case when s.side = m.home_team_id then p_home else p_away end) then
    raise exception 'the score is lower than the goals recorded' using errcode = 'AW053';
  end if;
  v_old_winner := m.winner_team_id;

  if m.stage = 'knockout' then
    if p_home > p_away then v_winner := m.home_team_id;
    elsif p_away > p_home then v_winner := m.away_team_id;
    elsif p_home_pen is not null and p_away_pen is not null and p_home_pen <> p_away_pen then
      v_winner := case when p_home_pen > p_away_pen then m.home_team_id else m.away_team_id end;
    else
      raise exception 'a knockout draw needs a penalty winner' using errcode = 'AW053';
    end if;
    if m.next_match_id is not null then
      select * into nxt from app.matches where id = m.next_match_id for update;
      if nxt.status = 'completed' and v_winner is distinct from v_old_winner then
        raise exception 'the next round has already been played' using errcode = 'AW055';
      end if;
      update app.matches
         set home_team_id = case when m.next_slot = 'home' then v_winner else home_team_id end,
             away_team_id = case when m.next_slot = 'away' then v_winner else away_team_id end
       where id = nxt.id;
    end if;
  else
    if c.format = 'group_knockout' and exists (select 1 from app.matches where competition_id = c.id and stage = 'knockout') then
      raise exception 'group results are locked once the knockout stage exists' using errcode = 'AW055';
    end if;
    v_winner := case when p_home > p_away then m.home_team_id when p_away > p_home then m.away_team_id end;
    p_home_pen := null; p_away_pen := null;
  end if;

  update app.matches
     set home_score = p_home, away_score = p_away, home_penalties = p_home_pen, away_penalties = p_away_pen,
         winner_team_id = v_winner, status = 'completed'
   where id = m.id;
  update app.bookings set status = 'completed' where id = m.booking_id and status in ('confirmed','checked_in');

  if not exists (select 1 from app.matches where competition_id = c.id and status not in ('completed','cancelled'))
     and (c.format <> 'group_knockout' or exists (select 1 from app.matches where competition_id = c.id and stage = 'knockout')) then
    update app.competitions set status = 'completed' where id = c.id;
  end if;
  return v_winner;
end $$;

-- ============================================================ organizer portal
alter table app.games add column organizer_user_id uuid references app.profiles(id);
create index games_organizer_idx on app.games (organizer_user_id) where organizer_user_id is not null;

create table app.game_requests (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references app.organizations(id),
  organizer_user_id uuid not null references app.profiles(id),
  resource_id       uuid not null,
  starts_at         timestamptz not null,
  ends_at           timestamptz not null check (ends_at > starts_at),
  title             text not null check (length(trim(title)) between 2 and 120),
  format            text not null default '6v6' check (format in ('5v5','6v6','7v7','9v9','other')),
  skill_level       text not null default 'open' check (skill_level in ('open','beginner','intermediate','advanced')),
  capacity          smallint not null check (capacity between 2 and 40),
  fee_minor         bigint check (fee_minor is null or fee_minor >= 0),
  notes             text check (notes is null or length(notes) <= 2000),
  status            text not null default 'pending' check (status in ('pending','approved','rejected','withdrawn')),
  decision_reason   text check (decision_reason is null or length(decision_reason) <= 500),
  decided_by        uuid,
  decided_at        timestamptz,
  game_id           uuid,
  is_demo           boolean not null default false,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, resource_id) references app.facility_resources(organization_id, id),
  foreign key (organization_id, game_id) references app.games(organization_id, id),
  check ((status = 'approved') = (game_id is not null))
);
create index game_requests_org_idx on app.game_requests (organization_id, status, starts_at);

-- touch / audit / RLS for the new tables
create trigger game_requests_touch before update on app.game_requests for each row execute function app_private.touch_updated_at();
create trigger audit_game_requests after insert or update or delete on app.game_requests for each row execute function app_private.audit_row();
create trigger audit_match_events after insert or update or delete on app.match_events for each row execute function app_private.audit_row();
alter table app.match_events enable row level security;
alter table app.match_events force row level security;
alter table app.game_requests enable row level security;
alter table app.game_requests force row level security;
revoke all on app.match_events, app.game_requests from public, anon, authenticated;
grant select on app.match_events, app.game_requests to authenticated;
grant insert (organization_id, match_id, team_id, member_id, player_name, kind, minute, created_by) on app.match_events to authenticated;
grant update (removed_at) on app.match_events to authenticated;

create policy match_events_select on app.match_events for select to authenticated
  using (app_private.has_permission(organization_id, 'sports.read'));
create policy match_events_insert on app.match_events for insert to authenticated
  with check (app_private.has_permission(organization_id, 'sports.manage') and created_by = app_private.current_user_id()
              and removed_at is null
              and exists (select 1 from app.matches m join app.competitions c on c.id = m.competition_id
                           where m.id = match_id and c.status in ('in_progress','completed')));
create policy match_events_update on app.match_events for update to authenticated
  using (app_private.has_permission(organization_id, 'sports.manage') and removed_at is null)
  with check (app_private.has_permission(organization_id, 'sports.manage'));

-- Staff see every request; an organizer sees only their own.
create policy game_requests_select on app.game_requests for select to authenticated
  using (app_private.has_permission(organization_id, 'sports.read')
         or (organizer_user_id = app_private.current_user_id() and app_private.has_permission(organization_id, 'organizer.portal')));
-- Organizers see their own games and their own players (minimal fields are chosen by the app; PERMISSION_MATRIX note 8).
create policy games_select_organizer on app.games for select to authenticated
  using (organizer_user_id = app_private.current_user_id() and app_private.has_permission(organization_id, 'organizer.portal'));
create policy game_registrations_select_organizer on app.game_registrations for select to authenticated
  using (app_private.has_permission(organization_id, 'organizer.portal')
         and exists (select 1 from app.games g where g.id = game_id and g.organizer_user_id = app_private.current_user_id()));
-- Organizers may read the names of active pitches to request one (no prices, no rules).
create policy facility_resources_select_organizer on app.facility_resources for select to authenticated
  using (app_private.has_permission(organization_id, 'organizer.portal') and status = 'active');

-- Facility configuration and prices are staff data (PERMISSION_MATRIX: GO/AF/PU/CU have no access). Until now these
-- policies only required membership, which was equivalent while every member was staff; organizers are the first
-- non-staff members, so tighten them to dashboard.access (held by every staff role, aal2-gated like is_member).
do $$
declare t text;
begin
  foreach t in array array['facilities','physical_units','facility_resource_mappings','operating_hours',
                           'availability_rules','pricing_rules','facility_resources'] loop
    execute format('drop policy %I on app.%I', case t when 'facility_resource_mappings' then 'mappings_select' else t || '_select' end, t);
    execute format('create policy %I on app.%I for select to authenticated using (app_private.has_permission(organization_id, %L))',
                   case t when 'facility_resource_mappings' then 'mappings_select' else t || '_select' end, t, 'dashboard.access');
  end loop;
end $$;

-- Staff (sports.manage) or the game's own organizer.
create or replace function app_private.require_game_runner(g app.games)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if app_private.has_permission(g.organization_id, 'sports.manage') then return; end if;
  if g.organizer_user_id = app_private.current_user_id() and app_private.has_permission(g.organization_id, 'organizer.portal') then
    return;
  end if;
  raise exception 'permission denied: game' using errcode = '42501';
end $$;

create or replace function app.register_game_player(p_game uuid, p_name text, p_phone text)
returns text language plpgsql security definer set search_path = '' as $$
declare g app.games; v_taken int; v_status text;
begin
  select * into g from app.games where id = p_game for update;
  if not found then raise exception 'game not found' using errcode = 'AW023'; end if;
  perform app_private.require_game_runner(g);
  if g.status <> 'open' or g.ends_at <= now() then
    raise exception 'registration is not open for this game' using errcode = 'AW050';
  end if;
  select count(*) into v_taken from app.game_registrations where game_id = g.id and status in ('registered','checked_in');
  v_status := case when v_taken < g.capacity then 'registered' else 'waitlisted' end;
  insert into app.game_registrations (organization_id, game_id, player_name, phone, status, created_by)
  values (g.organization_id, g.id, trim(p_name), nullif(trim(p_phone), ''), v_status, app_private.current_user_id());
  return v_status;
end $$;

create or replace function app.set_game_registration(p_registration uuid, p_to text, p_side text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare r app.game_registrations; g app.games; v_next uuid;
begin
  select * into r from app.game_registrations where id = p_registration;
  if not found then raise exception 'registration not found' using errcode = 'AW023'; end if;
  select * into g from app.games where id = r.game_id for update;
  perform app_private.require_game_runner(g);
  if g.status = 'cancelled' then raise exception 'game is cancelled' using errcode = 'AW050'; end if;

  if p_to = 'side' then
    if r.status not in ('registered','checked_in') then raise exception 'only confirmed players get a side' using errcode = 'AW020'; end if;
    update app.game_registrations set side = p_side where id = r.id;
    return r.status;
  elsif p_to = 'cancelled' and r.status in ('registered','waitlisted') then
    update app.game_registrations set status = 'cancelled', side = null where id = r.id;
    if r.status = 'registered' then
      select id into v_next from app.game_registrations where game_id = g.id and status = 'waitlisted'
       order by created_at, id limit 1;
      if v_next is not null then update app.game_registrations set status = 'registered' where id = v_next; end if;
    end if;
  elsif p_to = 'checked_in' and r.status = 'registered' then
    if now() < g.starts_at - interval '60 minutes' then raise exception 'check-in opens 60 minutes before the game' using errcode = 'AW020'; end if;
    update app.game_registrations set status = 'checked_in' where id = r.id;
  elsif p_to = 'no_show' and r.status = 'registered' then
    if now() < g.starts_at then raise exception 'the game has not started' using errcode = 'AW020'; end if;
    update app.game_registrations set status = 'no_show' where id = r.id;
  elsif p_to = 'registered' and r.status = 'checked_in' then
    update app.game_registrations set status = 'registered' where id = r.id;
  else
    raise exception 'cannot change registration from % to %', r.status, p_to using errcode = 'AW020';
  end if;
  return p_to;
end $$;

-- Organizers may open/close their own game's registration; cancelling and completing stay with staff (they release or
-- close the pitch booking).
create or replace function app.transition_game(p_game uuid, p_to text, p_reason text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare g app.games;
begin
  select * into g from app.games where id = p_game for update;
  if not found then raise exception 'game not found' using errcode = 'AW023'; end if;
  if p_to in ('open','closed') then
    perform app_private.require_game_runner(g);
  else
    perform app_private.require_permission(g.organization_id, 'sports.manage');
  end if;
  if p_to = 'closed' and g.status = 'open' or p_to = 'open' and g.status = 'closed' then
    update app.games set status = p_to where id = g.id;
  elsif p_to = 'cancelled' and g.status in ('open','closed') then
    perform app_private.require_reason(p_reason);
    perform app_private.release_sports_booking(g.booking_id, p_reason);
    update app.games set status = 'cancelled', cancellation_reason = trim(p_reason) where id = g.id;
  elsif p_to = 'completed' and g.status in ('open','closed') then
    if now() < g.starts_at then raise exception 'the game has not started' using errcode = 'AW020'; end if;
    update app.games set status = 'completed' where id = g.id;
    update app.bookings set status = 'completed' where id = g.booking_id and status in ('confirmed','checked_in');
  else
    raise exception 'cannot change game from % to %', g.status, p_to using errcode = 'AW020';
  end if;
  return p_to;
end $$;

-- An organizer asks for a game; nothing is booked until staff approve.
create or replace function app.request_game(
  p_org uuid, p_resource uuid, p_start timestamptz, p_end timestamptz, p_title text, p_format text, p_skill text,
  p_capacity int, p_fee_minor bigint, p_notes text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform app_private.require_permission(p_org, 'organizer.portal');
  if not exists (select 1 from app.facility_resources where id = p_resource and organization_id = p_org and status = 'active') then
    raise exception 'resource not found' using errcode = 'AW023';
  end if;
  if p_start <= now() then raise exception 'requests must be for a future time' using errcode = 'AW013'; end if;
  if (select count(*) from app.game_requests where organizer_user_id = app_private.current_user_id()
        and organization_id = p_org and status = 'pending') >= 10 then
    raise exception 'too many pending requests' using errcode = 'AW051';
  end if;
  insert into app.game_requests (organization_id, organizer_user_id, resource_id, starts_at, ends_at, title, format,
                                 skill_level, capacity, fee_minor, notes, is_demo)
  values (p_org, app_private.current_user_id(), p_resource, p_start, p_end, trim(p_title), coalesce(p_format, '6v6'),
          coalesce(p_skill, 'open'), p_capacity, p_fee_minor, p_notes, (select is_demo from app.organizations where id = p_org))
  returning id into v_id;
  return v_id;
end $$;

create or replace function app.withdraw_game_request(p_request uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare r app.game_requests;
begin
  select * into r from app.game_requests where id = p_request for update;
  if not found or r.organizer_user_id is distinct from app_private.current_user_id() then
    raise exception 'request not found' using errcode = 'AW023';
  end if;
  if r.status <> 'pending' then raise exception 'only pending requests can be withdrawn' using errcode = 'AW020'; end if;
  update app.game_requests set status = 'withdrawn' where id = r.id;
end $$;

-- Staff decision. Approval books the pitch through the engine (a conflict refuses the approval, nothing changes).
create or replace function app.decide_game_request(p_request uuid, p_approve boolean, p_reason text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r app.game_requests; v_game uuid; v_name text; v_phone text;
begin
  select * into r from app.game_requests where id = p_request for update;
  if not found then raise exception 'request not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(r.organization_id, 'sports.manage');
  if r.status <> 'pending' then raise exception 'request already decided' using errcode = 'AW020'; end if;
  if not p_approve then
    perform app_private.require_reason(p_reason);
    update app.game_requests set status = 'rejected', decision_reason = trim(p_reason), decided_by = app_private.current_user_id(),
                                 decided_at = now() where id = r.id;
    return null;
  end if;
  select nullif(p.full_name, ''), p.phone_e164 into v_name, v_phone from app.profiles p where p.id = r.organizer_user_id;
  v_game := app.create_game(r.resource_id, r.starts_at, r.ends_at, r.title, r.format, r.skill_level, r.capacity,
                            r.fee_minor, v_name, v_phone, r.notes);
  update app.games set organizer_user_id = r.organizer_user_id where id = v_game;
  update app.game_requests set status = 'approved', game_id = v_game, decision_reason = nullif(trim(coalesce(p_reason, '')), ''),
                               decided_by = app_private.current_user_id(), decided_at = now() where id = r.id;
  return v_game;
end $$;

revoke all on function app_private.guard_match_event() from public, anon, authenticated;
revoke all on function app_private.build_round_robin(app.competitions, uuid[], text, char, int) from public, anon, authenticated;
revoke all on function app_private.build_bracket(app.competitions, uuid[], int) from public, anon, authenticated;
revoke all on function app_private.require_game_runner(app.games) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['app.advance_to_knockout(uuid)',
    'app.request_game(uuid, uuid, timestamptz, timestamptz, text, text, text, int, bigint, text)',
    'app.withdraw_game_request(uuid)', 'app.decide_game_request(uuid, boolean, text)'] loop
    execute 'revoke all on function ' || f || ' from public, anon';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
grant select on app.competition_player_stats to authenticated;
