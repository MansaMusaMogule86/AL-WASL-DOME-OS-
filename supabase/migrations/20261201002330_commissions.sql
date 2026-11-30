-- =============================================================================
-- D-058 (part 4): the commission ledger.
--   * A commission is created AUTOMATICALLY when a referred booking is completed (played). Customers pay before they
--     play, so a played booking is a paid booking — no waiting period (owner, 2026-12-01).
--   * Amount = the rule version in force on the booking's (Dubai) date, applied to the booking price excluding VAT.
--     The version is stored on the commission forever. Zero-amount results (e.g. below a minimum) create nothing.
--   * One live commission per booking (unique where not rejected) ⇒ never duplicated, even under concurrency.
--   * Lifecycle: pending → approved | rejected; approved → paid (by a payout, migration 2340).
--   * Corrections are append-only adjustments (signed, reason); the effective amount never goes below 0 and a paid
--     commission can no longer be adjusted.
-- =============================================================================

create table app.commissions (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  affiliate_id    uuid not null,
  booking_id      uuid not null,
  link_id         uuid,
  rule_version_id uuid not null,
  base_minor      bigint not null check (base_minor >= 0),
  amount_minor    bigint not null check (amount_minor > 0),
  currency        char(3) not null default 'AED' check (currency ~ '^[A-Z]{3}$'),
  status          text not null default 'pending' check (status in ('pending','approved','rejected','paid')),
  earned_on       date not null,
  decided_by      uuid,
  decided_at      timestamptz,
  rejected_reason text check (rejected_reason is null or length(rejected_reason) <= 500),
  is_demo         boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, affiliate_id) references app.affiliates(organization_id, id),
  foreign key (organization_id, booking_id) references app.bookings(organization_id, id),
  foreign key (organization_id, link_id) references app.affiliate_links(organization_id, id),
  foreign key (organization_id, rule_version_id) references app.commission_rule_versions(organization_id, id),
  check ((status = 'rejected') = (rejected_reason is not null)),
  check ((status = 'pending') = (decided_at is null))
);
create unique index commissions_one_per_booking on app.commissions (booking_id) where status <> 'rejected';
create index commissions_affiliate_idx on app.commissions (organization_id, affiliate_id, earned_on desc);
create index commissions_status_idx on app.commissions (organization_id, status, earned_on desc);

create table app.commission_adjustments (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  commission_id   uuid not null,
  amount_minor    bigint not null check (amount_minor <> 0),
  reason          text not null check (length(trim(reason)) between 3 and 500),
  is_demo         boolean not null default false,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, commission_id) references app.commissions(organization_id, id)
);
create trigger commission_adjustments_immutable before update or delete on app.commission_adjustments
  for each row execute function app_private.immutable_document();

-- Commissions change only through the functions below; amounts and sources never change once created.
create or replace function app_private.commission_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'commissions are never deleted' using errcode = 'AW070'; end if;
  if new.amount_minor <> old.amount_minor or new.base_minor <> old.base_minor or new.booking_id <> old.booking_id
     or new.affiliate_id <> old.affiliate_id or new.rule_version_id <> old.rule_version_id or new.earned_on <> old.earned_on then
    raise exception 'commission amounts are immutable; use an adjustment' using errcode = 'AW070';
  end if;
  if not ((old.status = 'pending' and new.status in ('approved','rejected')) or (old.status = 'approved' and new.status in ('paid','rejected'))
          or (old.status = 'paid' and new.status = 'approved') or old.status = new.status) then
    raise exception 'invalid commission transition % → %', old.status, new.status using errcode = 'AW020';
  end if;
  return new;
end $$;
create trigger commissions_guard before update or delete on app.commissions for each row execute function app_private.commission_guard();

do $$
declare t text;
begin
  foreach t in array array['commissions','commission_adjustments'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
    execute format('grant select on app.%I to authenticated', t);
    execute format('create policy %I on app.%I for select to authenticated using (app_private.has_permission(organization_id, %L))', t || '_select', t, 'affiliates.read');
    execute format('create trigger %I after insert or update or delete on app.%I for each row execute function app_private.audit_row()', 'audit_' || t, t);
    execute format('create trigger %I before insert on app.%I for each row execute function app_private.force_demo_in_demo_org()', t || '_demo_flag', t);
  end loop;
end $$;
create trigger commissions_touch before update on app.commissions for each row execute function app_private.touch_updated_at();

create or replace function app_private.commission_effective(p_commission uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select greatest(0, c.amount_minor + coalesce((select sum(a.amount_minor) from app.commission_adjustments a where a.commission_id = c.id), 0))::bigint
    from app.commissions c where c.id = p_commission
$$;

-- Creates the commission for a referred, completed booking (idempotent: does nothing if one exists or none applies).
create or replace function app_private.accrue_booking_commission(p_booking uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare b app.bookings; r app.booking_referrals; v_on date; v_ver uuid; v_rule app.commission_rule_versions;
        v_base bigint; v_amount bigint; v_id uuid;
begin
  select * into b from app.bookings where id = p_booking;
  if not found or b.status <> 'completed' then return null; end if;
  select * into r from app.booking_referrals where booking_id = b.id;
  if not found then return null; end if;
  if exists (select 1 from app.commissions where booking_id = b.id and status <> 'rejected') then return null; end if;
  v_on := (lower(b.period) at time zone 'Asia/Dubai')::date;
  v_ver := app_private.resolve_commission_version(r.affiliate_id, v_on);
  if v_ver is null then return null; end if;
  select * into v_rule from app.commission_rule_versions where id = v_ver;
  if v_rule.applies_to = 'first_booking' and b.contact_phone is not null and exists (
       select 1 from app.bookings o where o.organization_id = b.organization_id and o.contact_phone = b.contact_phone
          and o.id <> b.id and o.status in ('completed','checked_in','confirmed') and lower(o.period) < lower(b.period)) then
    return null;
  end if;
  select c.base_minor, c.amount_minor into v_base, v_amount from app_private.commission_for(v_ver, b.price_total_minor) c;
  if v_amount <= 0 then return null; end if;
  insert into app.commissions (organization_id, affiliate_id, booking_id, link_id, rule_version_id, base_minor, amount_minor, currency, earned_on)
  values (b.organization_id, r.affiliate_id, b.id, r.link_id, v_ver, v_base, v_amount, b.currency, v_on)
  on conflict (booking_id) where status <> 'rejected' do nothing
  returning id into v_id;
  return v_id;
end $$;

create or replace function app_private.accrue_on_booking_completed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'completed' and old.status is distinct from 'completed' then
    perform app_private.accrue_booking_commission(new.id);
  end if;
  return null;
end $$;
create trigger bookings_accrue_commission after update of status on app.bookings
  for each row execute function app_private.accrue_on_booking_completed();

create or replace function app_private.accrue_on_referral()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform app_private.accrue_booking_commission(new.booking_id);
  return null;
end $$;
create trigger booking_referrals_accrue after insert on app.booking_referrals
  for each row execute function app_private.accrue_on_referral();

-- Referral removal now also handles its commission: refused once approved/paid; a pending one is rejected.
create or replace function app.remove_booking_referral(p_referral uuid, p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r app.booking_referrals; c app.commissions;
begin
  select * into r from app.booking_referrals where id = p_referral for update;
  if not found then raise exception 'referral not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(r.organization_id, 'affiliates.manage');
  perform app_private.require_reason(p_reason);
  select * into c from app.commissions where booking_id = r.booking_id and status <> 'rejected' for update;
  if found then
    if c.status <> 'pending' then raise exception 'the commission is already approved or paid' using errcode = 'AW093'; end if;
    update app.commissions set status = 'rejected', rejected_reason = left('Referral removed: ' || trim(p_reason), 500),
           decided_by = app_private.current_user_id(), decided_at = now() where id = c.id;
  end if;
  delete from app.booking_referrals where id = r.id;
  return r.id;
end $$;

-- Approve or reject one commission.
create or replace function app.decide_commission(p_commission uuid, p_approve boolean, p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare c app.commissions;
begin
  select * into c from app.commissions where id = p_commission for update;
  if not found then raise exception 'commission not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(c.organization_id, 'commissions.approve');
  if p_approve then
    if c.status <> 'pending' then raise exception 'only pending commissions can be approved' using errcode = 'AW020'; end if;
    update app.commissions set status = 'approved', decided_by = app_private.current_user_id(), decided_at = now() where id = c.id;
  else
    if c.status not in ('pending','approved') then raise exception 'this commission cannot be rejected' using errcode = 'AW020'; end if;
    perform app_private.require_reason(p_reason);
    update app.commissions set status = 'rejected', rejected_reason = trim(p_reason), decided_by = app_private.current_user_id(),
           decided_at = coalesce(decided_at, now()) where id = c.id;
  end if;
  return c.id;
end $$;

-- Approve many pending commissions at once (only those of the caller's organization; others are ignored).
create or replace function app.approve_commissions(p_org uuid, p_ids uuid[])
returns int language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  perform app_private.require_permission(p_org, 'commissions.approve');
  with u as (
    update app.commissions set status = 'approved', decided_by = app_private.current_user_id(), decided_at = now()
     where organization_id = p_org and id = any(p_ids) and status = 'pending' returning 1)
  select count(*)::int into n from u;
  return n;
end $$;

-- Signed correction with a reason; not on paid or rejected commissions; never below zero.
create or replace function app.adjust_commission(p_commission uuid, p_amount_minor bigint, p_reason text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare c app.commissions; v_eff bigint;
begin
  select * into c from app.commissions where id = p_commission for update;
  if not found then raise exception 'commission not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(c.organization_id, 'commissions.approve');
  perform app_private.require_reason(p_reason);
  if c.status not in ('pending','approved') then raise exception 'paid or rejected commissions cannot be adjusted' using errcode = 'AW070'; end if;
  if p_amount_minor is null or p_amount_minor = 0 or abs(p_amount_minor) > 100000000 then raise exception 'invalid amount' using errcode = 'AW073'; end if;
  v_eff := app_private.commission_effective(c.id);
  if v_eff + p_amount_minor < 0 then raise exception 'the commission cannot go below zero' using errcode = 'AW073'; end if;
  insert into app.commission_adjustments (organization_id, commission_id, amount_minor, reason, created_by)
  values (c.organization_id, c.id, p_amount_minor, trim(p_reason), app_private.current_user_id());
  return v_eff + p_amount_minor;
end $$;


-- Referred bookings not yet played, with the commission they are expected to earn (for planning; nothing is recorded).
create or replace function app.expected_commissions(p_org uuid)
returns table (booking_id uuid, reference text, starts_at timestamptz, status text, price_minor bigint, affiliate_id uuid,
               affiliate_name text, code text, expected_minor bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app_private.require_permission(p_org, 'affiliates.read');
  return query
  select b.id, b.reference, lower(b.period), b.status, b.price_total_minor, a.id, a.display_name, l.code,
         coalesce((select c.amount_minor from app_private.commission_for(
            app_private.resolve_commission_version(a.id, (lower(b.period) at time zone 'Asia/Dubai')::date), b.price_total_minor) c), 0)
    from app.booking_referrals r join app.bookings b on b.id = r.booking_id join app.affiliates a on a.id = r.affiliate_id
    join app.affiliate_links l on l.id = r.link_id
   where r.organization_id = p_org and b.status in ('held','pending_payment','confirmed','checked_in')
     and app_private.resolve_commission_version(a.id, (lower(b.period) at time zone 'Asia/Dubai')::date) is not null
   order by lower(b.period);
end $$;

-- Ledger view: effective amount (amount + adjustments).
create view app.commission_ledger with (security_invoker = true) as
select c.*, coalesce((select sum(a.amount_minor) from app.commission_adjustments a where a.commission_id = c.id), 0)::bigint as adjustments_minor,
       greatest(0, c.amount_minor + coalesce((select sum(a.amount_minor) from app.commission_adjustments a where a.commission_id = c.id), 0))::bigint as effective_minor
  from app.commissions c;
grant select on app.commission_ledger to authenticated;

revoke all on function app_private.commission_effective(uuid) from public, anon, authenticated;
revoke all on function app_private.accrue_booking_commission(uuid) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['app.decide_commission(uuid, boolean, text)', 'app.approve_commissions(uuid, uuid[])',
    'app.adjust_commission(uuid, bigint, text)', 'app.remove_booking_referral(uuid, text)', 'app.expected_commissions(uuid)'] loop
    execute 'revoke all on function ' || f || ' from public, anon';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;

-- Existing referred bookings that were already played get their commission now.
select app_private.accrue_booking_commission(booking_id) from app.booking_referrals;
