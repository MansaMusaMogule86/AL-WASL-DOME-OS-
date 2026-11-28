-- =============================================================================
-- Phase 01 / Migration 0200: organization & security tables
-- Spec: docs/DATABASE_SCHEMA.md §2. Conventions §0.
-- =============================================================================

-- ---------------------------------------------------------------- organizations
create table app.organizations (
  id                uuid primary key default gen_random_uuid(),
  slug              extensions.citext not null unique
                      check (slug::text ~ '^[a-z0-9-]{3,48}$'),
  legal_name        text not null check (length(trim(legal_name)) between 2 and 200),
  display_name_en   text not null check (length(trim(display_name_en)) between 2 and 120),
  display_name_ar   text not null check (length(trim(display_name_ar)) between 2 and 120),
  default_currency  char(3) not null default 'AED' check (default_currency ~ '^[A-Z]{3}$'),
  timezone          text not null default 'Asia/Dubai',
  trn               text check (trn ~ '^[0-9]{15}$'),  -- UAE TRN format: verify with accountant (A-07)
  status            text not null default 'active' check (status in ('active','suspended','closed')),
  is_demo           boolean not null default false,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

-- Reject unknown IANA zone names at write time.
create or replace function app_private.check_timezone()
returns trigger language plpgsql set search_path = '' as $$
begin
  perform now() at time zone new.timezone;
  return new;
exception when invalid_parameter_value then
  raise exception 'invalid timezone: %', new.timezone using errcode = '22023';
end $$;

create trigger organizations_timezone before insert or update of timezone on app.organizations
  for each row execute function app_private.check_timezone();
create trigger organizations_touch before update on app.organizations
  for each row execute function app_private.touch_updated_at();

-- ----------------------------------------------------------------------- venues
create table app.venues (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references app.organizations(id),
  name_en          text not null check (length(trim(name_en)) between 2 and 120),
  name_ar          text not null check (length(trim(name_ar)) between 2 and 120),
  address_en       text,
  address_ar       text,
  latitude         numeric(9,6) check (latitude between -90 and 90),
  longitude        numeric(9,6) check (longitude between -180 and 180),
  timezone         text,  -- null = organization timezone
  status           text not null default 'active' check (status in ('active','inactive')),
  is_demo          boolean not null default false,
  archived_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, name_en)
);
create index venues_org_idx on app.venues (organization_id);
create trigger venues_touch before update on app.venues
  for each row execute function app_private.touch_updated_at();

-- --------------------------------------------------------------------- profiles
-- One row per auth.users identity. Not tenant-scoped.
create table app.profiles (
  id                uuid primary key references auth.users(id) on delete restrict,
  full_name         text not null default '' check (length(full_name) <= 120),
  preferred_locale  text not null default 'en' check (preferred_locale in ('en','ar')),
  phone_e164        text check (phone_e164 ~ '^\+[1-9][0-9]{6,14}$'),
  avatar_path       text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create trigger profiles_touch before update on app.profiles
  for each row execute function app_private.touch_updated_at();

-- Create a profile whenever Supabase Auth creates a user.
create or replace function app_private.handle_new_auth_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into app.profiles (id, full_name, preferred_locale)
  values (
    new.id,
    coalesce(left(new.raw_user_meta_data ->> 'full_name', 120), ''),
    case when new.raw_user_meta_data ->> 'locale' = 'ar' then 'ar' else 'en' end
  )
  on conflict (id) do nothing;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function app_private.handle_new_auth_user();

-- ------------------------------------------------------------------ permissions
-- Global catalogue. Seeded by migration; read-only at runtime.
create table app.permissions (
  key             text primary key check (key ~ '^[a-z_]+(\.[a-z_]+)+$'),
  module          text not null,
  description_en  text not null,
  description_ar  text not null,
  is_sensitive    boolean not null default false
);

-- ------------------------------------------------------------------------ roles
-- organization_id null = system role template (immutable).
create table app.roles (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid references app.organizations(id),
  key              text not null check (key ~ '^[a-z_]{2,48}$'),
  name_en          text not null,
  name_ar          text not null,
  is_system        boolean not null default false,
  is_staff         boolean not null,  -- staff roles require MFA (AAL2) for every permission
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  check (is_system = (organization_id is null))
);
create unique index roles_org_key_uniq on app.roles (coalesce(organization_id, '00000000-0000-0000-0000-000000000000'::uuid), key);
create index roles_org_idx on app.roles (organization_id);
create trigger roles_touch before update on app.roles
  for each row execute function app_private.touch_updated_at();

create table app.role_permissions (
  role_id         uuid not null references app.roles(id) on delete cascade,
  permission_key  text not null references app.permissions(key),
  primary key (role_id, permission_key)
);
create index role_permissions_perm_idx on app.role_permissions (permission_key);

-- -------------------------------------------------------- organization_members
create table app.organization_members (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references app.organizations(id),
  user_id          uuid not null references app.profiles(id),
  role_id          uuid not null references app.roles(id),
  status           text not null default 'active' check (status in ('active','suspended','removed')),
  invited_by       uuid references app.profiles(id),
  joined_at        timestamptz not null default now(),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, user_id)
);
create index organization_members_user_idx on app.organization_members (user_id);
create index organization_members_role_idx on app.organization_members (role_id);
create trigger organization_members_touch before update on app.organization_members
  for each row execute function app_private.touch_updated_at();

-- ---------------------------------------------------- organization_invitations
-- Added vs. Phase 00 list (D-021): invitees may not have an account yet.
-- Only a SHA-256 hash of the token is stored; the token is shown once.
create table app.organization_invitations (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references app.organizations(id),
  email            extensions.citext not null check (email::text ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  role_id          uuid not null references app.roles(id),
  token_hash       bytea not null unique check (length(token_hash) = 32),
  invited_by       uuid not null references app.profiles(id),
  expires_at       timestamptz not null,
  accepted_at      timestamptz,
  accepted_by      uuid references app.profiles(id),
  revoked_at       timestamptz,
  created_at       timestamptz not null default now(),
  unique (organization_id, id),
  check (expires_at > created_at),
  check (not (accepted_at is not null and revoked_at is not null))
);
create index organization_invitations_org_idx on app.organization_invitations (organization_id);
create unique index organization_invitations_pending_uniq
  on app.organization_invitations (organization_id, email)
  where accepted_at is null and revoked_at is null;

-- -------------------------------------------------------------- staff_profiles
create table app.staff_profiles (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null,
  member_id          uuid not null unique,
  employee_code      text,
  job_title_en       text,
  job_title_ar       text,
  employment_status  text not null default 'active' check (employment_status in ('active','on_leave','terminated')),
  hire_date          date,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (organization_id, employee_code),
  foreign key (organization_id, member_id) references app.organization_members(organization_id, id)
);
create trigger staff_profiles_touch before update on app.staff_profiles
  for each row execute function app_private.touch_updated_at();

-- --------------------------------------------------------- organization_settings
create table app.organization_settings (
  organization_id       uuid primary key references app.organizations(id),
  booking_slot_minutes  int not null default 30 check (booking_slot_minutes in (15,30,60)),
  hold_ttl_seconds      int not null default 600 check (hold_ttl_seconds between 60 and 3600),
  cancellation_policy   jsonb not null default '{}'::jsonb check (jsonb_typeof(cancellation_policy) = 'object'),
  vat_registered        boolean not null default false,
  invoice_prefix        text not null default 'INV' check (invoice_prefix ~ '^[A-Z0-9-]{1,12}$'),
  receipt_prefix        text not null default 'RCT' check (receipt_prefix ~ '^[A-Z0-9-]{1,12}$'),
  locale_default        text not null default 'en' check (locale_default in ('en','ar')),
  branding              jsonb not null default '{}'::jsonb check (jsonb_typeof(branding) = 'object'),
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create trigger organization_settings_touch before update on app.organization_settings
  for each row execute function app_private.touch_updated_at();

-- ------------------------------------------------------------------- audit_logs
create table app.audit_logs (
  id               bigint generated always as identity primary key,
  organization_id  uuid references app.organizations(id),
  occurred_at      timestamptz not null default now(),
  actor_user_id    uuid,
  actor_type       text not null check (actor_type in ('user','system','webhook','ai','platform_admin')),
  action           text not null check (action ~ '^[a-z_]+(\.[a-z_]+)+$'),
  entity_type      text not null,
  entity_id        text,
  before           jsonb,
  after            jsonb,
  request_id       text,
  reason           text
);
create index audit_logs_org_time_idx on app.audit_logs (organization_id, occurred_at desc);
create index audit_logs_entity_idx on app.audit_logs (entity_type, entity_id);
