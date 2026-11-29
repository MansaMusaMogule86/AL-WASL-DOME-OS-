-- =============================================================================
-- Migration 1200: academy operational set (D-048) — settings, contracts (terms only), contract slots, camps,
-- and the link from recurring series to contracts/camps. Bookings are still created ONLY by
-- app_private.create_booking_core (migration 0800); this file adds no availability logic of its own.
-- No money is posted: contract rates are optional recorded terms (bigint minor units), never invoices.
-- Rollback: drop the functions below, the three recurring_bookings columns, then the four tables.
-- =============================================================================

-- ------------------------------------------------------------ academy_settings
create table app.academy_settings (
  id                        uuid primary key default gen_random_uuid(),
  organization_id           uuid not null unique references app.organizations(id),
  renewal_reminder_days     smallint not null default 30 check (renewal_reminder_days between 7 and 180),
  default_session_minutes   int not null default 90 check (default_session_minutes between 30 and 240
                                                           and default_session_minutes % 30 = 0),
  default_resource_id       uuid,
  managers_can_approve      boolean not null default false,
  show_advertised_schedules boolean not null default true,
  updated_by                uuid,
  created_at                timestamptz not null default now(),
  updated_at                timestamptz not null default now(),
  foreign key (organization_id, default_resource_id) references app.facility_resources(organization_id, id)
);

-- ----------------------------------------------------------- academy_contracts
create table app.academy_contracts (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references app.organizations(id),
  academy_id       uuid not null,
  reference        text not null check (reference ~ '^AC-[0-9]{6}-[A-Z0-9]{5}$'),
  title            text not null check (length(trim(title)) between 2 and 160),
  status           text not null default 'draft' check (status in
                     ('draft','pending_approval','active','suspended','ended','terminated')),
  version          int not null default 1 check (version >= 1),
  supersedes_id    uuid,
  starts_on        date not null,
  ends_on          date not null,
  billing_basis    text not null default 'per_session' check (billing_basis in
                     ('per_session','monthly_fixed','seasonal_fixed','revenue_share')),
  rate_minor       bigint check (rate_minor is null or rate_minor >= 0),
  deposit_minor    bigint check (deposit_minor is null or deposit_minor >= 0),
  currency         char(3) not null default 'AED' check (currency ~ '^[A-Z]{3}$'),
  holiday_dates    date[] not null default '{}' check (cardinality(holiday_dates) <= 60),
  terms_notes      text check (terms_notes is null or length(terms_notes) <= 4000),
  approved_by      uuid,
  approved_at      timestamptz,
  status_reason    text check (status_reason is null or length(status_reason) <= 500),
  is_demo          boolean not null default false,
  created_by       uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, reference),
  foreign key (organization_id, academy_id) references app.academies(organization_id, id),
  foreign key (organization_id, supersedes_id) references app.academy_contracts(organization_id, id),
  check (ends_on >= starts_on and ends_on <= starts_on + 730),
  -- Approved states carry their approval; a discarded/rejected draft (terminated) may never have been approved.
  check ((status in ('draft','pending_approval','terminated')) or approved_at is not null)
);
-- A contract can be amended/renewed once: the next version supersedes it (no duplicate versions).
create unique index academy_contracts_one_successor on app.academy_contracts (supersedes_id) where supersedes_id is not null;
create index academy_contracts_academy_idx on app.academy_contracts (organization_id, academy_id, status);

-- ------------------------------------------------------ academy_contract_slots
create table app.academy_contract_slots (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references app.organizations(id),
  contract_id       uuid not null,
  resource_id       uuid not null,
  weekday           smallint not null check (weekday between 1 and 7),
  start_time        time not null,
  duration_minutes  int not null check (duration_minutes between 30 and 600),
  removed_at        timestamptz,
  created_at        timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, contract_id) references app.academy_contracts(organization_id, id),
  foreign key (organization_id, resource_id) references app.facility_resources(organization_id, id)
);
create index academy_contract_slots_contract_idx on app.academy_contract_slots (contract_id) where removed_at is null;

-- --------------------------------------------------------------- academy_camps
create table app.academy_camps (
  id                uuid primary key default gen_random_uuid(),
  organization_id   uuid not null references app.organizations(id),
  academy_id        uuid not null,
  name              text not null check (length(trim(name)) between 2 and 160),
  status            text not null default 'draft' check (status in ('draft','scheduled','cancelled','historical')),
  starts_on         date not null,
  ends_on           date not null,
  weekdays          smallint[] not null check (cardinality(weekdays) between 1 and 7
                                               and weekdays <@ array[1,2,3,4,5,6,7]::smallint[]),
  start_time        time not null,
  duration_minutes  int not null check (duration_minutes between 30 and 600),
  resource_id       uuid not null,
  capacity          int check (capacity is null or capacity between 1 and 1000),
  age_min           smallint check (age_min between 2 and 99),
  age_max           smallint check (age_max between 2 and 99),
  notes             text check (notes is null or length(notes) <= 2000),
  status_reason     text check (status_reason is null or length(status_reason) <= 500),
  is_demo           boolean not null default false,
  created_by        uuid,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, academy_id) references app.academies(organization_id, id),
  foreign key (organization_id, resource_id) references app.facility_resources(organization_id, id),
  check (ends_on >= starts_on and ends_on <= starts_on + 182),
  check (age_min is null or age_max is null or age_min <= age_max)
);
create index academy_camps_academy_idx on app.academy_camps (organization_id, academy_id, status);

-- ------------------------------------------- series → contract / camp linkage
alter table app.recurring_bookings
  add column academy_contract_id      uuid,
  add column academy_contract_slot_id uuid,
  add column academy_camp_id          uuid,
  add constraint recurring_bookings_contract_fk foreign key (organization_id, academy_contract_id)
      references app.academy_contracts(organization_id, id),
  add constraint recurring_bookings_slot_fk foreign key (organization_id, academy_contract_slot_id)
      references app.academy_contract_slots(organization_id, id),
  add constraint recurring_bookings_camp_fk foreign key (organization_id, academy_camp_id)
      references app.academy_camps(organization_id, id),
  add constraint recurring_bookings_one_owner check (academy_contract_id is null or academy_camp_id is null),
  add constraint recurring_bookings_slot_needs_contract check (academy_contract_slot_id is null or academy_contract_id is not null);
create index recurring_bookings_contract_idx on app.recurring_bookings (academy_contract_id) where academy_contract_id is not null;
create index recurring_bookings_camp_idx on app.recurring_bookings (academy_camp_id) where academy_camp_id is not null;

-- ----------------------------------------------------------------------- RLS
alter table app.academy_settings       enable row level security;
alter table app.academy_contracts      enable row level security;
alter table app.academy_contract_slots enable row level security;
alter table app.academy_camps          enable row level security;
alter table app.academy_settings       force row level security;
alter table app.academy_contracts      force row level security;
alter table app.academy_contract_slots force row level security;
alter table app.academy_camps          force row level security;

revoke all on app.academy_settings, app.academy_contracts, app.academy_contract_slots, app.academy_camps
  from public, anon, authenticated;
grant select, insert on app.academy_settings, app.academy_contracts, app.academy_contract_slots, app.academy_camps
  to authenticated;
-- Status, approval, version and supersedes are written only by the functions below.
grant update (renewal_reminder_days, default_session_minutes, default_resource_id, managers_can_approve,
              show_advertised_schedules, updated_by) on app.academy_settings to authenticated;
grant update (title, starts_on, ends_on, billing_basis, rate_minor, deposit_minor, currency, holiday_dates, terms_notes)
  on app.academy_contracts to authenticated;
grant update (removed_at) on app.academy_contract_slots to authenticated;
grant update (name, starts_on, ends_on, weekdays, start_time, duration_minutes, resource_id, capacity, age_min, age_max,
              notes) on app.academy_camps to authenticated;

create policy academy_settings_select on app.academy_settings for select to authenticated
  using (app_private.has_permission(organization_id, 'academies.read'));
create policy academy_settings_insert on app.academy_settings for insert to authenticated
  with check (app_private.has_permission(organization_id, 'academies.manage'));
create policy academy_settings_update on app.academy_settings for update to authenticated
  using (app_private.has_permission(organization_id, 'academies.manage'))
  with check (app_private.has_permission(organization_id, 'academies.manage'));

create policy academy_contracts_select on app.academy_contracts for select to authenticated
  using (app_private.has_permission(organization_id, 'academies.read'));
-- New contracts start as plain drafts (version 1); amendments/renewals come from app.renew_academy_contract.
create policy academy_contracts_insert on app.academy_contracts for insert to authenticated
  with check (app_private.has_permission(organization_id, 'academies.manage') and status = 'draft' and version = 1
              and supersedes_id is null and approved_by is null and approved_at is null and not is_demo
              and created_by = app_private.current_user_id());
-- Terms are editable only while the contract is a draft: approved terms are never rewritten.
create policy academy_contracts_update on app.academy_contracts for update to authenticated
  using (app_private.has_permission(organization_id, 'academies.manage') and status = 'draft')
  with check (app_private.has_permission(organization_id, 'academies.manage') and status = 'draft');

create policy academy_contract_slots_select on app.academy_contract_slots for select to authenticated
  using (app_private.has_permission(organization_id, 'academies.read'));
create policy academy_contract_slots_insert on app.academy_contract_slots for insert to authenticated
  with check (app_private.has_permission(organization_id, 'academies.manage') and removed_at is null
              and exists (select 1 from app.academy_contracts c where c.id = contract_id and c.status = 'draft'));
create policy academy_contract_slots_update on app.academy_contract_slots for update to authenticated
  using (app_private.has_permission(organization_id, 'academies.manage')
         and exists (select 1 from app.academy_contracts c where c.id = contract_id and c.status = 'draft'))
  with check (app_private.has_permission(organization_id, 'academies.manage'));

create policy academy_camps_select on app.academy_camps for select to authenticated
  using (app_private.has_permission(organization_id, 'academies.read'));
create policy academy_camps_insert on app.academy_camps for insert to authenticated
  with check (app_private.has_permission(organization_id, 'academies.manage') and status = 'draft' and not is_demo
              and created_by = app_private.current_user_id());
create policy academy_camps_update on app.academy_camps for update to authenticated
  using (app_private.has_permission(organization_id, 'academies.manage') and status = 'draft')
  with check (app_private.has_permission(organization_id, 'academies.manage') and status = 'draft');

-- Only the owner may delegate contract approval to managers (no self-granted approval rights).
create or replace function app_private.guard_academy_settings()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.managers_can_approve is distinct from (case when tg_op = 'UPDATE' then old.managers_can_approve else false end)
     and not app_private.has_permission(new.organization_id, 'organization.ownership') then
    raise exception 'permission denied: only the owner can change who approves contracts' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger academy_settings_guard before insert or update on app.academy_settings
  for each row execute function app_private.guard_academy_settings();

-- ------------------------------------------------------------------ triggers
create trigger academy_settings_touch before update on app.academy_settings
  for each row execute function app_private.touch_updated_at();
create trigger academy_contracts_touch before update on app.academy_contracts
  for each row execute function app_private.touch_updated_at();
create trigger academy_camps_touch before update on app.academy_camps
  for each row execute function app_private.touch_updated_at();
create trigger audit_academy_settings after insert or update or delete on app.academy_settings
  for each row execute function app_private.audit_row();
create trigger audit_academy_contracts after insert or update or delete on app.academy_contracts
  for each row execute function app_private.audit_row();
create trigger audit_academy_contract_slots after insert or update or delete on app.academy_contract_slots
  for each row execute function app_private.audit_row();
create trigger audit_academy_camps after insert or update or delete on app.academy_camps
  for each row execute function app_private.audit_row();

-- ======================================================================= functions
-- Error codes (mapped in src/modules/academies/operations.ts):
--   AW040 invalid contract/camp transition   AW041 outside contract dates / range too long
--   AW042 already allocated                  AW043 contract has no slots
--   AW024 reason required (shared)           42501 permission denied (shared)

create or replace function app_private.contract_reference()
returns text language sql volatile set search_path = '' as $$
  select 'AC-' || to_char(now() at time zone 'Asia/Dubai', 'YYMMDD') || '-' ||
         (select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 32)::int, 1), '')
            from generate_series(1, 5))
$$;

-- Default the reference on insert so the app never invents one.
create or replace function app_private.academy_contract_defaults()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.reference is null or new.reference = '' then new.reference := app_private.contract_reference(); end if;
  return new;
end $$;
create trigger academy_contracts_defaults before insert on app.academy_contracts
  for each row execute function app_private.academy_contract_defaults();

/**
 * Materialise one weekly series for an academy contract slot or camp through the booking engine.
 * Holiday dates are skipped. All-or-nothing unless p_skip_conflicts. Callers check permissions.
 */
create or replace function app_private.allocate_academy_series(
  p_org uuid, p_resource uuid, p_weekday int, p_start_time time, p_duration int, p_from date, p_to date,
  p_contact text, p_notes text, p_skip_conflicts boolean, p_holidays date[],
  p_contract uuid, p_slot uuid, p_camp uuid
) returns table (series_id uuid, created int, skipped int)
language plpgsql security definer set search_path = '' as $$
declare
  c record; o record; v_series uuid; v_created int := 0; v_skipped int := 0;
begin
  select * into c from app_private.resource_context(p_resource);
  if not found or c.organization_id <> p_org then raise exception 'resource not found' using errcode = 'AW023'; end if;

  insert into app.recurring_bookings (organization_id, resource_id, kind, weekday, start_time, duration_minutes,
                                      interval_weeks, valid_from, valid_to, contact_name, notes, created_by,
                                      academy_contract_id, academy_contract_slot_id, academy_camp_id)
  values (p_org, p_resource, 'academy', p_weekday, p_start_time, p_duration, 1, p_from, p_to, p_contact, p_notes,
          app_private.current_user_id(), p_contract, p_slot, p_camp)
  returning id into v_series;

  for o in select * from app_private.recurring_occurrences(c.tz, p_weekday, p_start_time, p_duration, p_from, p_to, 1) loop
    if (o.occ_start at time zone c.tz)::date = any (coalesce(p_holidays, '{}')) then
      continue;
    end if;
    begin
      perform app_private.create_booking_core(p_resource, o.occ_start, o.occ_end, 'academy', 'reception', 'confirmed',
                                              null, null, p_contact, null, p_notes, v_series, null, false);
      v_created := v_created + 1;
    exception when others then
      if not p_skip_conflicts then
        raise exception 'occurrence % cannot be booked (%)', o.occ_start, sqlstate using errcode = 'AW022';
      end if;
      v_skipped := v_skipped + 1;
    end;
  end loop;
  series_id := v_series; created := v_created; skipped := v_skipped;
  return next;
end $$;

/** Cancel every future, still-active session of the given series (through transition_booking) and close the series. */
create or replace function app_private.cancel_future_academy_sessions(p_series uuid[], p_reason text, p_series_status text)
returns int language plpgsql security definer set search_path = '' as $$
declare b record; n int := 0;
begin
  for b in select id from app.bookings
            where recurring_booking_id = any (p_series) and lower(period) > now()
              and status in ('held','pending_payment','confirmed') loop
    perform app.transition_booking(b.id, 'cancelled', p_reason);
    n := n + 1;
  end loop;
  update app.recurring_bookings set status = p_series_status where id = any (p_series) and status = 'active';
  return n;
end $$;

-- ------------------------------------------------------------- contract workflow
create or replace function app.transition_academy_contract(p_contract uuid, p_to text, p_reason text default null)
returns text language plpgsql security definer set search_path = '' as $$
declare
  k record;
  v_can_approve boolean;
  v_series uuid[];
begin
  select * into k from app.academy_contracts where id = p_contract for update;
  if not found then raise exception 'contract not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(k.organization_id, 'academies.manage');
  v_can_approve := app_private.has_permission(k.organization_id, 'organization.ownership')
                   or coalesce((select managers_can_approve from app.academy_settings s
                                 where s.organization_id = k.organization_id), false);

  if p_to = 'pending_approval' and k.status = 'draft' then
    if not exists (select 1 from app.academy_contract_slots s where s.contract_id = k.id and s.removed_at is null) then
      raise exception 'contract has no weekly slots' using errcode = 'AW043';
    end if;
  elsif p_to = 'draft' and k.status = 'pending_approval' then
    null;
  elsif p_to = 'active' and k.status = 'pending_approval' then
    if not v_can_approve then raise exception 'permission denied: approve contract' using errcode = '42501'; end if;
  elsif p_to = 'suspended' and k.status = 'active' then
    perform app_private.require_reason(p_reason);
  elsif p_to = 'active' and k.status = 'suspended' then
    perform app_private.require_reason(p_reason);
  elsif p_to in ('ended','terminated') and k.status in ('active','suspended')
        or p_to = 'terminated' and k.status in ('draft','pending_approval') then
    perform app_private.require_reason(p_reason);
  else
    raise exception 'cannot change contract from % to %', k.status, p_to using errcode = 'AW040';
  end if;

  if p_reason is not null then perform set_config('app.audit_reason', left(p_reason, 500), true); end if;
  update app.academy_contracts
     set status = p_to,
         status_reason = coalesce(left(p_reason, 500), status_reason),
         approved_by = case when p_to = 'active' and k.status = 'pending_approval' then app_private.current_user_id() else approved_by end,
         approved_at = case when p_to = 'active' and k.status = 'pending_approval' then now() else approved_at end
   where id = k.id;

  -- Ending a contract releases its future pitch time; past sessions and history stay untouched.
  if p_to in ('ended','terminated') then
    select coalesce(array_agg(id), '{}') into v_series from app.recurring_bookings where academy_contract_id = k.id;
    perform app_private.cancel_future_academy_sessions(v_series, coalesce(p_reason, 'contract ' || p_to),
                                                       case when p_to = 'ended' then 'ended' else 'cancelled' end);
  end if;
  return p_to;
end $$;

/** Amend or renew: a new draft version that copies terms and active slots. Old contract and its bookings are untouched. */
create or replace function app.renew_academy_contract(p_contract uuid, p_starts_on date, p_ends_on date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare k record; v_new uuid;
begin
  select * into k from app.academy_contracts where id = p_contract;
  if not found then raise exception 'contract not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(k.organization_id, 'academies.manage');
  if k.status in ('draft','pending_approval') then
    raise exception 'only an approved contract can be amended or renewed' using errcode = 'AW040';
  end if;
  insert into app.academy_contracts (organization_id, academy_id, reference, title, version, supersedes_id, starts_on,
                                     ends_on, billing_basis, rate_minor, deposit_minor, currency, holiday_dates,
                                     terms_notes, created_by)
  values (k.organization_id, k.academy_id, app_private.contract_reference(), k.title, k.version + 1, k.id,
          p_starts_on, p_ends_on, k.billing_basis, k.rate_minor, k.deposit_minor, k.currency, k.holiday_dates,
          k.terms_notes, app_private.current_user_id())
  returning id into v_new;
  insert into app.academy_contract_slots (organization_id, contract_id, resource_id, weekday, start_time, duration_minutes)
  select organization_id, v_new, resource_id, weekday, start_time, duration_minutes
    from app.academy_contract_slots where contract_id = k.id and removed_at is null;
  return v_new;
end $$;

/** Dry run: every occurrence each active slot would create, with the engine's verdict. Nothing is kept. */
create or replace function app.preview_academy_allocation(p_contract uuid, p_from date, p_to date)
returns table (slot_id uuid, occurrence_start timestamptz, occurrence_end timestamptz, ok boolean, problem text)
language plpgsql security definer set search_path = '' as $$
declare k record; s record; o record; v_tz text;
begin
  select * into k from app.academy_contracts where id = p_contract;
  if not found then raise exception 'contract not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(k.organization_id, 'academies.manage');
  perform app_private.require_permission(k.organization_id, 'bookings.recurring');
  if p_from < k.starts_on or p_to > k.ends_on or p_to < p_from or p_to > p_from + 182 then
    raise exception 'allocation must stay within the contract dates and span at most 26 weeks' using errcode = 'AW041';
  end if;
  for s in select * from app.academy_contract_slots where contract_id = k.id and removed_at is null order by weekday, start_time loop
    select tz into v_tz from app_private.resource_context(s.resource_id);
    for o in select * from app.preview_recurring(s.resource_id, s.weekday, s.start_time, s.duration_minutes,
                                                 p_from, p_to, 1, 'academy') loop
      slot_id := s.id; occurrence_start := o.occurrence_start; occurrence_end := o.occurrence_end;
      if (o.occurrence_start at time zone v_tz)::date = any (k.holiday_dates) then
        ok := true; problem := 'holiday';
      else
        ok := o.ok; problem := o.problem;
      end if;
      return next;
    end loop;
  end loop;
end $$;

/** Allocate pitch time for an ACTIVE contract over [p_from, p_to]. One series per active slot. */
create or replace function app.allocate_academy_contract(p_contract uuid, p_from date, p_to date,
                                                         p_skip_conflicts boolean default false)
returns table (slot_id uuid, series_id uuid, created int, skipped int)
language plpgsql security definer set search_path = '' as $$
declare k record; s record; r record; v_name text;
begin
  select * into k from app.academy_contracts where id = p_contract;
  if not found then raise exception 'contract not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(k.organization_id, 'academies.manage');
  perform app_private.require_permission(k.organization_id, 'bookings.recurring');
  if k.status <> 'active' then
    raise exception 'only an active contract can be allocated' using errcode = 'AW040';
  end if;
  if p_from < k.starts_on or p_to > k.ends_on or p_to < p_from or p_to > p_from + 182 then
    raise exception 'allocation must stay within the contract dates and span at most 26 weeks' using errcode = 'AW041';
  end if;
  -- One allocation at a time per contract; a slot is never allocated twice over overlapping dates.
  perform pg_advisory_xact_lock(hashtextextended('academy_contract:' || k.id::text, 0));
  if exists (select 1 from app.recurring_bookings rb
              where rb.academy_contract_id = k.id and rb.status = 'active'
                and daterange(rb.valid_from, rb.valid_to, '[]') && daterange(p_from, p_to, '[]')) then
    raise exception 'these dates are already allocated for this contract' using errcode = 'AW042';
  end if;
  if not exists (select 1 from app.academy_contract_slots s2 where s2.contract_id = k.id and s2.removed_at is null) then
    raise exception 'contract has no weekly slots' using errcode = 'AW043';
  end if;
  select name_en into v_name from app.academies where id = k.academy_id;

  for s in select * from app.academy_contract_slots where contract_id = k.id and removed_at is null order by weekday, start_time loop
    select * into r from app_private.allocate_academy_series(k.organization_id, s.resource_id, s.weekday, s.start_time,
                                                             s.duration_minutes, p_from, p_to, v_name, k.reference,
                                                             p_skip_conflicts, k.holiday_dates, k.id, s.id, null);
    slot_id := s.id; series_id := r.series_id; created := r.created; skipped := r.skipped;
    return next;
  end loop;
end $$;

-- ---------------------------------------------------------------------- camps
create or replace function app.schedule_academy_camp(p_camp uuid, p_skip_conflicts boolean default false)
returns table (series_id uuid, created int, skipped int)
language plpgsql security definer set search_path = '' as $$
declare m record; d int; r record; v_name text; v_total int := 0;
begin
  select * into m from app.academy_camps where id = p_camp for update;
  if not found then raise exception 'camp not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(m.organization_id, 'academies.manage');
  perform app_private.require_permission(m.organization_id, 'bookings.recurring');
  if m.status <> 'draft' then raise exception 'only a draft camp can be scheduled' using errcode = 'AW040'; end if;
  select name_en into v_name from app.academies where id = m.academy_id;
  foreach d in array m.weekdays loop
    select * into r from app_private.allocate_academy_series(m.organization_id, m.resource_id, d, m.start_time,
                                                             m.duration_minutes, m.starts_on, m.ends_on, v_name,
                                                             'Camp: ' || m.name, p_skip_conflicts, '{}', null, null, m.id);
    v_total := v_total + r.created;
    series_id := r.series_id; created := r.created; skipped := r.skipped;
    return next;
  end loop;
  if v_total = 0 then raise exception 'no camp session could be booked' using errcode = 'AW022'; end if;
  update app.academy_camps set status = 'scheduled' where id = m.id;
end $$;

create or replace function app.cancel_academy_camp(p_camp uuid, p_reason text)
returns int language plpgsql security definer set search_path = '' as $$
declare m record; v_series uuid[]; n int;
begin
  select * into m from app.academy_camps where id = p_camp for update;
  if not found then raise exception 'camp not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(m.organization_id, 'academies.manage');
  perform app_private.require_reason(p_reason);
  if m.status not in ('draft','scheduled') then
    raise exception 'cannot cancel a % camp', m.status using errcode = 'AW040';
  end if;
  select coalesce(array_agg(id), '{}') into v_series from app.recurring_bookings where academy_camp_id = m.id;
  n := app_private.cancel_future_academy_sessions(v_series, p_reason, 'cancelled');
  update app.academy_camps set status = 'cancelled', status_reason = left(p_reason, 500) where id = m.id;
  return n;
end $$;

revoke all on function app_private.allocate_academy_series(uuid, uuid, int, time, int, date, date, text, text, boolean, date[], uuid, uuid, uuid) from public, authenticated;
revoke all on function app_private.cancel_future_academy_sessions(uuid[], text, text) from public, authenticated;
revoke all on function app_private.contract_reference() from public;
grant execute on function app_private.contract_reference() to authenticated;
grant execute on function app.transition_academy_contract(uuid, text, text) to authenticated;
grant execute on function app.renew_academy_contract(uuid, date, date) to authenticated;
grant execute on function app.preview_academy_allocation(uuid, date, date) to authenticated;
grant execute on function app.allocate_academy_contract(uuid, date, date, boolean) to authenticated;
grant execute on function app.schedule_academy_camp(uuid, boolean) to authenticated;
grant execute on function app.cancel_academy_camp(uuid, text) to authenticated;
