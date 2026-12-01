-- =============================================================================
-- D-059 (part 2): coupons — the venue's own discount codes (e.g. WELCOME20).
--   * Percent (half-up, optional cap) or fixed amount; optional minimum booking value, validity dates, total-use limit and
--     per-customer limit (by phone). One coupon per booking. Redeemed at the desk against a booking reference.
--   * Booking prices are not changed (discounts reach payments in Phase 04); the redemption records the discount given.
--   * A mistaken redemption is voided with a reason (row kept, audited); voiding frees the use.
-- =============================================================================

create table app.coupons (
  id                   uuid primary key default gen_random_uuid(),
  organization_id      uuid not null references app.organizations(id),
  code                 text not null check (code ~ '^[A-Z0-9][A-Z0-9-]{2,23}$'),
  name                 text not null check (length(trim(name)) between 2 and 120),
  kind                 text not null check (kind in ('percent','fixed')),
  percent_bps          int check (percent_bps between 1 and 10000),
  amount_minor         bigint check (amount_minor between 1 and 100000000),
  cap_minor            bigint check (cap_minor is null or cap_minor > 0),
  min_booking_minor    bigint check (min_booking_minor is null or min_booking_minor > 0),
  currency             char(3) not null default 'AED' check (currency ~ '^[A-Z]{3}$'),
  valid_from           date,
  valid_to             date,
  max_uses             int check (max_uses between 1 and 1000000),
  max_uses_per_customer int check (max_uses_per_customer between 1 and 1000),
  active               boolean not null default true,
  notes                text check (notes is null or length(notes) <= 1000),
  is_demo              boolean not null default false,
  created_by           uuid,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  unique (organization_id, id),
  check ((kind = 'percent') = (percent_bps is not null and amount_minor is null)),
  check ((kind = 'fixed') = (amount_minor is not null and percent_bps is null)),
  check (valid_to is null or valid_from is null or valid_to >= valid_from)
);
create unique index coupons_code_uniq on app.coupons (organization_id, code);

create table app.coupon_redemptions (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  coupon_id       uuid not null,
  booking_id      uuid not null,
  customer_phone  text check (customer_phone is null or customer_phone ~ '^\+[1-9][0-9]{6,14}$'),
  booking_minor   bigint not null check (booking_minor >= 0),
  discount_minor  bigint not null check (discount_minor >= 0),
  currency        char(3) not null default 'AED',
  redeemed_by     uuid,
  redeemed_at     timestamptz not null default now(),
  voided_at       timestamptz,
  voided_by       uuid,
  void_reason     text check (void_reason is null or length(void_reason) <= 500),
  is_demo         boolean not null default false,
  unique (organization_id, id),
  foreign key (organization_id, coupon_id) references app.coupons(organization_id, id),
  foreign key (organization_id, booking_id) references app.bookings(organization_id, id),
  check ((voided_at is null) = (void_reason is null))
);
create unique index coupon_redemptions_one_per_booking on app.coupon_redemptions (booking_id) where voided_at is null;
create index coupon_redemptions_coupon_idx on app.coupon_redemptions (coupon_id, redeemed_at desc);

create or replace function app_private.coupon_redemption_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' or old.voided_at is not null or new.coupon_id <> old.coupon_id or new.booking_id <> old.booking_id
     or new.discount_minor <> old.discount_minor or new.booking_minor <> old.booking_minor then
    raise exception 'coupon redemptions can only be voided' using errcode = 'AW070';
  end if;
  return new;
end $$;
create trigger coupon_redemptions_guard before update or delete on app.coupon_redemptions
  for each row execute function app_private.coupon_redemption_guard();

create or replace function app_private.coupon_code_normalize()
returns trigger language plpgsql set search_path = '' as $$
begin new.code := upper(trim(new.code)); return new; end $$;
create trigger coupons_normalize before insert or update on app.coupons for each row execute function app_private.coupon_code_normalize();

do $$
declare t text;
begin
  foreach t in array array['coupons','coupon_redemptions'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
    execute format('grant select on app.%I to authenticated', t);
    execute format('create policy %I on app.%I for select to authenticated using (app_private.has_permission(organization_id, %L) or app_private.has_permission(organization_id, %L))',
                   t || '_select', t, 'marketing.read', 'vouchers.redeem');
    execute format('create trigger %I after insert or update or delete on app.%I for each row execute function app_private.audit_row()', 'audit_' || t, t);
    execute format('create trigger %I before insert on app.%I for each row execute function app_private.force_demo_in_demo_org()', t || '_demo_flag', t);
  end loop;
end $$;
create trigger coupons_touch before update on app.coupons for each row execute function app_private.touch_updated_at();

grant insert (organization_id, code, name, kind, percent_bps, amount_minor, cap_minor, min_booking_minor, valid_from, valid_to,
              max_uses, max_uses_per_customer, notes, created_by) on app.coupons to authenticated;
grant update (name, valid_from, valid_to, max_uses, max_uses_per_customer, active, notes) on app.coupons to authenticated;
create policy coupons_insert on app.coupons for insert to authenticated
  with check (app_private.has_permission(organization_id, 'marketing.manage') and created_by = app_private.current_user_id());
create policy coupons_update on app.coupons for update to authenticated
  using (app_private.has_permission(organization_id, 'marketing.manage')) with check (app_private.has_permission(organization_id, 'marketing.manage'));

-- Discount a coupon gives on a booking amount, or an error explaining why it does not apply.
create or replace function app_private.coupon_discount(c app.coupons, p_amount bigint)
returns bigint language plpgsql immutable set search_path = '' as $$
declare d bigint;
begin
  if c.min_booking_minor is not null and p_amount < c.min_booking_minor then
    raise exception 'the booking is below the coupon minimum' using errcode = 'AW102';
  end if;
  d := case c.kind when 'percent' then (p_amount * c.percent_bps + 5000) / 10000 else c.amount_minor end;
  if c.cap_minor is not null and d > c.cap_minor then d := c.cap_minor; end if;
  return least(d, p_amount);
end $$;

create or replace function app.redeem_coupon(p_org uuid, p_code text, p_booking_reference text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c app.coupons; b app.bookings; v_today date := (now() at time zone 'Asia/Dubai')::date; v_used int; v_id uuid;
begin
  perform app_private.require_permission(p_org, 'vouchers.redeem');
  select * into c from app.coupons where organization_id = p_org and code = upper(trim(p_code)) for update;   -- serialises limits
  if not found then raise exception 'unknown coupon' using errcode = 'AW100'; end if;
  if not c.active or (c.valid_from is not null and v_today < c.valid_from) or (c.valid_to is not null and v_today > c.valid_to) then
    raise exception 'the coupon is not valid today' using errcode = 'AW101';
  end if;
  select * into b from app.bookings where organization_id = p_org and reference = upper(trim(p_booking_reference)) for update;
  if not found then raise exception 'booking not found' using errcode = 'AW023'; end if;
  if b.status in ('cancelled','expired','no_show') then raise exception 'the booking is cancelled' using errcode = 'AW091'; end if;
  if exists (select 1 from app.coupon_redemptions where booking_id = b.id and voided_at is null) then
    raise exception 'this booking already has a coupon' using errcode = '23505';
  end if;
  if c.max_uses is not null then
    select count(*)::int into v_used from app.coupon_redemptions where coupon_id = c.id and voided_at is null;
    if v_used >= c.max_uses then raise exception 'the coupon has been used up' using errcode = 'AW051'; end if;
  end if;
  if c.max_uses_per_customer is not null and b.contact_phone is not null then
    select count(*)::int into v_used from app.coupon_redemptions where coupon_id = c.id and voided_at is null and customer_phone = b.contact_phone;
    if v_used >= c.max_uses_per_customer then raise exception 'this customer already used the coupon' using errcode = 'AW103'; end if;
  end if;
  insert into app.coupon_redemptions (organization_id, coupon_id, booking_id, customer_phone, booking_minor, discount_minor, currency, redeemed_by)
  values (p_org, c.id, b.id, b.contact_phone, b.price_total_minor, app_private.coupon_discount(c, b.price_total_minor), b.currency,
          app_private.current_user_id())
  returning id into v_id;
  return v_id;
end $$;

create or replace function app.void_coupon_redemption(p_redemption uuid, p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r app.coupon_redemptions;
begin
  select * into r from app.coupon_redemptions where id = p_redemption for update;
  if not found then raise exception 'redemption not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(r.organization_id, 'marketing.manage');
  perform app_private.require_reason(p_reason);
  if r.voided_at is not null then raise exception 'already voided' using errcode = 'AW020'; end if;
  update app.coupon_redemptions set voided_at = now(), voided_by = app_private.current_user_id(), void_reason = trim(p_reason) where id = r.id;
  return r.id;
end $$;

revoke all on function app_private.coupon_discount(app.coupons, bigint) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['app.redeem_coupon(uuid, text, text)', 'app.void_coupon_redemption(uuid, text)'] loop
    execute 'revoke all on function ' || f || ' from public, anon';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
