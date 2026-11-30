-- =============================================================================
-- D-054: an explicitly marked DEMO organization may be used without MFA, so a shared demo login can be sent to
-- prospects. Narrow by construction:
--   * opt-in per organization (`mfa_exempt`, default false) — nothing changes for any organization unless an operator
--     sets it with an admin connection (the app cannot: no column grant);
--   * the database refuses the flag on a non-DEMO organization (check constraint), so real data always needs aal2;
--   * the exemption is applied in the same three functions migration 1800 defined (is_member, has_permission,
--     my_permissions); the app gate (src/lib/auth/gate.ts) mirrors it.
-- =============================================================================

alter table app.organizations
  add column mfa_exempt boolean not null default false,
  add constraint organizations_mfa_exempt_demo_only check (not mfa_exempt or is_demo);

create or replace function app_private.is_member(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from app.organization_members m
      join app.roles r on r.id = m.role_id
      join app.organizations o on o.id = m.organization_id
     where m.organization_id = p_org and m.user_id = app_private.current_user_id()
       and m.status = 'active' and o.status = 'active'
       and (not app_private.mfa_required(r) or o.mfa_exempt or app_private.current_aal() = 'aal2'))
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
       and (not app_private.mfa_required(r) or o.mfa_exempt or app_private.current_aal() = 'aal2'))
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
     and (not app_private.mfa_required(r) or o.mfa_exempt or app_private.current_aal() = 'aal2')
   order by 1
$$;

-- my_memberships gains mfa_exempt (return type change → drop and recreate; same body otherwise).
drop function app.my_memberships();
create function app.my_memberships()
returns table (
  organization_id uuid, organization_slug text, display_name_en text, display_name_ar text,
  role_key text, role_name_en text, role_name_ar text, is_staff boolean, is_demo boolean, mfa_exempt boolean
)
language sql stable security definer
set search_path = ''
as $$
  select o.id, o.slug::text, o.display_name_en, o.display_name_ar,
         r.key, r.name_en, r.name_ar, r.is_staff, o.is_demo, o.mfa_exempt
    from app.organization_members m
    join app.organizations o on o.id = m.organization_id
    join app.roles r on r.id = m.role_id
   where m.user_id = app_private.current_user_id()
     and m.status = 'active' and o.status = 'active'
   order by o.display_name_en
$$;
revoke all on function app.my_memberships() from public, anon;
grant execute on function app.my_memberships() to authenticated;
