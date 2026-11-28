-- =============================================================================
-- Phase 02 / Migration 0700: bookings, allocations (the availability authority),
-- items, status history, recurring series. Spec: docs/BOOKING_ENGINE.md.
-- Writes happen ONLY through SECURITY DEFINER functions (migration 0800):
-- authenticated users get SELECT on these tables and nothing else.
-- =============================================================================

create table app.recurring_bookings (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references app.organizations(id),
  resource_id       uuid not null,
  kind              text not null default 'customer' check (kind in ('customer','academy','internal')),
  weekday           smallint not null check (weekday between 1 and 7),
  start_time        time not null,
  duration_minutes  int not null check (duration_minutes > 0),
  interval_weeks    smallint not null default 1 check (interval_weeks between 1 and 4),
  valid_from        date not null,
  valid_to          date not null,
  contact_name      text,
  contact_phone     text check (contact_phone ~ '^\+[1-9][0-9]{6,14}$'),
  notes             text,
  status            text not null default 'active' check (status in ('active','ended','cancelled')),
  created_by        uuid references app.profiles(id),
  created_at        timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, resource_id) references app.facility_resources(organization_id, id),
  check (valid_to >= valid_from and valid_to <= valid_from + 182) -- ≤ 26 weeks materialised (D-036)
);

create table app.bookings (
  id                     uuid primary key default gen_random_uuid(),
  organization_id        uuid not null references app.organizations(id),
  reference              text not null check (reference ~ '^BK-[0-9]{6}-[A-Z0-9]{5}$'),
  kind                   text not null check (kind in ('customer','maintenance','academy','event','game','internal','external_channel')),
  resource_id            uuid not null,
  period                 tstzrange not null check (not isempty(period) and lower_inc(period) and not upper_inc(period)),
  status                 text not null check (status in ('held','pending_payment','confirmed','checked_in','completed','cancelled','no_show','expired')),
  hold_expires_at        timestamptz,
  channel                text not null check (channel in ('reception','online','phone','partner','playo','api')),
  contact_name           text check (length(contact_name) <= 120),
  contact_phone          text check (contact_phone ~ '^\+[1-9][0-9]{6,14}$'),
  external_ref           text,
  idempotency_key        text check (length(idempotency_key) between 8 and 128),
  price_total_minor      bigint not null default 0 check (price_total_minor >= 0),
  currency               char(3) not null default 'AED' check (currency ~ '^[A-Z]{3}$'),
  notes                  text check (length(notes) <= 2000),
  recurring_booking_id   uuid,
  moved_from_booking_id  uuid,
  created_by             uuid references app.profiles(id),
  cancelled_at           timestamptz,
  cancelled_by           uuid references app.profiles(id),
  cancellation_reason    text,
  is_demo                boolean not null default false,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, reference),
  foreign key (organization_id, resource_id) references app.facility_resources(organization_id, id),
  foreign key (organization_id, recurring_booking_id) references app.recurring_bookings(organization_id, id),
  foreign key (organization_id, moved_from_booking_id) references app.bookings(organization_id, id),
  check ((status in ('held','pending_payment')) = (hold_expires_at is not null)),
  check ((status = 'cancelled') = (cancelled_at is not null)),
  check (status <> 'cancelled' or (cancelled_by is not null and length(trim(cancellation_reason)) >= 3))
);
create unique index bookings_idempotency_uniq on app.bookings (organization_id, idempotency_key) where idempotency_key is not null;
create unique index bookings_external_ref_uniq on app.bookings (organization_id, channel, external_ref) where external_ref is not null;
create index bookings_resource_time_idx on app.bookings (organization_id, resource_id, lower(period));
create index bookings_period_idx on app.bookings using gist (period);
create index bookings_open_holds_idx on app.bookings (hold_expires_at) where status in ('held','pending_payment');

-- THE availability authority (D-002): one row per physical unit consumed.
-- period = booking period extended by the resource's buffer.
create table app.booking_resource_allocations (
  organization_id   uuid not null,
  booking_id        uuid not null,
  physical_unit_id  uuid not null,
  period            tstzrange not null,
  active            boolean not null default true,
  primary key (booking_id, physical_unit_id),
  foreign key (organization_id, booking_id) references app.bookings(organization_id, id),
  foreign key (organization_id, physical_unit_id) references app.physical_units(organization_id, id),
  constraint no_physical_overlap exclude using gist (physical_unit_id with =, period with &&) where (active)
);

create table app.booking_items (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null,
  booking_id         uuid not null,
  kind               text not null check (kind in ('slot','addon','discount','fee')),
  description        text not null,
  slot_start         timestamptz,
  quantity           int not null default 1 check (quantity > 0),
  unit_price_minor   bigint not null check (unit_price_minor >= 0),
  total_minor        bigint not null,
  currency           char(3) not null,
  tax_inclusive      boolean not null,
  pricing_rule_id    uuid,
  created_at         timestamptz not null default now(),
  foreign key (organization_id, booking_id) references app.bookings(organization_id, id),
  foreign key (organization_id, pricing_rule_id) references app.pricing_rules(organization_id, id),
  check (total_minor = quantity * unit_price_minor)
);
create index booking_items_booking_idx on app.booking_items (booking_id);

create table app.booking_status_history (
  id               bigint generated always as identity primary key,
  organization_id  uuid not null,
  booking_id       uuid not null,
  from_status      text,
  to_status        text not null,
  changed_at       timestamptz not null default now(),
  changed_by       uuid,
  reason           text,
  foreign key (organization_id, booking_id) references app.bookings(organization_id, id)
);
create index booking_status_history_booking_idx on app.booking_status_history (booking_id, id);

-- ------------------------------------------------------------- triggers
create trigger bookings_touch before update on app.bookings for each row execute function app_private.touch_updated_at();

create or replace function app_private.record_booking_status()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' or new.status is distinct from old.status then
    insert into app.booking_status_history (organization_id, booking_id, from_status, to_status, changed_by, reason)
    values (new.organization_id, new.id, case when tg_op = 'UPDATE' then old.status end, new.status,
            app_private.current_user_id(), nullif(current_setting('app.audit_reason', true), ''));
  end if;
  return null;
end $$;
create trigger bookings_status_history after insert or update of status on app.bookings
  for each row execute function app_private.record_booking_status();

create trigger audit_bookings after insert or update or delete on app.bookings for each row execute function app_private.audit_row();
create trigger audit_recurring_bookings after insert or update or delete on app.recurring_bookings for each row execute function app_private.audit_row();

-- Append-only history.
create or replace function app_private.booking_history_immutable()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'booking_status_history is append-only' using errcode = '42501';
end $$;
create trigger booking_status_history_no_change before update or delete on app.booking_status_history
  for each row execute function app_private.booking_history_immutable();

-- A resource's unit mapping may not change while it has upcoming active
-- allocations (existing bookings would no longer occupy the right ground).
create or replace function app_private.guard_mapping_change()
returns trigger language plpgsql set search_path = '' as $$
declare v_resource uuid := coalesce(new.resource_id, old.resource_id);
begin
  if exists (
    select 1 from app.bookings b join app.booking_resource_allocations a on a.booking_id = b.id
     where b.resource_id = v_resource and a.active and upper(a.period) > now()
  ) then
    raise exception 'resource % has upcoming bookings; move or cancel them before changing its units', v_resource
      using errcode = 'AW031';
  end if;
  return coalesce(new, old);
end $$;
create trigger facility_resource_mappings_guard before insert or update or delete on app.facility_resource_mappings
  for each row execute function app_private.guard_mapping_change();

-- ------------------------------------------------------------------- RLS
alter table app.recurring_bookings          enable row level security;
alter table app.bookings                    enable row level security;
alter table app.booking_resource_allocations enable row level security;
alter table app.booking_items               enable row level security;
alter table app.booking_status_history      enable row level security;
alter table app.recurring_bookings          force row level security;
alter table app.bookings                    force row level security;
alter table app.booking_resource_allocations force row level security;
alter table app.booking_items               force row level security;
alter table app.booking_status_history      force row level security;

revoke all on app.recurring_bookings, app.bookings, app.booking_resource_allocations,
              app.booking_items, app.booking_status_history from public, anon, authenticated;
grant select on app.recurring_bookings, app.bookings, app.booking_resource_allocations,
                app.booking_items, app.booking_status_history to authenticated;

create policy recurring_bookings_select on app.recurring_bookings for select to authenticated
  using (app_private.has_permission(organization_id, 'bookings.read'));
create policy bookings_select on app.bookings for select to authenticated
  using (app_private.has_permission(organization_id, 'bookings.read'));
create policy allocations_select on app.booking_resource_allocations for select to authenticated
  using (app_private.has_permission(organization_id, 'bookings.read'));
create policy booking_items_select on app.booking_items for select to authenticated
  using (app_private.has_permission(organization_id, 'bookings.read'));
create policy booking_status_history_select on app.booking_status_history for select to authenticated
  using (app_private.has_permission(organization_id, 'bookings.read'));
