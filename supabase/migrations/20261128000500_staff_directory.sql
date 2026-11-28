-- =============================================================================
-- Phase 01 / Migration 0500: staff directory
-- Staff e-mail addresses live in auth.users (owned by Supabase Auth). Instead
-- of copying them into app tables, expose a narrow, permission-checked view.
-- =============================================================================
create or replace function app.staff_directory(p_org uuid)
returns table (
  member_id uuid, user_id uuid, full_name text, email text,
  role_id uuid, role_key text, role_name_en text, role_name_ar text,
  status text, joined_at timestamptz
)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if not app_private.has_permission(p_org, 'staff.read') then
    raise exception 'permission denied: staff.read' using errcode = '42501';
  end if;
  return query
    select m.id, m.user_id, p.full_name, u.email::text,
           r.id, r.key, r.name_en, r.name_ar, m.status, m.joined_at
      from app.organization_members m
      join app.profiles p on p.id = m.user_id
      join auth.users u on u.id = m.user_id
      join app.roles r on r.id = m.role_id
     where m.organization_id = p_org and m.status <> 'removed'
     order by (m.status = 'active') desc, p.full_name, u.email;
end $$;

revoke all on function app.staff_directory(uuid) from public;
grant execute on function app.staff_directory(uuid) to authenticated;
