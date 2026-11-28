-- =============================================================================
-- Phase 01 / Migration 0300: authorization functions, guards, audit, RLS
-- Spec: docs/SECURITY.md, docs/PERMISSION_MATRIX.md
-- =============================================================================

-- ============================================================ authorization ===
-- Active member of an ACTIVE organization. Staff roles additionally require an
-- MFA-verified session (aal2) — MFA is enforced in the database, not only in UI.
create or replace function app_private.is_member(p_org uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
      from app.organization_members m
      join app.roles r on r.id = m.role_id
      join app.organizations o on o.id = m.organization_id
     where m.organization_id = p_org
       and m.user_id = app_private.current_user_id()
       and m.status = 'active'
       and o.status = 'active'
       and (not r.is_staff or app_private.current_aal() = 'aal2')
  )
$$;

create or replace function app_private.has_permission(p_org uuid, p_permission text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1
      from app.organization_members m
      join app.roles r on r.id = m.role_id
      join app.role_permissions rp on rp.role_id = r.id
      join app.organizations o on o.id = m.organization_id
     where m.organization_id = p_org
       and m.user_id = app_private.current_user_id()
       and m.status = 'active'
       and o.status = 'active'
       and rp.permission_key = p_permission
       and (not r.is_staff or app_private.current_aal() = 'aal2')
  )
$$;

grant execute on function app_private.is_member(uuid) to authenticated;
grant execute on function app_private.has_permission(uuid, text) to authenticated;

-- Memberships of the current user. Callable at aal1 so the app can tell a staff
-- member they must complete MFA. Returns no permissions.
create or replace function app.my_memberships()
returns table (
  organization_id uuid, organization_slug text, display_name_en text, display_name_ar text,
  role_key text, role_name_en text, role_name_ar text, is_staff boolean, is_demo boolean
)
language sql stable security definer
set search_path = ''
as $$
  select o.id, o.slug::text, o.display_name_en, o.display_name_ar,
         r.key, r.name_en, r.name_ar, r.is_staff, o.is_demo
    from app.organization_members m
    join app.organizations o on o.id = m.organization_id
    join app.roles r on r.id = m.role_id
   where m.user_id = app_private.current_user_id()
     and m.status = 'active' and o.status = 'active'
   order by o.display_name_en
$$;

-- Effective permissions of the current user in an organization (aal-aware).
create or replace function app.my_permissions(p_org uuid)
returns setof text
language sql stable security definer
set search_path = ''
as $$
  select rp.permission_key
    from app.organization_members m
    join app.roles r on r.id = m.role_id
    join app.role_permissions rp on rp.role_id = r.id
    join app.organizations o on o.id = m.organization_id
   where m.organization_id = p_org
     and m.user_id = app_private.current_user_id()
     and m.status = 'active' and o.status = 'active'
     and (not r.is_staff or app_private.current_aal() = 'aal2')
   order by 1
$$;

grant execute on function app.my_memberships() to authenticated;
grant execute on function app.my_permissions(uuid) to authenticated;

-- ================================================================== guards ===
-- (a) A role assigned in an organization must be a system role or belong to it
--     (prevents cross-organization role references — DATABASE_SCHEMA §0).
-- (b) Only holders of organization.ownership may grant or revoke the owner role.
-- (c) A user cannot change their own role or status.
-- (d) An organization always keeps at least one active owner.
-- Checks (b)/(c) apply to the `authenticated` role; SECURITY DEFINER functions
-- (bootstrap, accept_invitation) enforce their own rules.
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

  if tg_table_name = 'organization_invitations' and not v_role.is_staff then
    raise exception 'invitations are for staff roles only' using errcode = '22023';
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

create trigger organization_members_guard_role
  before insert or update of role_id, status on app.organization_members
  for each row execute function app_private.guard_role_assignment();
create trigger organization_invitations_guard_role
  before insert or update of role_id on app.organization_invitations
  for each row execute function app_private.guard_role_assignment();

create or replace function app_private.guard_last_owner()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (
    select 1 from app.organization_members m join app.roles r on r.id = m.role_id
     where m.organization_id = old.organization_id and m.status = 'active' and r.key = 'owner'
  ) and exists (select 1 from app.organizations where id = old.organization_id and status = 'active') then
    raise exception 'organization % must keep at least one active owner', old.organization_id
      using errcode = '23514';
  end if;
  return null;
end $$;

-- Deferred so an ownership transfer inside one transaction is allowed.
create constraint trigger organization_members_last_owner
  after update of role_id, status on app.organization_members
  deferrable initially deferred
  for each row execute function app_private.guard_last_owner();

-- System roles and the permission catalogue are immutable at runtime.
create or replace function app_private.guard_system_role()
returns trigger
language plpgsql
set search_path = ''
as $$
declare v_role_id uuid;
begin
  if current_user <> 'authenticated' then
    return coalesce(new, old);
  end if;
  v_role_id := case when tg_table_name = 'roles' then coalesce(old.id, new.id)
                    else coalesce(old.role_id, new.role_id) end;
  if exists (select 1 from app.roles where id = v_role_id and is_system) then
    raise exception 'system roles are immutable' using errcode = '42501';
  end if;
  return coalesce(new, old);
end $$;

create trigger roles_guard_system before update or delete on app.roles
  for each row execute function app_private.guard_system_role();
create trigger role_permissions_guard_system before insert or update or delete on app.role_permissions
  for each row execute function app_private.guard_system_role();

-- =================================================================== audit ===
create or replace function app_private.redact(p jsonb)
returns jsonb language sql immutable set search_path = '' as $$
  select case when p is null then null
              else p - 'token_hash' end
$$;

create or replace function app_private.audit_row()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_row jsonb := to_jsonb(coalesce(new, old));
  v_org uuid;
  v_actor uuid := app_private.current_user_id();
begin
  v_org := case when tg_table_name = 'organizations' then (v_row ->> 'id')::uuid
                else nullif(v_row ->> 'organization_id', '')::uuid end;
  insert into app.audit_logs (organization_id, actor_user_id, actor_type, action,
                              entity_type, entity_id, before, after, request_id, reason)
  values (
    v_org, v_actor,
    case when v_actor is null then 'system' else 'user' end,
    tg_table_name || '.' || lower(tg_op),
    tg_table_name,
    coalesce(v_row ->> 'id', v_row ->> 'organization_id'),
    case when tg_op in ('UPDATE','DELETE') then app_private.redact(to_jsonb(old)) end,
    case when tg_op in ('INSERT','UPDATE') then app_private.redact(to_jsonb(new)) end,
    app_private.request_id(),
    nullif(current_setting('app.audit_reason', true), '')
  );
  return null;
end $$;

create trigger audit_organizations after insert or update or delete on app.organizations
  for each row execute function app_private.audit_row();
create trigger audit_venues after insert or update or delete on app.venues
  for each row execute function app_private.audit_row();
create trigger audit_organization_members after insert or update or delete on app.organization_members
  for each row execute function app_private.audit_row();
create trigger audit_organization_invitations after insert or update or delete on app.organization_invitations
  for each row execute function app_private.audit_row();
create trigger audit_staff_profiles after insert or update or delete on app.staff_profiles
  for each row execute function app_private.audit_row();
create trigger audit_organization_settings after insert or update or delete on app.organization_settings
  for each row execute function app_private.audit_row();
create trigger audit_roles after insert or update or delete on app.roles
  for each row execute function app_private.audit_row();
create trigger audit_role_permissions after insert or update or delete on app.role_permissions
  for each row execute function app_private.audit_row();

-- Append-only: no UPDATE / DELETE / TRUNCATE for anyone, including the owner role.
create or replace function app_private.audit_logs_immutable()
returns trigger language plpgsql set search_path = '' as $$
begin
  raise exception 'audit_logs is append-only' using errcode = '42501';
end $$;

create trigger audit_logs_no_update before update or delete on app.audit_logs
  for each row execute function app_private.audit_logs_immutable();
create trigger audit_logs_no_truncate before truncate on app.audit_logs
  for each statement execute function app_private.audit_logs_immutable();

-- Business events (sign-in, MFA enrolment, exports). The actor is always the
-- verified current user; callers cannot attribute events to anyone else.
create or replace function app.log_event(
  p_org uuid, p_action text, p_entity_type text, p_entity_id text, p_after jsonb default null
)
returns void
language plpgsql security definer
set search_path = ''
as $$
declare v_actor uuid := app_private.current_user_id();
begin
  if v_actor is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_org is not null and not exists (
    select 1 from app.organization_members where organization_id = p_org and user_id = v_actor
  ) then
    raise exception 'not a member of organization' using errcode = '42501';
  end if;
  insert into app.audit_logs (organization_id, actor_user_id, actor_type, action, entity_type,
                              entity_id, after, request_id)
  values (p_org, v_actor, 'user', p_action, p_entity_type, p_entity_id,
          app_private.redact(p_after), app_private.request_id());
end $$;
grant execute on function app.log_event(uuid, text, text, text, jsonb) to authenticated;

-- ============================================================= invitations ===
create or replace function app.accept_invitation(p_token text)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_user uuid := app_private.current_user_id();
  v_email text;
  v_inv app.organization_invitations;
begin
  if v_user is null then
    raise exception 'not authenticated' using errcode = '42501';
  end if;
  if p_token is null or length(p_token) < 32 then
    raise exception 'invalid invitation' using errcode = '22023';
  end if;

  select * into v_inv from app.organization_invitations
   where token_hash = extensions.digest(p_token, 'sha256')
   for update;

  if not found or v_inv.revoked_at is not null or v_inv.accepted_at is not null
     or v_inv.expires_at <= now() then
    raise exception 'invalid invitation' using errcode = '22023';
  end if;

  select email into v_email from auth.users where id = v_user;
  if lower(v_email) <> lower(v_inv.email::text) then
    raise exception 'invitation was issued to a different email address' using errcode = '42501';
  end if;

  insert into app.organization_members (organization_id, user_id, role_id, status, invited_by)
  values (v_inv.organization_id, v_user, v_inv.role_id, 'active', v_inv.invited_by)
  on conflict (organization_id, user_id) do update
     set role_id = excluded.role_id, status = 'active', invited_by = excluded.invited_by
   where app.organization_members.status = 'removed';
  if not found then
    raise exception 'already a member of this organization' using errcode = '23505';
  end if;

  update app.organization_invitations
     set accepted_at = now(), accepted_by = v_user
   where id = v_inv.id;

  return v_inv.organization_id;
end $$;
grant execute on function app.accept_invitation(text) to authenticated;

-- Bootstrap (operator-only; not granted to authenticated). Used by
-- `pnpm org:bootstrap` with a privileged connection.
create or replace function app_private.bootstrap_organization(
  p_slug text, p_legal_name text, p_name_en text, p_name_ar text,
  p_owner_user_id uuid, p_is_demo boolean default false
)
returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare v_org uuid; v_owner_role uuid;
begin
  select id into strict v_owner_role from app.roles where organization_id is null and key = 'owner';
  insert into app.organizations (slug, legal_name, display_name_en, display_name_ar, is_demo)
  values (p_slug, p_legal_name, p_name_en, p_name_ar, p_is_demo)
  returning id into v_org;
  insert into app.organization_settings (organization_id) values (v_org);
  insert into app.organization_members (organization_id, user_id, role_id, status)
  values (v_org, p_owner_user_id, v_owner_role, 'active');
  return v_org;
end $$;
revoke all on function app_private.bootstrap_organization(text, text, text, text, uuid, boolean) from public, authenticated;

-- ===================================================================== RLS ===
alter table app.organizations            enable row level security;
alter table app.venues                   enable row level security;
alter table app.profiles                 enable row level security;
alter table app.permissions              enable row level security;
alter table app.roles                    enable row level security;
alter table app.role_permissions         enable row level security;
alter table app.organization_members     enable row level security;
alter table app.organization_invitations enable row level security;
alter table app.staff_profiles           enable row level security;
alter table app.organization_settings    enable row level security;
alter table app.audit_logs               enable row level security;

alter table app.organizations            force row level security;
alter table app.venues                   force row level security;
alter table app.profiles                 force row level security;
alter table app.permissions              force row level security;
alter table app.roles                    force row level security;
alter table app.role_permissions         force row level security;
alter table app.organization_members     force row level security;
alter table app.organization_invitations force row level security;
alter table app.staff_profiles           force row level security;
alter table app.organization_settings    force row level security;
alter table app.audit_logs               force row level security;

-- Explicit, minimal grants. Nothing for anon. No DELETE anywhere (soft states).
revoke all on all tables in schema app from public, anon, authenticated;

grant select on app.organizations to authenticated;
grant update (legal_name, display_name_en, display_name_ar, trn) on app.organizations to authenticated;
grant select, insert on app.venues to authenticated;
grant update (name_en, name_ar, address_en, address_ar, latitude, longitude, timezone, status, archived_at)
  on app.venues to authenticated;
grant select on app.profiles to authenticated;
grant update (full_name, preferred_locale, phone_e164, avatar_path) on app.profiles to authenticated;
grant select on app.permissions to authenticated;
grant select on app.roles to authenticated;
grant select on app.role_permissions to authenticated;
grant select on app.organization_members to authenticated;
grant update (role_id, status) on app.organization_members to authenticated;
grant select, insert on app.organization_invitations to authenticated;
grant update (revoked_at) on app.organization_invitations to authenticated;
grant select, insert on app.staff_profiles to authenticated;
grant update (employee_code, job_title_en, job_title_ar, employment_status, hire_date)
  on app.staff_profiles to authenticated;
grant select on app.organization_settings to authenticated;
grant update (booking_slot_minutes, hold_ttl_seconds, cancellation_policy, vat_registered,
              invoice_prefix, receipt_prefix, locale_default, branding)
  on app.organization_settings to authenticated;
grant select on app.audit_logs to authenticated;

-- organizations
create policy organizations_select on app.organizations for select to authenticated
  using (app_private.is_member(id));
create policy organizations_update on app.organizations for update to authenticated
  using (app_private.has_permission(id, 'organization.settings'))
  with check (app_private.has_permission(id, 'organization.settings'));

-- venues
create policy venues_select on app.venues for select to authenticated
  using (app_private.is_member(organization_id));
create policy venues_insert on app.venues for insert to authenticated
  with check (app_private.has_permission(organization_id, 'venues.manage') and not is_demo);
create policy venues_update on app.venues for update to authenticated
  using (app_private.has_permission(organization_id, 'venues.manage'))
  with check (app_private.has_permission(organization_id, 'venues.manage'));

-- profiles: own row, or profiles of members of organizations I can staff-read.
create policy profiles_select on app.profiles for select to authenticated
  using (
    id = app_private.current_user_id()
    or exists (
      select 1 from app.organization_members m
       where m.user_id = profiles.id
         and app_private.has_permission(m.organization_id, 'staff.read')
    )
  );
create policy profiles_update on app.profiles for update to authenticated
  using (id = app_private.current_user_id())
  with check (id = app_private.current_user_id());

-- permissions catalogue
create policy permissions_select on app.permissions for select to authenticated using (true);

-- roles
create policy roles_select on app.roles for select to authenticated
  using (organization_id is null or app_private.is_member(organization_id));
create policy role_permissions_select on app.role_permissions for select to authenticated
  using (exists (select 1 from app.roles r where r.id = role_id
                  and (r.organization_id is null or app_private.is_member(r.organization_id))));

-- organization_members
create policy organization_members_select on app.organization_members for select to authenticated
  using (user_id = app_private.current_user_id()
         or app_private.has_permission(organization_id, 'staff.read'));
create policy organization_members_update on app.organization_members for update to authenticated
  using (app_private.has_permission(organization_id, 'staff.manage'))
  with check (app_private.has_permission(organization_id, 'staff.manage'));

-- organization_invitations
create policy organization_invitations_select on app.organization_invitations for select to authenticated
  using (app_private.has_permission(organization_id, 'staff.manage'));
create policy organization_invitations_insert on app.organization_invitations for insert to authenticated
  with check (app_private.has_permission(organization_id, 'staff.manage')
              and invited_by = app_private.current_user_id()
              and accepted_at is null and revoked_at is null
              and expires_at <= now() + interval '14 days');
create policy organization_invitations_update on app.organization_invitations for update to authenticated
  using (app_private.has_permission(organization_id, 'staff.manage') and accepted_at is null)
  with check (app_private.has_permission(organization_id, 'staff.manage'));

-- staff_profiles
create policy staff_profiles_select on app.staff_profiles for select to authenticated
  using (app_private.has_permission(organization_id, 'staff.read'));
create policy staff_profiles_insert on app.staff_profiles for insert to authenticated
  with check (app_private.has_permission(organization_id, 'staff.manage'));
create policy staff_profiles_update on app.staff_profiles for update to authenticated
  using (app_private.has_permission(organization_id, 'staff.manage'))
  with check (app_private.has_permission(organization_id, 'staff.manage'));

-- organization_settings
create policy organization_settings_select on app.organization_settings for select to authenticated
  using (app_private.is_member(organization_id));
create policy organization_settings_update on app.organization_settings for update to authenticated
  using (app_private.has_permission(organization_id, 'organization.settings'))
  with check (app_private.has_permission(organization_id, 'organization.settings'));

-- audit_logs: read-only to audit.read holders; written only by SECURITY DEFINER code.
create policy audit_logs_select on app.audit_logs for select to authenticated
  using (organization_id is not null and app_private.has_permission(organization_id, 'audit.read'));
