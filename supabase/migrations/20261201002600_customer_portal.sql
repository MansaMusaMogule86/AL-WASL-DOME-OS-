-- =============================================================================
-- D-064 (Phase 05, customer portal only — no public marketing site; D-047 stays): customers create an account, join the
-- venue, book online-bookable pitches, see and cancel their bookings, their invoices, membership and family.
--   * Customers are NON-staff members (system role `customer`, no MFA) linked 1:1 to a CRM row (customers.user_id).
--     They get NO table grants: every read/write is a SECURITY DEFINER `app.portal_*` function scoped to the caller's own
--     customer row (bookings are matched by phone, the CRM convention).
--   * Joining links an existing CRM row only by the account's CONFIRMED e-mail; a phone already used by another customer
--     is refused (AW111) so nobody can claim someone else's history by typing their number. Staff can merge later.
--   * Booking goes through the engine (create_booking_core, channel 'online', online price rules, exclusion constraint).
--     Without online payments (D-065) a portal booking is confirmed and paid at the venue; limits: booking window,
--     active-booking cap, cancellation notice — all per venue in portal_settings (portal disabled by default).
-- =============================================================================

create table app.portal_settings (
  organization_id   uuid primary key references app.organizations(id),
  enabled           boolean not null default false,
  booking_days      int not null default 14 check (booking_days between 1 and 90),
  max_active        int not null default 3 check (max_active between 1 and 20),
  cancel_hours      int not null default 24 check (cancel_hours between 0 and 168),
  welcome_en        text check (welcome_en is null or length(welcome_en) <= 500),
  welcome_ar        text check (welcome_ar is null or length(welcome_ar) <= 500),
  updated_at        timestamptz not null default now()
);
alter table app.portal_settings enable row level security;
alter table app.portal_settings force row level security;
revoke all on app.portal_settings from public, anon, authenticated;
grant select on app.portal_settings to authenticated;
create policy portal_settings_select on app.portal_settings for select to authenticated
  using (app_private.has_permission(organization_id, 'dashboard.access'));
create trigger audit_portal_settings after insert or update on app.portal_settings for each row execute function app_private.audit_row();
create trigger portal_settings_touch before update on app.portal_settings for each row execute function app_private.touch_updated_at();

alter table app.customers add column user_id uuid references app.profiles(id);
create unique index customers_user_uniq on app.customers (organization_id, user_id) where user_id is not null;

-- Availability body shared by the staff API (bookings.read) and the portal (online channel, own checks).
create or replace function app_private.availability_core(p_resource uuid, p_date date, p_channel text)
returns table (slot_start timestamptz, slot_end timestamptz, status text, price_minor bigint, currency char(3))
language plpgsql stable security definer set search_path = '' as $$
declare c record;
begin
  select * into c from app_private.resource_context(p_resource);
  if not found then raise exception 'resource not found' using errcode = 'AW023'; end if;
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

create or replace function app.get_availability(p_resource uuid, p_date date, p_channel text default 'reception')
returns table (slot_start timestamptz, slot_end timestamptz, status text, price_minor bigint, currency char(3))
language plpgsql stable security definer set search_path = '' as $$
declare c record;
begin
  select * into c from app_private.resource_context(p_resource);
  if not found then raise exception 'resource not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(c.organization_id, 'bookings.read');
  return query select * from app_private.availability_core(p_resource, p_date, p_channel);
end $$;

-- Cancellation statements of transition_booking (migration 1300), for callers that checked their own right to cancel.
create or replace function app_private.cancel_booking_core(p_booking uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app_private.require_reason(p_reason);
  update app.bookings
     set status = 'cancelled', hold_expires_at = null, cancelled_at = now(),
         cancelled_by = app_private.current_user_id(), cancellation_reason = trim(p_reason)
   where id = p_booking;
  update app.booking_resource_allocations set active = false where booking_id = p_booking;
end $$;

-- The caller's own active CRM row in a portal-enabled venue (raises 42501 otherwise).
create or replace function app_private.portal_customer(p_org uuid)
returns app.customers language plpgsql stable security definer set search_path = '' as $$
declare c app.customers;
begin
  if not exists (select 1 from app.portal_settings s join app.organizations o on o.id = s.organization_id
                  where s.organization_id = p_org and s.enabled and o.status = 'active') then
    raise exception 'the customer portal is not available' using errcode = '42501';
  end if;
  if not exists (select 1 from app.organization_members m join app.roles r on r.id = m.role_id
                  where m.organization_id = p_org and m.user_id = app_private.current_user_id()
                    and m.status = 'active' and r.key = 'customer') then
    raise exception 'permission denied: not a portal customer' using errcode = '42501';
  end if;
  select * into c from app.customers where organization_id = p_org and user_id = app_private.current_user_id() and status = 'active';
  if not found then raise exception 'permission denied: no customer profile' using errcode = '42501'; end if;
  return c;
end $$;

-- Venues with the portal switched on, and whether the caller has joined.
create or replace function app.portal_status()
returns table (organization_id uuid, slug text, name_en text, name_ar text, joined boolean, welcome_en text, welcome_ar text)
language sql stable security definer set search_path = '' as $$
  select o.id, o.slug, o.display_name_en, o.display_name_ar,
         exists (select 1 from app.customers c where c.organization_id = o.id and c.user_id = app_private.current_user_id() and c.status = 'active'),
         s.welcome_en, s.welcome_ar
    from app.portal_settings s join app.organizations o on o.id = s.organization_id
   where s.enabled and o.status = 'active' and app_private.current_user_id() is not null
   order by o.display_name_en
$$;

create or replace function app.portal_join(p_org uuid, p_full_name text, p_phone text, p_marketing boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := app_private.current_user_id();
  v_email text; v_confirmed boolean; v_role uuid; v_id uuid; v_other uuid; v_staff boolean;
begin
  if v_user is null then raise exception 'sign in first' using errcode = '42501'; end if;
  if not exists (select 1 from app.portal_settings where organization_id = p_org and enabled) then
    raise exception 'the customer portal is not available' using errcode = '42501';
  end if;
  if length(trim(coalesce(p_full_name, ''))) < 2 then raise exception 'name required' using errcode = '22023'; end if;
  if p_phone is null or p_phone !~ '^\+[1-9][0-9]{6,14}$' then raise exception 'phone required' using errcode = '22023'; end if;
  select exists (select 1 from app.organization_members m join app.roles r on r.id = m.role_id
                  where m.organization_id = p_org and m.user_id = v_user and r.key <> 'customer') into v_staff;
  if v_staff then raise exception 'staff and partner accounts cannot join as customers' using errcode = 'AW112'; end if;

  select lower(email), email_confirmed_at is not null into v_email, v_confirmed from auth.users where id = v_user;
  insert into app.profiles (id, full_name) values (v_user, left(trim(p_full_name), 120)) on conflict (id) do nothing;

  select id into v_id from app.customers where organization_id = p_org and user_id = v_user;
  if v_id is null and v_confirmed and v_email is not null then
    select id into v_id from app.customers where organization_id = p_org and lower(email) = v_email and user_id is null;
  end if;
  select id into v_other from app.customers where organization_id = p_org and phone = p_phone and id is distinct from v_id;
  if v_other is not null then
    raise exception 'this phone number is already registered — please contact reception' using errcode = 'AW111';
  end if;

  if v_id is null then
    insert into app.customers (organization_id, full_name, phone, email, marketing_consent, consent_at, user_id, created_by)
    values (p_org, left(trim(p_full_name), 120), p_phone, case when v_confirmed then v_email end, coalesce(p_marketing, false),
            case when p_marketing then now() end, v_user, v_user)
    returning id into v_id;
  else
    update app.customers set user_id = v_user, phone = coalesce(phone, p_phone), status = 'active',
           marketing_consent = coalesce(p_marketing, marketing_consent),
           consent_at = case when coalesce(p_marketing, marketing_consent) then coalesce(consent_at, now()) else null end
     where id = v_id;
  end if;

  select id into v_role from app.roles where organization_id is null and key = 'customer';
  insert into app.organization_members (organization_id, user_id, role_id)
  values (p_org, v_user, v_role)
  on conflict (organization_id, user_id) do update set status = 'active' where app.organization_members.role_id = v_role;
  return v_id;
end $$;

create or replace function app.portal_me(p_org uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare c app.customers := app_private.portal_customer(p_org); s app.portal_settings;
begin
  select * into s from app.portal_settings where organization_id = p_org;
  return jsonb_build_object(
    'customer', jsonb_build_object('id', c.id, 'full_name', c.full_name, 'phone', c.phone, 'email', c.email,
                                   'date_of_birth', c.date_of_birth, 'marketing_consent', c.marketing_consent),
    'settings', jsonb_build_object('booking_days', s.booking_days, 'max_active', s.max_active, 'cancel_hours', s.cancel_hours,
                                   'welcome_en', s.welcome_en, 'welcome_ar', s.welcome_ar),
    'memberships', coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'plan_en', pl.name_en, 'plan_ar', pl.name_ar, 'color', pl.color,
                        'starts_on', m.starts_on, 'ends_on', m.ends_on, 'status', m.status, 'card_number', m.card_number,
                        'card_id', (select k.id from app.membership_cards k where k.membership_id = m.id and k.status = 'active' order by k.issued_at desc limit 1))
                        order by m.ends_on desc)
                      from app.memberships m join app.membership_plans pl on pl.id = m.plan_id where m.customer_id = c.id), '[]'::jsonb),
    'packages', coalesce((select jsonb_agg(jsonb_build_object('name_en', pr.name_en, 'name_ar', pr.name_ar, 'remaining', app.package_remaining(cp.id),
                        'expires_on', cp.expires_on, 'status', cp.status) order by cp.created_at desc)
                      from app.customer_packages cp join app.package_products pr on pr.id = cp.product_id where cp.customer_id = c.id), '[]'::jsonb),
    'family', coalesce((select jsonb_agg(x) from (
                        select jsonb_build_object('relation', g.relation, 'side', 'dependent', 'name', d.full_name) x
                          from app.customer_guardians g join app.customers d on d.id = g.dependent_id where g.guardian_id = c.id and g.active
                        union all
                        select jsonb_build_object('relation', g.relation, 'side', 'guardian', 'name', p.full_name)
                          from app.customer_guardians g join app.customers p on p.id = g.guardian_id where g.dependent_id = c.id and g.active) f), '[]'::jsonb),
    'loyalty_points', coalesce((select sum(points) from app.loyalty_entries e where e.customer_id = c.id), 0),
    'credit_minor', coalesce((select sum(amount_minor) from app.customer_credit_entries e where e.customer_id = c.id), 0)
  );
end $$;

create or replace function app.portal_update_me(p_org uuid, p_full_name text, p_phone text, p_marketing boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c app.customers := app_private.portal_customer(p_org);
begin
  if length(trim(coalesce(p_full_name, ''))) < 2 then raise exception 'name required' using errcode = '22023'; end if;
  if p_phone is null or p_phone !~ '^\+[1-9][0-9]{6,14}$' then raise exception 'phone required' using errcode = '22023'; end if;
  if exists (select 1 from app.customers where organization_id = p_org and phone = p_phone and id <> c.id) then
    raise exception 'this phone number is already registered — please contact reception' using errcode = 'AW111';
  end if;
  if p_phone <> c.phone and exists (select 1 from app.bookings b where b.organization_id = p_org and b.contact_phone = c.phone
                                      and b.status in ('held','pending_payment','confirmed') and lower(b.period) > now()) then
    raise exception 'cancel or finish upcoming bookings before changing your phone, or contact reception' using errcode = 'AW113';
  end if;
  update app.customers set full_name = left(trim(p_full_name), 120), phone = p_phone, marketing_consent = coalesce(p_marketing, false),
         consent_at = case when coalesce(p_marketing, false) then coalesce(consent_at, now()) else null end
   where id = c.id;
  return c.id;
end $$;

create or replace function app.portal_resources(p_org uuid)
returns table (id uuid, code text, name_en text, name_ar text, facility_en text, facility_ar text,
               slot_minutes int, min_minutes int, max_minutes int, capacity_players int)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app_private.portal_customer(p_org);
  return query
    select r.id, r.code, r.name_en, r.name_ar, f.name_en, f.name_ar, r.slot_minutes, r.min_duration_minutes, r.max_duration_minutes, r.capacity_players
      from app.facility_resources r join app.facilities f on f.id = r.facility_id
     where r.organization_id = p_org and r.is_online_bookable and r.status = 'active' and f.status = 'active' and f.archived_at is null
     order by f.display_order, f.name_en, r.code;
end $$;

create or replace function app.portal_availability(p_resource uuid, p_date date)
returns table (slot_start timestamptz, slot_end timestamptz, status text, price_minor bigint, currency char(3))
language plpgsql stable security definer set search_path = '' as $$
declare r app.facility_resources; s app.portal_settings;
begin
  select * into r from app.facility_resources where id = p_resource;
  if not found or not r.is_online_bookable then raise exception 'resource not found' using errcode = 'AW023'; end if;
  perform app_private.portal_customer(r.organization_id);
  select * into s from app.portal_settings where organization_id = r.organization_id;
  if p_date < app_private.dubai_today() or p_date > app_private.dubai_today() + s.booking_days then
    raise exception 'outside the booking window' using errcode = 'AW114';
  end if;
  return query select * from app_private.availability_core(p_resource, p_date, 'online');
end $$;

create or replace function app.portal_book(p_resource uuid, p_start timestamptz, p_end timestamptz, p_idempotency_key text, p_notes text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r app.facility_resources; c app.customers; s app.portal_settings; v_existing record; v_active int;
begin
  select * into r from app.facility_resources where id = p_resource;
  if not found or not r.is_online_bookable or r.status <> 'active' then raise exception 'resource not found' using errcode = 'AW023'; end if;
  c := app_private.portal_customer(r.organization_id);
  if c.phone is null then raise exception 'add your phone number first' using errcode = '22023'; end if;
  select * into s from app.portal_settings where organization_id = r.organization_id;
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
     and b.status in ('held','pending_payment','confirmed') and lower(b.period) > now();
  if v_active >= s.max_active then raise exception 'you already have % upcoming bookings', v_active using errcode = 'AW115'; end if;
  perform set_config('app.audit_reason', 'customer portal booking', true);
  return app_private.create_booking_core(p_resource, p_start, p_end, 'customer', 'online', 'confirmed', null, p_idempotency_key,
                                         c.full_name, c.phone, nullif(left(trim(coalesce(p_notes, '')), 500), ''), null, null, false, c.is_demo);
end $$;

create or replace function app.portal_bookings(p_org uuid)
returns table (id uuid, reference text, status text, resource_en text, resource_ar text, starts_at timestamptz, ends_at timestamptz,
               price_minor bigint, paid_minor bigint, currency char(3), channel text, can_cancel boolean)
language plpgsql stable security definer set search_path = '' as $$
declare c app.customers := app_private.portal_customer(p_org); s app.portal_settings;
begin
  select * into s from app.portal_settings where organization_id = p_org;
  return query
    select b.id, b.reference,
           case when b.status in ('held','pending_payment') and b.hold_expires_at <= now() then 'expired' else b.status end,
           r.name_en, r.name_ar, lower(b.period), upper(b.period), b.price_total_minor,
           coalesce((select sum(p.amount_minor) from app.payments p where p.booking_id = b.id and p.status = 'recorded'), 0)::bigint,
           b.currency, b.channel,
           b.status in ('held','pending_payment','confirmed') and lower(b.period) > now() + make_interval(hours => s.cancel_hours)
             and not exists (select 1 from app.payments p where p.booking_id = b.id and p.status = 'recorded')
      from app.bookings b join app.facility_resources r on r.id = b.resource_id
     where b.organization_id = p_org and b.contact_phone = c.phone and b.kind = 'customer'
     order by lower(b.period) desc limit 200;
end $$;

create or replace function app.portal_cancel(p_booking uuid, p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare b app.bookings; c app.customers; s app.portal_settings;
begin
  select * into b from app.bookings where id = p_booking for update;
  if not found then raise exception 'booking not found' using errcode = 'AW023'; end if;
  c := app_private.portal_customer(b.organization_id);
  if b.contact_phone is distinct from c.phone or b.kind <> 'customer' then raise exception 'booking not found' using errcode = 'AW023'; end if;
  select * into s from app.portal_settings where organization_id = b.organization_id;
  if b.status not in ('held','pending_payment','confirmed') then raise exception 'cannot cancel a % booking', b.status using errcode = 'AW020'; end if;
  if lower(b.period) <= now() + make_interval(hours => s.cancel_hours) then
    raise exception 'too late to cancel online — please contact reception' using errcode = 'AW116';
  end if;
  if exists (select 1 from app.payments p where p.booking_id = b.id and p.status = 'recorded') then
    raise exception 'paid bookings are cancelled by reception (refund)' using errcode = 'AW116';
  end if;
  perform app_private.cancel_booking_core(b.id, coalesce(nullif(trim(p_reason), ''), 'Cancelled by the customer online'));
  return b.id;
end $$;

create or replace function app.portal_invoices(p_org uuid)
returns table (id uuid, number text, issue_date date, total_minor bigint, vat_minor bigint, currency char(3), status text, booking_reference text)
language plpgsql stable security definer set search_path = '' as $$
declare c app.customers := app_private.portal_customer(p_org);
begin
  return query
    select i.id, i.number, i.issue_date, i.total_minor, i.vat_minor, i.currency, i.status, b.reference
      from app.invoices i left join app.bookings b on b.id = i.booking_id
     where i.organization_id = p_org and i.status <> 'draft'
       and (i.customer_id = c.id or (i.booking_id is not null and b.contact_phone = c.phone))
     order by i.issue_date desc limit 200;
end $$;

-- Staff: portal settings (organization.settings).
create or replace function app.set_portal_settings(p_org uuid, p_enabled boolean, p_booking_days int, p_max_active int, p_cancel_hours int,
  p_welcome_en text, p_welcome_ar text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app_private.require_permission(p_org, 'organization.settings');
  insert into app.portal_settings (organization_id, enabled, booking_days, max_active, cancel_hours, welcome_en, welcome_ar)
  values (p_org, p_enabled, p_booking_days, p_max_active, p_cancel_hours, nullif(trim(p_welcome_en), ''), nullif(trim(p_welcome_ar), ''))
  on conflict (organization_id) do update set enabled = excluded.enabled, booking_days = excluded.booking_days,
    max_active = excluded.max_active, cancel_hours = excluded.cancel_hours, welcome_en = excluded.welcome_en, welcome_ar = excluded.welcome_ar;
end $$;

revoke all on function app_private.availability_core(uuid, date, text) from public, anon, authenticated;
revoke all on function app_private.cancel_booking_core(uuid, text) from public, anon, authenticated;
revoke all on function app_private.portal_customer(uuid) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['app.portal_status()', 'app.portal_join(uuid, text, text, boolean)', 'app.portal_me(uuid)',
    'app.portal_update_me(uuid, text, text, boolean)', 'app.portal_resources(uuid)', 'app.portal_availability(uuid, date)',
    'app.portal_book(uuid, timestamptz, timestamptz, text, text)', 'app.portal_bookings(uuid)', 'app.portal_cancel(uuid, text)',
    'app.portal_invoices(uuid)', 'app.set_portal_settings(uuid, boolean, int, int, int, text, text)'] loop
    execute 'revoke all on function ' || f || ' from public, anon';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
