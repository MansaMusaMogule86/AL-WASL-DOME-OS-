-- =============================================================================
-- Sports & events (D-050, Phase 06 pulled forward on the DEMO layout): teams, organized games with registrations and
-- a waitlist, competitions (league / knockout) with fixtures, results and standings, events with ticket types,
-- ticket issuance and check-in, and parties.
--
-- Every use of a pitch or the party area is a booking created through app_private.create_booking_core (kind
-- 'game' or 'event'): PostgreSQL's exclusion constraint stays the single availability authority (rule 8).
-- Money: prices / fees are RECORDED TERMS only (bigint fils, nullable). Nothing here collects, posts or refunds money;
-- tickets carry payment_status 'not_collected' or 'complimentary' until Phase 04 (payments) exists.
-- People (players, holders, hosts) are name + phone, like bookings (D-040), until the customer CRM (Phase 03).
-- =============================================================================

-- ------------------------------------------------------------- permissions
insert into app.permissions (key, module, description_en, description_ar, is_sensitive) values
  ('sports.read',   'sports', 'View games, teams, competitions, events, tickets and parties',
                              'عرض المباريات والفرق والبطولات والفعاليات والتذاكر والحفلات', false),
  ('sports.manage', 'sports', 'Create and run games, teams, competitions, events, tickets and parties (books pitches)',
                              'إنشاء وإدارة المباريات والفرق والبطولات والفعاليات والتذاكر والحفلات (يحجز الملاعب)', true);

-- PERMISSION_MATRIX row "games / events / competitions": OW F, MG F, RC F, OP F; AC R, MK R, AU R.
insert into app.role_permissions (role_id, permission_key)
select r.id, g.perm
  from app.roles r
  join (values
    ('owner','sports.read'), ('owner','sports.manage'),
    ('manager','sports.read'), ('manager','sports.manage'),
    ('receptionist','sports.read'), ('receptionist','sports.manage'),
    ('operations','sports.read'), ('operations','sports.manage'),
    ('accountant','sports.read'), ('marketing','sports.read'), ('auditor','sports.read')
  ) as g(role_key, perm) on g.role_key = r.key
 where r.organization_id is null;

-- ------------------------------------------------------------------- helpers
-- Cancels one booking made for a sports record (same effect as transition_booking → cancelled, without requiring
-- bookings.cancel: callers have already checked sports.manage). The status-history and audit triggers record it.
create or replace function app_private.release_sports_booking(p_booking uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_booking is null then return; end if;
  update app.bookings
     set status = 'cancelled', hold_expires_at = null, cancelled_at = now(),
         cancelled_by = app_private.current_user_id(), cancellation_reason = left(trim(p_reason), 500)
   where id = p_booking and status in ('held','pending_payment','confirmed');
  update app.booking_resource_allocations set active = false where booking_id = p_booking;
end $$;

create or replace function app_private.random_code(p_len int)
returns text language sql volatile set search_path = '' as $$
  select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 32)::int, 1), '')
    from generate_series(1, p_len)
$$;

-- ===================================================================== teams
create table app.teams (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  name            text not null check (length(trim(name)) between 2 and 80),
  short_name      text check (short_name is null or length(trim(short_name)) between 1 and 12),
  category        text not null default 'community' check (category in ('community','corporate','academy','internal','other')),
  academy_id      uuid,
  captain_name    text check (captain_name is null or length(trim(captain_name)) between 2 and 120),
  captain_phone   text check (captain_phone ~ '^\+[1-9][0-9]{6,14}$'),
  color           text check (color is null or color ~ '^#[0-9A-Fa-f]{6}$'),
  status          text not null default 'active' check (status in ('active','archived')),
  notes           text check (notes is null or length(notes) <= 2000),
  is_demo         boolean not null default false,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, academy_id) references app.academies(organization_id, id)
);
create unique index teams_name_uniq on app.teams (organization_id, lower(trim(name)));

create table app.team_members (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  team_id         uuid not null,
  player_name     text not null check (length(trim(player_name)) between 2 and 120),
  phone           text check (phone ~ '^\+[1-9][0-9]{6,14}$'),
  shirt_number    smallint check (shirt_number between 0 and 99),
  role            text not null default 'player' check (role in ('captain','player','coach','manager')),
  active          boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, team_id) references app.teams(organization_id, id)
);
create unique index team_members_shirt_uniq on app.team_members (team_id, shirt_number) where active and shirt_number is not null;
create index team_members_team_idx on app.team_members (team_id);

-- ===================================================================== games
create table app.games (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null references app.organizations(id),
  title               text not null check (length(trim(title)) between 2 and 120),
  format              text not null default '6v6' check (format in ('5v5','6v6','7v7','9v9','other')),
  skill_level         text not null default 'open' check (skill_level in ('open','beginner','intermediate','advanced')),
  resource_id         uuid not null,
  booking_id          uuid not null,
  starts_at           timestamptz not null,
  ends_at             timestamptz not null check (ends_at > starts_at),
  capacity            smallint not null check (capacity between 2 and 40),
  fee_minor           bigint check (fee_minor is null or fee_minor >= 0),  -- recorded term per player; not collected
  currency            char(3) not null default 'AED' check (currency ~ '^[A-Z]{3}$'),
  organizer_name      text check (organizer_name is null or length(trim(organizer_name)) between 2 and 120),
  organizer_phone     text check (organizer_phone ~ '^\+[1-9][0-9]{6,14}$'),
  notes               text check (notes is null or length(notes) <= 2000),
  status              text not null default 'open' check (status in ('open','closed','cancelled','completed')),
  cancellation_reason text,
  is_demo             boolean not null default false,
  created_by          uuid,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, resource_id) references app.facility_resources(organization_id, id),
  foreign key (organization_id, booking_id) references app.bookings(organization_id, id),
  check ((status = 'cancelled') = (cancellation_reason is not null))
);
create index games_time_idx on app.games (organization_id, starts_at);

create table app.game_registrations (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  game_id         uuid not null,
  player_name     text not null check (length(trim(player_name)) between 2 and 120),
  phone           text check (phone ~ '^\+[1-9][0-9]{6,14}$'),
  side            text check (side in ('A','B')),
  status          text not null check (status in ('registered','waitlisted','cancelled','checked_in','no_show')),
  created_by      uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, game_id) references app.games(organization_id, id)
);
create unique index game_registrations_phone_uniq on app.game_registrations (game_id, phone)
  where phone is not null and status in ('registered','waitlisted','checked_in');
create index game_registrations_game_idx on app.game_registrations (game_id, status, created_at);

-- ============================================================== competitions
-- Leagues and knockouts share one model (DATABASE_SCHEMA: competitions(format)); standings are a view.
create table app.competitions (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  name            text not null check (length(trim(name)) between 2 and 120),
  format          text not null check (format in ('league','knockout')),
  season_label    text check (season_label is null or length(season_label) <= 40),
  starts_on       date,
  ends_on         date,
  status          text not null default 'draft' check (status in ('draft','in_progress','completed','cancelled')),
  double_round    boolean not null default false,
  points_win      smallint not null default 3 check (points_win between 0 and 10),
  points_draw     smallint not null default 1 check (points_draw between 0 and 10),
  points_loss     smallint not null default 0 check (points_loss between 0 and 10),
  match_minutes   smallint not null default 60 check (match_minutes between 30 and 180),
  max_teams       smallint not null default 16 check (max_teams between 2 and 64),
  entry_fee_minor bigint check (entry_fee_minor is null or entry_fee_minor >= 0),  -- recorded term; not collected
  currency        char(3) not null default 'AED' check (currency ~ '^[A-Z]{3}$'),
  notes           text check (notes is null or length(notes) <= 2000),
  is_demo         boolean not null default false,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, id),
  check (ends_on is null or starts_on is null or ends_on >= starts_on)
);

create table app.competition_teams (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  competition_id  uuid not null,
  team_id         uuid not null,
  seed            smallint check (seed between 1 and 64),
  status          text not null default 'registered' check (status in ('registered','withdrawn')),
  created_at      timestamptz not null default now(),
  unique (organization_id, id),
  unique (competition_id, team_id),
  foreign key (organization_id, competition_id) references app.competitions(organization_id, id),
  foreign key (organization_id, team_id) references app.teams(organization_id, id)
);

create table app.matches (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  competition_id  uuid not null,
  round           smallint not null check (round >= 1),
  match_no        smallint not null check (match_no >= 1),
  home_team_id    uuid,
  away_team_id    uuid,
  resource_id     uuid,
  booking_id      uuid,
  scheduled_at    timestamptz,
  status          text not null default 'pending' check (status in ('pending','scheduled','completed','cancelled')),
  home_score      smallint check (home_score between 0 and 99),
  away_score      smallint check (away_score between 0 and 99),
  home_penalties  smallint check (home_penalties between 0 and 99),
  away_penalties  smallint check (away_penalties between 0 and 99),
  winner_team_id  uuid,
  is_bye          boolean not null default false,
  next_match_id   uuid,
  next_slot       text check (next_slot in ('home','away')),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, id),
  unique (competition_id, round, match_no),
  foreign key (organization_id, competition_id) references app.competitions(organization_id, id),
  foreign key (organization_id, home_team_id) references app.teams(organization_id, id),
  foreign key (organization_id, away_team_id) references app.teams(organization_id, id),
  foreign key (organization_id, winner_team_id) references app.teams(organization_id, id),
  foreign key (organization_id, resource_id) references app.facility_resources(organization_id, id),
  foreign key (organization_id, booking_id) references app.bookings(organization_id, id),
  foreign key (organization_id, next_match_id) references app.matches(organization_id, id),
  check (home_team_id is null or away_team_id is null or home_team_id <> away_team_id),
  check ((status = 'completed') = (home_score is not null and away_score is not null) or is_bye),
  check ((booking_id is null) = (scheduled_at is null))
);
create index matches_competition_idx on app.matches (competition_id, round, match_no);

-- League table: derived from completed league matches only (never stored — no drift from results).
create view app.competition_standings with (security_invoker = true) as
with played as (
  select m.organization_id, m.competition_id, m.home_team_id as team_id, m.home_score as gf, m.away_score as ga
    from app.matches m where m.status = 'completed' and not m.is_bye
  union all
  select m.organization_id, m.competition_id, m.away_team_id, m.away_score, m.home_score
    from app.matches m where m.status = 'completed' and not m.is_bye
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
        + count(*) filter (where p.gf < p.ga) * c.points_loss)::int as points
  from app.competition_teams ct
  join app.competitions c on c.id = ct.competition_id
  join app.teams t on t.id = ct.team_id
  left join played p on p.competition_id = ct.competition_id and p.team_id = ct.team_id
 where c.format = 'league' and ct.status = 'registered'
 group by ct.organization_id, ct.competition_id, ct.team_id, t.name, c.points_win, c.points_draw, c.points_loss;

-- ==================================================================== events
create table app.events (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null references app.organizations(id),
  title               text not null check (length(trim(title)) between 2 and 120),
  kind                text not null default 'community' check (kind in ('community','corporate','tournament_day','screening','camp_day','other')),
  description         text check (description is null or length(description) <= 4000),
  starts_at           timestamptz not null,
  ends_at             timestamptz not null check (ends_at > starts_at),
  capacity            int check (capacity is null or capacity between 1 and 10000),
  is_ticketed         boolean not null default false,
  organizer_name      text check (organizer_name is null or length(trim(organizer_name)) between 2 and 120),
  organizer_phone     text check (organizer_phone ~ '^\+[1-9][0-9]{6,14}$'),
  status              text not null default 'draft' check (status in ('draft','published','cancelled','completed')),
  cancellation_reason text,
  is_demo             boolean not null default false,
  created_by          uuid,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (organization_id, id),
  check ((status = 'cancelled') = (cancellation_reason is not null))
);
create index events_time_idx on app.events (organization_id, starts_at);

-- Pitches / areas an event occupies (each one a booking through the engine).
create table app.event_resources (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  event_id        uuid not null,
  resource_id     uuid not null,
  booking_id      uuid not null,
  created_at      timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, event_id) references app.events(organization_id, id),
  foreign key (organization_id, resource_id) references app.facility_resources(organization_id, id),
  foreign key (organization_id, booking_id) references app.bookings(organization_id, id)
);

create table app.event_ticket_types (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  event_id        uuid not null,
  name            text not null check (length(trim(name)) between 2 and 80),
  price_minor     bigint not null default 0 check (price_minor >= 0),   -- recorded price; not collected (Phase 04)
  currency        char(3) not null default 'AED' check (currency ~ '^[A-Z]{3}$'),
  quantity        int not null check (quantity between 1 and 10000),
  active          boolean not null default true,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, id),
  unique (event_id, name),
  foreign key (organization_id, event_id) references app.events(organization_id, id)
);

create table app.event_tickets (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  event_id        uuid not null,
  ticket_type_id  uuid not null,
  code            text not null check (code ~ '^TK-[A-Z0-9]{8}$'),
  holder_name     text not null check (length(trim(holder_name)) between 2 and 120),
  holder_phone    text check (holder_phone ~ '^\+[1-9][0-9]{6,14}$'),
  status          text not null default 'issued' check (status in ('issued','checked_in','void')),
  payment_status  text not null check (payment_status in ('not_collected','complimentary')),
  issued_by       uuid,
  issued_at       timestamptz not null default now(),
  checked_in_at   timestamptz,
  checked_in_by   uuid,
  void_reason     text,
  updated_at      timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, code),
  foreign key (organization_id, event_id) references app.events(organization_id, id),
  foreign key (organization_id, ticket_type_id) references app.event_ticket_types(organization_id, id),
  check ((status = 'checked_in') = (checked_in_at is not null)),
  check ((status = 'void') = (void_reason is not null))
);
create index event_tickets_event_idx on app.event_tickets (event_id, status);

-- =================================================================== parties
create table app.party_packages (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references app.organizations(id),
  name_en          text not null check (length(trim(name_en)) between 2 and 80),
  name_ar          text check (name_ar is null or length(trim(name_ar)) between 2 and 80),
  duration_minutes smallint not null check (duration_minutes between 60 and 480 and duration_minutes % 30 = 0),
  max_guests       smallint not null check (max_guests between 1 and 500),
  inclusions       text check (inclusions is null or length(inclusions) <= 2000),
  price_minor      bigint check (price_minor is null or price_minor >= 0),  -- recorded term; not collected
  currency         char(3) not null default 'AED' check (currency ~ '^[A-Z]{3}$'),
  active           boolean not null default true,
  is_demo          boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, id)
);
create unique index party_packages_name_uniq on app.party_packages (organization_id, lower(trim(name_en)));

create table app.parties (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null references app.organizations(id),
  package_id          uuid,
  resource_id         uuid not null,
  booking_id          uuid not null,
  starts_at           timestamptz not null,
  ends_at             timestamptz not null check (ends_at > starts_at),
  host_name           text not null check (length(trim(host_name)) between 2 and 120),
  host_phone          text check (host_phone ~ '^\+[1-9][0-9]{6,14}$'),
  celebrant_name      text check (celebrant_name is null or length(trim(celebrant_name)) between 1 and 120),
  celebrant_age       smallint check (celebrant_age between 1 and 120),
  guests_expected     smallint not null check (guests_expected between 1 and 500),
  notes               text check (notes is null or length(notes) <= 2000),
  status              text not null default 'confirmed' check (status in ('confirmed','cancelled','completed')),
  cancellation_reason text,
  is_demo             boolean not null default false,
  created_by          uuid,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, package_id) references app.party_packages(organization_id, id),
  foreign key (organization_id, resource_id) references app.facility_resources(organization_id, id),
  foreign key (organization_id, booking_id) references app.bookings(organization_id, id),
  check ((status = 'cancelled') = (cancellation_reason is not null))
);
create index parties_time_idx on app.parties (organization_id, starts_at);

-- ====================================================== touch, audit, RLS, grants
do $$
declare t text;
begin
  foreach t in array array['teams','team_members','games','game_registrations','competitions','competition_teams',
                           'matches','events','event_resources','event_ticket_types','event_tickets','party_packages','parties'] loop
    if t not in ('competition_teams','event_resources') then
      execute format('create trigger %I before update on app.%I for each row execute function app_private.touch_updated_at()', t || '_touch', t);
    end if;
    execute format('create trigger %I after insert or update or delete on app.%I for each row execute function app_private.audit_row()', 'audit_' || t, t);
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
    execute format('grant select on app.%I to authenticated', t);
    execute format('create policy %I on app.%I for select to authenticated using (app_private.has_permission(organization_id, %L))',
                   t || '_select', t, 'sports.read');
  end loop;
end $$;

-- Directly editable reference data (sports.manage). Lifecycle changes go through the functions below.
grant insert (organization_id, name, short_name, category, academy_id, captain_name, captain_phone, color, notes, created_by)
  on app.teams to authenticated;
grant update (name, short_name, category, academy_id, captain_name, captain_phone, color, status, notes) on app.teams to authenticated;
grant insert (organization_id, team_id, player_name, phone, shirt_number, role) on app.team_members to authenticated;
grant update (player_name, phone, shirt_number, role, active) on app.team_members to authenticated;
grant insert (organization_id, name, format, season_label, starts_on, ends_on, double_round, points_win, points_draw,
              points_loss, match_minutes, max_teams, entry_fee_minor, notes, created_by) on app.competitions to authenticated;
grant update (name, season_label, starts_on, ends_on, double_round, points_win, points_draw, points_loss, match_minutes,
              max_teams, entry_fee_minor, notes) on app.competitions to authenticated;
grant insert (organization_id, competition_id, team_id, seed) on app.competition_teams to authenticated;
grant update (seed, status) on app.competition_teams to authenticated;
grant insert (organization_id, title, kind, description, starts_at, ends_at, capacity, is_ticketed, organizer_name,
              organizer_phone, created_by) on app.events to authenticated;
grant update (title, kind, description, capacity, is_ticketed, organizer_name, organizer_phone) on app.events to authenticated;
grant insert (organization_id, event_id, name, price_minor, quantity) on app.event_ticket_types to authenticated;
grant update (name, price_minor, quantity, active) on app.event_ticket_types to authenticated;
grant insert (organization_id, name_en, name_ar, duration_minutes, max_guests, inclusions, price_minor) on app.party_packages to authenticated;
grant update (name_en, name_ar, duration_minutes, max_guests, inclusions, price_minor, active) on app.party_packages to authenticated;

create policy teams_insert on app.teams for insert to authenticated
  with check (app_private.has_permission(organization_id, 'sports.manage') and created_by = app_private.current_user_id());
create policy teams_update on app.teams for update to authenticated
  using (app_private.has_permission(organization_id, 'sports.manage')) with check (app_private.has_permission(organization_id, 'sports.manage'));
create policy team_members_insert on app.team_members for insert to authenticated
  with check (app_private.has_permission(organization_id, 'sports.manage'));
create policy team_members_update on app.team_members for update to authenticated
  using (app_private.has_permission(organization_id, 'sports.manage')) with check (app_private.has_permission(organization_id, 'sports.manage'));
-- Competition settings and entries are editable only while in draft (fixtures are generated from them).
create policy competitions_insert on app.competitions for insert to authenticated
  with check (app_private.has_permission(organization_id, 'sports.manage') and created_by = app_private.current_user_id());
create policy competitions_update on app.competitions for update to authenticated
  using (app_private.has_permission(organization_id, 'sports.manage') and status = 'draft')
  with check (app_private.has_permission(organization_id, 'sports.manage') and status = 'draft');
create policy competition_teams_insert on app.competition_teams for insert to authenticated
  with check (app_private.has_permission(organization_id, 'sports.manage')
              and exists (select 1 from app.competitions c where c.id = competition_id and c.status = 'draft'));
create policy competition_teams_update on app.competition_teams for update to authenticated
  using (app_private.has_permission(organization_id, 'sports.manage')
         and exists (select 1 from app.competitions c where c.id = competition_id and c.status = 'draft'))
  with check (app_private.has_permission(organization_id, 'sports.manage'));
create policy events_insert on app.events for insert to authenticated
  with check (app_private.has_permission(organization_id, 'sports.manage') and created_by = app_private.current_user_id());
create policy events_update on app.events for update to authenticated
  using (app_private.has_permission(organization_id, 'sports.manage') and status in ('draft','published'))
  with check (app_private.has_permission(organization_id, 'sports.manage'));
create policy event_ticket_types_insert on app.event_ticket_types for insert to authenticated
  with check (app_private.has_permission(organization_id, 'sports.manage'));
create policy event_ticket_types_update on app.event_ticket_types for update to authenticated
  using (app_private.has_permission(organization_id, 'sports.manage')) with check (app_private.has_permission(organization_id, 'sports.manage'));
create policy party_packages_insert on app.party_packages for insert to authenticated
  with check (app_private.has_permission(organization_id, 'sports.manage'));
create policy party_packages_update on app.party_packages for update to authenticated
  using (app_private.has_permission(organization_id, 'sports.manage')) with check (app_private.has_permission(organization_id, 'sports.manage'));

-- A team in a running competition cannot be archived; competition entries must be active teams of the same org (FK).
create or replace function app_private.guard_team_archive()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'archived' and old.status <> 'archived' and exists (
       select 1 from app.competition_teams ct join app.competitions c on c.id = ct.competition_id
        where ct.team_id = new.id and ct.status = 'registered' and c.status = 'in_progress') then
    raise exception 'team is playing in a running competition' using errcode = 'AW050';
  end if;
  return new;
end $$;
create trigger teams_guard_archive before update of status on app.teams for each row execute function app_private.guard_team_archive();

-- ===================================================================== games
create or replace function app.create_game(
  p_resource uuid, p_start timestamptz, p_end timestamptz, p_title text, p_format text, p_skill text,
  p_capacity int, p_fee_minor bigint, p_organizer_name text, p_organizer_phone text, p_notes text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_org uuid; v_booking uuid; v_id uuid;
begin
  select organization_id into v_org from app.facility_resources where id = p_resource;
  if not found then raise exception 'resource not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(v_org, 'sports.manage');
  v_booking := app_private.create_booking_core(p_resource, p_start, p_end, 'game', 'reception', 'confirmed', null, null,
                                               coalesce(p_organizer_name, p_title), p_organizer_phone,
                                               left('Game: ' || p_title, 2000), null, null, false);
  insert into app.games (organization_id, title, format, skill_level, resource_id, booking_id, starts_at, ends_at, capacity,
                         fee_minor, organizer_name, organizer_phone, notes, created_by,
                         is_demo)
  values (v_org, trim(p_title), coalesce(p_format, '6v6'), coalesce(p_skill, 'open'), p_resource, v_booking, p_start, p_end,
          p_capacity, p_fee_minor, nullif(trim(p_organizer_name), ''), p_organizer_phone, p_notes, app_private.current_user_id(),
          (select is_demo from app.organizations where id = v_org))
  returning id into v_id;
  return v_id;
end $$;

-- Registers a player: 'registered' while places remain, otherwise 'waitlisted'. Serialised per game (row lock).
create or replace function app.register_game_player(p_game uuid, p_name text, p_phone text)
returns text language plpgsql security definer set search_path = '' as $$
declare g app.games; v_taken int; v_status text;
begin
  select * into g from app.games where id = p_game for update;
  if not found then raise exception 'game not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(g.organization_id, 'sports.manage');
  if g.status <> 'open' or g.ends_at <= now() then
    raise exception 'registration is not open for this game' using errcode = 'AW050';
  end if;
  select count(*) into v_taken from app.game_registrations where game_id = g.id and status in ('registered','checked_in');
  v_status := case when v_taken < g.capacity then 'registered' else 'waitlisted' end;
  insert into app.game_registrations (organization_id, game_id, player_name, phone, status, created_by)
  values (g.organization_id, g.id, trim(p_name), nullif(trim(p_phone), ''), v_status, app_private.current_user_id());
  return v_status;
end $$;

-- Changes one registration. Cancelling a confirmed place promotes the longest-waiting player.
create or replace function app.set_game_registration(p_registration uuid, p_to text, p_side text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare r app.game_registrations; g app.games; v_next uuid;
begin
  select * into r from app.game_registrations where id = p_registration;
  if not found then raise exception 'registration not found' using errcode = 'AW023'; end if;
  select * into g from app.games where id = r.game_id for update;
  perform app_private.require_permission(g.organization_id, 'sports.manage');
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
  elsif p_to = 'registered' and r.status = 'checked_in' then   -- undo a mistaken check-in
    update app.game_registrations set status = 'registered' where id = r.id;
  else
    raise exception 'cannot change registration from % to %', r.status, p_to using errcode = 'AW020';
  end if;
  return p_to;
end $$;

create or replace function app.transition_game(p_game uuid, p_to text, p_reason text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare g app.games;
begin
  select * into g from app.games where id = p_game for update;
  if not found then raise exception 'game not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(g.organization_id, 'sports.manage');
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

-- ============================================================== competitions
-- Fixtures from the registered entries. League: round robin (circle method; optional return legs).
-- Knockout: bracket to the next power of two, seeds placed 1 v N, byes advance automatically.
create or replace function app.generate_fixtures(p_competition uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare
  c app.competitions;
  v_teams uuid[];
  n int; v_rounds int; v_size int; v_round int; v_i int; v_home uuid; v_away uuid; v_count int := 0;
  v_ring uuid[]; v_tmp uuid[]; v_prev uuid[]; v_cur uuid[]; v_id uuid; v_order int[];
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
    v_ring := v_teams;
    if n % 2 = 1 then v_ring := v_ring || array[null::uuid]; end if;   -- null = rest week
    v_size := cardinality(v_ring);
    v_rounds := v_size - 1;
    for v_round in 1..v_rounds loop
      for v_i in 1..(v_size / 2) loop
        v_home := v_ring[v_i];
        v_away := v_ring[v_size + 1 - v_i];
        if v_home is not null and v_away is not null then
          if v_round % 2 = 0 and v_i = 1 then select v_away, v_home into v_home, v_away; end if;  -- balance home games
          v_count := v_count + 1;
          insert into app.matches (organization_id, competition_id, round, match_no, home_team_id, away_team_id)
          values (c.organization_id, c.id, v_round, v_i, v_home, v_away);
          if c.double_round then
            insert into app.matches (organization_id, competition_id, round, match_no, home_team_id, away_team_id)
            values (c.organization_id, c.id, v_round + v_rounds, v_i, v_away, v_home);
            v_count := v_count + 1;
          end if;
        end if;
      end loop;
      -- rotate all but the first position
      v_ring := array[v_ring[1]] || array[v_ring[v_size]] || v_ring[2:v_size - 1];
    end loop;
  else
    v_size := 2;
    while v_size < n loop v_size := v_size * 2; end loop;
    -- Standard seeding order (1 v N, 2 v N-1 … placed so top seeds meet last).
    v_order := array[1];
    while cardinality(v_order) < v_size loop
      v_tmp := null; v_order := (select array_agg(x order by ord) from (
               select o as x, (i * 2 - 1) as ord from unnest(v_order) with ordinality as u(o, i)
               union all
               select cardinality(v_order) * 2 + 1 - o, i * 2 from unnest(v_order) with ordinality as u(o, i)) s);
    end loop;
    -- Round 1.
    v_prev := '{}';
    for v_i in 1..(v_size / 2) loop
      v_home := case when v_order[2 * v_i - 1] <= n then v_teams[v_order[2 * v_i - 1]] end;
      v_away := case when v_order[2 * v_i] <= n then v_teams[v_order[2 * v_i]] end;
      insert into app.matches (organization_id, competition_id, round, match_no, home_team_id, away_team_id, is_bye,
                               status, winner_team_id)
      values (c.organization_id, c.id, 1, v_i, v_home, v_away, v_away is null,
              case when v_away is null then 'completed' else 'pending' end,
              case when v_away is null then v_home end)
      returning id into v_id;
      v_prev := v_prev || v_id;
      v_count := v_count + 1;
    end loop;
    -- Later rounds, linked from the previous one.
    v_round := 1;
    while cardinality(v_prev) > 1 loop
      v_round := v_round + 1;
      v_cur := '{}';
      for v_i in 1..(cardinality(v_prev) / 2) loop
        insert into app.matches (organization_id, competition_id, round, match_no)
        values (c.organization_id, c.id, v_round, v_i) returning id into v_id;
        update app.matches set next_match_id = v_id, next_slot = 'home' where id = v_prev[2 * v_i - 1];
        update app.matches set next_match_id = v_id, next_slot = 'away' where id = v_prev[2 * v_i];
        v_cur := v_cur || v_id;
        v_count := v_count + 1;
      end loop;
      v_prev := v_cur;
    end loop;
    -- Byes advance now. One statement per slot: UPDATE … FROM applies only one joined row per target, and a match
    -- can be fed by two byes (found by tests/db/sports.test.ts).
    update app.matches nm set home_team_id = b.winner_team_id
      from app.matches b
     where b.competition_id = c.id and b.is_bye and b.next_match_id = nm.id and b.next_slot = 'home';
    update app.matches nm set away_team_id = b.winner_team_id
      from app.matches b
     where b.competition_id = c.id and b.is_bye and b.next_match_id = nm.id and b.next_slot = 'away';
  end if;

  update app.competitions set status = 'in_progress' where id = c.id;
  return v_count;
end $$;

-- Books (or re-books) a match through the engine. The old booking is released only after the new one succeeds.
create or replace function app.schedule_match(p_match uuid, p_resource uuid, p_start timestamptz)
returns uuid language plpgsql security definer set search_path = '' as $$
declare m app.matches; c app.competitions; v_booking uuid; v_label text;
begin
  select * into m from app.matches where id = p_match for update;
  if not found then raise exception 'match not found' using errcode = 'AW023'; end if;
  select * into c from app.competitions where id = m.competition_id;
  perform app_private.require_permission(m.organization_id, 'sports.manage');
  if c.status <> 'in_progress' or m.status in ('completed','cancelled') or m.is_bye then
    raise exception 'this match cannot be scheduled' using errcode = 'AW050';
  end if;
  if not exists (select 1 from app.facility_resources where id = p_resource and organization_id = m.organization_id) then
    raise exception 'resource not found' using errcode = 'AW023';
  end if;
  v_label := left(c.name || ' · R' || m.round || ' M' || m.match_no, 120);
  v_booking := app_private.create_booking_core(p_resource, p_start, p_start + make_interval(mins => c.match_minutes),
                                               'game', 'reception', 'confirmed', null, null, v_label, null,
                                               'Match: ' || v_label, null, null, false);
  perform app_private.release_sports_booking(m.booking_id, 'match rescheduled');
  update app.matches set resource_id = p_resource, booking_id = v_booking, scheduled_at = p_start, status = 'scheduled'
   where id = m.id;
  return v_booking;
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
  v_old_winner := m.winner_team_id;

  if c.format = 'knockout' then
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
    v_winner := case when p_home > p_away then m.home_team_id when p_away > p_home then m.away_team_id end;
    p_home_pen := null; p_away_pen := null;
  end if;

  update app.matches
     set home_score = p_home, away_score = p_away, home_penalties = p_home_pen, away_penalties = p_away_pen,
         winner_team_id = v_winner, status = 'completed'
   where id = m.id;
  update app.bookings set status = 'completed' where id = m.booking_id and status in ('confirmed','checked_in');

  -- The competition completes when every match has a result (knockout: the final; league: all fixtures).
  if not exists (select 1 from app.matches where competition_id = c.id and status not in ('completed','cancelled')) then
    update app.competitions set status = 'completed' where id = c.id;
  end if;
  return v_winner;
end $$;

create or replace function app.cancel_competition(p_competition uuid, p_reason text)
returns int language plpgsql security definer set search_path = '' as $$
declare c app.competitions; m record; n int := 0;
begin
  select * into c from app.competitions where id = p_competition for update;
  if not found then raise exception 'competition not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(c.organization_id, 'sports.manage');
  if c.status not in ('draft','in_progress') then raise exception 'competition is already closed' using errcode = 'AW020'; end if;
  perform app_private.require_reason(p_reason);
  for m in select id, booking_id from app.matches where competition_id = c.id and status in ('pending','scheduled') loop
    if m.booking_id is not null and exists (select 1 from app.bookings b where b.id = m.booking_id and lower(b.period) > now()) then
      perform app_private.release_sports_booking(m.booking_id, p_reason);
      n := n + 1;
    end if;
    update app.matches set status = 'cancelled' where id = m.id;
  end loop;
  update app.competitions set status = 'cancelled', notes = left(coalesce(notes || E'\n', '') || 'Cancelled: ' || trim(p_reason), 2000)
   where id = c.id;
  return n;
end $$;

-- ==================================================================== events
create or replace function app.transition_event(p_event uuid, p_to text, p_reason text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare e app.events; r record;
begin
  select * into e from app.events where id = p_event for update;
  if not found then raise exception 'event not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(e.organization_id, 'sports.manage');
  if p_to = 'published' and e.status = 'draft' then
    if e.is_ticketed and not exists (select 1 from app.event_ticket_types where event_id = e.id and active) then
      raise exception 'a ticketed event needs at least one ticket type' using errcode = 'AW050';
    end if;
    update app.events set status = 'published' where id = e.id;
  elsif p_to = 'draft' and e.status = 'published' then
    if exists (select 1 from app.event_tickets where event_id = e.id and status <> 'void') then
      raise exception 'tickets have been issued' using errcode = 'AW050';
    end if;
    update app.events set status = 'draft' where id = e.id;
  elsif p_to = 'cancelled' and e.status in ('draft','published') then
    perform app_private.require_reason(p_reason);
    for r in select booking_id from app.event_resources where event_id = e.id loop
      perform app_private.release_sports_booking(r.booking_id, p_reason);
    end loop;
    update app.event_tickets set status = 'void', void_reason = 'event cancelled: ' || left(trim(p_reason), 200)
     where event_id = e.id and status = 'issued';
    update app.events set status = 'cancelled', cancellation_reason = trim(p_reason) where id = e.id;
  elsif p_to = 'completed' and e.status = 'published' then
    if now() < e.starts_at then raise exception 'the event has not started' using errcode = 'AW020'; end if;
    update app.events set status = 'completed' where id = e.id;
  else
    raise exception 'cannot change event from % to %', e.status, p_to using errcode = 'AW020';
  end if;
  return p_to;
end $$;

create or replace function app.add_event_resource(p_event uuid, p_resource uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare e app.events; v_booking uuid;
begin
  select * into e from app.events where id = p_event for update;
  if not found then raise exception 'event not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(e.organization_id, 'sports.manage');
  if e.status not in ('draft','published') then raise exception 'event is closed' using errcode = 'AW050'; end if;
  if not exists (select 1 from app.facility_resources where id = p_resource and organization_id = e.organization_id) then
    raise exception 'resource not found' using errcode = 'AW023';
  end if;
  v_booking := app_private.create_booking_core(p_resource, e.starts_at, e.ends_at, 'event', 'reception', 'confirmed',
                                               null, null, coalesce(e.organizer_name, e.title), e.organizer_phone,
                                               left('Event: ' || e.title, 2000), null, null, false);
  insert into app.event_resources (organization_id, event_id, resource_id, booking_id)
  values (e.organization_id, e.id, p_resource, v_booking);
  return v_booking;
end $$;

create or replace function app.remove_event_resource(p_event_resource uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare er app.event_resources;
begin
  select * into er from app.event_resources where id = p_event_resource;
  if not found then raise exception 'not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(er.organization_id, 'sports.manage');
  perform app_private.require_reason(p_reason);
  perform app_private.release_sports_booking(er.booking_id, p_reason);
end $$;

-- Issues p_count tickets of one type to one holder; enforces the type quantity and the event capacity together.
create or replace function app.issue_event_tickets(p_ticket_type uuid, p_count int, p_holder_name text, p_holder_phone text)
returns setof text language plpgsql security definer set search_path = '' as $$
declare tt app.event_ticket_types; e app.events; v_used int; v_event_used int; v_code text; i int;
begin
  select * into tt from app.event_ticket_types where id = p_ticket_type;
  if not found then raise exception 'ticket type not found' using errcode = 'AW023'; end if;
  select * into e from app.events where id = tt.event_id for update;   -- serialises issuance per event
  perform app_private.require_permission(e.organization_id, 'sports.manage');
  if e.status <> 'published' or not e.is_ticketed or not tt.active or e.ends_at <= now() then
    raise exception 'tickets are not on issue for this event' using errcode = 'AW050';
  end if;
  if p_count is null or p_count < 1 or p_count > 20 then raise exception 'issue 1 to 20 tickets at a time' using errcode = '22023'; end if;
  select count(*) into v_used from app.event_tickets where ticket_type_id = tt.id and status <> 'void';
  select count(*) into v_event_used from app.event_tickets where event_id = e.id and status <> 'void';
  if v_used + p_count > tt.quantity or (e.capacity is not null and v_event_used + p_count > e.capacity) then
    raise exception 'not enough tickets left' using errcode = 'AW051';
  end if;
  for i in 1..p_count loop
    loop
      v_code := 'TK-' || app_private.random_code(8);
      begin
        insert into app.event_tickets (organization_id, event_id, ticket_type_id, code, holder_name, holder_phone,
                                       payment_status, issued_by)
        values (e.organization_id, e.id, tt.id, v_code, trim(p_holder_name), nullif(trim(p_holder_phone), ''),
                case when tt.price_minor > 0 then 'not_collected' else 'complimentary' end, app_private.current_user_id());
        exit;
      exception when unique_violation then null;   -- code collision: draw again
      end;
    end loop;
    return next v_code;
  end loop;
end $$;

-- Door check-in by code (case-insensitive). Returns the ticket id; a used, void or unknown code is refused.
create or replace function app.check_in_ticket(p_org uuid, p_code text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare t app.event_tickets; e app.events;
begin
  perform app_private.require_permission(p_org, 'sports.manage');
  select * into t from app.event_tickets where organization_id = p_org and code = upper(trim(p_code)) for update;
  if not found then raise exception 'unknown ticket' using errcode = 'AW054'; end if;
  select * into e from app.events where id = t.event_id;
  if t.status <> 'issued' or e.status <> 'published' then
    raise exception 'ticket is %', t.status using errcode = 'AW054';
  end if;
  update app.event_tickets set status = 'checked_in', checked_in_at = now(), checked_in_by = app_private.current_user_id()
   where id = t.id;
  return t.id;
end $$;

create or replace function app.void_ticket(p_ticket uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare t app.event_tickets;
begin
  select * into t from app.event_tickets where id = p_ticket for update;
  if not found then raise exception 'ticket not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(t.organization_id, 'sports.manage');
  perform app_private.require_reason(p_reason);
  if t.status <> 'issued' then raise exception 'only unused tickets can be voided' using errcode = 'AW020'; end if;
  update app.event_tickets set status = 'void', void_reason = trim(p_reason) where id = t.id;
end $$;

-- =================================================================== parties
create or replace function app.create_party(
  p_resource uuid, p_start timestamptz, p_package uuid, p_duration_minutes int, p_host_name text, p_host_phone text,
  p_celebrant_name text, p_celebrant_age int, p_guests int, p_notes text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare v_org uuid; pk app.party_packages; v_minutes int; v_booking uuid; v_id uuid;
begin
  select organization_id into v_org from app.facility_resources where id = p_resource;
  if not found then raise exception 'resource not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(v_org, 'sports.manage');
  if p_package is not null then
    select * into pk from app.party_packages where id = p_package and organization_id = v_org and active;
    if not found then raise exception 'package not found' using errcode = 'AW023'; end if;
    if p_guests > pk.max_guests then raise exception 'more guests than the package allows' using errcode = 'AW051'; end if;
    v_minutes := pk.duration_minutes;
  else
    v_minutes := p_duration_minutes;
  end if;
  if v_minutes is null then raise exception 'a duration is required' using errcode = 'AW014'; end if;
  v_booking := app_private.create_booking_core(p_resource, p_start, p_start + make_interval(mins => v_minutes), 'event',
                                               'reception', 'confirmed', null, null, p_host_name, p_host_phone,
                                               left('Party: ' || coalesce(p_celebrant_name, p_host_name), 2000), null, null, false);
  insert into app.parties (organization_id, package_id, resource_id, booking_id, starts_at, ends_at, host_name, host_phone,
                           celebrant_name, celebrant_age, guests_expected, notes, created_by, is_demo)
  values (v_org, p_package, p_resource, v_booking, p_start, p_start + make_interval(mins => v_minutes), trim(p_host_name),
          nullif(trim(p_host_phone), ''), nullif(trim(p_celebrant_name), ''), p_celebrant_age, p_guests, p_notes,
          app_private.current_user_id(), (select is_demo from app.organizations where id = v_org))
  returning id into v_id;
  return v_id;
end $$;

create or replace function app.transition_party(p_party uuid, p_to text, p_reason text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare p app.parties;
begin
  select * into p from app.parties where id = p_party for update;
  if not found then raise exception 'party not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(p.organization_id, 'sports.manage');
  if p_to = 'cancelled' and p.status = 'confirmed' then
    perform app_private.require_reason(p_reason);
    perform app_private.release_sports_booking(p.booking_id, p_reason);
    update app.parties set status = 'cancelled', cancellation_reason = trim(p_reason) where id = p.id;
  elsif p_to = 'completed' and p.status = 'confirmed' then
    if now() < p.starts_at then raise exception 'the party has not started' using errcode = 'AW020'; end if;
    update app.parties set status = 'completed' where id = p.id;
    update app.bookings set status = 'completed' where id = p.booking_id and status in ('confirmed','checked_in');
  else
    raise exception 'cannot change party from % to %', p.status, p_to using errcode = 'AW020';
  end if;
  return p_to;
end $$;

-- ============================================================= function grants
revoke all on function app_private.release_sports_booking(uuid, text) from public, anon, authenticated;
revoke all on function app_private.random_code(int) from public, anon, authenticated;
revoke all on function app_private.guard_team_archive() from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array[
    'app.create_game(uuid, timestamptz, timestamptz, text, text, text, int, bigint, text, text, text)',
    'app.register_game_player(uuid, text, text)', 'app.set_game_registration(uuid, text, text)',
    'app.transition_game(uuid, text, text)', 'app.generate_fixtures(uuid)',
    'app.schedule_match(uuid, uuid, timestamptz)', 'app.record_match_result(uuid, smallint, smallint, smallint, smallint)',
    'app.cancel_competition(uuid, text)', 'app.transition_event(uuid, text, text)', 'app.add_event_resource(uuid, uuid)',
    'app.remove_event_resource(uuid, text)', 'app.issue_event_tickets(uuid, int, text, text)',
    'app.check_in_ticket(uuid, text)', 'app.void_ticket(uuid, text)',
    'app.create_party(uuid, timestamptz, uuid, int, text, text, text, int, int, text)',
    'app.transition_party(uuid, text, text)'] loop
    execute 'revoke all on function ' || f || ' from public, anon';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
grant select on app.competition_standings to authenticated;
