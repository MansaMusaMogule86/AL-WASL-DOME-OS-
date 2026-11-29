-- =============================================================================
-- Al Wasl Guide — Interactive Product Tours, Demonstrations & Employee Training
-- Tables: app.user_tutorial_progress, app.tutorial_preferences
-- Tenant-isolated with forced RLS; staff see own rows, staff.read sees org summary.
-- Never stores credentials, customer data, or sensitive form inputs.
-- =============================================================================

create table if not exists app.user_tutorial_progress (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null references app.organizations(id) on delete cascade,
  user_id             uuid not null references app.profiles(id) on delete cascade,
  tutorial_id         text not null check (length(trim(tutorial_id)) between 2 and 80),
  tutorial_version    text not null check (length(trim(tutorial_version)) between 1 and 32),
  status              text not null default 'not_started'
                      check (status in ('not_started', 'in_progress', 'completed', 'skipped', 'dismissed')),
  current_step_index  smallint not null default 0 check (current_step_index >= 0),
  completed_step_ids  text[] not null default '{}',
  skipped_step_ids    text[] not null default '{}',
  started_at          timestamptz,
  last_activity_at    timestamptz not null default now(),
  completed_at        timestamptz,
  duration_seconds    integer check (duration_seconds is null or duration_seconds >= 0),
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (organization_id, user_id, tutorial_id, tutorial_version)
);

create index if not exists user_tutorial_progress_org_user_idx
  on app.user_tutorial_progress (organization_id, user_id);
create index if not exists user_tutorial_progress_org_tut_idx
  on app.user_tutorial_progress (organization_id, tutorial_id, status);

create table if not exists app.tutorial_preferences (
  organization_id           uuid not null references app.organizations(id) on delete cascade,
  user_id                   uuid not null references app.profiles(id) on delete cascade,
  dismissed_welcome_version text check (dismissed_welcome_version is null or length(dismissed_welcome_version) <= 32),
  narration_enabled         boolean not null default false,
  narration_rate            numeric(3, 2) not null default 1.00 check (narration_rate between 0.50 and 2.00),
  narration_voice           text check (narration_voice is null or length(narration_voice) <= 160),
  auto_advance_seconds      smallint not null default 6 check (auto_advance_seconds between 3 and 20),
  updated_at                timestamptz not null default now(),
  primary key (organization_id, user_id)
);

-- ----------------------------------------------------------------------- RLS
alter table app.user_tutorial_progress enable row level security;
alter table app.tutorial_preferences   enable row level security;
alter table app.user_tutorial_progress force row level security;
alter table app.tutorial_preferences   force row level security;

revoke all on app.user_tutorial_progress, app.tutorial_preferences from public, anon, authenticated;
grant select, insert, update on app.user_tutorial_progress, app.tutorial_preferences to authenticated;

drop policy if exists user_tutorial_progress_select on app.user_tutorial_progress;
create policy user_tutorial_progress_select on app.user_tutorial_progress for select to authenticated
  using (
    (app_private.is_member(organization_id) and user_id = app_private.current_user_id())
    or app_private.has_permission(organization_id, 'staff.read')
  );

drop policy if exists user_tutorial_progress_insert on app.user_tutorial_progress;
create policy user_tutorial_progress_insert on app.user_tutorial_progress for insert to authenticated
  with check (
    app_private.is_member(organization_id)
    and user_id = app_private.current_user_id()
  );

drop policy if exists user_tutorial_progress_update on app.user_tutorial_progress;
create policy user_tutorial_progress_update on app.user_tutorial_progress for update to authenticated
  using (
    app_private.is_member(organization_id)
    and user_id = app_private.current_user_id()
  )
  with check (
    app_private.is_member(organization_id)
    and user_id = app_private.current_user_id()
  );

drop policy if exists tutorial_preferences_select on app.tutorial_preferences;
create policy tutorial_preferences_select on app.tutorial_preferences for select to authenticated
  using (
    app_private.is_member(organization_id)
    and user_id = app_private.current_user_id()
  );

drop policy if exists tutorial_preferences_insert on app.tutorial_preferences;
create policy tutorial_preferences_insert on app.tutorial_preferences for insert to authenticated
  with check (
    app_private.is_member(organization_id)
    and user_id = app_private.current_user_id()
  );

drop policy if exists tutorial_preferences_update on app.tutorial_preferences;
create policy tutorial_preferences_update on app.tutorial_preferences for update to authenticated
  using (
    app_private.is_member(organization_id)
    and user_id = app_private.current_user_id()
  )
  with check (
    app_private.is_member(organization_id)
    and user_id = app_private.current_user_id()
  );

-- ------------------------------------------------------------------ triggers
drop trigger if exists user_tutorial_progress_touch on app.user_tutorial_progress;
create trigger user_tutorial_progress_touch before update on app.user_tutorial_progress
  for each row execute function app_private.touch_updated_at();

drop trigger if exists tutorial_preferences_touch on app.tutorial_preferences;
create trigger tutorial_preferences_touch before update on app.tutorial_preferences
  for each row execute function app_private.touch_updated_at();
