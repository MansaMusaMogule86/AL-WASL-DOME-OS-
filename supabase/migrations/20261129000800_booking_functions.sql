-- =============================================================================
-- Phase 02 / Migration 0800: booking engine functions.
-- All booking writes go through these SECURITY DEFINER functions, which check
-- permissions (has_permission → aal2 for staff) and enforce every rule inside
-- one transaction. Overlap safety itself is the exclusion constraint.
--
-- Error codes (SQLSTATE, mapped to API problem codes in src/modules/bookings):
--   23P01 SLOT_UNAVAILABLE (exclusion constraint)   42501 FORBIDDEN
--   AW010 MISALIGNED_SLOT      AW011 OUTSIDE_OPERATING_HOURS  AW012 CLOSED
--   AW013 IN_PAST              AW014 INVALID_DURATION         AW015 RESOURCE_UNAVAILABLE
--   AW016 NO_PRICE             AW020 INVALID_TRANSITION       AW021 IDEMPOTENCY_CONFLICT
--   AW022 RECURRING_CONFLICT   AW023 NOT_FOUND                AW024 REASON_REQUIRED
-- =============================================================================

-- ------------------------------------------------------------------ helpers
create or replace function app_private.require_permission(p_org uuid, p_permission text)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_org is null or not app_private.has_permission(p_org, p_permission) then
    raise exception 'permission denied: %', p_permission using errcode = '42501';
  end if;
end $$;

create or replace function app_private.require_reason(p_reason text)
returns void language plpgsql volatile set search_path = '' as $$
begin
  if p_reason is null or length(trim(p_reason)) < 3 then
    raise exception 'a reason is required' using errcode = 'AW024';
  end if;
  perform set_config('app.audit_reason', left(p_reason, 500), true);
end $$;

-- Resource context: organization, venue, time zone, rules. NOT_FOUND if the
-- resource does not exist (callers check permissions on the returned org).
create or replace function app_private.resource_context(p_resource uuid)
returns table (organization_id uuid, venue_id uuid, tz text, slot_minutes int, min_minutes int, max_minutes int,
               buffer_minutes int, resource_status text, facility_status text, unit_count int, inactive_units int)
language sql stable security definer set search_path = '' as $$
  select r.organization_id, f.venue_id, coalesce(v.timezone, o.timezone),
         r.slot_minutes, r.min_duration_minutes, r.max_duration_minutes, r.buffer_minutes,
         r.status, f.status,
         (select count(*)::int from app.facility_resource_mappings m where m.resource_id = r.id),
         (select count(*)::int from app.facility_resource_mappings m join app.physical_units u on u.id = m.physical_unit_id
           where m.resource_id = r.id and u.status <> 'active')
    from app.facility_resources r
    join app.facilities f on f.id = r.facility_id
    join app.venues v on v.id = f.venue_id
    join app.organizations o on o.id = r.organization_id
   where r.id = p_resource
$$;

create or replace function app_private.within_operating_hours(p_venue uuid, p_tz text, p_start timestamptz, p_end timestamptz)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
      from app.operating_hours h
      cross join lateral (
        select ((p_start at time zone p_tz)::date - k) as day from generate_series(0, 1) k
      ) d
     where h.venue_id = p_venue
       and h.weekday = extract(isodow from d.day)
       and d.day between h.valid_from and coalesce(h.valid_to, 'infinity'::date)
       and p_start >= ((d.day + h.opens_at) at time zone p_tz)
       and p_end <= (((d.day + (case when h.closes_next_day then 1 else 0 end)) + h.closes_at) at time zone p_tz)
  )
$$;

create or replace function app_private.is_closed(p_venue uuid, p_resource uuid, p_period tstzrange)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from app.availability_rules a
     where a.venue_id = p_venue and a.kind = 'closed'
       and (a.resource_id is null or a.resource_id = p_resource)
       and a.period && p_period
  )
$$;

-- Pricing channel for a booking channel.
create or replace function app_private.pricing_channel(p_channel text)
returns text language sql immutable set search_path = '' as $$
  select case when p_channel = 'online' then 'online' else 'reception' end
$$;

create or replace function app_private.slot_price(p_resource uuid, p_slot_start timestamptz, p_tz text, p_channel text)
returns table (rule_id uuid, price_minor bigint, currency char(3), tax_inclusive boolean)
language sql stable security definer set search_path = '' as $$
  select p.id, p.price_per_slot_minor, p.currency, p.tax_inclusive
    from app.pricing_rules p
   where p.resource_id = p_resource and p.status = 'active'
     and extract(isodow from (p_slot_start at time zone p_tz))::smallint = any (p.weekdays)
     and (p_slot_start at time zone p_tz)::time >= p.start_time
     and (p.end_time = '00:00' or (p_slot_start at time zone p_tz)::time < p.end_time)
     and (p_slot_start at time zone p_tz)::date between p.valid_from and coalesce(p.valid_to, 'infinity'::date)
     and p.channel in ('any', app_private.pricing_channel(p_channel))
   order by p.priority desc, (p.channel <> 'any') desc
   limit 1
$$;

create or replace function app_private.new_booking_reference(p_start timestamptz, p_tz text)
returns text language sql volatile set search_path = '' as $$
  select 'BK-' || to_char(p_start at time zone p_tz, 'YYMMDD') || '-' ||
         (select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789', 1 + floor(random() * 32)::int, 1), '')
            from generate_series(1, 5))
$$;

-- Serialise writers per physical unit (D-038). PostgreSQL exclusion constraints
-- let two transactions insert conflicting rows concurrently and then wait on each
-- other (deadlock, SQLSTATE 40P01). Taking transaction-scoped advisory locks on
-- the resource's units, always in unit-id order, makes concurrent bookers of the
-- same ground queue briefly; the later one then gets a clean 23P01. Bookings on
-- different units do not contend. Found by tests/db/booking-race.test.ts.
create or replace function app_private.lock_units(p_resource uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare u uuid;
begin
  for u in select m.physical_unit_id from app.facility_resource_mappings m
            where m.resource_id = p_resource order by m.physical_unit_id loop
    perform pg_advisory_xact_lock(hashtextextended('alwasl.unit:' || u::text, 0));
  end loop;
end $$;
revoke all on function app_private.lock_units(uuid) from public, authenticated;

-- Deactivate allocations of holds that have expired and touch the given units/period.
create or replace function app_private.expire_blocking_holds(p_resource uuid, p_period tstzrange)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update app.bookings b
     set status = 'expired', hold_expires_at = null
   where b.status in ('held','pending_payment') and b.hold_expires_at <= now()
     and exists (
       select 1 from app.booking_resource_allocations a
        where a.booking_id = b.id and a.active and a.period && p_period
          and a.physical_unit_id in (select m.physical_unit_id from app.facility_resource_mappings m
                                      where m.resource_id = p_resource)
     );
  update app.booking_resource_allocations a set active = false
    from app.bookings b
   where a.booking_id = b.id and a.active and b.status in ('expired','cancelled');
end $$;

-- ---------------------------------------------------------------- core write
-- Validates and inserts one booking. Permission checks are done by callers.
create or replace function app_private.create_booking_core(
  p_resource uuid, p_start timestamptz, p_end timestamptz, p_kind text, p_channel text,
  p_status text, p_hold_minutes int, p_idempotency_key text, p_contact_name text, p_contact_phone text,
  p_notes text, p_recurring uuid, p_moved_from uuid, p_allow_past boolean, p_is_demo boolean default false
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  c record;
  v_period tstzrange;
  v_minutes int;
  v_local timestamp;
  v_id uuid;
  v_ref text;
  v_total bigint := 0;
  v_currency char(3);
  v_slot timestamptz;
  v_price record;
  v_unpriced int := 0;
  v_items jsonb := '[]'::jsonb;
  v_constraint text;
begin
  select * into c from app_private.resource_context(p_resource);
  if not found then raise exception 'resource not found' using errcode = 'AW023'; end if;
  if c.resource_status <> 'active' or c.facility_status <> 'active' or c.unit_count = 0 or c.inactive_units > 0 then
    raise exception 'resource is not available for booking' using errcode = 'AW015';
  end if;
  if p_end <= p_start then raise exception 'end must be after start' using errcode = 'AW014'; end if;
  v_period := tstzrange(p_start, p_end, '[)');

  v_minutes := (extract(epoch from (p_end - p_start)) / 60)::int;
  v_local := p_start at time zone c.tz;
  if extract(second from v_local) <> 0
     or (extract(hour from v_local)::int * 60 + extract(minute from v_local)::int) % c.slot_minutes <> 0
     or v_minutes % c.slot_minutes <> 0 then
    raise exception 'period is not aligned to % minute slots', c.slot_minutes using errcode = 'AW010';
  end if;
  if p_kind <> 'maintenance' and (v_minutes < c.min_minutes or v_minutes > c.max_minutes) then
    raise exception 'duration must be between % and % minutes', c.min_minutes, c.max_minutes using errcode = 'AW014';
  end if;
  if p_start < now() and not p_allow_past then
    raise exception 'bookings cannot start in the past' using errcode = 'AW013';
  end if;
  if p_kind <> 'maintenance' then
    if not app_private.within_operating_hours(c.venue_id, c.tz, p_start, p_end) then
      raise exception 'outside operating hours' using errcode = 'AW011';
    end if;
    if app_private.is_closed(c.venue_id, p_resource, v_period) then
      raise exception 'the facility is closed for this period' using errcode = 'AW012';
    end if;
  end if;

  -- Price snapshot, slot by slot (peak boundaries inside a booking are honoured).
  if p_kind not in ('maintenance','internal') then
    v_slot := p_start;
    while v_slot < p_end loop
      select * into v_price from app_private.slot_price(p_resource, v_slot, c.tz, p_channel);
      if not found then
        v_unpriced := v_unpriced + 1;
      else
        if v_currency is not null and v_currency <> v_price.currency then
          raise exception 'pricing rules mix currencies' using errcode = 'AW016';
        end if;
        v_currency := v_price.currency;
        v_total := v_total + v_price.price_minor;
        v_items := v_items || jsonb_build_object('slot', v_slot, 'rule', v_price.rule_id, 'price', v_price.price_minor,
                                                 'tax_inclusive', v_price.tax_inclusive);
      end if;
      v_slot := v_slot + make_interval(mins => c.slot_minutes);
    end loop;
    if p_kind = 'customer' and v_unpriced > 0 then
      raise exception '% slot(s) have no price configured', v_unpriced using errcode = 'AW016';
    end if;
  end if;

  perform app_private.lock_units(p_resource);
  perform app_private.expire_blocking_holds(p_resource, tstzrange(p_start, p_end + make_interval(mins => c.buffer_minutes), '[)'));

  for attempt in 1..5 loop
    v_ref := app_private.new_booking_reference(p_start, c.tz);
    begin
      insert into app.bookings (organization_id, reference, kind, resource_id, period, status, hold_expires_at, channel,
                                contact_name, contact_phone, idempotency_key, price_total_minor, currency, notes,
                                recurring_booking_id, moved_from_booking_id, created_by, is_demo)
      values (c.organization_id, v_ref, p_kind, p_resource, v_period, p_status,
              case when p_status in ('held','pending_payment') then now() + make_interval(mins => p_hold_minutes) end,
              p_channel, nullif(trim(p_contact_name), ''), p_contact_phone, p_idempotency_key, v_total,
              coalesce(v_currency, 'AED'), p_notes, p_recurring, p_moved_from, app_private.current_user_id(), p_is_demo)
      returning id into v_id;
      exit;
    exception when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint <> 'bookings_organization_id_reference_key' then raise; end if;
    end;
  end loop;
  if v_id is null then raise exception 'could not allocate a booking reference' using errcode = 'AW099'; end if;

  -- One allocation per physical unit; the exclusion constraint decides.
  -- Units are always claimed in a fixed order (by id): concurrent multi-unit
  -- bookings (e.g. two FULL-DOME requests) then wait on each other in the same
  -- order and cannot deadlock (found by tests/db/booking-race.test.ts).
  insert into app.booking_resource_allocations (organization_id, booking_id, physical_unit_id, period)
  select c.organization_id, v_id, m.physical_unit_id,
         tstzrange(p_start, p_end + make_interval(mins => c.buffer_minutes), '[)')
    from app.facility_resource_mappings m where m.resource_id = p_resource
   order by m.physical_unit_id;

  insert into app.booking_items (organization_id, booking_id, kind, description, slot_start, quantity,
                                 unit_price_minor, total_minor, currency, tax_inclusive, pricing_rule_id)
  select c.organization_id, v_id, 'slot', 'Slot ' || to_char((i->>'slot')::timestamptz at time zone c.tz, 'YYYY-MM-DD HH24:MI'),
         (i->>'slot')::timestamptz, 1, (i->>'price')::bigint, (i->>'price')::bigint, v_currency,
         (i->>'tax_inclusive')::boolean, (i->>'rule')::uuid
    from jsonb_array_elements(v_items) i;

  return v_id;
end $$;

-- ------------------------------------------------------------- public API
create or replace function app.create_booking(
  p_resource uuid, p_start timestamptz, p_end timestamptz,
  p_kind text default 'customer', p_channel text default 'reception', p_hold_minutes int default null,
  p_idempotency_key text default null, p_contact_name text default null, p_contact_phone text default null,
  p_notes text default null, p_reason text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_org uuid;
  v_existing record;
  v_allow_past boolean := false;
begin
  select organization_id into v_org from app.facility_resources where id = p_resource;
  if p_start is null or p_end is null or p_end <= p_start then
    raise exception 'end must be after start' using errcode = 'AW014';
  end if;
  if p_kind = 'maintenance' then
    perform app_private.require_permission(v_org, 'operations.blocks');
    perform app_private.require_reason(p_reason);
  elsif p_kind in ('customer','academy','event','game','internal','external_channel') then
    perform app_private.require_permission(v_org, 'bookings.create');
  else
    raise exception 'invalid booking kind %', p_kind using errcode = '22023';
  end if;
  if p_hold_minutes is not null and (p_hold_minutes < 1 or p_hold_minutes > 60 or p_kind = 'maintenance') then
    raise exception 'invalid hold duration' using errcode = '22023';
  end if;

  if p_idempotency_key is not null then
    select id, resource_id, period, kind into v_existing
      from app.bookings where organization_id = v_org and idempotency_key = p_idempotency_key;
    if found then
      if v_existing.resource_id = p_resource and v_existing.period = tstzrange(p_start, p_end, '[)')
         and v_existing.kind = p_kind then
        return v_existing.id;  -- duplicate request: same result, no new row
      end if;
      raise exception 'idempotency key reused with different parameters' using errcode = 'AW021';
    end if;
  end if;

  if p_start < now() then
    if not app_private.has_permission(v_org, 'bookings.override') then
      raise exception 'bookings cannot start in the past' using errcode = 'AW013';
    end if;
    perform app_private.require_reason(p_reason);
    v_allow_past := true;
  elsif p_reason is not null and p_kind <> 'maintenance' then
    perform set_config('app.audit_reason', left(p_reason, 500), true);
  end if;

  return app_private.create_booking_core(
    p_resource, p_start, p_end, p_kind, p_channel,
    case when p_hold_minutes is null then 'confirmed' else 'held' end,
    p_hold_minutes, p_idempotency_key, p_contact_name, p_contact_phone, p_notes, null, null, v_allow_past);
end $$;

-- Transition rules (docs/BOOKING_ENGINE.md §3). Returns the new status.
create or replace function app.transition_booking(p_booking uuid, p_to text, p_reason text default null)
returns text
language plpgsql security definer set search_path = '' as $$
declare
  b app.bookings;
  v_perm text;
begin
  select * into b from app.bookings where id = p_booking for update;
  if not found then raise exception 'booking not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(b.organization_id, 'bookings.read');

  -- A hold past its expiry is expired, whatever the caller wanted.
  if b.status in ('held','pending_payment') and b.hold_expires_at <= now() then
    update app.bookings set status = 'expired', hold_expires_at = null where id = b.id;
    update app.booking_resource_allocations set active = false where booking_id = b.id;
    b.status := 'expired';
  end if;

  v_perm := case
    when b.status in ('held') and p_to in ('confirmed','pending_payment') then 'bookings.create'
    when b.status = 'pending_payment' and p_to = 'confirmed' then 'bookings.create'
    when b.status in ('held','pending_payment','confirmed') and p_to = 'cancelled' then 'bookings.cancel'
    when b.status = 'confirmed' and p_to in ('checked_in','no_show') then 'bookings.modify'
    when b.status in ('confirmed','checked_in') and p_to = 'completed' then 'bookings.modify'
    else null end;
  if v_perm is null then
    raise exception 'cannot change booking from % to %', b.status, p_to using errcode = 'AW020';
  end if;
  perform app_private.require_permission(b.organization_id, v_perm);
  if p_to in ('no_show','completed','checked_in') and now() < lower(b.period) - interval '30 minutes' then
    raise exception 'too early to mark booking as %', p_to using errcode = 'AW020';
  end if;
  if p_to in ('no_show','completed') and now() < lower(b.period) then
    raise exception 'booking has not started yet' using errcode = 'AW020';
  end if;

  if p_to = 'cancelled' then
    perform app_private.require_reason(p_reason);
    update app.bookings
       set status = 'cancelled', hold_expires_at = null, cancelled_at = now(),
           cancelled_by = app_private.current_user_id(), cancellation_reason = trim(p_reason)
     where id = b.id;
    update app.booking_resource_allocations set active = false where booking_id = b.id;
  elsif p_to = 'pending_payment' then
    update app.bookings set status = 'pending_payment' where id = b.id;
  else
    if p_reason is not null then perform set_config('app.audit_reason', left(p_reason, 500), true); end if;
    update app.bookings set status = p_to, hold_expires_at = null where id = b.id;
  end if;
  return p_to;
end $$;

-- Late payment (D-037): a payment confirmed after the hold expired. Re-activates
-- the allocations if the ground is still free; otherwise reports
-- 'slot_unavailable' WITHOUT raising, so the payment flow can refund.
create or replace function app.confirm_late_payment(p_booking uuid, p_reason text)
returns text
language plpgsql security definer set search_path = '' as $$
declare b app.bookings;
begin
  select * into b from app.bookings where id = p_booking for update;
  if not found then raise exception 'booking not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(b.organization_id, 'bookings.override');
  perform app_private.require_reason(p_reason);

  if b.status in ('held','pending_payment') and b.hold_expires_at > now() then
    update app.bookings set status = 'confirmed', hold_expires_at = null where id = b.id;
    return 'confirmed';
  end if;
  if b.status in ('held','pending_payment') then
    update app.bookings set status = 'expired', hold_expires_at = null where id = b.id;
    update app.booking_resource_allocations set active = false where booking_id = b.id;
  elsif b.status <> 'expired' then
    raise exception 'booking is %, not awaiting payment', b.status using errcode = 'AW020';
  end if;
  if upper(b.period) <= now() then
    return 'slot_unavailable';
  end if;

  perform app_private.lock_units(b.resource_id);
  perform app_private.expire_blocking_holds(b.resource_id, b.period);
  begin
    update app.booking_resource_allocations set active = true where booking_id = b.id;
    update app.bookings set status = 'confirmed' where id = b.id;
    return 'confirmed';
  exception when exclusion_violation then
    return 'slot_unavailable';
  end;
end $$;

-- Atomic move: cancel + re-create (linked). Fails as a whole if the new slot is taken.
create or replace function app.move_booking(p_booking uuid, p_start timestamptz, p_end timestamptz, p_reason text)
returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  b app.bookings;
  v_new uuid;
begin
  select * into b from app.bookings where id = p_booking for update;
  if not found then raise exception 'booking not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(b.organization_id, 'bookings.modify');
  perform app_private.require_reason(p_reason);
  if b.status not in ('held','pending_payment','confirmed') or (b.status <> 'confirmed' and b.hold_expires_at <= now()) then
    raise exception 'only active bookings can be moved' using errcode = 'AW020';
  end if;

  update app.bookings
     set status = 'cancelled', hold_expires_at = null, cancelled_at = now(),
         cancelled_by = app_private.current_user_id(), cancellation_reason = 'Moved: ' || trim(p_reason)
   where id = b.id;
  update app.booking_resource_allocations set active = false where booking_id = b.id;

  v_new := app_private.create_booking_core(
    b.resource_id, p_start, p_end, b.kind, b.channel, 'confirmed', null, null,
    b.contact_name, b.contact_phone, b.notes, b.recurring_booking_id, b.id, false, b.is_demo);
  return v_new;
end $$;

-- Hold sweep (pg_cron every minute where available; also lazily in create_booking).
create or replace function app_private.expire_holds()
returns int
language plpgsql security definer set search_path = '' as $$
declare v_count int;
begin
  with expired as (
    update app.bookings set status = 'expired', hold_expires_at = null
     where status in ('held','pending_payment') and hold_expires_at <= now()
    returning id
  )
  select count(*) into v_count from expired;
  update app.booking_resource_allocations a set active = false
    from app.bookings b
   where a.booking_id = b.id and a.active and b.status = 'expired';
  return v_count;
end $$;

-- ----------------------------------------------------------------- reads
create or replace function app.quote_booking(p_resource uuid, p_start timestamptz, p_end timestamptz,
                                             p_channel text default 'reception')
returns table (total_minor bigint, currency char(3), priced_slots int, unpriced_slots int)
language plpgsql stable security definer set search_path = '' as $$
declare
  c record;
  v_slot timestamptz := p_start;
  v_price record;
begin
  select * into c from app_private.resource_context(p_resource);
  if not found then raise exception 'resource not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(c.organization_id, 'bookings.read');
  total_minor := 0; priced_slots := 0; unpriced_slots := 0; currency := null;
  while v_slot < p_end loop
    select * into v_price from app_private.slot_price(p_resource, v_slot, c.tz, p_channel);
    if found then
      total_minor := total_minor + v_price.price_minor;
      currency := v_price.currency;
      priced_slots := priced_slots + 1;
    else
      unpriced_slots := unpriced_slots + 1;
    end if;
    v_slot := v_slot + make_interval(mins => c.slot_minutes);
  end loop;
  currency := coalesce(currency, 'AED');
  return next;
end $$;

-- Slot grid for one business date (venue time zone), including the overnight
-- part of that date's opening window.
create or replace function app.get_availability(p_resource uuid, p_date date, p_channel text default 'reception')
returns table (slot_start timestamptz, slot_end timestamptz, status text, price_minor bigint, currency char(3))
language plpgsql stable security definer set search_path = '' as $$
declare c record;
begin
  select * into c from app_private.resource_context(p_resource);
  if not found then raise exception 'resource not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(c.organization_id, 'bookings.read');

  return query
  with win as (
    select ((p_date + h.opens_at) at time zone c.tz) as open_at,
           (((p_date + (case when h.closes_next_day then 1 else 0 end)) + h.closes_at) at time zone c.tz) as close_at
      from app.operating_hours h
     where h.venue_id = c.venue_id and h.weekday = extract(isodow from p_date)
       and p_date between h.valid_from and coalesce(h.valid_to, 'infinity'::date)
  ), slots as (
    select s as s_start, s + make_interval(mins => c.slot_minutes) as s_end
      from win, generate_series(win.open_at, win.close_at - make_interval(mins => c.slot_minutes),
                                make_interval(mins => c.slot_minutes)) s
  )
  select sl.s_start, sl.s_end,
         case
           when c.resource_status <> 'active' or c.facility_status <> 'active' or c.inactive_units > 0 then 'unavailable'
           when sl.s_start < now() then 'past'
           when app_private.is_closed(c.venue_id, p_resource, tstzrange(sl.s_start, sl.s_end, '[)')) then 'closed'
           when exists (
             select 1 from app.booking_resource_allocations a
               join app.bookings b on b.id = a.booking_id
              where a.active and a.period && tstzrange(sl.s_start, sl.s_end, '[)')
                and not (b.status in ('held','pending_payment') and b.hold_expires_at <= now())
                and a.physical_unit_id in (select m.physical_unit_id from app.facility_resource_mappings m
                                            where m.resource_id = p_resource)
           ) then 'booked'
           else 'available'
         end,
         sp.price_minor, coalesce(sp.currency, 'AED')::char(3)
    from slots sl
    left join lateral app_private.slot_price(p_resource, sl.s_start, c.tz, p_channel) sp on true
   order by sl.s_start;
end $$;

-- -------------------------------------------------------------- recurring
create or replace function app_private.recurring_occurrences(
  p_tz text, p_weekday int, p_start_time time, p_duration int, p_from date, p_to date, p_interval int)
returns table (occ_start timestamptz, occ_end timestamptz)
language sql stable set search_path = '' as $$
  with first_day as (
    select p_from + ((p_weekday - extract(isodow from p_from)::int + 7) % 7) as d
  )
  select ((d.day + p_start_time) at time zone p_tz),
         ((d.day + p_start_time) at time zone p_tz) + make_interval(mins => p_duration)
    from first_day f,
         lateral (select (f.d + (n * 7 * p_interval)) as day
                    from generate_series(0, 52) n) d
   where d.day <= p_to
   order by 1
$$;

create or replace function app.preview_recurring(
  p_resource uuid, p_weekday int, p_start_time time, p_duration_minutes int,
  p_from date, p_to date, p_interval_weeks int default 1, p_kind text default 'customer'
) returns table (occurrence_start timestamptz, occurrence_end timestamptz, ok boolean, problem text)
language plpgsql security definer set search_path = '' as $$
declare
  c record;
  o record;
begin
  select * into c from app_private.resource_context(p_resource);
  if not found then raise exception 'resource not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(c.organization_id, 'bookings.recurring');
  if p_to < p_from or p_to > p_from + 182 then
    raise exception 'series must span at most 26 weeks' using errcode = 'AW014';
  end if;
  for o in select * from app_private.recurring_occurrences(c.tz, p_weekday, p_start_time, p_duration_minutes,
                                                           p_from, p_to, p_interval_weeks) loop
    occurrence_start := o.occ_start;
    occurrence_end := o.occ_end;
    -- Run the real booking logic in a sub-transaction, then roll it back.
    begin
      perform app_private.create_booking_core(p_resource, o.occ_start, o.occ_end, p_kind, 'reception', 'confirmed',
                                              null, null, null, null, null, null, null, false);
      raise exception 'preview-ok' using errcode = 'AWOK0';
    exception when others then
      ok := (sqlstate = 'AWOK0');
      problem := case when sqlstate = 'AWOK0' then null when sqlstate = '23P01' then 'SLOT_UNAVAILABLE'
                      else sqlstate end;
    end;
    return next;
  end loop;
end $$;

create or replace function app.create_recurring(
  p_resource uuid, p_weekday int, p_start_time time, p_duration_minutes int,
  p_from date, p_to date, p_interval_weeks int default 1, p_kind text default 'customer',
  p_contact_name text default null, p_contact_phone text default null, p_notes text default null,
  p_skip_conflicts boolean default false
) returns table (series_id uuid, created int, skipped int)
language plpgsql security definer set search_path = '' as $$
declare
  c record;
  o record;
  v_series uuid;
  v_created int := 0;
  v_skipped int := 0;
begin
  select * into c from app_private.resource_context(p_resource);
  if not found then raise exception 'resource not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(c.organization_id, 'bookings.recurring');
  if p_kind not in ('customer','academy','internal') then
    raise exception 'invalid kind for a series' using errcode = '22023';
  end if;

  insert into app.recurring_bookings (organization_id, resource_id, kind, weekday, start_time, duration_minutes,
                                      interval_weeks, valid_from, valid_to, contact_name, contact_phone, notes, created_by)
  values (c.organization_id, p_resource, p_kind, p_weekday, p_start_time, p_duration_minutes, p_interval_weeks,
          p_from, p_to, p_contact_name, p_contact_phone, p_notes, app_private.current_user_id())
  returning id into v_series;

  for o in select * from app_private.recurring_occurrences(c.tz, p_weekday, p_start_time, p_duration_minutes,
                                                           p_from, p_to, p_interval_weeks) loop
    if p_skip_conflicts then
      begin
        perform app_private.create_booking_core(p_resource, o.occ_start, o.occ_end, p_kind, 'reception', 'confirmed',
                                                null, null, p_contact_name, p_contact_phone, p_notes, v_series, null, false);
        v_created := v_created + 1;
      exception when others then
        v_skipped := v_skipped + 1;
      end;
    else
      begin
        perform app_private.create_booking_core(p_resource, o.occ_start, o.occ_end, p_kind, 'reception', 'confirmed',
                                                null, null, p_contact_name, p_contact_phone, p_notes, v_series, null, false);
        v_created := v_created + 1;
      exception when others then
        raise exception 'occurrence % cannot be booked (%)', o.occ_start, sqlstate using errcode = 'AW022';
      end;
    end if;
  end loop;
  if v_created = 0 then
    raise exception 'no occurrence could be booked' using errcode = 'AW022';
  end if;
  series_id := v_series; created := v_created; skipped := v_skipped;
  return next;
end $$;

-- ------------------------------------------------------------------ grants
revoke all on function app_private.create_booking_core(uuid, timestamptz, timestamptz, text, text, text, int, text, text, text, text, uuid, uuid, boolean, boolean) from public, authenticated;
revoke all on function app_private.expire_holds() from public, authenticated;
revoke all on function app_private.expire_blocking_holds(uuid, tstzrange) from public, authenticated;
grant execute on function app.create_booking(uuid, timestamptz, timestamptz, text, text, int, text, text, text, text, text) to authenticated;
grant execute on function app.transition_booking(uuid, text, text) to authenticated;
grant execute on function app.confirm_late_payment(uuid, text) to authenticated;
grant execute on function app.move_booking(uuid, timestamptz, timestamptz, text) to authenticated;
grant execute on function app.quote_booking(uuid, timestamptz, timestamptz, text) to authenticated;
grant execute on function app.get_availability(uuid, date, text) to authenticated;
grant execute on function app.preview_recurring(uuid, int, time, int, date, date, int, text) to authenticated;
grant execute on function app.create_recurring(uuid, int, time, int, date, date, int, text, text, text, text, boolean) to authenticated;

-- ---------------------------------------------------------------- pg_cron
-- Supabase provides pg_cron; plain PostgreSQL test databases may not.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.schedule('alwasl-expire-holds', '* * * * *', 'select app_private.expire_holds()');
  end if;
exception when others then
  raise notice 'pg_cron not scheduled: %', sqlerrm;
end $$;
