-- =============================================================================
-- D-058 (part 6): partner programmes, partner offers and voucher redemptions (roadmap Phase 08, "L0 manual flows").
--   * Partners: voucher programmes (e.g. ENTERTAINER), booking platforms (e.g. Playo), discount programmes (e.g. Esaad,
--     Fazaa), corporate partners. Names, terms and amounts are entered by staff; nothing is connected to a partner system
--     (no verified API — CLAUDE.md rule 3).
--   * Offers: what the desk honours (percentage / fixed discount, 2-for-1, free item, special price) with validity and
--     limits; optionally what the partner PAYS BACK per redemption (a partner receivable, FINANCIAL_ARCHITECTURE 1150).
--   * Redemptions are recorded at the desk; a voucher code can be redeemed only once per offer (unique while not voided).
--     A mistaken redemption is voided with a reason (row kept, audited). Booking prices are not changed here: discounts
--     are applied to payments in Phase 04.
-- =============================================================================

create table app.partners (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references app.organizations(id),
  name             text not null check (length(trim(name)) between 2 and 120),
  kind             text not null check (kind in ('voucher_program','booking_platform','discount_program','corporate','other')),
  status           text not null default 'active' check (status in ('active','paused','ended')),
  contact_name     text check (contact_name is null or length(contact_name) <= 120),
  phone            text check (phone is null or phone ~ '^\+[1-9][0-9]{6,14}$'),
  email            text check (email is null or (length(email) <= 254 and email like '%_@_%')),
  website          text check (website is null or website ~ '^https://[^\s]{3,250}$'),
  agreement_start  date,
  agreement_end    date,
  terms            text check (terms is null or length(terms) <= 4000),
  is_demo          boolean not null default false,
  created_by       uuid,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, id),
  check (agreement_end is null or agreement_start is null or agreement_end >= agreement_start)
);
create unique index partners_name_uniq on app.partners (organization_id, lower(trim(name)));

create table app.partner_offers (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null references app.organizations(id),
  partner_id         uuid not null,
  title_en           text not null check (length(trim(title_en)) between 2 and 120),
  title_ar           text check (title_ar is null or length(trim(title_ar)) between 2 and 120),
  offer_type         text not null check (offer_type in ('percent_discount','fixed_discount','two_for_one','free_item','special_price')),
  percent_bps        int check (percent_bps between 1 and 10000),
  value_minor        bigint check (value_minor between 1 and 100000000),
  partner_pays_minor bigint check (partner_pays_minor between 1 and 100000000),
  currency           char(3) not null default 'AED' check (currency ~ '^[A-Z]{3}$'),
  requires_code      boolean not null default true,
  valid_from         date,
  valid_to           date,
  max_redemptions    int check (max_redemptions between 1 and 1000000),
  terms              text check (terms is null or length(terms) <= 2000),
  active             boolean not null default true,
  is_demo            boolean not null default false,
  created_by         uuid,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, partner_id) references app.partners(organization_id, id),
  check ((offer_type = 'percent_discount') = (percent_bps is not null)),
  check (offer_type not in ('fixed_discount','special_price') or value_minor is not null),
  check (valid_to is null or valid_from is null or valid_to >= valid_from)
);

create table app.voucher_redemptions (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references app.organizations(id),
  offer_id         uuid not null,
  partner_id       uuid not null,
  voucher_code     text check (voucher_code is null or voucher_code ~ '^[A-Z0-9][A-Z0-9-]{2,39}$'),
  booking_id       uuid,
  customer_name    text check (customer_name is null or length(customer_name) <= 120),
  customer_phone   text check (customer_phone is null or customer_phone ~ '^\+[1-9][0-9]{6,14}$'),
  discount_minor   bigint not null default 0 check (discount_minor >= 0),
  receivable_minor bigint not null default 0 check (receivable_minor >= 0),
  currency         char(3) not null default 'AED',
  note             text check (note is null or length(note) <= 300),
  redeemed_by      uuid,
  redeemed_at      timestamptz not null default now(),
  voided_at        timestamptz,
  voided_by        uuid,
  void_reason      text check (void_reason is null or length(void_reason) <= 500),
  is_demo          boolean not null default false,
  unique (organization_id, id),
  foreign key (organization_id, offer_id) references app.partner_offers(organization_id, id),
  foreign key (organization_id, partner_id) references app.partners(organization_id, id),
  foreign key (organization_id, booking_id) references app.bookings(organization_id, id),
  check ((voided_at is null) = (void_reason is null))
);
-- The "no double redemption" guarantee.
create unique index voucher_redemptions_code_once on app.voucher_redemptions (offer_id, voucher_code)
  where voucher_code is not null and voided_at is null;
create index voucher_redemptions_partner_idx on app.voucher_redemptions (organization_id, partner_id, redeemed_at desc);

-- Redemptions change only by being voided once.
create or replace function app_private.redemption_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' or old.voided_at is not null or new.offer_id <> old.offer_id or new.voucher_code is distinct from old.voucher_code
     or new.discount_minor <> old.discount_minor or new.receivable_minor <> old.receivable_minor or new.booking_id is distinct from old.booking_id then
    raise exception 'redemptions can only be voided' using errcode = 'AW070';
  end if;
  return new;
end $$;
create trigger voucher_redemptions_guard before update or delete on app.voucher_redemptions
  for each row execute function app_private.redemption_guard();

do $$
declare t text;
begin
  foreach t in array array['partners','partner_offers','voucher_redemptions'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
    execute format('grant select on app.%I to authenticated', t);
    execute format('create policy %I on app.%I for select to authenticated using (app_private.has_permission(organization_id, %L) or app_private.has_permission(organization_id, %L))',
                   t || '_select', t, 'affiliates.read', 'vouchers.redeem');
    execute format('create trigger %I after insert or update or delete on app.%I for each row execute function app_private.audit_row()', 'audit_' || t, t);
    execute format('create trigger %I before insert on app.%I for each row execute function app_private.force_demo_in_demo_org()', t || '_demo_flag', t);
  end loop;
end $$;
create trigger partners_touch before update on app.partners for each row execute function app_private.touch_updated_at();
create trigger partner_offers_touch before update on app.partner_offers for each row execute function app_private.touch_updated_at();

-- Partners and offers are reference data managed directly (partners.manage).
grant insert (organization_id, name, kind, contact_name, phone, email, website, agreement_start, agreement_end, terms, created_by) on app.partners to authenticated;
grant update (name, kind, status, contact_name, phone, email, website, agreement_start, agreement_end, terms) on app.partners to authenticated;
create policy partners_insert on app.partners for insert to authenticated
  with check (app_private.has_permission(organization_id, 'partners.manage') and created_by = app_private.current_user_id());
create policy partners_update on app.partners for update to authenticated
  using (app_private.has_permission(organization_id, 'partners.manage')) with check (app_private.has_permission(organization_id, 'partners.manage'));

grant insert (organization_id, partner_id, title_en, title_ar, offer_type, percent_bps, value_minor, partner_pays_minor, requires_code,
              valid_from, valid_to, max_redemptions, terms, created_by) on app.partner_offers to authenticated;
grant update (title_en, title_ar, valid_from, valid_to, max_redemptions, terms, active) on app.partner_offers to authenticated;
create policy partner_offers_insert on app.partner_offers for insert to authenticated
  with check (app_private.has_permission(organization_id, 'partners.manage') and created_by = app_private.current_user_id());
create policy partner_offers_update on app.partner_offers for update to authenticated
  using (app_private.has_permission(organization_id, 'partners.manage')) with check (app_private.has_permission(organization_id, 'partners.manage'));

-- Desk redemption. Discount: percent of the booking price (half-up) when a booking is given; fixed value for fixed offers;
-- otherwise the amount staff enter (2-for-1, free item, special price differences).
create or replace function app.redeem_partner_voucher(p_org uuid, p_offer uuid, p_code text, p_booking_reference text,
  p_customer_name text, p_customer_phone text, p_discount_minor bigint, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare o app.partner_offers; pa app.partners; b app.bookings; v_code text := nullif(upper(trim(p_code)), '');
        v_today date := (now() at time zone 'Asia/Dubai')::date; v_disc bigint; v_id uuid; v_used int;
begin
  perform app_private.require_permission(p_org, 'vouchers.redeem');
  select * into o from app.partner_offers where id = p_offer and organization_id = p_org for update;  -- serialises the limit check
  if not found then raise exception 'offer not found' using errcode = 'AW023'; end if;
  select * into pa from app.partners where id = o.partner_id;
  if not o.active or pa.status <> 'active' or (o.valid_from is not null and v_today < o.valid_from) or (o.valid_to is not null and v_today > o.valid_to) then
    raise exception 'the offer is not valid today' using errcode = 'AW098';
  end if;
  if o.requires_code and v_code is null then raise exception 'a voucher code is required' using errcode = '22023'; end if;
  if v_code is not null and exists (select 1 from app.voucher_redemptions where offer_id = o.id and voucher_code = v_code and voided_at is null) then
    raise exception 'this voucher was already redeemed' using errcode = 'AW099';
  end if;
  if o.max_redemptions is not null then
    select count(*)::int into v_used from app.voucher_redemptions where offer_id = o.id and voided_at is null;
    if v_used >= o.max_redemptions then raise exception 'the offer has no redemptions left' using errcode = 'AW051'; end if;
  end if;
  if nullif(trim(p_booking_reference), '') is not null then
    select * into b from app.bookings where organization_id = p_org and reference = upper(trim(p_booking_reference));
    if not found then raise exception 'booking not found' using errcode = 'AW023'; end if;
    if b.status in ('cancelled','expired') then raise exception 'the booking is cancelled' using errcode = 'AW091'; end if;
  end if;
  v_disc := case
    when p_discount_minor is not null and p_discount_minor >= 0 then p_discount_minor
    when o.offer_type = 'percent_discount' and b.id is not null then (b.price_total_minor * o.percent_bps + 5000) / 10000
    when o.offer_type = 'fixed_discount' then o.value_minor
    else 0 end;
  if b.id is not null and v_disc > b.price_total_minor then raise exception 'the discount is more than the booking' using errcode = 'AW073'; end if;
  insert into app.voucher_redemptions (organization_id, offer_id, partner_id, voucher_code, booking_id, customer_name, customer_phone,
    discount_minor, receivable_minor, currency, note, redeemed_by)
  values (p_org, o.id, o.partner_id, v_code, b.id, nullif(trim(p_customer_name), ''), nullif(trim(p_customer_phone), ''),
    v_disc, coalesce(o.partner_pays_minor, 0), o.currency, nullif(trim(p_note), ''), app_private.current_user_id())
  returning id into v_id;
  return v_id;
end $$;

create or replace function app.void_voucher_redemption(p_redemption uuid, p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r app.voucher_redemptions;
begin
  select * into r from app.voucher_redemptions where id = p_redemption for update;
  if not found then raise exception 'redemption not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(r.organization_id, 'partners.manage');
  perform app_private.require_reason(p_reason);
  if r.voided_at is not null then raise exception 'already voided' using errcode = 'AW020'; end if;
  update app.voucher_redemptions set voided_at = now(), voided_by = app_private.current_user_id(), void_reason = trim(p_reason) where id = r.id;
  return r.id;
end $$;

do $$
declare f text;
begin
  foreach f in array array['app.redeem_partner_voucher(uuid, uuid, text, text, text, text, bigint, text)', 'app.void_voucher_redemption(uuid, text)'] loop
    execute 'revoke all on function ' || f || ' from public, anon';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
