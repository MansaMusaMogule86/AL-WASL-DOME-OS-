-- =============================================================================
-- D-059 (part 3): promotions — real, time-boxed price changes through the booking engine.
--   * A promotion targets pitches (resources), weekdays, a time window and a date range, with either a percentage off
--     the normal price or a fixed promotional price per slot.
--   * It is materialised as pricing rules (pricing_rules.promotion_id) at the base rule's priority + 100, one per
--     overlapping base rule, clipped to the promotion's days / hours / dates. The engine already picks the highest
--     priority rule, so quotes and new bookings get the promotional price automatically (existing bookings keep theirs).
--   * Two promotions on the same slot collide on the same priority ⇒ the existing tie guard refuses it (AW030).
--   * Ending a promotion deactivates its rules. Requires pricing.manage (it changes prices).
-- =============================================================================

create table app.promotions (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  name            text not null check (length(trim(name)) between 2 and 120),
  kind            text not null check (kind in ('percent','price')),
  percent_bps     int check (percent_bps between 1 and 9000),
  price_minor     bigint check (price_minor between 0 and 100000000),
  weekdays        smallint[] not null check (weekdays <@ array[1,2,3,4,5,6,7]::smallint[] and cardinality(weekdays) > 0),
  start_time      time not null,
  end_time        time not null,
  valid_from      date not null,
  valid_to        date not null,
  resource_ids    uuid[] not null check (cardinality(resource_ids) between 1 and 50),
  status          text not null default 'active' check (status in ('active','ended')),
  ended_at        timestamptz,
  ended_by        uuid,
  end_reason      text check (end_reason is null or length(end_reason) <= 500),
  notes           text check (notes is null or length(notes) <= 1000),
  is_demo         boolean not null default false,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, id),
  check ((kind = 'percent') = (percent_bps is not null and price_minor is null)),
  check ((kind = 'price') = (price_minor is not null and percent_bps is null)),
  check (end_time > start_time or end_time = '00:00'),
  check (valid_to >= valid_from),
  check ((status = 'ended') = (ended_at is not null))
);

alter table app.pricing_rules add column promotion_id uuid, add column promotion_base_rule_id uuid;
alter table app.pricing_rules add constraint pricing_rules_promotion_fk
  foreign key (organization_id, promotion_id) references app.promotions(organization_id, id);
alter table app.pricing_rules add constraint pricing_rules_promotion_base_fk
  foreign key (organization_id, promotion_base_rule_id) references app.pricing_rules(organization_id, id);
alter table app.pricing_rules add constraint pricing_rules_promotion_pair check ((promotion_id is null) = (promotion_base_rule_id is null));
create index pricing_rules_promotion_idx on app.pricing_rules (promotion_id) where promotion_id is not null;

alter table app.promotions enable row level security;
alter table app.promotions force row level security;
revoke all on app.promotions from public, anon, authenticated;
grant select on app.promotions to authenticated;
create policy promotions_select on app.promotions for select to authenticated
  using (app_private.has_permission(organization_id, 'marketing.read') or app_private.has_permission(organization_id, 'pricing.manage'));
create trigger audit_promotions after insert or update or delete on app.promotions for each row execute function app_private.audit_row();
create trigger promotions_touch before update on app.promotions for each row execute function app_private.touch_updated_at();
create trigger promotions_demo_flag before insert on app.promotions for each row execute function app_private.force_demo_in_demo_org();

create or replace function app_private.minutes_of(t time, is_end boolean)
returns int language sql immutable set search_path = '' as $$
  select case when is_end and t = '00:00' then 1440 else (extract(hour from t) * 60 + extract(minute from t))::int end
$$;

create or replace function app.create_promotion(p_org uuid, p_name text, p_kind text, p_percent_bps int, p_price_minor bigint,
  p_weekdays smallint[], p_start time, p_end time, p_from date, p_to date, p_resources uuid[], p_notes text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_demo boolean; r record; v_lo int; v_hi int; v_days smallint[]; v_from date; v_to date; v_price bigint; v_n int := 0;
        ps int := app_private.minutes_of(p_start, false); pe int := app_private.minutes_of(p_end, true);
begin
  perform app_private.require_permission(p_org, 'pricing.manage');
  perform app_private.require_permission(p_org, 'marketing.manage');
  if p_to < (now() at time zone 'Asia/Dubai')::date then raise exception 'the promotion would already be over' using errcode = '22023'; end if;
  if exists (select 1 from unnest(p_resources) x where not exists (select 1 from app.facility_resources f where f.id = x and f.organization_id = p_org)) then
    raise exception 'unknown pitch' using errcode = 'AW023';
  end if;
  select is_demo into v_demo from app.organizations where id = p_org;
  insert into app.promotions (organization_id, name, kind, percent_bps, price_minor, weekdays, start_time, end_time, valid_from, valid_to,
                              resource_ids, notes, created_by)
  values (p_org, trim(p_name), p_kind, case when p_kind = 'percent' then p_percent_bps end, case when p_kind = 'price' then p_price_minor end,
          p_weekdays, p_start, p_end, p_from, p_to, p_resources, nullif(trim(p_notes), ''), app_private.current_user_id())
  returning id into v_id;

  for r in
    select p.* from app.pricing_rules p
     where p.organization_id = p_org and p.resource_id = any (p_resources) and p.status = 'active' and p.promotion_id is null
       and p.weekdays && p_weekdays
       and daterange(p.valid_from, coalesce(p.valid_to, 'infinity'::date), '[]') && daterange(p_from, p_to, '[]')
  loop
    v_lo := greatest(app_private.minutes_of(r.start_time, false), ps);
    v_hi := least(app_private.minutes_of(r.end_time, true), pe);
    continue when v_hi <= v_lo;
    select array_agg(d order by d) into v_days from unnest(r.weekdays) d where d = any (p_weekdays);
    v_from := greatest(r.valid_from, p_from);
    v_to := least(coalesce(r.valid_to, p_to), p_to);
    v_price := case when p_kind = 'percent' then (r.price_per_slot_minor * (10000 - p_percent_bps) + 5000) / 10000 else p_price_minor end;
    insert into app.pricing_rules (organization_id, resource_id, name, priority, weekdays, start_time, end_time, valid_from, valid_to, channel,
                                   price_per_slot_minor, currency, tax_inclusive, is_peak, status, is_demo, promotion_id, promotion_base_rule_id)
    values (p_org, r.resource_id, left('Promotion: ' || trim(p_name), 120), r.priority + 100, v_days,
            make_time(v_lo / 60, v_lo % 60, 0), case when v_hi = 1440 then '00:00'::time else make_time(v_hi / 60, v_hi % 60, 0) end,
            v_from, v_to, r.channel, v_price, r.currency, r.tax_inclusive, r.is_peak, 'active', coalesce(v_demo, false), v_id, r.id);
    v_n := v_n + 1;
  end loop;
  if v_n = 0 then raise exception 'the promotion matches no prices' using errcode = 'AW104'; end if;
  return v_id;
end $$;

create or replace function app.end_promotion(p_promotion uuid, p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare p app.promotions;
begin
  select * into p from app.promotions where id = p_promotion for update;
  if not found then raise exception 'promotion not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(p.organization_id, 'pricing.manage');
  perform app_private.require_reason(p_reason);
  if p.status = 'ended' then raise exception 'already ended' using errcode = 'AW020'; end if;
  update app.pricing_rules set status = 'inactive' where promotion_id = p.id;
  update app.promotions set status = 'ended', ended_at = now(), ended_by = app_private.current_user_id(), end_reason = trim(p_reason) where id = p.id;
  return p.id;
end $$;

-- Results per promotion: booked slots at the promotional price (bookings not cancelled / expired), their value and the
-- discount given versus the normal price. Definer so marketing staff see totals without reading every booking.
create or replace function app.promotion_results(p_org uuid)
returns table (promotion_id uuid, bookings int, slots int, revenue_minor bigint, discount_minor bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app_private.require_permission(p_org, 'marketing.read');
  return query
    select pr.promotion_id, count(distinct i.booking_id)::int, coalesce(sum(i.quantity), 0)::int, coalesce(sum(i.total_minor), 0)::bigint,
           coalesce(sum(greatest(base.price_per_slot_minor - i.unit_price_minor, 0) * i.quantity), 0)::bigint
      from app.booking_items i
      join app.pricing_rules pr on pr.id = i.pricing_rule_id and pr.promotion_id is not null
      join app.pricing_rules base on base.id = pr.promotion_base_rule_id
      join app.bookings b on b.id = i.booking_id and b.status not in ('cancelled','expired')
     where i.organization_id = p_org and i.kind = 'slot'
     group by pr.promotion_id;
end $$;

revoke all on function app_private.minutes_of(time, boolean) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['app.create_promotion(uuid, text, text, int, bigint, smallint[], time, time, date, date, uuid[], text)',
    'app.end_promotion(uuid, text)', 'app.promotion_results(uuid)'] loop
    execute 'revoke all on function ' || f || ' from public, anon';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
