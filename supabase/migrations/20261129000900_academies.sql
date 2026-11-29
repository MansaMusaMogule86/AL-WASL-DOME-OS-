-- =============================================================================
-- Phase 03 / Migration 0900: academy directory — batch A of the academy module (D-045).
-- Academies are B2B organizations that rent space at Al Wasl Dome. This migration holds
-- ONLY directory data: profile, contacts and verification sources. Contracts, schedules,
-- reservations and money arrive in batches B/C and are NOT represented here.
-- "advertised_*" columns record what an academy publishes to consumers; they are never
-- rental terms and never drive bookings or invoices.
-- =============================================================================

-- ----------------------------------------------------------------- academies
create table app.academies (
  id                    uuid primary key default gen_random_uuid(),
  organization_id       uuid not null references app.organizations(id),
  name_en               text not null check (length(trim(name_en)) between 2 and 160),
  name_ar               text check (name_ar is null or length(trim(name_ar)) between 2 and 160),
  legal_name            text check (legal_name is null or length(trim(legal_name)) between 2 and 200),
  category              text not null check (category in
                          ('football_academy','international_football_academy','sports_academy','camp_operator','other')),
  relationship_status   text not null default 'prospective' check (relationship_status in
                          ('prospective','unverified','venue_associated','active_tenant','seasonal_operator','inactive')),
  verification_status   text not null default 'unverified' check (verification_status in
                          ('unverified','partially_verified','verified','conflicting','unreachable')),
  pipeline_stage        text not null default 'research_lead' check (pipeline_stage in
                          ('research_lead','contact_identified','qualified','proposal_prepared','negotiation',
                           'contract_pending','contract_approved','active','renewal','inactive')),
  website               text check (website is null or (website ~ '^https://\S{3,}$' and length(website) <= 300)),
  email                 text check (email is null or email ~ '^[^@\s]{1,64}@[^@\s]{3,255}$'),
  phone                 text check (phone is null or phone ~ '^\+[1-9][0-9]{6,14}$'),
  location_note         text check (location_note is null or length(location_note) <= 300),
  programs              text[] not null default '{}' check (cardinality(programs) <= 20),
  advertised_age_min    smallint check (advertised_age_min between 2 and 99),
  advertised_age_max    smallint check (advertised_age_max between 2 and 99),
  advertised_weekdays   smallint[] not null default '{}' check (advertised_weekdays <@ array[1,2,3,4,5,6,7]::smallint[]),
  advertised_hours      text check (advertised_hours is null or length(advertised_hours) <= 120),
  account_manager_id    uuid references app.profiles(id),
  color                 text check (color is null or color ~ '^#[0-9a-f]{6}$'),
  notes                 text check (notes is null or length(notes) <= 4000),
  is_demo               boolean not null default false,
  created_by            uuid,
  archived_at           timestamptz,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (organization_id, id),
  check (advertised_age_min is null or advertised_age_max is null or advertised_age_min <= advertised_age_max)
);
-- Duplicate prevention: one academy per name per organization, case- and space-insensitive (archived included:
-- restore instead of re-creating).
create unique index academies_org_name_uniq on app.academies (organization_id, lower(btrim(name_en)));
create index academies_org_status_idx on app.academies (organization_id, relationship_status) where archived_at is null;

-- ---------------------------------------------------------- academy_contacts
create table app.academy_contacts (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references app.organizations(id),
  academy_id       uuid not null,
  full_name        text not null check (length(trim(full_name)) between 2 and 160),
  role             text not null check (role in ('owner','manager','coach','accountant','representative','other')),
  email            text check (email is null or email ~ '^[^@\s]{1,64}@[^@\s]{3,255}$'),
  phone            text check (phone is null or phone ~ '^\+[1-9][0-9]{6,14}$'),
  is_primary       boolean not null default false,
  notes            text check (notes is null or length(notes) <= 2000),
  is_demo          boolean not null default false,
  archived_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, academy_id) references app.academies(organization_id, id),
  check (email is not null or phone is not null)
);
create unique index academy_contacts_one_primary on app.academy_contacts (academy_id)
  where is_primary and archived_at is null;
create index academy_contacts_academy_idx on app.academy_contacts (academy_id);

-- ----------------------------------------------- academy_verification_sources
-- Evidence for each fact about an academy: where it came from, when it was checked, what it said.
-- Append-only from the application (no UPDATE grant).
create table app.academy_verification_sources (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references app.organizations(id),
  academy_id       uuid not null,
  source_type      text not null check (source_type in
                     ('official_website','location_page','social_media','playo_photo','client_statement','research_brief','other')),
  url              text check (url is null or (url ~ '^https://\S{3,}$' and length(url) <= 500)),
  checked_on       date,
  outcome          text not null check (outcome in
                     ('confirmed','partially_confirmed','not_found','conflicting','unreachable','not_checked')),
  summary          text not null check (length(trim(summary)) between 3 and 2000),
  is_demo          boolean not null default false,
  created_by       uuid,
  created_at       timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, academy_id) references app.academies(organization_id, id),
  check (outcome = 'not_checked' or checked_on is not null)
);
-- Idempotent research imports: the same source checked on the same day is recorded once.
create unique index academy_sources_uniq on app.academy_verification_sources
  (academy_id, source_type, coalesce(url, ''), coalesce(checked_on, '0001-01-01'::date));

-- --------------------------------------------------------------- permissions
insert into app.permissions (key, module, description_en, description_ar, is_sensitive) values
  ('academies.read',   'academies', 'View academies, their contacts and verification sources',
                                    'عرض الأكاديميات وجهات الاتصال ومصادر التحقق', false),
  ('academies.manage', 'academies', 'Create, edit, archive and restore academies and their contacts',
                                    'إنشاء الأكاديميات وجهات الاتصال وتعديلها وأرشفتها واستعادتها', true),
  ('academies.export', 'academies', 'Export the academy directory', 'تصدير دليل الأكاديميات', true);

-- Grants (D-045): PERMISSION_MATRIX row "academies" (OW F, MG F, AC R, RC R, OP R, AU R) plus marketing R for
-- approved business contacts (owner brief 2026-11-29 §18). Export is owner-only, like customers.export.
insert into app.role_permissions (role_id, permission_key)
select r.id, g.perm
  from app.roles r
  join (values
    ('owner','academies.read'), ('owner','academies.manage'), ('owner','academies.export'),
    ('manager','academies.read'), ('manager','academies.manage'),
    ('accountant','academies.read'), ('receptionist','academies.read'), ('operations','academies.read'),
    ('marketing','academies.read'), ('auditor','academies.read')
  ) as g(role_key, perm) on g.role_key = r.key
 where r.organization_id is null;

-- ----------------------------------------------------------------------- RLS
alter table app.academies                    enable row level security;
alter table app.academy_contacts             enable row level security;
alter table app.academy_verification_sources enable row level security;
alter table app.academies                    force row level security;
alter table app.academy_contacts             force row level security;
alter table app.academy_verification_sources force row level security;

revoke all on app.academies, app.academy_contacts, app.academy_verification_sources from public, anon, authenticated;
grant select, insert on app.academies, app.academy_contacts, app.academy_verification_sources to authenticated;
grant update (name_en, name_ar, legal_name, category, relationship_status, verification_status, pipeline_stage, website,
              email, phone, location_note, programs, advertised_age_min, advertised_age_max, advertised_weekdays,
              advertised_hours, account_manager_id, color, notes, archived_at) on app.academies to authenticated;
grant update (full_name, role, email, phone, is_primary, notes, archived_at) on app.academy_contacts to authenticated;

-- Visibility needs academies.read (not mere membership); writes need academies.manage. App writes are never DEMO.
create policy academies_select on app.academies for select to authenticated
  using (app_private.has_permission(organization_id, 'academies.read'));
create policy academies_insert on app.academies for insert to authenticated
  with check (app_private.has_permission(organization_id, 'academies.manage') and not is_demo
              and created_by = app_private.current_user_id());
create policy academies_update on app.academies for update to authenticated
  using (app_private.has_permission(organization_id, 'academies.manage'))
  with check (app_private.has_permission(organization_id, 'academies.manage'));

create policy academy_contacts_select on app.academy_contacts for select to authenticated
  using (app_private.has_permission(organization_id, 'academies.read'));
create policy academy_contacts_insert on app.academy_contacts for insert to authenticated
  with check (app_private.has_permission(organization_id, 'academies.manage') and not is_demo);
create policy academy_contacts_update on app.academy_contacts for update to authenticated
  using (app_private.has_permission(organization_id, 'academies.manage'))
  with check (app_private.has_permission(organization_id, 'academies.manage'));

create policy academy_sources_select on app.academy_verification_sources for select to authenticated
  using (app_private.has_permission(organization_id, 'academies.read'));
create policy academy_sources_insert on app.academy_verification_sources for insert to authenticated
  with check (app_private.has_permission(organization_id, 'academies.manage') and not is_demo
              and created_by = app_private.current_user_id());

-- ------------------------------------------------------------------ triggers
create trigger academies_touch before update on app.academies
  for each row execute function app_private.touch_updated_at();
create trigger academy_contacts_touch before update on app.academy_contacts
  for each row execute function app_private.touch_updated_at();
create trigger audit_academies after insert or update or delete on app.academies
  for each row execute function app_private.audit_row();
create trigger audit_academy_contacts after insert or update or delete on app.academy_contacts
  for each row execute function app_private.audit_row();
create trigger audit_academy_verification_sources after insert or update or delete on app.academy_verification_sources
  for each row execute function app_private.audit_row();
