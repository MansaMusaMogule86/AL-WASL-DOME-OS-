-- =============================================================================
-- D-058 (part 5): affiliate payouts.
--   * A payout bundles an affiliate's APPROVED commissions (earned up to a month end). No money moves through the app:
--     staff make the transfer themselves and record it here (no payment provider, D-010).
--   * Two-person rule (spec §6): two DIFFERENT staff with payouts.approve must approve before it can be marked paid.
--   * Never paid twice: a commission sits in at most one live payout (unique index on active items).
--   * Minimum payout (default AED 100, per organization): smaller balances roll over to the next month.
--   * Statuses: draft → approved (after 2 approvals) → paid; draft/approved → cancelled (items released).
--   * Numbered PAY-YYYY-NNNNN (gap-free, shared numbering table of D-055).
-- =============================================================================

alter table app.document_sequences drop constraint document_sequences_doc_type_check;
alter table app.document_sequences add constraint document_sequences_doc_type_check
  check (doc_type in ('invoice','credit_note','receipt','payout'));

create or replace function app_private.next_document_number(p_org uuid, p_type text, p_date date)
returns text language plpgsql security definer set search_path = '' as $$
declare v_year int := extract(year from p_date)::int; v_n int; v_prefix text;
begin
  insert into app.document_sequences (organization_id, doc_type, year) values (p_org, p_type, v_year)
  on conflict do nothing;
  update app.document_sequences set next_value = next_value + 1
   where organization_id = p_org and doc_type = p_type and year = v_year
  returning next_value - 1 into v_n;
  select case p_type when 'invoice' then coalesce(s.invoice_prefix, 'INV')
                     when 'receipt' then coalesce(s.receipt_prefix, 'RCT')
                     when 'payout' then 'PAY' else 'CN' end
    into v_prefix from app.organization_settings s where s.organization_id = p_org;
  return coalesce(v_prefix, case p_type when 'invoice' then 'INV' when 'receipt' then 'RCT' when 'payout' then 'PAY' else 'CN' end)
         || '-' || v_year || '-' || lpad(v_n::text, 5, '0');
end $$;

create table app.affiliate_settings (
  organization_id  uuid primary key references app.organizations(id),
  min_payout_minor bigint not null default 10000 check (min_payout_minor between 0 and 100000000),
  updated_at       timestamptz not null default now()
);

create table app.affiliate_payouts (
  id                 uuid primary key default gen_random_uuid(),
  organization_id    uuid not null references app.organizations(id),
  number             text not null check (number ~ '^[A-Z]{2,5}-[0-9]{4}-[0-9]{5}$'),
  affiliate_id       uuid not null,
  period_end         date not null,
  total_minor        bigint not null check (total_minor > 0),
  currency           char(3) not null default 'AED' check (currency ~ '^[A-Z]{3}$'),
  status             text not null default 'draft' check (status in ('draft','approved','paid','cancelled')),
  created_by         uuid not null,
  first_approved_by  uuid,
  first_approved_at  timestamptz,
  second_approved_by uuid,
  second_approved_at timestamptz,
  paid_on            date,
  paid_method        text check (paid_method in ('bank_transfer','cash','cheque','other')),
  paid_reference     text check (paid_reference is null or length(paid_reference) <= 120),
  paid_by            uuid,
  cancelled_reason   text check (cancelled_reason is null or length(cancelled_reason) <= 500),
  is_demo            boolean not null default false,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, number),
  foreign key (organization_id, affiliate_id) references app.affiliates(organization_id, id),
  check (second_approved_by is null or (first_approved_by is not null and second_approved_by <> first_approved_by)),
  check (status not in ('approved','paid') or second_approved_by is not null),
  check ((status = 'paid') = (paid_on is not null and paid_method is not null)),
  check ((status = 'cancelled') = (cancelled_reason is not null))
);
create index affiliate_payouts_affiliate_idx on app.affiliate_payouts (organization_id, affiliate_id, created_at desc);

create table app.affiliate_payout_items (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  payout_id       uuid not null,
  commission_id   uuid not null,
  amount_minor    bigint not null check (amount_minor > 0),
  active          boolean not null default true,
  is_demo         boolean not null default false,
  created_at      timestamptz not null default now(),
  unique (organization_id, id),
  unique (payout_id, commission_id),
  foreign key (organization_id, payout_id) references app.affiliate_payouts(organization_id, id),
  foreign key (organization_id, commission_id) references app.commissions(organization_id, id)
);
-- The "never paid twice" guarantee: one live payout per commission.
create unique index affiliate_payout_items_one_live on app.affiliate_payout_items (commission_id) where active;

-- Items are written only by the functions; the only change allowed is releasing them (active → false) on cancel.
create or replace function app_private.payout_item_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' or new.amount_minor <> old.amount_minor or new.commission_id <> old.commission_id
     or new.payout_id <> old.payout_id or (new.active and not old.active) then
    raise exception 'payout items are immutable' using errcode = 'AW070';
  end if;
  return new;
end $$;
create trigger affiliate_payout_items_guard before update or delete on app.affiliate_payout_items
  for each row execute function app_private.payout_item_guard();

create or replace function app_private.payout_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'payouts are never deleted' using errcode = 'AW070'; end if;
  if old.status in ('paid','cancelled') then raise exception 'paid or cancelled payouts are immutable' using errcode = 'AW070'; end if;
  if new.total_minor <> old.total_minor or new.affiliate_id <> old.affiliate_id or new.number <> old.number then
    raise exception 'payout totals are immutable' using errcode = 'AW070';
  end if;
  return new;
end $$;
create trigger affiliate_payouts_guard before update or delete on app.affiliate_payouts
  for each row execute function app_private.payout_guard();

do $$
declare t text;
begin
  foreach t in array array['affiliate_settings','affiliate_payouts','affiliate_payout_items'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
    execute format('grant select on app.%I to authenticated', t);
    execute format('create policy %I on app.%I for select to authenticated using (app_private.has_permission(organization_id, %L))', t || '_select', t, 'affiliates.read');
    execute format('create trigger %I after insert or update or delete on app.%I for each row execute function app_private.audit_row()', 'audit_' || t, t);
    if t <> 'affiliate_settings' then
      execute format('create trigger %I before insert on app.%I for each row execute function app_private.force_demo_in_demo_org()', t || '_demo_flag', t);
    end if;
  end loop;
end $$;
create trigger affiliate_payouts_touch before update on app.affiliate_payouts for each row execute function app_private.touch_updated_at();
create trigger affiliate_settings_touch before update on app.affiliate_settings for each row execute function app_private.touch_updated_at();

create or replace function app_private.min_payout(p_org uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce((select min_payout_minor from app.affiliate_settings where organization_id = p_org), 10000)
$$;

create or replace function app.set_min_payout(p_org uuid, p_minor bigint)
returns bigint language plpgsql security definer set search_path = '' as $$
begin
  perform app_private.require_permission(p_org, 'payouts.approve');
  if p_minor is null or p_minor < 0 or p_minor > 100000000 then raise exception 'invalid amount' using errcode = 'AW073'; end if;
  insert into app.affiliate_settings (organization_id, min_payout_minor) values (p_org, p_minor)
  on conflict (organization_id) do update set min_payout_minor = excluded.min_payout_minor;
  return p_minor;
end $$;

-- Draft payout for one affiliate: every approved, not-yet-included commission earned up to p_period_end.
create or replace function app.create_affiliate_payout(p_org uuid, p_affiliate uuid, p_period_end date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare a app.affiliates; v_total bigint; v_id uuid; v_today date := (now() at time zone 'Asia/Dubai')::date;
begin
  perform app_private.require_permission(p_org, 'payouts.request');
  select * into a from app.affiliates where id = p_affiliate and organization_id = p_org for update;  -- one payout run at a time
  if not found then raise exception 'affiliate not found' using errcode = 'AW023'; end if;
  if p_period_end is null or p_period_end > v_today then raise exception 'the period must end today or earlier' using errcode = '22023'; end if;
  select coalesce(sum(app_private.commission_effective(c.id)), 0) into v_total
    from app.commissions c
   where c.affiliate_id = a.id and c.status = 'approved' and c.earned_on <= p_period_end
     and not exists (select 1 from app.affiliate_payout_items i where i.commission_id = c.id and i.active);
  if v_total <= 0 then raise exception 'nothing approved to pay' using errcode = 'AW094'; end if;
  if v_total < app_private.min_payout(p_org) then raise exception 'below the minimum payout' using errcode = 'AW095'; end if;
  insert into app.affiliate_payouts (organization_id, number, affiliate_id, period_end, total_minor, created_by)
  values (p_org, app_private.next_document_number(p_org, 'payout', v_today), a.id, p_period_end, v_total, app_private.current_user_id())
  returning id into v_id;
  insert into app.affiliate_payout_items (organization_id, payout_id, commission_id, amount_minor)
  select p_org, v_id, c.id, app_private.commission_effective(c.id)
    from app.commissions c
   where c.affiliate_id = a.id and c.status = 'approved' and c.earned_on <= p_period_end
     and app_private.commission_effective(c.id) > 0
     and not exists (select 1 from app.affiliate_payout_items i where i.commission_id = c.id and i.active);
  return v_id;
end $$;

-- Month-end run: a draft for every active affiliate whose approved balance reaches the minimum. Returns the count.
create or replace function app.prepare_monthly_payouts(p_org uuid, p_period_end date)
returns int language plpgsql security definer set search_path = '' as $$
declare r record; n int := 0;
begin
  perform app_private.require_permission(p_org, 'payouts.request');
  for r in
    select c.affiliate_id, sum(app_private.commission_effective(c.id)) as total
      from app.commissions c join app.affiliates a on a.id = c.affiliate_id and a.status = 'active'
     where c.organization_id = p_org and c.status = 'approved' and c.earned_on <= p_period_end
       and not exists (select 1 from app.affiliate_payout_items i where i.commission_id = c.id and i.active)
     group by c.affiliate_id
    having sum(app_private.commission_effective(c.id)) >= greatest(app_private.min_payout(p_org), 1)
  loop
    perform app.create_affiliate_payout(p_org, r.affiliate_id, p_period_end);
    n := n + 1;
  end loop;
  return n;
end $$;

-- Approval: first approver, then a DIFFERENT second approver; the second approval makes it payable.
create or replace function app.approve_affiliate_payout(p_payout uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare p app.affiliate_payouts; me uuid := app_private.current_user_id();
begin
  select * into p from app.affiliate_payouts where id = p_payout for update;
  if not found then raise exception 'payout not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(p.organization_id, 'payouts.approve');
  if p.status <> 'draft' then raise exception 'only draft payouts can be approved' using errcode = 'AW020'; end if;
  if p.first_approved_by is null then
    update app.affiliate_payouts set first_approved_by = me, first_approved_at = now() where id = p.id;
    return 'first';
  end if;
  if p.first_approved_by = me then raise exception 'a second, different person must approve' using errcode = 'AW096'; end if;
  update app.affiliate_payouts set second_approved_by = me, second_approved_at = now(), status = 'approved' where id = p.id;
  return 'approved';
end $$;

-- Records the transfer made outside the app; the payout's commissions become paid.
create or replace function app.mark_affiliate_payout_paid(p_payout uuid, p_method text, p_reference text, p_paid_on date)
returns uuid language plpgsql security definer set search_path = '' as $$
declare p app.affiliate_payouts;
begin
  select * into p from app.affiliate_payouts where id = p_payout for update;
  if not found then raise exception 'payout not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(p.organization_id, 'payouts.approve');
  if p.status <> 'approved' then raise exception 'the payout needs both approvals first' using errcode = 'AW020'; end if;
  if p_paid_on is null or p_paid_on > (now() at time zone 'Asia/Dubai')::date then raise exception 'invalid payment date' using errcode = '22023'; end if;
  update app.affiliate_payouts set status = 'paid', paid_method = p_method, paid_reference = nullif(trim(p_reference), ''), paid_on = p_paid_on,
         paid_by = app_private.current_user_id() where id = p.id;
  update app.commissions c set status = 'paid' from app.affiliate_payout_items i
   where i.payout_id = p.id and i.active and c.id = i.commission_id;
  return p.id;
end $$;

create or replace function app.cancel_affiliate_payout(p_payout uuid, p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare p app.affiliate_payouts;
begin
  select * into p from app.affiliate_payouts where id = p_payout for update;
  if not found then raise exception 'payout not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(p.organization_id, 'payouts.request');
  perform app_private.require_reason(p_reason);
  if p.status not in ('draft','approved') then raise exception 'paid payouts cannot be cancelled' using errcode = 'AW020'; end if;
  update app.affiliate_payout_items set active = false where payout_id = p.id;
  update app.affiliate_payouts set status = 'cancelled', cancelled_reason = trim(p_reason) where id = p.id;
  return p.id;
end $$;

-- Commissions inside a live payout can no longer be rejected or adjusted (release the payout first).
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
    if exists (select 1 from app.affiliate_payout_items i where i.commission_id = c.id and i.active) then
      raise exception 'the commission is in a payout' using errcode = 'AW097';
    end if;
    perform app_private.require_reason(p_reason);
    update app.commissions set status = 'rejected', rejected_reason = trim(p_reason), decided_by = app_private.current_user_id(),
           decided_at = coalesce(decided_at, now()) where id = c.id;
  end if;
  return c.id;
end $$;

create or replace function app.adjust_commission(p_commission uuid, p_amount_minor bigint, p_reason text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare c app.commissions; v_eff bigint;
begin
  select * into c from app.commissions where id = p_commission for update;
  if not found then raise exception 'commission not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(c.organization_id, 'commissions.approve');
  perform app_private.require_reason(p_reason);
  if c.status not in ('pending','approved') then raise exception 'paid or rejected commissions cannot be adjusted' using errcode = 'AW070'; end if;
  if exists (select 1 from app.affiliate_payout_items i where i.commission_id = c.id and i.active) then
    raise exception 'the commission is in a payout' using errcode = 'AW097';
  end if;
  if p_amount_minor is null or p_amount_minor = 0 or abs(p_amount_minor) > 100000000 then raise exception 'invalid amount' using errcode = 'AW073'; end if;
  v_eff := app_private.commission_effective(c.id);
  if v_eff + p_amount_minor < 0 then raise exception 'the commission cannot go below zero' using errcode = 'AW073'; end if;
  insert into app.commission_adjustments (organization_id, commission_id, amount_minor, reason, created_by)
  values (c.organization_id, c.id, p_amount_minor, trim(p_reason), app_private.current_user_id());
  return v_eff + p_amount_minor;
end $$;

revoke all on function app_private.min_payout(uuid) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['app.set_min_payout(uuid, bigint)', 'app.create_affiliate_payout(uuid, uuid, date)',
    'app.prepare_monthly_payouts(uuid, date)', 'app.approve_affiliate_payout(uuid)',
    'app.mark_affiliate_payout_paid(uuid, text, text, date)', 'app.cancel_affiliate_payout(uuid, text)',
    'app.decide_commission(uuid, boolean, text)', 'app.adjust_commission(uuid, bigint, text)'] loop
    execute 'revoke all on function ' || f || ' from public, anon';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
