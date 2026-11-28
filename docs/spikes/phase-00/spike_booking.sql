-- PHASE 00 DESIGN SPIKE (throwaway, not a migration).
-- Purpose: prove the booking-integrity model described in docs/BOOKING_ENGINE.md.
\set ON_ERROR_STOP 0
drop schema if exists spike cascade;
create schema spike;
set search_path = spike, public;
create extension if not exists btree_gist;

create table organizations (id uuid primary key default gen_random_uuid(), name text not null);

-- Physical, indivisible surface areas. Never booked directly.
create table physical_units (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  code text not null,
  unique (organization_id, id),
  unique (organization_id, code)
);

-- What customers book (Pitch 1, Full Dome, ...).
create table facility_resources (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  code text not null,
  slot_minutes int not null default 30 check (slot_minutes in (15,30,60)),
  unique (organization_id, id),
  unique (organization_id, code)
);

-- Resource consumes 1..n physical units. Composite FKs block cross-org links.
create table facility_resource_mappings (
  organization_id uuid not null,
  resource_id uuid not null,
  physical_unit_id uuid not null,
  primary key (resource_id, physical_unit_id),
  foreign key (organization_id, resource_id) references facility_resources(organization_id, id),
  foreign key (organization_id, physical_unit_id) references physical_units(organization_id, id)
);

create table bookings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references organizations(id),
  resource_id uuid not null,
  period tstzrange not null check (not isempty(period) and lower_inc(period) and not upper_inc(period)),
  status text not null check (status in ('held','confirmed','cancelled','expired')),
  hold_expires_at timestamptz,
  check ((status = 'held') = (hold_expires_at is not null)),
  unique (organization_id, id),
  foreign key (organization_id, resource_id) references facility_resources(organization_id, id)
);

-- One row per physical unit consumed. THE authority for availability.
create table booking_resource_allocations (
  organization_id uuid not null,
  booking_id uuid not null,
  physical_unit_id uuid not null,
  period tstzrange not null,
  active boolean not null default true,
  primary key (booking_id, physical_unit_id),
  foreign key (organization_id, booking_id) references bookings(organization_id, id) on delete cascade,
  foreign key (organization_id, physical_unit_id) references physical_units(organization_id, id),
  constraint no_physical_overlap exclude using gist (physical_unit_id with =, period with &&) where (active)
);

-- Atomic booking function: release expired holds that block, then allocate.
create or replace function create_booking(p_org uuid, p_resource uuid, p_start timestamptz, p_end timestamptz, p_hold_seconds int default null)
returns uuid language plpgsql as $$
declare v_id uuid; v_slot int; v_period tstzrange := tstzrange(p_start, p_end, '[)');
begin
  select slot_minutes into strict v_slot from facility_resources where id = p_resource and organization_id = p_org;
  if extract(epoch from p_start)::bigint % (v_slot*60) <> 0 or extract(epoch from p_end)::bigint % (v_slot*60) <> 0 then
    raise exception 'period not aligned to % minute slots', v_slot using errcode = '22023';
  end if;
  -- lazily expire stale holds on the units we need (row locks serialize contenders)
  update booking_resource_allocations a set active = false
    from bookings b
   where a.booking_id = b.id and a.active and b.status = 'held' and b.hold_expires_at <= now()
     and a.period && v_period
     and a.physical_unit_id in (select physical_unit_id from facility_resource_mappings where resource_id = p_resource);
  update bookings set status = 'expired', hold_expires_at = null
   where organization_id = p_org and status = 'held' and hold_expires_at <= now() and period && v_period;

  insert into bookings (organization_id, resource_id, period, status, hold_expires_at)
  values (p_org, p_resource, v_period,
          case when p_hold_seconds is null then 'confirmed' else 'held' end,
          case when p_hold_seconds is null then null else now() + make_interval(secs => p_hold_seconds) end)
  returning id into v_id;

  insert into booking_resource_allocations (organization_id, booking_id, physical_unit_id, period)
  select p_org, v_id, m.physical_unit_id, v_period from facility_resource_mappings m where m.resource_id = p_resource;
  if not found then raise exception 'resource has no physical units'; end if;
  return v_id;
end $$;

-- ---------- fixtures (DEMONSTRATION DATA) ----------
insert into organizations (id, name) values
 ('00000000-0000-0000-0000-0000000000a1','DEMO Org A'), ('00000000-0000-0000-0000-0000000000b2','DEMO Org B');
insert into physical_units (organization_id, code)
 select '00000000-0000-0000-0000-0000000000a1', c from unnest(array['IN-1','IN-2','IN-3','OUT-1']) c;
insert into physical_units (organization_id, code) values ('00000000-0000-0000-0000-0000000000b2','B-UNIT');
insert into facility_resources (organization_id, code)
 select '00000000-0000-0000-0000-0000000000a1', c from unnest(array['PITCH-1','PITCH-2','PITCH-3','FULL-DOME','OUTDOOR-5']) c;
insert into facility_resource_mappings
 select r.organization_id, r.id, u.id from facility_resources r join physical_units u on u.organization_id = r.organization_id
  where (r.code, u.code) in (('PITCH-1','IN-1'),('PITCH-2','IN-2'),('PITCH-3','IN-3'),
                             ('FULL-DOME','IN-1'),('FULL-DOME','IN-2'),('FULL-DOME','IN-3'),('OUTDOOR-5','OUT-1'));
