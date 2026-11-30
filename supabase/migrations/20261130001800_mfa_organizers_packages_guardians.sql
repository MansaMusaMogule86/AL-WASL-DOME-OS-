-- =============================================================================
-- D-053: (1) organizers must use MFA like staff (enforced in the database), (2) member-only games are enforced,
-- (3) packages — prepaid session bundles held by customers (price recorded only), (4) guardians — parent/child links.
-- =============================================================================

-- ------------------------------------------------------------ (1) organizer MFA
-- Same functions as migration 0300, with the aal2 requirement extended from staff roles to the organizer role.
create or replace function app_private.mfa_required(r app.roles)
returns boolean language sql immutable set search_path = '' as $$ select r.is_staff or r.key = 'organizer' $$;

create or replace function app_private.is_member(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from app.organization_members m
      join app.roles r on r.id = m.role_id
      join app.organizations o on o.id = m.organization_id
     where m.organization_id = p_org and m.user_id = app_private.current_user_id()
       and m.status = 'active' and o.status = 'active'
       and (not app_private.mfa_required(r) or app_private.current_aal() = 'aal2'))
$$;

create or replace function app_private.has_permission(p_org uuid, p_permission text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from app.organization_members m
      join app.roles r on r.id = m.role_id
      join app.role_permissions rp on rp.role_id = r.id
      join app.organizations o on o.id = m.organization_id
     where m.organization_id = p_org and m.user_id = app_private.current_user_id()
       and m.status = 'active' and o.status = 'active' and rp.permission_key = p_permission
       and (not app_private.mfa_required(r) or app_private.current_aal() = 'aal2'))
$$;

create or replace function app.my_permissions(p_org uuid)
returns setof text language sql stable security definer set search_path = '' as $$
  select rp.permission_key
    from app.organization_members m
    join app.roles r on r.id = m.role_id
    join app.role_permissions rp on rp.role_id = r.id
    join app.organizations o on o.id = m.organization_id
   where m.organization_id = p_org and m.user_id = app_private.current_user_id()
     and m.status = 'active' and o.status = 'active'
     and (not app_private.mfa_required(r) or app_private.current_aal() = 'aal2')
   order by 1
$$;
revoke all on function app_private.mfa_required(app.roles) from public, anon;
grant execute on function app_private.mfa_required(app.roles) to authenticated;

-- ------------------------------------------------------ (2) member-only games
alter table app.games add column members_only boolean not null default false;

-- A member-only game accepts a player only if their phone belongs to a customer with a membership valid on the game
-- day whose plan grants member-only games. Re-defines register_game_player (1600) with that check added.
create or replace function app.register_game_player(p_game uuid, p_name text, p_phone text)
returns text language plpgsql security definer set search_path = '' as $$
declare g app.games; v_taken int; v_status text; v_phone text := nullif(trim(p_phone), '');
begin
  select * into g from app.games where id = p_game for update;
  if not found then raise exception 'game not found' using errcode = 'AW023'; end if;
  perform app_private.require_game_runner(g);
  if g.status <> 'open' or g.ends_at <= now() then
    raise exception 'registration is not open for this game' using errcode = 'AW050';
  end if;
  if g.members_only and not exists (
       select 1 from app.customers c
         join app.memberships m on m.customer_id = c.id
         join app.membership_plans pl on pl.id = m.plan_id
        where c.organization_id = g.organization_id and c.phone = v_phone and c.status = 'active'
          and m.status = 'active' and pl.member_only_games
          and (g.starts_at at time zone 'Asia/Dubai')::date between m.starts_on and m.ends_on) then
    raise exception 'this game is for members only' using errcode = 'AW062';
  end if;
  select count(*) into v_taken from app.game_registrations where game_id = g.id and status in ('registered','checked_in');
  v_status := case when v_taken < g.capacity then 'registered' else 'waitlisted' end;
  insert into app.game_registrations (organization_id, game_id, player_name, phone, status, created_by)
  values (g.organization_id, g.id, trim(p_name), v_phone, v_status, app_private.current_user_id());
  return v_status;
end $$;

create or replace function app.set_game_members_only(p_game uuid, p_members_only boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare g app.games;
begin
  select * into g from app.games where id = p_game for update;
  if not found then raise exception 'game not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(g.organization_id, 'sports.manage');
  if g.status not in ('open','closed') then raise exception 'game is closed' using errcode = 'AW050'; end if;
  update app.games set members_only = p_members_only where id = g.id;
end $$;

-- ----------------------------------------------------------------- (3) packages
create table app.package_products (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  name_en         text not null check (length(trim(name_en)) between 2 and 80),
  name_ar         text check (name_ar is null or length(trim(name_ar)) between 2 and 80),
  kind            text not null default 'pitch_hours' check (kind in ('pitch_hours','game_entries','party','other')),
  sessions        smallint not null check (sessions between 1 and 200),
  valid_days      smallint not null check (valid_days between 1 and 730),
  price_minor     bigint check (price_minor is null or price_minor >= 0),   -- recorded; not charged (Phase 04)
  currency        char(3) not null default 'AED' check (currency ~ '^[A-Z]{3}$'),
  active          boolean not null default true,
  is_demo         boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, id)
);
create unique index package_products_name_uniq on app.package_products (organization_id, lower(trim(name_en)));

create table app.customer_packages (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  customer_id     uuid not null,
  product_id      uuid not null,
  sessions_total  smallint not null check (sessions_total between 1 and 200),
  starts_on       date not null,
  expires_on      date not null check (expires_on >= starts_on),
  status          text not null default 'active' check (status in ('active','cancelled')),
  cancel_reason   text,
  is_demo         boolean not null default false,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, customer_id) references app.customers(organization_id, id),
  foreign key (organization_id, product_id) references app.package_products(organization_id, id),
  check ((status = 'cancelled') = (cancel_reason is not null))
);
create index customer_packages_customer_idx on app.customer_packages (customer_id);

create table app.package_redemptions (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null references app.organizations(id),
  customer_package_id uuid not null,
  quantity            smallint not null check (quantity between 1 and 20),
  note                text check (note is null or length(note) <= 300),
  redeemed_on         date not null,
  voided_at           timestamptz,
  void_reason         text,
  created_by          uuid,
  created_at          timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, customer_package_id) references app.customer_packages(organization_id, id),
  check ((voided_at is null) = (void_reason is null))
);
create index package_redemptions_idx on app.package_redemptions (customer_package_id) where voided_at is null;

-- ---------------------------------------------------------------- (4) guardians
create table app.customer_guardians (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  guardian_id     uuid not null,
  dependent_id    uuid not null,
  relation        text not null default 'parent' check (relation in ('parent','guardian','other')),
  can_pick_up     boolean not null default true,
  active          boolean not null default true,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, id),
  unique (guardian_id, dependent_id),
  foreign key (organization_id, guardian_id) references app.customers(organization_id, id),
  foreign key (organization_id, dependent_id) references app.customers(organization_id, id),
  check (guardian_id <> dependent_id)
);

-- ===================================================== touch, audit, RLS, grants
do $$
declare t text;
begin
  foreach t in array array['package_products','customer_packages','package_redemptions','customer_guardians'] loop
    if t <> 'package_redemptions' then
      execute format('create trigger %I before update on app.%I for each row execute function app_private.touch_updated_at()', t || '_touch', t);
    end if;
    execute format('create trigger %I after insert or update or delete on app.%I for each row execute function app_private.audit_row()', 'audit_' || t, t);
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
    execute format('grant select on app.%I to authenticated', t);
    execute format('create policy %I on app.%I for select to authenticated using (app_private.has_permission(organization_id, %L))',
                   t || '_select', t, 'customers.read');
  end loop;
end $$;
create trigger package_products_demo before insert on app.package_products for each row execute function app_private.inherit_demo_flag();

grant insert (organization_id, name_en, name_ar, kind, sessions, valid_days, price_minor) on app.package_products to authenticated;
grant update (name_en, name_ar, price_minor, active) on app.package_products to authenticated;
create policy package_products_insert on app.package_products for insert to authenticated
  with check (app_private.has_permission(organization_id, 'memberships.manage'));
create policy package_products_update on app.package_products for update to authenticated
  using (app_private.has_permission(organization_id, 'memberships.manage'))
  with check (app_private.has_permission(organization_id, 'memberships.manage'));

grant insert (organization_id, guardian_id, dependent_id, relation, can_pick_up, created_by) on app.customer_guardians to authenticated;
grant update (relation, can_pick_up, active) on app.customer_guardians to authenticated;
create policy customer_guardians_insert on app.customer_guardians for insert to authenticated
  with check (app_private.has_permission(organization_id, 'customers.manage') and created_by = app_private.current_user_id());
create policy customer_guardians_update on app.customer_guardians for update to authenticated
  using (app_private.has_permission(organization_id, 'customers.manage'))
  with check (app_private.has_permission(organization_id, 'customers.manage'));

-- No cycles: a dependent cannot be the guardian of their own guardian.
create or replace function app_private.guard_guardian_cycle()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from app.customer_guardians g
              where g.guardian_id = new.dependent_id and g.dependent_id = new.guardian_id and g.active) then
    raise exception 'guardian links cannot be circular' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger customer_guardians_cycle before insert or update on app.customer_guardians
  for each row execute function app_private.guard_guardian_cycle();

-- ------------------------------------------------------------- package functions
create or replace function app.sell_package(p_customer uuid, p_product uuid, p_starts_on date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c app.customers; pr app.package_products; v_id uuid;
begin
  select * into c from app.customers where id = p_customer;
  if not found then raise exception 'customer not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(c.organization_id, 'memberships.manage');
  if c.status <> 'active' then raise exception 'customer is archived' using errcode = 'AW060'; end if;
  select * into pr from app.package_products where id = p_product and organization_id = c.organization_id and active;
  if not found then raise exception 'package not found' using errcode = 'AW023'; end if;
  insert into app.customer_packages (organization_id, customer_id, product_id, sessions_total, starts_on, expires_on, created_by, is_demo)
  values (c.organization_id, c.id, pr.id, pr.sessions, p_starts_on, p_starts_on + pr.valid_days - 1, app_private.current_user_id(), c.is_demo)
  returning id into v_id;
  return v_id;
end $$;

create or replace function app.package_remaining(p_package uuid)
returns int language sql stable security definer set search_path = '' as $$
  select (cp.sessions_total - coalesce(sum(r.quantity) filter (where r.voided_at is null), 0))::int
    from app.customer_packages cp left join app.package_redemptions r on r.customer_package_id = cp.id
   where cp.id = p_package and app_private.has_permission(cp.organization_id, 'customers.read')
   group by cp.sessions_total
$$;

create or replace function app.redeem_package(p_package uuid, p_quantity int, p_note text default null)
returns int language plpgsql security definer set search_path = '' as $$
declare cp app.customer_packages; v_left int; v_today date := app_private.dubai_today();
begin
  select * into cp from app.customer_packages where id = p_package for update;   -- serialises redemptions per package
  if not found then raise exception 'package not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(cp.organization_id, 'memberships.manage');
  if cp.status <> 'active' or v_today not between cp.starts_on and cp.expires_on then
    raise exception 'package is not valid today' using errcode = 'AW060';
  end if;
  v_left := app.package_remaining(cp.id);
  if p_quantity is null or p_quantity < 1 or v_left < p_quantity then
    raise exception 'not enough sessions left' using errcode = 'AW051';
  end if;
  insert into app.package_redemptions (organization_id, customer_package_id, quantity, note, redeemed_on, created_by)
  values (cp.organization_id, cp.id, p_quantity, nullif(trim(p_note), ''), v_today, app_private.current_user_id());
  return v_left - p_quantity;
end $$;

create or replace function app.void_package_redemption(p_redemption uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare r app.package_redemptions;
begin
  select * into r from app.package_redemptions where id = p_redemption for update;
  if not found then raise exception 'not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(r.organization_id, 'memberships.manage');
  if r.voided_at is not null then raise exception 'already voided' using errcode = 'AW020'; end if;
  perform app_private.require_reason(p_reason);
  update app.package_redemptions set voided_at = now(), void_reason = trim(p_reason) where id = r.id;
end $$;

create or replace function app.cancel_package(p_package uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare cp app.customer_packages;
begin
  select * into cp from app.customer_packages where id = p_package for update;
  if not found then raise exception 'package not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(cp.organization_id, 'memberships.manage');
  if cp.status <> 'active' then raise exception 'already cancelled' using errcode = 'AW020'; end if;
  perform app_private.require_reason(p_reason);
  update app.customer_packages set status = 'cancelled', cancel_reason = trim(p_reason) where id = cp.id;
end $$;

revoke all on function app_private.guard_guardian_cycle() from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['app.set_game_members_only(uuid, boolean)', 'app.sell_package(uuid, uuid, date)',
    'app.package_remaining(uuid)', 'app.redeem_package(uuid, int, text)', 'app.void_package_redemption(uuid, text)',
    'app.cancel_package(uuid, text)'] loop
    execute 'revoke all on function ' || f || ' from public, anon';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
