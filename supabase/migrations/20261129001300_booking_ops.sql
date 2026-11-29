-- =============================================================================
-- Operations pages (implementation modules 05 and 07):
--   * check-in reversal: checked_in -> confirmed, manager-level (bookings.override) with a mandatory reason
--   * app.cancel_recurring_series: cancel the not-yet-started occurrences of a series, with a reason
-- Both reuse app.transition_booking, so permissions, allocation release, status history and audit stay in one place.
-- =============================================================================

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
    when b.status = 'checked_in' and p_to = 'confirmed' then 'bookings.override'   -- reversal of a check-in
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
    if b.status = 'checked_in' and p_to = 'confirmed' then
      perform app_private.require_reason(p_reason);   -- reversal needs a recorded reason (also sets the audit reason)
    elsif p_reason is not null then
      perform set_config('app.audit_reason', left(p_reason, 500), true);
    end if;
    update app.bookings set status = p_to, hold_expires_at = null where id = b.id;
  end if;
  return p_to;
end $$;

-- Cancels every occurrence of a series that has not started yet and ends the series. Past occurrences, and their price
-- snapshots, are untouched. Returns the number of occurrences cancelled.
create or replace function app.cancel_recurring_series(p_series uuid, p_reason text)
returns int
language plpgsql security definer set search_path = '' as $$
declare
  s app.recurring_bookings;
  r record;
  v_count int := 0;
begin
  select * into s from app.recurring_bookings where id = p_series for update;
  if not found then raise exception 'series not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(s.organization_id, 'bookings.recurring');
  perform app_private.require_reason(p_reason);

  for r in
    select id from app.bookings
     where recurring_booking_id = s.id and status in ('held','pending_payment','confirmed') and lower(period) > now()
     order by lower(period)
  loop
    perform app.transition_booking(r.id, 'cancelled', p_reason);
    v_count := v_count + 1;
  end loop;

  update app.recurring_bookings set status = 'cancelled' where id = s.id and status = 'active';
  return v_count;
end $$;

revoke all on function app.cancel_recurring_series(uuid, text) from public, anon;
grant execute on function app.cancel_recurring_series(uuid, text) to authenticated;
