-- =============================================================================
-- Phase 02 / Migration 0600: facilities, physical units, resources, operating
-- hours, closures, pricing. Spec: docs/DATABASE_SCHEMA.md §3, D-002.
-- No facility layout is hard-coded: Al Wasl's configuration is DATA (B-02).
-- =============================================================================

-- ------------------------------------------------------------------- sports
create table app.sports (
  key      text primary key check (key ~ '^[a-z_]{2,32}$'),
  name_en  text not null,
  name_ar  text not null
);
insert into app.sports (key, name_en, name_ar) values
  ('football', 'Football', 'كرة القدم'),
  ('multi_sport', 'Multi-sport / party', 'متعدد الرياضات / حفلات');

-- --------------------------------------------------------------- facilities
create table app.facilities (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references app.organizations(id),
  venue_id         uuid not null,
  sport_key        text not null references app.sports(key),
  category         text not null check (category ~ '^[a-z0-9_]{2,40}$'),
  name_en          text not null check (length(trim(name_en)) between 2 and 120),
  name_ar          text not null check (length(trim(name_ar)) between 2 and 120),
  display_order    int not null default 0,
  status           text not null default 'active' check (status in ('active','inactive')),
  is_demo          boolean not null default false,
  archived_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, venue_id, name_en),
  foreign key (organization_id, venue_id) references app.venues(organization_id, id)
);

-- ----------------------------------------------------------- physical_units
-- Indivisible ground areas. Never booked directly; resources consume them.
create table app.physical_units (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references app.organizations(id),
  venue_id         uuid not null,
  code             text not null check (code ~ '^[A-Z0-9-]{2,24}$'),
  name_en          text not null,
  name_ar          text not null,
  status           text not null default 'active' check (status in ('active','out_of_service')),
  is_demo          boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, code),
  foreign key (organization_id, venue_id) references app.venues(organization_id, id)
);

-- -------------------------------------------------------- facility_resources
-- What is sold (Pitch 1, Full Dome). Duration rules are in minutes.
create table app.facility_resources (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid not null references app.organizations(id),
  facility_id           uuid not null,
  code                  text not null check (code ~ '^[A-Z0-9-]{2,24}$'),
  name_en               text not null,
  name_ar               text not null,
  capacity_players      int check (capacity_players > 0),
  slot_minutes          int not null default 30 check (slot_minutes in (15, 30, 60)),
  min_duration_minutes  int not null default 60,
  max_duration_minutes  int not null default 180,
  buffer_minutes        int not null default 0 check (buffer_minutes between 0 and 120),
  is_online_bookable    boolean not null default false,
  status                text not null default 'active' check (status in ('active','inactive')),
  is_demo               boolean not null default false,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, code),
  foreign key (organization_id, facility_id) references app.facilities(organization_id, id),
  check (min_duration_minutes > 0 and min_duration_minutes <= max_duration_minutes),
  check (min_duration_minutes % slot_minutes = 0 and max_duration_minutes % slot_minutes = 0),
  check (buffer_minutes % 5 = 0)
);

-- ------------------------------------------------ facility_resource_mappings
create table app.facility_resource_mappings (
  organization_id   uuid not null,
  resource_id       uuid not null,
  physical_unit_id  uuid not null,
  created_at        timestamptz not null default now(),
  primary key (resource_id, physical_unit_id),
  foreign key (organization_id, resource_id) references app.facility_resources(organization_id, id),
  foreign key (organization_id, physical_unit_id) references app.physical_units(organization_id, id)
);
create index facility_resource_mappings_unit_idx on app.facility_resource_mappings (physical_unit_id);

-- ---------------------------------------------------------- operating_hours
-- Weekly opening per venue, ISO weekday (1 = Monday) in the venue time zone.
-- closes_next_day: e.g. 08:00 → 02:00 next day.
create table app.operating_hours (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references app.organizations(id),
  venue_id         uuid not null,
  weekday          smallint not null check (weekday between 1 and 7),
  opens_at         time not null,
  closes_at        time not null,
  closes_next_day  boolean not null default false,
  valid_from       date not null default '2000-01-01',
  valid_to         date,
  created_at       timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, venue_id) references app.venues(organization_id, id),
  check (closes_next_day or closes_at > opens_at),
  check (valid_to is null or valid_to >= valid_from),
  constraint operating_hours_no_overlap exclude using gist (
    venue_id with =, weekday with =,
    daterange(valid_from, coalesce(valid_to, 'infinity'::date), '[]') with &&
  )
);

-- ------------------------------------------------------- availability_rules
-- Phase 02 supports closures (holidays, events). resource_id null = whole venue.
create table app.availability_rules (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references app.organizations(id),
  venue_id         uuid not null,
  resource_id      uuid,
  kind             text not null default 'closed' check (kind in ('closed')),
  period           tstzrange not null check (not isempty(period) and lower_inc(period) and not upper_inc(period)),
  reason           text not null check (length(trim(reason)) >= 3),
  created_by       uuid references app.profiles(id),
  created_at       timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, venue_id) references app.venues(organization_id, id),
  foreign key (organization_id, resource_id) references app.facility_resources(organization_id, id)
);
create index availability_rules_period_idx on app.availability_rules using gist (venue_id, period);

-- ------------------------------------------------------------ pricing_rules
-- Price per slot (resource.slot_minutes) in minor units. Highest priority wins;
-- ties are rejected at write time (trigger) so resolution is unambiguous.
-- end_time '00:00' means midnight (end of day).
create table app.pricing_rules (
  id                     uuid primary key default gen_random_uuid(),
  organization_id        uuid not null references app.organizations(id),
  resource_id            uuid not null,
  name                   text not null,
  priority               int not null default 0,
  weekdays               smallint[] not null check (weekdays <@ array[1,2,3,4,5,6,7]::smallint[] and cardinality(weekdays) > 0),
  start_time             time not null,
  end_time               time not null,
  valid_from             date not null default '2000-01-01',
  valid_to               date,
  channel                text not null default 'any' check (channel in ('any','online','reception')),
  price_per_slot_minor   bigint not null check (price_per_slot_minor >= 0),
  currency               char(3) not null default 'AED' check (currency ~ '^[A-Z]{3}$'),
  tax_inclusive          boolean not null default true,
  is_peak                boolean not null default false,
  status                 text not null default 'active' check (status in ('active','inactive')),
  is_demo                boolean not null default false,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, resource_id) references app.facility_resources(organization_id, id),
  check (end_time > start_time or end_time = '00:00'),
  check (valid_to is null or valid_to >= valid_from)
);
create index pricing_rules_resource_idx on app.pricing_rules (resource_id) where status = 'active';

create or replace function app_private.guard_pricing_tie()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.status = 'active' and exists (
    select 1 from app.pricing_rules p
     where p.resource_id = new.resource_id and p.id <> new.id and p.status = 'active'
       and p.priority = new.priority
       and (p.channel = new.channel or p.channel = 'any' or new.channel = 'any')
       and p.weekdays && new.weekdays
       and p.start_time < (case when new.end_time = '00:00' then '24:00'::time else new.end_time end)
       and new.start_time < (case when p.end_time = '00:00' then '24:00'::time else p.end_time end)
       and daterange(p.valid_from, coalesce(p.valid_to, 'infinity'::date), '[]')
           && daterange(new.valid_from, coalesce(new.valid_to, 'infinity'::date), '[]')
  ) then
    raise exception 'pricing rule overlaps another active rule with the same priority' using errcode = 'AW030';
  end if;
  return new;
end $$;
create trigger pricing_rules_no_tie before insert or update on app.pricing_rules
  for each row execute function app_private.guard_pricing_tie();

-- updated_at + audit
create trigger facilities_touch before update on app.facilities for each row execute function app_private.touch_updated_at();
create trigger physical_units_touch before update on app.physical_units for each row execute function app_private.touch_updated_at();
create trigger facility_resources_touch before update on app.facility_resources for each row execute function app_private.touch_updated_at();
create trigger pricing_rules_touch before update on app.pricing_rules for each row execute function app_private.touch_updated_at();

create trigger audit_facilities after insert or update or delete on app.facilities for each row execute function app_private.audit_row();
create trigger audit_physical_units after insert or update or delete on app.physical_units for each row execute function app_private.audit_row();
create trigger audit_facility_resources after insert or update or delete on app.facility_resources for each row execute function app_private.audit_row();
create trigger audit_facility_resource_mappings after insert or update or delete on app.facility_resource_mappings for each row execute function app_private.audit_row();
create trigger audit_operating_hours after insert or update or delete on app.operating_hours for each row execute function app_private.audit_row();
create trigger audit_availability_rules after insert or update or delete on app.availability_rules for each row execute function app_private.audit_row();
create trigger audit_pricing_rules after insert or update or delete on app.pricing_rules for each row execute function app_private.audit_row();

-- ------------------------------------------------------------ permissions
insert into app.permissions (key, module, description_en, description_ar, is_sensitive) values
  ('facilities.manage', 'facilities', 'Configure facilities, resources, units, hours and closures', 'إعداد المرافق والموارد والوحدات وساعات العمل والإغلاقات', true),
  ('pricing.manage',    'availability', 'Configure pricing rules', 'إعداد قواعد التسعير', true),
  ('bookings.read',     'bookings', 'View bookings and availability', 'عرض الحجوزات والتوفر', false),
  ('bookings.create',   'bookings', 'Create customer bookings and holds', 'إنشاء حجوزات العملاء والحجوزات المؤقتة', false),
  ('bookings.modify',   'bookings', 'Move bookings, check in, mark no-show or completed', 'نقل الحجوزات وتسجيل الحضور والغياب والإكمال', false),
  ('bookings.cancel',   'bookings', 'Cancel bookings', 'إلغاء الحجوزات', false),
  ('bookings.recurring','bookings', 'Create recurring booking series', 'إنشاء سلاسل الحجوزات المتكررة', false),
  ('bookings.override', 'bookings', 'Back-office corrections: past bookings, late-payment reactivation', 'تصحيحات إدارية: حجوزات سابقة وإعادة تفعيل بعد دفع متأخر', true),
  ('operations.blocks', 'operations', 'Create maintenance blocks', 'إنشاء حجوزات الصيانة', false);

-- Grants per docs/PERMISSION_MATRIX.md (interpretation recorded in D-035).
insert into app.role_permissions (role_id, permission_key)
select r.id, g.perm
  from app.roles r
  join (values
    ('owner','facilities.manage'), ('owner','pricing.manage'), ('owner','bookings.read'), ('owner','bookings.create'),
    ('owner','bookings.modify'), ('owner','bookings.cancel'), ('owner','bookings.recurring'), ('owner','bookings.override'),
    ('owner','operations.blocks'),
    ('manager','facilities.manage'), ('manager','pricing.manage'), ('manager','bookings.read'), ('manager','bookings.create'),
    ('manager','bookings.modify'), ('manager','bookings.cancel'), ('manager','bookings.recurring'), ('manager','bookings.override'),
    ('manager','operations.blocks'),
    ('accountant','bookings.read'),
    ('receptionist','bookings.read'), ('receptionist','bookings.create'), ('receptionist','bookings.modify'),
    ('receptionist','bookings.cancel'),
    ('operations','facilities.manage'), ('operations','bookings.read'), ('operations','operations.blocks'),
    ('marketing','bookings.read'),
    ('auditor','bookings.read')
  ) as g(role_key, perm) on g.role_key = r.key
 where r.organization_id is null;

-- ---------------------------------------------------------------------- RLS
alter table app.sports                     enable row level security;
alter table app.facilities                 enable row level security;
alter table app.physical_units             enable row level security;
alter table app.facility_resources         enable row level security;
alter table app.facility_resource_mappings enable row level security;
alter table app.operating_hours            enable row level security;
alter table app.availability_rules         enable row level security;
alter table app.pricing_rules              enable row level security;
alter table app.sports                     force row level security;
alter table app.facilities                 force row level security;
alter table app.physical_units             force row level security;
alter table app.facility_resources         force row level security;
alter table app.facility_resource_mappings force row level security;
alter table app.operating_hours            force row level security;
alter table app.availability_rules         force row level security;
alter table app.pricing_rules              force row level security;

revoke all on app.sports, app.facilities, app.physical_units, app.facility_resources,
              app.facility_resource_mappings, app.operating_hours, app.availability_rules, app.pricing_rules
  from public, anon, authenticated;

grant select on app.sports to authenticated;
grant select, insert on app.facilities, app.physical_units, app.facility_resources,
                         app.facility_resource_mappings, app.operating_hours, app.availability_rules, app.pricing_rules
  to authenticated;
grant update (name_en, name_ar, display_order, status, archived_at) on app.facilities to authenticated;
grant update (name_en, name_ar, status) on app.physical_units to authenticated;
grant update (name_en, name_ar, capacity_players, slot_minutes, min_duration_minutes, max_duration_minutes,
              buffer_minutes, is_online_bookable, status) on app.facility_resources to authenticated;
grant update (opens_at, closes_at, closes_next_day, valid_to) on app.operating_hours to authenticated;
grant update (name, priority, weekdays, start_time, end_time, valid_from, valid_to, channel, price_per_slot_minor,
              tax_inclusive, is_peak, status) on app.pricing_rules to authenticated;

create policy sports_select on app.sports for select to authenticated using (true);

-- Configuration is visible to members; changed only with facilities.manage / pricing.manage.
-- Demo rows can only be created by operator scripts (is_demo = false for app writes).
create policy facilities_select on app.facilities for select to authenticated using (app_private.is_member(organization_id));
create policy facilities_insert on app.facilities for insert to authenticated
  with check (app_private.has_permission(organization_id, 'facilities.manage') and not is_demo);
create policy facilities_update on app.facilities for update to authenticated
  using (app_private.has_permission(organization_id, 'facilities.manage'))
  with check (app_private.has_permission(organization_id, 'facilities.manage'));

create policy physical_units_select on app.physical_units for select to authenticated using (app_private.is_member(organization_id));
create policy physical_units_insert on app.physical_units for insert to authenticated
  with check (app_private.has_permission(organization_id, 'facilities.manage') and not is_demo);
create policy physical_units_update on app.physical_units for update to authenticated
  using (app_private.has_permission(organization_id, 'facilities.manage'))
  with check (app_private.has_permission(organization_id, 'facilities.manage'));

create policy facility_resources_select on app.facility_resources for select to authenticated using (app_private.is_member(organization_id));
create policy facility_resources_insert on app.facility_resources for insert to authenticated
  with check (app_private.has_permission(organization_id, 'facilities.manage') and not is_demo);
create policy facility_resources_update on app.facility_resources for update to authenticated
  using (app_private.has_permission(organization_id, 'facilities.manage'))
  with check (app_private.has_permission(organization_id, 'facilities.manage'));

create policy mappings_select on app.facility_resource_mappings for select to authenticated using (app_private.is_member(organization_id));
create policy mappings_insert on app.facility_resource_mappings for insert to authenticated
  with check (app_private.has_permission(organization_id, 'facilities.manage'));

create policy operating_hours_select on app.operating_hours for select to authenticated using (app_private.is_member(organization_id));
create policy operating_hours_insert on app.operating_hours for insert to authenticated
  with check (app_private.has_permission(organization_id, 'facilities.manage'));
create policy operating_hours_update on app.operating_hours for update to authenticated
  using (app_private.has_permission(organization_id, 'facilities.manage'))
  with check (app_private.has_permission(organization_id, 'facilities.manage'));

create policy availability_rules_select on app.availability_rules for select to authenticated using (app_private.is_member(organization_id));
create policy availability_rules_insert on app.availability_rules for insert to authenticated
  with check (app_private.has_permission(organization_id, 'facilities.manage') and created_by = app_private.current_user_id());

create policy pricing_rules_select on app.pricing_rules for select to authenticated using (app_private.is_member(organization_id));
create policy pricing_rules_insert on app.pricing_rules for insert to authenticated
  with check (app_private.has_permission(organization_id, 'pricing.manage') and not is_demo);
create policy pricing_rules_update on app.pricing_rules for update to authenticated
  using (app_private.has_permission(organization_id, 'pricing.manage'))
  with check (app_private.has_permission(organization_id, 'pricing.manage'));
