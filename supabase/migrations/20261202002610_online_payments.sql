-- =============================================================================
-- D-065: online card payments through Stripe Checkout (hosted page; no card data ever touches this system).
--   * Off by default. A venue chooses online_payment = off | optional ("Pay online" on unpaid bookings) | required (a portal
--     booking is held as pending_payment until paid; unpaid holds expire and free the pitch).
--   * Flow: the customer starts a payment (app.portal_pay_start → row 'creating' with the exact amount due), the server
--     creates the Stripe Checkout Session and attaches it (app.portal_pay_attach → 'open'). Stripe's signed webhook is
--     verified by the server, which then calls app_webhook.stripe_settle — granted ONLY to app_server, never to authenticated —
--     in its own schema app_webhook, that can do nothing but settle a session this system opened, for exactly the stored amount and currency.
--   * Settling records a normal receipt (method online_card, audited as a system actor with the Stripe event id),
--     confirms a pending booking once fully paid, and applies the payment to an issued booking invoice. A payment that
--     arrives after the booking expired/cancelled is still recorded (money was received) and flagged needs_refund.
--   * Idempotent per Stripe event and per session. No service-role key is used.
-- =============================================================================

alter table app.payments drop constraint payments_method_check;
alter table app.payments add constraint payments_method_check
  check (method in ('bank_transfer','cash','card_terminal','cheque','other','online_card'));

alter table app.portal_settings
  add column online_payment text not null default 'off' check (online_payment in ('off','optional','required')),
  add column payment_hold_minutes int not null default 40 check (payment_hold_minutes between 35 and 60);

create table app.online_payments (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null references app.organizations(id),
  booking_id          uuid not null,
  customer_id         uuid,
  provider            text not null default 'stripe' check (provider = 'stripe'),
  provider_session_id text unique,
  checkout_url        text check (checkout_url is null or checkout_url ~ '^https://'),
  amount_minor        bigint not null check (amount_minor > 0),
  currency            char(3) not null,
  status              text not null default 'creating' check (status in ('creating','open','paid','expired','failed')),
  expires_at          timestamptz,
  paid_at             timestamptz,
  payment_id          uuid,
  provider_payment_ref text check (provider_payment_ref is null or length(provider_payment_ref) <= 120),
  provider_event_id   text unique,
  needs_refund        boolean not null default false,
  is_demo             boolean not null default false,
  created_by          uuid,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, booking_id) references app.bookings(organization_id, id),
  foreign key (organization_id, customer_id) references app.customers(organization_id, id),
  foreign key (organization_id, payment_id) references app.payments(organization_id, id),
  check ((status = 'paid') = (paid_at is not null and payment_id is not null))
);
create index online_payments_booking_idx on app.online_payments (booking_id);
alter table app.online_payments enable row level security;
alter table app.online_payments force row level security;
revoke all on app.online_payments from public, anon, authenticated;
grant select on app.online_payments to authenticated;
create policy online_payments_select on app.online_payments for select to authenticated
  using (app_private.has_permission(organization_id, 'invoices.read') or app_private.has_permission(organization_id, 'payments.collect'));
create trigger audit_online_payments after insert or update on app.online_payments for each row execute function app_private.audit_row();
create trigger online_payments_touch before update on app.online_payments for each row execute function app_private.touch_updated_at();
create trigger online_payments_demo_flag before insert on app.online_payments for each row execute function app_private.force_demo_in_demo_org();

-- Settings now include the payment mode.
drop function app.set_portal_settings(uuid, boolean, int, int, int, text, text);
create function app.set_portal_settings(p_org uuid, p_enabled boolean, p_booking_days int, p_max_active int, p_cancel_hours int,
  p_welcome_en text, p_welcome_ar text, p_online_payment text default 'off')
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app_private.require_permission(p_org, 'organization.settings');
  if p_online_payment not in ('off','optional','required') then raise exception 'bad payment mode' using errcode = '22023'; end if;
  insert into app.portal_settings (organization_id, enabled, booking_days, max_active, cancel_hours, welcome_en, welcome_ar, online_payment)
  values (p_org, p_enabled, p_booking_days, p_max_active, p_cancel_hours, nullif(trim(p_welcome_en), ''), nullif(trim(p_welcome_ar), ''), p_online_payment)
  on conflict (organization_id) do update set enabled = excluded.enabled, booking_days = excluded.booking_days,
    max_active = excluded.max_active, cancel_hours = excluded.cancel_hours, welcome_en = excluded.welcome_en,
    welcome_ar = excluded.welcome_ar, online_payment = excluded.online_payment;
end $$;

-- Pay-at-venue booking is refused when the venue requires online payment.
create or replace function app_private.portal_book_core(p_resource uuid, p_start timestamptz, p_end timestamptz, p_idempotency_key text,
  p_notes text, p_pending boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r app.facility_resources; c app.customers; s app.portal_settings; v_existing record; v_active int;
begin
  select * into r from app.facility_resources where id = p_resource;
  if not found or not r.is_online_bookable or r.status <> 'active' then raise exception 'resource not found' using errcode = 'AW023'; end if;
  c := app_private.portal_customer(r.organization_id);
  if c.phone is null then raise exception 'add your phone number first' using errcode = '22023'; end if;
  select * into s from app.portal_settings where organization_id = r.organization_id;
  if p_pending and s.online_payment = 'off' then raise exception 'online payment is not available' using errcode = 'AW117'; end if;
  if not p_pending and s.online_payment = 'required' then raise exception 'this venue requires online payment' using errcode = 'AW117'; end if;
  if p_idempotency_key is null or length(p_idempotency_key) not between 8 and 128 then raise exception 'idempotency key required' using errcode = '22023'; end if;
  select id, resource_id, period into v_existing from app.bookings where organization_id = r.organization_id and idempotency_key = p_idempotency_key;
  if found then
    if v_existing.resource_id = p_resource and v_existing.period = tstzrange(p_start, p_end, '[)') then return v_existing.id; end if;
    raise exception 'idempotency key reused with different parameters' using errcode = 'AW021';
  end if;
  if (p_start at time zone 'Asia/Dubai')::date > app_private.dubai_today() + s.booking_days then
    raise exception 'outside the booking window' using errcode = 'AW114';
  end if;
  select count(*) into v_active from app.bookings b where b.organization_id = r.organization_id and b.contact_phone = c.phone
     and b.status in ('held','pending_payment','confirmed') and lower(b.period) > now()
     and not (b.status in ('held','pending_payment') and b.hold_expires_at <= now());
  if v_active >= s.max_active then raise exception 'you already have % upcoming bookings', v_active using errcode = 'AW115'; end if;
  perform set_config('app.audit_reason', 'customer portal booking', true);
  return app_private.create_booking_core(p_resource, p_start, p_end, 'customer', 'online',
                                         case when p_pending then 'pending_payment' else 'confirmed' end,
                                         case when p_pending then s.payment_hold_minutes end, p_idempotency_key,
                                         c.full_name, c.phone, nullif(left(trim(coalesce(p_notes, '')), 500), ''), null, null, false, c.is_demo);
end $$;

create or replace function app.portal_book(p_resource uuid, p_start timestamptz, p_end timestamptz, p_idempotency_key text, p_notes text)
returns uuid language sql security definer set search_path = '' as $$
  select app_private.portal_book_core(p_resource, p_start, p_end, p_idempotency_key, p_notes, false)
$$;
create or replace function app.portal_book_online(p_resource uuid, p_start timestamptz, p_end timestamptz, p_idempotency_key text, p_notes text)
returns uuid language sql security definer set search_path = '' as $$
  select app_private.portal_book_core(p_resource, p_start, p_end, p_idempotency_key, p_notes, true)
$$;

-- Starts an online payment of the open balance of one of the caller's bookings.
create or replace function app.portal_pay_start(p_booking uuid)
returns table (online_payment_id uuid, amount_minor bigint, currency char(3), reference text, resource_en text, starts_at timestamptz, email text)
language plpgsql security definer set search_path = '' as $$
declare b app.bookings; c app.customers; s app.portal_settings; v_paid bigint; v_id uuid; v_email text; r app.facility_resources;
begin
  select * into b from app.bookings where id = p_booking for update;
  if not found then raise exception 'booking not found' using errcode = 'AW023'; end if;
  c := app_private.portal_customer(b.organization_id);
  if b.contact_phone is distinct from c.phone or b.kind <> 'customer' then raise exception 'booking not found' using errcode = 'AW023'; end if;
  select * into s from app.portal_settings where organization_id = b.organization_id;
  if s.online_payment = 'off' then raise exception 'online payment is not available' using errcode = 'AW117'; end if;
  if b.status not in ('held','pending_payment','confirmed') or (b.status in ('held','pending_payment') and b.hold_expires_at <= now())
     or upper(b.period) <= now() then
    raise exception 'this booking cannot be paid online' using errcode = 'AW091';
  end if;
  select coalesce(sum(p.amount_minor), 0) into v_paid from app.payments p where p.booking_id = b.id and p.status = 'recorded';
  if b.price_total_minor - v_paid <= 0 then raise exception 'nothing to pay' using errcode = 'AW073'; end if;
  insert into app.online_payments (organization_id, booking_id, customer_id, amount_minor, currency, created_by)
  values (b.organization_id, b.id, c.id, b.price_total_minor - v_paid, b.currency, app_private.current_user_id())
  returning id into v_id;
  select * into r from app.facility_resources where id = b.resource_id;
  select u.email into v_email from auth.users u where u.id = app_private.current_user_id();
  return query select v_id, b.price_total_minor - v_paid, b.currency, b.reference, r.name_en, lower(b.period), coalesce(c.email, v_email);
end $$;

create or replace function app.portal_pay_attach(p_id uuid, p_session text, p_url text, p_expires timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare o app.online_payments;
begin
  select * into o from app.online_payments where id = p_id for update;
  if not found or o.created_by is distinct from app_private.current_user_id() or o.status <> 'creating' then
    raise exception 'payment not found' using errcode = 'AW023';
  end if;
  if p_session !~ '^cs_(test|live)_[A-Za-z0-9]{10,200}$' then raise exception 'bad session' using errcode = '22023'; end if;
  update app.online_payments set provider_session_id = p_session, checkout_url = p_url, expires_at = p_expires, status = 'open' where id = o.id;
end $$;

create or replace function app.portal_pay_failed(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  update app.online_payments set status = 'failed'
   where id = p_id and created_by = app_private.current_user_id() and status = 'creating';
end $$;

-- Webhook only: its own schema, usable by app_server alone (app_server has no access to schema app). Returns what happened.
create schema if not exists app_webhook;
revoke all on schema app_webhook from public;
create or replace function app_webhook.stripe_settle(p_session text, p_event text, p_kind text, p_amount bigint, p_currency text, p_payment_ref text)
returns text language plpgsql security definer set search_path = '' as $$
declare o app.online_payments; b app.bookings; v_pay uuid; v_paid bigint; v_inv uuid; v_refund boolean := false;
begin
  if p_event is null or p_event !~ '^evt_[A-Za-z0-9]{6,200}$' then raise exception 'bad event' using errcode = '22023'; end if;
  if exists (select 1 from app.online_payments where provider_event_id = p_event) then return 'duplicate'; end if;
  select * into o from app.online_payments where provider_session_id = p_session for update;
  if not found then return 'unknown_session'; end if;
  perform set_config('app.audit_reason', left('Stripe webhook ' || p_event, 500), true);

  if p_kind = 'expired' then
    if o.status = 'open' then update app.online_payments set status = 'expired', provider_event_id = p_event where id = o.id; end if;
    return 'expired';
  end if;
  if p_kind <> 'paid' then return 'ignored'; end if;
  if o.status = 'paid' then return 'duplicate'; end if;
  if p_amount is distinct from o.amount_minor or upper(p_currency) is distinct from o.currency then
    update app.online_payments set status = 'failed', provider_event_id = p_event, needs_refund = true,
           provider_payment_ref = left(p_payment_ref, 120) where id = o.id;
    return 'amount_mismatch';
  end if;

  select * into b from app.bookings where id = o.booking_id for update;
  if b.status in ('held','pending_payment') and b.hold_expires_at <= now() then
    update app.bookings set status = 'expired', hold_expires_at = null where id = b.id;
    update app.booking_resource_allocations set active = false where booking_id = b.id;
    b.status := 'expired';
  end if;
  select coalesce(sum(amount_minor), 0) into v_paid from app.payments where booking_id = b.id and status = 'recorded';
  v_refund := b.status in ('cancelled','expired','no_show') or v_paid + o.amount_minor > b.price_total_minor;

  insert into app.payments (organization_id, booking_id, customer_id, receipt_number, method, amount_minor, currency, received_on,
                            reference, notes, created_by)
  values (o.organization_id, b.id, o.customer_id, app_private.next_document_number(o.organization_id, 'receipt', app_private.dubai_today()),
          'online_card', o.amount_minor, o.currency, app_private.dubai_today(), left(p_payment_ref, 120),
          case when v_refund then 'Stripe Checkout — booking no longer payable: refund required' else 'Stripe Checkout' end, null)
  returning id into v_pay;
  update app.online_payments set status = 'paid', paid_at = now(), payment_id = v_pay, provider_event_id = p_event,
         provider_payment_ref = left(p_payment_ref, 120), needs_refund = v_refund where id = o.id;

  if not v_refund and b.status in ('held','pending_payment') and v_paid + o.amount_minor >= b.price_total_minor then
    update app.bookings set status = 'confirmed', hold_expires_at = null where id = b.id;
  end if;
  select id into v_inv from app.invoices where booking_id = b.id and status = 'issued';
  if v_inv is not null and not v_refund then perform app_private.apply_booking_payments(v_inv); end if;
  return case when v_refund then 'paid_needs_refund' else 'paid' end;
end $$;

-- Portal booking list gains the payment mode and "payable" flag.
create or replace function app.portal_payment_mode(p_org uuid)
returns text language plpgsql stable security definer set search_path = '' as $$
begin
  perform app_private.portal_customer(p_org);
  return (select online_payment from app.portal_settings where organization_id = p_org);
end $$;

revoke all on function app_private.portal_book_core(uuid, timestamptz, timestamptz, text, text, boolean) from public, anon, authenticated;
revoke all on function app_webhook.stripe_settle(text, text, text, bigint, text, text) from public, anon, authenticated;
do $$
begin
  if exists (select 1 from pg_roles where rolname = 'app_server') then
    execute 'grant usage on schema app_webhook to app_server';
    execute 'grant execute on function app_webhook.stripe_settle(text, text, text, bigint, text, text) to app_server';
  end if;
end $$;
do $$
declare f text;
begin
  foreach f in array array['app.set_portal_settings(uuid, boolean, int, int, int, text, text, text)',
    'app.portal_book(uuid, timestamptz, timestamptz, text, text)', 'app.portal_book_online(uuid, timestamptz, timestamptz, text, text)',
    'app.portal_pay_start(uuid)', 'app.portal_pay_attach(uuid, text, text, timestamptz)', 'app.portal_pay_failed(uuid)',
    'app.portal_payment_mode(uuid)'] loop
    execute 'revoke all on function ' || f || ' from public, anon';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
