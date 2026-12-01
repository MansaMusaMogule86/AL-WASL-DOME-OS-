-- =============================================================================
-- D-061: service requests — extras a customer / guest / organizer asks for with a party, event, game or booking
-- (drinks packages, speakers, DJ, decorations, cake, extra chairs…), and the staff queue that handles them.
--   * Catalogue = products marked "requestable" (new kind 'service' for things that are not stocked goods or rentals).
--     A requestable item has a fixed VAT-inclusive price or is "price on request" (staff quote it), and an optional notice
--     period (hours before the start). A request can also be a free-text item that is not in the catalogue.
--   * A request belongs to exactly one of: party, event, game, booking. Status: requested → confirmed (with the agreed
--     unit price) / declined (reason) → delivered; requested / confirmed → cancelled. Staff record requests
--     (bookings.create or sports.manage) and decide them (bookings.modify or sports.manage). Organizers request extras
--     for THEIR games through the organizer portal and may cancel them while still requested.
--   * Charging: a confirmed / delivered request with a price is charged once as a point-of-sale sale linked to the booking
--     (pos.sell); the booking's own price is never changed (booking engine untouched). Free-text items are sold as text lines.
-- =============================================================================

alter table app.products drop constraint products_kind_check;
alter table app.products add constraint products_kind_check check (kind in ('addon','good','service'));
alter table app.products add column requestable boolean not null default false,
  add column price_on_request boolean not null default false,
  add column lead_time_hours int check (lead_time_hours is null or lead_time_hours between 0 and 720),
  add column description text check (description is null or length(description) <= 500);
alter table app.products add constraint products_service_no_stock check (kind <> 'service' or not track_stock);
grant insert (requestable, price_on_request, lead_time_hours, description) on app.products to authenticated;
grant update (requestable, price_on_request, lead_time_hours, description) on app.products to authenticated;

-- POS lines may be free-text items (from service requests that are not in the catalogue).
alter table app.pos_sale_lines alter column product_id drop not null;

create table app.service_requests (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references app.organizations(id),
  party_id         uuid,
  event_id         uuid,
  game_id          uuid,
  booking_id       uuid,
  product_id       uuid,
  item_name        text not null check (length(trim(item_name)) between 2 and 120),
  quantity         int not null check (quantity between 1 and 1000),
  unit_price_minor bigint check (unit_price_minor is null or unit_price_minor between 0 and 100000000),
  notes            text check (notes is null or length(notes) <= 1000),
  needed_at        timestamptz not null,
  status           text not null default 'requested' check (status in ('requested','confirmed','declined','delivered','cancelled')),
  source           text not null check (source in ('staff','organizer')),
  decision_note    text check (decision_note is null or length(decision_note) <= 500),
  requested_by     uuid,
  decided_by       uuid,
  decided_at       timestamptz,
  delivered_at     timestamptz,
  sale_id          uuid,
  is_demo          boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, party_id) references app.parties(organization_id, id),
  foreign key (organization_id, event_id) references app.events(organization_id, id),
  foreign key (organization_id, game_id) references app.games(organization_id, id),
  foreign key (organization_id, booking_id) references app.bookings(organization_id, id),
  foreign key (organization_id, product_id) references app.products(organization_id, id),
  foreign key (organization_id, sale_id) references app.pos_sales(organization_id, id),
  check (num_nonnulls(party_id, event_id, game_id, booking_id) = 1),
  check (status <> 'declined' or decision_note is not null),
  check ((status = 'delivered') = (delivered_at is not null))
);
create index service_requests_queue_idx on app.service_requests (organization_id, needed_at);

alter table app.service_requests enable row level security;
alter table app.service_requests force row level security;
revoke all on app.service_requests from public, anon, authenticated;
grant select on app.service_requests to authenticated;
create policy service_requests_select on app.service_requests for select to authenticated
  using (app_private.has_permission(organization_id, 'bookings.read') or app_private.has_permission(organization_id, 'sports.read')
         or (app_private.has_permission(organization_id, 'organizer.portal')
             and exists (select 1 from app.games g where g.id = service_requests.game_id and g.organizer_user_id = app_private.current_user_id())));
create trigger audit_service_requests after insert or update or delete on app.service_requests for each row execute function app_private.audit_row();
create trigger service_requests_touch before update on app.service_requests for each row execute function app_private.touch_updated_at();
create trigger service_requests_demo_flag before insert on app.service_requests for each row execute function app_private.force_demo_in_demo_org();

-- Requests are never deleted; a charged request is frozen.
create or replace function app_private.guard_service_requests()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'requests are cancelled, not deleted' using errcode = 'AW070'; end if;
  if old.sale_id is not null and (new.status <> old.status or new.unit_price_minor is distinct from old.unit_price_minor or new.quantity <> old.quantity) then
    raise exception 'a charged request cannot be changed' using errcode = 'AW070';
  end if;
  return new;
end $$;
create trigger service_requests_guard before update or delete on app.service_requests for each row execute function app_private.guard_service_requests();

-- p_kind: 'party' | 'event' | 'game' | 'booking'. Free-text item when p_product is null (p_item_name required).
create or replace function app.request_service(p_org uuid, p_kind text, p_target uuid, p_product uuid, p_item_name text, p_quantity int, p_notes text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_start timestamptz; v_status text; pr app.products; v_source text := 'staff'; v_id uuid; v_owner uuid;
begin
  if p_kind = 'game' then
    select g.starts_at, g.status, g.organizer_user_id into v_start, v_status, v_owner from app.games g where g.id = p_target and g.organization_id = p_org;
  elsif p_kind = 'party' then
    select p.starts_at, p.status into v_start, v_status from app.parties p where p.id = p_target and p.organization_id = p_org;
  elsif p_kind = 'event' then
    select e.starts_at, e.status into v_start, v_status from app.events e where e.id = p_target and e.organization_id = p_org;
  elsif p_kind = 'booking' then
    select lower(b.period), b.status into v_start, v_status from app.bookings b where b.id = p_target and b.organization_id = p_org;
  else
    raise exception 'unknown target' using errcode = '22023';
  end if;
  if v_start is null then raise exception 'not found' using errcode = 'AW023'; end if;
  if app_private.has_permission(p_org, 'bookings.create') or app_private.has_permission(p_org, 'sports.manage') then
    v_source := 'staff';
  elsif p_kind = 'game' and v_owner = app_private.current_user_id() and app_private.has_permission(p_org, 'organizer.portal') then
    v_source := 'organizer';
  else
    raise exception 'permission denied: service requests' using errcode = '42501';
  end if;
  if v_status in ('cancelled','expired','completed','no_show') then
    raise exception 'this is cancelled or already over' using errcode = 'AW091';
  end if;
  if v_start < now() - interval '1 hour' then raise exception 'this has already started' using errcode = 'AW091'; end if;
  if p_quantity is null or p_quantity < 1 or p_quantity > 1000 then raise exception 'bad quantity' using errcode = '22023'; end if;
  if p_product is not null then
    select * into pr from app.products where id = p_product and organization_id = p_org;
    if not found or not pr.active or not pr.requestable then raise exception 'item not available' using errcode = 'AW023'; end if;
    if pr.lead_time_hours is not null and v_start < now() + make_interval(hours => pr.lead_time_hours) then
      raise exception 'too late to request this item' using errcode = 'AW110';
    end if;
  elsif v_source = 'organizer' then
    raise exception 'choose an item from the list' using errcode = '22023';   -- free text is for staff only
  end if;
  insert into app.service_requests (organization_id, party_id, event_id, game_id, booking_id, product_id, item_name, quantity, unit_price_minor,
                                    notes, needed_at, source, requested_by)
  values (p_org, case when p_kind = 'party' then p_target end, case when p_kind = 'event' then p_target end,
          case when p_kind = 'game' then p_target end, case when p_kind = 'booking' then p_target end, pr.id,
          coalesce(pr.name_en, trim(p_item_name)), p_quantity, case when pr.id is not null and not pr.price_on_request then pr.price_minor end,
          nullif(trim(p_notes), ''), v_start, v_source, app_private.current_user_id())
  returning id into v_id;
  return v_id;
end $$;

-- Staff decision: confirm (optionally with the agreed unit price), decline (reason), deliver, cancel.
-- The organizer who made a request may cancel it while it is still requested.
create or replace function app.update_service_request(p_request uuid, p_status text, p_note text, p_unit_price_minor bigint)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r app.service_requests; v_staff boolean; v_ok boolean;
begin
  select * into r from app.service_requests where id = p_request for update;
  if not found then raise exception 'request not found' using errcode = 'AW023'; end if;
  v_staff := app_private.has_permission(r.organization_id, 'bookings.modify') or app_private.has_permission(r.organization_id, 'sports.manage');
  if not v_staff and not (p_status = 'cancelled' and r.status = 'requested' and r.requested_by = app_private.current_user_id()
                          and app_private.has_permission(r.organization_id, 'organizer.portal')) then
    raise exception 'permission denied: service requests' using errcode = '42501';
  end if;
  v_ok := case p_status
    when 'confirmed' then r.status in ('requested','declined')
    when 'declined'  then r.status in ('requested','confirmed')
    when 'delivered' then r.status = 'confirmed'
    when 'cancelled' then r.status in ('requested','confirmed')
    else false end;
  if not v_ok then raise exception 'cannot change this request from % to %', r.status, p_status using errcode = 'AW020'; end if;
  if p_status = 'declined' then perform app_private.require_reason(p_note); end if;
  if p_unit_price_minor is not null and (p_unit_price_minor < 0 or p_status <> 'confirmed') then raise exception 'bad price' using errcode = '22023'; end if;
  update app.service_requests
     set status = p_status, decision_note = coalesce(nullif(trim(p_note), ''), decision_note),
         unit_price_minor = coalesce(p_unit_price_minor, unit_price_minor),
         decided_by = app_private.current_user_id(), decided_at = now(),
         delivered_at = case when p_status = 'delivered' then now() end
   where id = r.id;
  return r.id;
end $$;

-- Charges a confirmed / delivered priced request once, as a POS sale (+ receipt) linked to the underlying booking.
create or replace function app.charge_service_request(p_request uuid, p_method text, p_payment_reference text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r app.service_requests; v_booking uuid; v_customer uuid; v_phone text; v_sale uuid; v_bp smallint; v_total bigint; v_vat bigint;
        v_today date := app_private.dubai_today();
begin
  select * into r from app.service_requests where id = p_request for update;
  if not found then raise exception 'request not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(r.organization_id, 'pos.sell');
  if r.status not in ('confirmed','delivered') then raise exception 'only confirmed requests can be charged' using errcode = 'AW020'; end if;
  if r.sale_id is not null then raise exception 'already charged' using errcode = '23505'; end if;
  if r.unit_price_minor is null then raise exception 'set the price first' using errcode = 'AW071'; end if;
  if p_method not in ('cash','card_terminal','bank_transfer','other') then raise exception 'bad method' using errcode = '22023'; end if;
  v_booking := coalesce(r.booking_id, (select booking_id from app.parties where id = r.party_id), (select booking_id from app.games where id = r.game_id),
                        (select booking_id from app.event_resources where event_id = r.event_id order by created_at limit 1));
  select contact_phone into v_phone from app.bookings where id = v_booking;
  select id into v_customer from app.customers where organization_id = r.organization_id and phone = v_phone;
  v_bp := app_private.org_vat_bp(r.organization_id);
  v_total := r.quantity::bigint * r.unit_price_minor;
  v_vat := (v_total * v_bp * 2 + (10000 + v_bp)) / (2 * (10000 + v_bp));
  insert into app.pos_sales (organization_id, number, booking_id, customer_id, total_minor, vat_minor, created_by)
  values (r.organization_id, app_private.next_document_number(r.organization_id, 'sale', v_today), v_booking, v_customer, v_total, v_vat,
          app_private.current_user_id())
  returning id into v_sale;
  insert into app.pos_sale_lines (organization_id, sale_id, product_id, description, quantity, unit_price_minor, vat_rate_bp, total_minor, vat_minor)
  values (r.organization_id, v_sale, r.product_id, r.item_name, r.quantity, r.unit_price_minor, v_bp, v_total, v_vat);
  if v_total > 0 then
    insert into app.payments (organization_id, sale_id, customer_id, receipt_number, method, amount_minor, received_on, reference, created_by)
    values (r.organization_id, v_sale, v_customer, app_private.next_document_number(r.organization_id, 'receipt', v_today), p_method, v_total, v_today,
            nullif(trim(p_payment_reference), ''), app_private.current_user_id());
  end if;
  update app.service_requests set sale_id = v_sale where id = r.id;
  return v_sale;
end $$;

do $$
declare f text;
begin
  foreach f in array array['app.request_service(uuid, text, uuid, uuid, text, int, text)', 'app.update_service_request(uuid, text, text, bigint)',
    'app.charge_service_request(uuid, text, text)'] loop
    execute 'revoke all on function ' || f || ' from public, anon';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
