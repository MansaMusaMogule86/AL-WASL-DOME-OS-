-- =============================================================================
-- In-app notification centre (D-049). Channel: in-app only. Email / WhatsApp / push need provider authorization
-- (Phase 07, D-010/INTEGRATIONS.md) and are deliberately NOT modelled as working channels here.
--
-- Source of events: app.audit_logs. Every privileged mutation already writes an audit row in the same transaction
-- (rule 10), so one AFTER INSERT trigger derives notifications without touching the booking / academy / staff code,
-- and a notification exists if and only if its audited change committed.
--
-- Messages are stored as a kind + params (no rendered text), so each recipient reads them in their own language.
-- =============================================================================

create table app.notifications (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null references app.organizations(id),
  recipient_user_id  uuid not null references app.profiles(id),
  category           text not null check (category in ('bookings','approvals','staff','academies','system')),
  kind               text not null check (kind ~ '^[a-z_]+(\.[a-z_]+)+$'),
  severity           text not null default 'info' check (severity in ('info','success','warning','critical')),
  params             jsonb not null default '{}' check (jsonb_typeof(params) = 'object' and pg_column_size(params) <= 4096),
  entity_type        text check (entity_type is null or length(entity_type) <= 64),
  entity_id          text check (entity_id is null or length(entity_id) <= 64),
  -- Locale-less in-app path; the UI prefixes /{locale}. Never an external URL.
  link_path          text check (link_path is null or link_path ~ '^/app(/[A-Za-z0-9_./?=&-]*)?$'),
  actor_user_id      uuid,
  source_audit_id    bigint,
  read_at            timestamptz,
  is_demo            boolean not null default false,
  created_at         timestamptz not null default now(),
  unique (organization_id, id)
);
-- One notification per recipient per audited change and kind (idempotent fan-out).
create unique index notifications_source_uniq on app.notifications (recipient_user_id, source_audit_id, kind)
  where source_audit_id is not null;
create index notifications_inbox_idx on app.notifications (organization_id, recipient_user_id, created_at desc);
create index notifications_unread_idx on app.notifications (organization_id, recipient_user_id) where read_at is null;

-- Opt-outs per category. Absent row = enabled. Only the in-app channel exists today.
create table app.notification_preferences (
  organization_id  uuid not null references app.organizations(id),
  user_id          uuid not null references app.profiles(id),
  category         text not null check (category in ('bookings','approvals','staff','academies','system')),
  channel          text not null default 'in_app' check (channel in ('in_app')),
  enabled          boolean not null default true,
  updated_at       timestamptz not null default now(),
  primary key (organization_id, user_id, category, channel)
);
create trigger notification_preferences_touch before update on app.notification_preferences
  for each row execute function app_private.touch_updated_at();

-- ----------------------------------------------------------------------- RLS
alter table app.notifications            enable row level security;
alter table app.notification_preferences enable row level security;
alter table app.notifications            force row level security;
alter table app.notification_preferences force row level security;

revoke all on app.notifications, app.notification_preferences from public, anon, authenticated;
-- Recipients read their own notifications and may only flip read_at. Rows are created by the definer trigger only.
grant select on app.notifications to authenticated;
grant update (read_at) on app.notifications to authenticated;
grant select, insert on app.notification_preferences to authenticated;
grant update (enabled) on app.notification_preferences to authenticated;

create policy notifications_select on app.notifications for select to authenticated
  using (recipient_user_id = app_private.current_user_id() and app_private.is_member(organization_id));
create policy notifications_update on app.notifications for update to authenticated
  using (recipient_user_id = app_private.current_user_id() and app_private.is_member(organization_id))
  with check (recipient_user_id = app_private.current_user_id() and app_private.is_member(organization_id));

create policy notification_preferences_select on app.notification_preferences for select to authenticated
  using (user_id = app_private.current_user_id() and app_private.is_member(organization_id));
create policy notification_preferences_insert on app.notification_preferences for insert to authenticated
  with check (user_id = app_private.current_user_id() and app_private.is_member(organization_id));
create policy notification_preferences_update on app.notification_preferences for update to authenticated
  using (user_id = app_private.current_user_id() and app_private.is_member(organization_id))
  with check (user_id = app_private.current_user_id() and app_private.is_member(organization_id));

-- ------------------------------------------------------------------ fan-out
-- Active members of an active organization holding a permission (no aal check: delivery, not access).
create or replace function app_private.members_with_permission(p_org uuid, p_permission text)
returns uuid[] language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(distinct m.user_id), '{}')
    from app.organization_members m
    join app.role_permissions rp on rp.role_id = m.role_id
    join app.organizations o on o.id = m.organization_id
   where m.organization_id = p_org and m.status = 'active' and o.status = 'active'
     and rp.permission_key = p_permission
$$;

-- Insert one notification per recipient: skips the actor, inactive members and recipients who muted the category.
create or replace function app_private.notify(
  p_audit app.audit_logs, p_recipients uuid[], p_category text, p_kind text, p_severity text,
  p_params jsonb, p_link text
) returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into app.notifications (organization_id, recipient_user_id, category, kind, severity, params,
                                 entity_type, entity_id, link_path, actor_user_id, source_audit_id, is_demo)
  select p_audit.organization_id, r, p_category, p_kind, p_severity, coalesce(p_params, '{}'),
         p_audit.entity_type, p_audit.entity_id, p_link, p_audit.actor_user_id, p_audit.id, o.is_demo
    from unnest(p_recipients) as r
    join app.organizations o on o.id = p_audit.organization_id
   where r is not null
     and r is distinct from p_audit.actor_user_id
     and exists (select 1 from app.organization_members m
                  where m.organization_id = p_audit.organization_id and m.user_id = r and m.status = 'active')
     and not exists (select 1 from app.notification_preferences p
                      where p.organization_id = p_audit.organization_id and p.user_id = r
                        and p.category = p_category and p.channel = 'in_app' and not p.enabled)
  on conflict do nothing;
end $$;

create or replace function app_private.notify_from_audit()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  a jsonb := new.after;
  b jsonb := new.before;
  v_from text := b ->> 'status';
  v_to   text := a ->> 'status';
  v_params jsonb;
  v_res record;
  v_role record;
  v_name text;
  v_approvers uuid[];
begin
  if new.organization_id is null or a is null then return null; end if;

  -- --------------------------------------------------------- recurring series
  -- One notification per series, not one per occurrence (a 26-week series would otherwise flood reception).
  if new.entity_type = 'recurring_bookings' then
    select r.name_en, r.name_ar into v_res from app.facility_resources r where r.id = (a ->> 'resource_id')::uuid;
    v_params := jsonb_build_object('seriesKind', a ->> 'kind', 'resourceEn', v_res.name_en, 'resourceAr', v_res.name_ar,
                                   'weekday', (a ->> 'weekday')::int, 'time', left(a ->> 'start_time', 5),
                                   'from', a ->> 'valid_from', 'to', a ->> 'valid_to');
    if new.action = 'recurring_bookings.insert' then
      perform app_private.notify(new, app_private.members_with_permission(new.organization_id, 'bookings.modify'),
        'bookings', 'series.created', 'info', v_params, '/app/recurring');
    elsif new.action = 'recurring_bookings.update' and v_to = 'cancelled' and v_from is distinct from 'cancelled' then
      perform app_private.notify(new, app_private.members_with_permission(new.organization_id, 'bookings.modify'),
        'bookings', 'series.cancelled', 'warning', v_params, '/app/recurring');
    end if;

  -- ------------------------------------------------------------------ bookings
  -- Occurrences of a recurring series are covered by the series notification above.
  elsif new.entity_type = 'bookings' and (a ->> 'recurring_booking_id') is null then
    select r.name_en, r.name_ar into v_res from app.facility_resources r where r.id = (a ->> 'resource_id')::uuid;
    v_params := jsonb_build_object(
      'reference', a ->> 'reference', 'bookingKind', a ->> 'kind',
      'resourceEn', v_res.name_en, 'resourceAr', v_res.name_ar,
      'start', lower((a ->> 'period')::tstzrange), 'end', upper((a ->> 'period')::tstzrange));

    if v_to = 'confirmed' and (new.action = 'bookings.insert' or v_from in ('held','pending_payment')) then
      perform app_private.notify(new, app_private.members_with_permission(new.organization_id, 'bookings.modify'),
        'bookings', case when a ->> 'kind' = 'maintenance' then 'booking.block_scheduled' else 'booking.confirmed' end,
        'info', v_params, '/app/reservations/' || (a ->> 'id'));
    elsif new.action = 'bookings.update' and v_to = 'cancelled' and v_from is distinct from 'cancelled' then
      perform app_private.notify(new, app_private.members_with_permission(new.organization_id, 'bookings.modify'),
        'bookings', 'booking.cancelled', 'warning',
        v_params || jsonb_build_object('reason', left(a ->> 'cancellation_reason', 200)),
        '/app/reservations/' || (a ->> 'id'));
    elsif new.action = 'bookings.update' and v_to = 'no_show' and v_from is distinct from 'no_show' then
      perform app_private.notify(new, app_private.members_with_permission(new.organization_id, 'bookings.override'),
        'bookings', 'booking.no_show', 'warning', v_params, '/app/reservations/' || (a ->> 'id'));
    end if;

  -- ------------------------------------------------------- academy contracts
  elsif new.entity_type = 'academy_contracts' and new.action = 'academy_contracts.update' and v_from is distinct from v_to then
    select ac.name_en, ac.name_ar into v_res from app.academies ac where ac.id = (a ->> 'academy_id')::uuid;
    v_params := jsonb_build_object('reference', a ->> 'reference', 'title', a ->> 'title',
                                   'academyEn', v_res.name_en, 'academyAr', coalesce(v_res.name_ar, v_res.name_en),
                                   'reason', left(a ->> 'status_reason', 200));
    if v_to = 'pending_approval' then
      v_approvers := app_private.members_with_permission(new.organization_id, 'organization.ownership');
      if coalesce((select s.managers_can_approve from app.academy_settings s where s.organization_id = new.organization_id), false) then
        v_approvers := v_approvers || app_private.members_with_permission(new.organization_id, 'academies.manage');
      end if;
      perform app_private.notify(new, v_approvers, 'approvals', 'contract.approval_requested', 'warning',
        v_params, '/app/academies/contracts/' || (a ->> 'id'));
    elsif v_from = 'pending_approval' and v_to in ('active','draft','terminated') then
      perform app_private.notify(new, array[(a ->> 'created_by')::uuid], 'approvals',
        case v_to when 'active' then 'contract.approved' when 'draft' then 'contract.returned' else 'contract.rejected' end,
        case v_to when 'active' then 'success' else 'warning' end,
        v_params, '/app/academies/contracts/' || (a ->> 'id'));
    elsif v_to in ('suspended','ended','terminated') then
      perform app_private.notify(new, app_private.members_with_permission(new.organization_id, 'academies.manage'),
        'academies', 'contract.' || v_to, 'warning', v_params, '/app/academies/contracts/' || (a ->> 'id'));
    end if;

  -- ------------------------------------------------------------------- staff
  elsif new.entity_type = 'organization_members' then
    select r.key, r.name_en, r.name_ar into v_role from app.roles r where r.id = (a ->> 'role_id')::uuid;
    select nullif(p.full_name, '') into v_name from app.profiles p where p.id = (a ->> 'user_id')::uuid;
    v_params := jsonb_build_object('name', v_name, 'roleKey', v_role.key, 'roleEn', v_role.name_en, 'roleAr', v_role.name_ar);
    if new.action = 'organization_members.insert' and v_to = 'active' then
      perform app_private.notify(new,
        array_remove(app_private.members_with_permission(new.organization_id, 'staff.manage'), (a ->> 'user_id')::uuid),
        'staff', 'staff.member_joined', 'info', v_params, '/app/staff');
    elsif new.action = 'organization_members.update' and (a ->> 'role_id') is distinct from (b ->> 'role_id') then
      perform app_private.notify(new, array[(a ->> 'user_id')::uuid], 'staff', 'staff.role_changed', 'info', v_params, '/app');
    elsif new.action = 'organization_members.update' and v_to = 'suspended' and v_from = 'active' then
      perform app_private.notify(new,
        array_remove(app_private.members_with_permission(new.organization_id, 'staff.manage'), (a ->> 'user_id')::uuid),
        'staff', 'staff.member_suspended', 'warning', v_params, '/app/staff');
    end if;
  end if;
  return null;
end $$;

create trigger audit_logs_notify after insert on app.audit_logs
  for each row execute function app_private.notify_from_audit();

revoke all on function app_private.members_with_permission(uuid, text) from public, anon, authenticated;
revoke all on function app_private.notify(app.audit_logs, uuid[], text, text, text, jsonb, text) from public, anon, authenticated;
revoke all on function app_private.notify_from_audit() from public, anon, authenticated;

-- ---------------------------------------------------------------- retention
-- Read notifications are kept 90 days, unread ones 365 days (they are derived data; the audit log is the record).
create or replace function app_private.purge_notifications()
returns integer language sql security definer set search_path = '' as $$
  with d as (
    delete from app.notifications
     where (read_at is not null and read_at < now() - interval '90 days')
        or created_at < now() - interval '365 days'
    returning 1)
  select count(*)::int from d
$$;
revoke all on function app_private.purge_notifications() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('alwasl-purge-notifications', '17 3 * * *', 'select app_private.purge_notifications()');
  end if;
exception when others then
  raise notice 'pg_cron not scheduled: %', sqlerrm;
end $$;
