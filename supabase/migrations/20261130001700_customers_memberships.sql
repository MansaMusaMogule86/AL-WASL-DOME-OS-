-- =============================================================================
-- Customers (CRM foundation) and memberships with perks, digital member cards and NFC cards (D-052).
-- Owner-authorized exception ahead of Phase 02 sign-off (Phase 03 scope). Money: plan prices are recorded terms only;
-- nothing is charged, posted or refunded (Phase 04). Discounts are NOT a perk yet (they change what customers pay).
-- NFC cards store only a random identifier (never personal data); a card tap is a lookup, not proof of identity.
-- =============================================================================

insert into app.permissions (key, module, description_en, description_ar, is_sensitive) values
  ('customers.read',     'customers', 'View customers, their history and memberships', 'عرض العملاء وسجلهم وعضوياتهم', false),
  ('customers.manage',   'customers', 'Create and edit customers', 'إنشاء العملاء وتعديلهم', true),
  ('memberships.manage', 'customers', 'Manage membership plans, issue/cancel memberships, link/block cards, record perk use',
                                      'إدارة خطط العضوية وإصدار العضويات وإلغائها وربط البطاقات وحظرها وتسجيل استخدام المزايا', true);
-- PERMISSION_MATRIX: customers.read OW MG AC RC OP AU (marketing gets segment-level data only — not granted here);
-- customers.manage OW MG RC; memberships / packages F for OW MG RC.
insert into app.role_permissions (role_id, permission_key)
select r.id, g.perm from app.roles r
  join (values
    ('owner','customers.read'), ('owner','customers.manage'), ('owner','memberships.manage'),
    ('manager','customers.read'), ('manager','customers.manage'), ('manager','memberships.manage'),
    ('receptionist','customers.read'), ('receptionist','customers.manage'), ('receptionist','memberships.manage'),
    ('accountant','customers.read'), ('operations','customers.read'), ('auditor','customers.read')
  ) as g(role_key, perm) on g.role_key = r.key
 where r.organization_id is null;

-- ================================================================= customers
create table app.customers (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references app.organizations(id),
  full_name         text not null check (length(trim(full_name)) between 2 and 120),
  phone             text check (phone ~ '^\+[1-9][0-9]{6,14}$'),
  email             text check (email is null or (length(email) <= 254 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  date_of_birth     date check (date_of_birth is null or date_of_birth between '1900-01-01' and current_date),
  notes             text check (notes is null or length(notes) <= 2000),
  marketing_consent boolean not null default false,
  consent_at        timestamptz,
  status            text not null default 'active' check (status in ('active','archived')),
  is_demo           boolean not null default false,
  created_by        uuid,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (organization_id, id),
  check (marketing_consent = (consent_at is not null))
);
create unique index customers_phone_uniq on app.customers (organization_id, phone) where phone is not null;
create unique index customers_email_uniq on app.customers (organization_id, lower(email)) where email is not null;
create index customers_name_idx on app.customers (organization_id, lower(full_name));

-- ========================================================== membership plans
create table app.membership_plans (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid not null references app.organizations(id),
  name_en               text not null check (length(trim(name_en)) between 2 and 60),
  name_ar               text check (name_ar is null or length(trim(name_ar)) between 2 and 60),
  billing_period        text not null default 'monthly' check (billing_period in ('monthly','yearly')),
  price_minor           bigint check (price_minor is null or price_minor >= 0),  -- recorded; not charged (Phase 04)
  currency              char(3) not null default 'AED' check (currency ~ '^[A-Z]{3}$'),
  booking_window_days   smallint not null default 7 check (booking_window_days between 0 and 90),
  free_hours_per_month  smallint not null default 0 check (free_hours_per_month between 0 and 100),
  guest_passes_per_month smallint not null default 0 check (guest_passes_per_month between 0 and 100),
  member_only_games     boolean not null default false,
  party_priority        boolean not null default false,
  perks_note            text check (perks_note is null or length(perks_note) <= 1000),
  color                 text check (color is null or color ~ '^#[0-9A-Fa-f]{6}$'),
  active                boolean not null default true,
  is_demo               boolean not null default false,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (organization_id, id)
);
create unique index membership_plans_name_uniq on app.membership_plans (organization_id, lower(trim(name_en)));

-- =============================================================== memberships
create table app.memberships (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  customer_id     uuid not null,
  plan_id         uuid not null,
  card_number     text not null check (card_number ~ '^M-[A-Z0-9]{8}$'),   -- digital card / QR content
  starts_on       date not null,
  ends_on         date not null check (ends_on >= starts_on and ends_on <= starts_on + 400),
  status          text not null default 'active' check (status in ('active','cancelled')),
  cancel_reason   text,
  is_demo         boolean not null default false,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, card_number),
  foreign key (organization_id, customer_id) references app.customers(organization_id, id),
  foreign key (organization_id, plan_id) references app.membership_plans(organization_id, id),
  check ((status = 'cancelled') = (cancel_reason is not null)),
  -- one active membership per customer at any date
  exclude using gist (customer_id with =, daterange(starts_on, ends_on, '[]') with &&) where (status = 'active')
);
create index memberships_customer_idx on app.memberships (customer_id);

-- Physical NFC cards (or other tap media) bound to a membership. Only a random UID is stored.
create table app.membership_cards (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  membership_id   uuid not null,
  card_uid        text not null check (card_uid ~ '^[0-9A-F]{4,32}$'),
  status          text not null default 'active' check (status in ('active','blocked')),
  blocked_reason  text,
  issued_by       uuid,
  issued_at       timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, membership_id) references app.memberships(organization_id, id),
  check ((status = 'blocked') = (blocked_reason is not null))
);
create unique index membership_cards_uid_uniq on app.membership_cards (organization_id, card_uid) where status = 'active';

-- Perk use (free hours, guest passes). Voiding is a status change, never a DELETE.
create table app.membership_usage (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  membership_id   uuid not null,
  kind            text not null check (kind in ('free_hour','guest_pass')),
  quantity        smallint not null check (quantity between 1 and 10),
  used_on         date not null,
  note            text check (note is null or length(note) <= 300),
  voided_at       timestamptz,
  void_reason     text,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, membership_id) references app.memberships(organization_id, id),
  check ((voided_at is null) = (void_reason is null))
);
create index membership_usage_idx on app.membership_usage (membership_id, used_on) where voided_at is null;

-- ===================================================== touch, audit, RLS, grants
do $$
declare t text;
begin
  foreach t in array array['customers','membership_plans','memberships','membership_cards','membership_usage'] loop
    if t <> 'membership_usage' then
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

grant insert (organization_id, full_name, phone, email, date_of_birth, notes, marketing_consent, consent_at, created_by)
  on app.customers to authenticated;
grant update (full_name, phone, email, date_of_birth, notes, marketing_consent, consent_at, status) on app.customers to authenticated;
create policy customers_insert on app.customers for insert to authenticated
  with check (app_private.has_permission(organization_id, 'customers.manage') and created_by = app_private.current_user_id());
create policy customers_update on app.customers for update to authenticated
  using (app_private.has_permission(organization_id, 'customers.manage'))
  with check (app_private.has_permission(organization_id, 'customers.manage'));

grant insert (organization_id, name_en, name_ar, billing_period, price_minor, booking_window_days, free_hours_per_month,
              guest_passes_per_month, member_only_games, party_priority, perks_note, color) on app.membership_plans to authenticated;
grant update (name_en, name_ar, price_minor, booking_window_days, free_hours_per_month, guest_passes_per_month,
              member_only_games, party_priority, perks_note, color, active) on app.membership_plans to authenticated;
create policy membership_plans_insert on app.membership_plans for insert to authenticated
  with check (app_private.has_permission(organization_id, 'memberships.manage'));
create policy membership_plans_update on app.membership_plans for update to authenticated
  using (app_private.has_permission(organization_id, 'memberships.manage'))
  with check (app_private.has_permission(organization_id, 'memberships.manage'));
-- Rule 12: rows created in a DEMO organization are always flagged demo (the app cannot set or clear the flag).
create or replace function app_private.inherit_demo_flag()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.is_demo := coalesce((select is_demo from app.organizations where id = new.organization_id), false);
  return new;
end $$;
create trigger customers_demo before insert on app.customers for each row execute function app_private.inherit_demo_flag();
create trigger membership_plans_demo before insert on app.membership_plans for each row execute function app_private.inherit_demo_flag();
revoke all on function app_private.inherit_demo_flag() from public, anon, authenticated;
-- memberships, cards and usage change only through the functions below.

-- ================================================================= functions
-- Months a plan grants allowances in (calendar months in Asia/Dubai).
create or replace function app_private.dubai_today()
returns date language sql stable set search_path = '' as $$ select (now() at time zone 'Asia/Dubai')::date $$;

create or replace function app.issue_membership(p_customer uuid, p_plan uuid, p_starts_on date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c app.customers; pl app.membership_plans; v_id uuid; v_code text; v_end date;
begin
  select * into c from app.customers where id = p_customer;
  if not found then raise exception 'customer not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(c.organization_id, 'memberships.manage');
  select * into pl from app.membership_plans where id = p_plan and organization_id = c.organization_id and active;
  if not found then raise exception 'plan not found' using errcode = 'AW023'; end if;
  if c.status <> 'active' then raise exception 'customer is archived' using errcode = 'AW060'; end if;
  v_end := (p_starts_on + case pl.billing_period when 'monthly' then interval '1 month' else interval '1 year' end - interval '1 day')::date;
  loop
    v_code := 'M-' || app_private.random_code(8);
    begin
      insert into app.memberships (organization_id, customer_id, plan_id, card_number, starts_on, ends_on, created_by, is_demo)
      values (c.organization_id, c.id, pl.id, v_code, p_starts_on, v_end, app_private.current_user_id(), c.is_demo)
      returning id into v_id;
      exit;
    exception
      when unique_violation then
        if sqlerrm not like '%card_number%' then raise; end if;
      when exclusion_violation then
        raise exception 'the customer already has a membership for these dates' using errcode = 'AW061';
    end;
  end loop;
  return v_id;
end $$;

create or replace function app.cancel_membership(p_membership uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare m app.memberships;
begin
  select * into m from app.memberships where id = p_membership for update;
  if not found then raise exception 'membership not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(m.organization_id, 'memberships.manage');
  if m.status <> 'active' then raise exception 'membership already cancelled' using errcode = 'AW020'; end if;
  perform app_private.require_reason(p_reason);
  update app.memberships set status = 'cancelled', cancel_reason = trim(p_reason) where id = m.id;
  update app.membership_cards set status = 'blocked', blocked_reason = 'membership cancelled' where membership_id = m.id and status = 'active';
end $$;

-- Readers emit the card UID as hex or decimal, with or without separators; store upper-case hex/decimal digits only.
create or replace function app_private.normalize_card_uid(p text)
returns text language sql immutable set search_path = '' as $$
  select nullif(upper(regexp_replace(coalesce(p, ''), '[^0-9A-Fa-f]', '', 'g')), '')
$$;

create or replace function app.link_membership_card(p_membership uuid, p_uid text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare m app.memberships; v_uid text := app_private.normalize_card_uid(p_uid); v_id uuid;
begin
  select * into m from app.memberships where id = p_membership;
  if not found then raise exception 'membership not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(m.organization_id, 'memberships.manage');
  if m.status <> 'active' then raise exception 'membership is not active' using errcode = 'AW060'; end if;
  if v_uid is null or v_uid !~ '^[0-9A-F]{4,32}$' then raise exception 'invalid card id' using errcode = '22023'; end if;
  insert into app.membership_cards (organization_id, membership_id, card_uid, issued_by)
  values (m.organization_id, m.id, v_uid, app_private.current_user_id()) returning id into v_id;   -- 23505 if in use
  return v_id;
end $$;

create or replace function app.block_membership_card(p_card uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare k app.membership_cards;
begin
  select * into k from app.membership_cards where id = p_card for update;
  if not found then raise exception 'card not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(k.organization_id, 'memberships.manage');
  if k.status <> 'active' then raise exception 'card already blocked' using errcode = 'AW020'; end if;
  perform app_private.require_reason(p_reason);
  update app.membership_cards set status = 'blocked', blocked_reason = trim(p_reason) where id = k.id;
end $$;

-- Perk balance for the current Dubai calendar month.
create or replace function app.membership_balance(p_membership uuid)
returns table (free_hours_left int, guest_passes_left int)
language sql stable security definer set search_path = '' as $$
  select greatest(pl.free_hours_per_month - coalesce(sum(u.quantity) filter (where u.kind = 'free_hour'), 0), 0)::int,
         greatest(pl.guest_passes_per_month - coalesce(sum(u.quantity) filter (where u.kind = 'guest_pass'), 0), 0)::int
    from app.memberships m
    join app.membership_plans pl on pl.id = m.plan_id
    left join app.membership_usage u on u.membership_id = m.id and u.voided_at is null
          and date_trunc('month', u.used_on) = date_trunc('month', app_private.dubai_today())
   where m.id = p_membership and app_private.has_permission(m.organization_id, 'customers.read')
   group by pl.free_hours_per_month, pl.guest_passes_per_month
$$;

create or replace function app.use_membership_perk(p_membership uuid, p_kind text, p_quantity int, p_note text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare m app.memberships; v_left int; v_id uuid; v_today date := app_private.dubai_today();
begin
  select * into m from app.memberships where id = p_membership for update;   -- serialises perk use per membership
  if not found then raise exception 'membership not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(m.organization_id, 'memberships.manage');
  if m.status <> 'active' or v_today not between m.starts_on and m.ends_on then
    raise exception 'membership is not valid today' using errcode = 'AW060';
  end if;
  select case p_kind when 'free_hour' then b.free_hours_left when 'guest_pass' then b.guest_passes_left end
    into v_left from app.membership_balance(m.id) b;
  if p_kind not in ('free_hour','guest_pass') then raise exception 'unknown perk' using errcode = '22023'; end if;
  if p_quantity is null or p_quantity < 1 or coalesce(v_left, 0) < p_quantity then
    raise exception 'not enough perk balance this month' using errcode = 'AW051';
  end if;
  insert into app.membership_usage (organization_id, membership_id, kind, quantity, used_on, note, created_by)
  values (m.organization_id, m.id, p_kind, p_quantity, v_today, nullif(trim(p_note), ''), app_private.current_user_id())
  returning id into v_id;
  return v_id;
end $$;

create or replace function app.void_membership_usage(p_usage uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare u app.membership_usage;
begin
  select * into u from app.membership_usage where id = p_usage for update;
  if not found then raise exception 'not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(u.organization_id, 'memberships.manage');
  if u.voided_at is not null then raise exception 'already voided' using errcode = 'AW020'; end if;
  perform app_private.require_reason(p_reason);
  update app.membership_usage set voided_at = now(), void_reason = trim(p_reason) where id = u.id;
end $$;

-- Reception desk: a digital card code (M-XXXXXXXX) or an NFC UID → the member, plan, validity and balance.
-- Blocked/unknown cards return nothing (the UI says "not recognised"); a cancelled or expired membership is returned
-- with valid = false so staff can explain why.
create or replace function app.lookup_member_card(p_org uuid, p_code text)
returns table (membership_id uuid, customer_id uuid, full_name text, phone text, plan_name_en text, plan_name_ar text,
               plan_color text, starts_on date, ends_on date, status text, valid boolean, via text,
               free_hours_left int, guest_passes_left int)
language plpgsql stable security definer set search_path = '' as $$
declare v_code text := upper(trim(coalesce(p_code, ''))); v_m uuid; v_via text;
begin
  perform app_private.require_permission(p_org, 'customers.read');
  if v_code ~ '^M-[A-Z0-9]{8}$' then
    select m.id into v_m from app.memberships m where m.organization_id = p_org and m.card_number = v_code;
    v_via := 'digital';
  else
    select k.membership_id into v_m from app.membership_cards k
     where k.organization_id = p_org and k.status = 'active' and k.card_uid = app_private.normalize_card_uid(v_code);
    v_via := 'nfc';
  end if;
  if v_m is null then return; end if;
  return query
    select m.id, c.id, c.full_name, c.phone, pl.name_en, pl.name_ar, pl.color, m.starts_on, m.ends_on, m.status,
           (m.status = 'active' and app_private.dubai_today() between m.starts_on and m.ends_on), v_via,
           b.free_hours_left, b.guest_passes_left
      from app.memberships m join app.customers c on c.id = m.customer_id join app.membership_plans pl on pl.id = m.plan_id
      left join lateral app.membership_balance(m.id) b on true
     where m.id = v_m;
end $$;

revoke all on function app_private.dubai_today() from public, anon;
grant execute on function app_private.dubai_today() to authenticated;
revoke all on function app_private.normalize_card_uid(text) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['app.issue_membership(uuid, uuid, date)', 'app.cancel_membership(uuid, text)',
    'app.link_membership_card(uuid, text)', 'app.block_membership_card(uuid, text)', 'app.membership_balance(uuid)',
    'app.use_membership_perk(uuid, text, int, text)', 'app.void_membership_usage(uuid, text)',
    'app.lookup_member_card(uuid, text)'] loop
    execute 'revoke all on function ' || f || ' from public, anon';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
