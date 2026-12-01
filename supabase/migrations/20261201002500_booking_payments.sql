-- =============================================================================
-- D-060 (part 1): Finance — booking payments taken at the desk (Phase 04 slice without a payment provider, D-010 open).
--   * The academy payments table (D-055) now also holds payments for BOOKINGS: exactly one of academy / booking.
--     Same rules: recorded manually (cash, card terminal, bank transfer, cheque, other), gap-free receipt number
--     RCT-YYYY-NNNNN, never edited or deleted, corrections by reversal with a reason (invoices.issue).
--   * A booking can be paid in parts up to its price; never more (AW073). Paying a booking that is held / awaiting
--     payment in full confirms it through the booking engine's own transition function (bookings.create still required).
--   * booking_balances: price, paid (recorded payments), balance and payment status per booking.
-- =============================================================================

alter table app.payments alter column academy_id drop not null;
alter table app.payments add column booking_id uuid, add column customer_id uuid;
alter table app.payments add constraint payments_booking_fk foreign key (organization_id, booking_id) references app.bookings(organization_id, id);
alter table app.payments add constraint payments_customer_fk foreign key (organization_id, customer_id) references app.customers(organization_id, id);
alter table app.payments add constraint payments_one_payer check (num_nonnulls(academy_id, booking_id) = 1);
create index payments_booking_idx on app.payments (booking_id) where booking_id is not null;
create index payments_received_idx on app.payments (organization_id, received_on desc);

-- The immutability guard also covers the new columns.
create or replace function app_private.guard_payments()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'payments cannot be deleted; reverse them' using errcode = 'AW070'; end if;
  if old.status = 'reversed'
     or new.amount_minor <> old.amount_minor or new.method <> old.method or new.received_on <> old.received_on
     or new.academy_id is distinct from old.academy_id or new.booking_id is distinct from old.booking_id
     or new.customer_id is distinct from old.customer_id or new.receipt_number <> old.receipt_number or new.currency <> old.currency
     or new.reference is distinct from old.reference or new.notes is distinct from old.notes then
    raise exception 'a recorded payment cannot be changed; reverse it instead' using errcode = 'AW070';
  end if;
  return new;
end $$;

create view app.booking_balances with (security_invoker = true) as
select b.id as booking_id, b.organization_id, b.reference, b.status, b.contact_name, b.contact_phone, b.period, b.resource_id,
       b.price_total_minor, b.currency, b.is_demo,
       coalesce(p.paid, 0)::bigint as paid_minor,
       greatest(b.price_total_minor - coalesce(p.paid, 0), 0)::bigint as balance_minor,
       case when b.price_total_minor = 0 then 'free'
            when coalesce(p.paid, 0) >= b.price_total_minor then 'paid'
            when coalesce(p.paid, 0) > 0 then 'partial' else 'unpaid' end as payment_status
  from app.bookings b
  left join (select booking_id, sum(amount_minor) paid from app.payments where status = 'recorded' and booking_id is not null group by booking_id) p
         on p.booking_id = b.id;
grant select on app.booking_balances to authenticated;

create or replace function app.record_booking_payment(p_org uuid, p_reference text, p_method text, p_amount_minor bigint,
  p_received_on date, p_payment_reference text, p_notes text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare b app.bookings; v_paid bigint; v_id uuid; v_customer uuid;
begin
  perform app_private.require_permission(p_org, 'payments.collect');
  select * into b from app.bookings where organization_id = p_org and reference = upper(trim(p_reference)) for update;
  if not found then raise exception 'booking not found' using errcode = 'AW023'; end if;
  if b.status in ('cancelled','expired') or (b.status in ('held','pending_payment') and b.hold_expires_at <= now()) then
    raise exception 'the booking is cancelled or expired' using errcode = 'AW091';
  end if;
  if p_amount_minor is null or p_amount_minor <= 0 then raise exception 'amount must be positive' using errcode = 'AW073'; end if;
  if p_received_on is null or p_received_on > app_private.dubai_today() then
    raise exception 'payments cannot be dated in the future' using errcode = 'AW013';
  end if;
  select coalesce(sum(amount_minor), 0) into v_paid from app.payments where booking_id = b.id and status = 'recorded';
  if v_paid + p_amount_minor > b.price_total_minor then
    raise exception 'the payment is more than the booking balance' using errcode = 'AW073';
  end if;
  select id into v_customer from app.customers where organization_id = p_org and phone = b.contact_phone;
  insert into app.payments (organization_id, booking_id, customer_id, receipt_number, method, amount_minor, currency, received_on,
                            reference, notes, created_by)
  values (p_org, b.id, v_customer, app_private.next_document_number(p_org, 'receipt', p_received_on), p_method, p_amount_minor, b.currency,
          p_received_on, nullif(trim(p_payment_reference), ''), nullif(trim(p_notes), ''), app_private.current_user_id())
  returning id into v_id;
  -- Fully paid while still held / awaiting payment ⇒ confirm through the booking engine.
  if v_paid + p_amount_minor = b.price_total_minor and b.status in ('held','pending_payment') then
    perform app.transition_booking(b.id, 'confirmed', null);
  end if;
  return v_id;
end $$;

do $$
begin
  execute 'revoke all on function app.record_booking_payment(uuid, text, text, bigint, date, text, text) from public, anon';
  execute 'grant execute on function app.record_booking_payment(uuid, text, text, bigint, date, text, text) to authenticated';
end $$;
