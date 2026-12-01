-- =============================================================================
-- D-060 (part 3): Finance — refunds of recorded payments (money given back at the desk / by transfer; no provider).
--   * A refund is against one payment, never more than what is left of it (payment − refunds not rejected), with a
--     reason, a method and a gap-free number RFD-YYYY-NNNNN.
--   * Above the organization's approval threshold (default AED 500) a refund waits for a DIFFERENT approver
--     (refunds.approve); below it, it completes at once. A pending refund can be rejected with a reason.
--   * When the payment was applied to an invoice, completing the refund issues a credit note for it (the invoice
--     is reduced by the credit note and its paid amount by the refund, so it stays balanced).
--   * A payment with refunds can no longer be reversed (AW107). Refunds are immutable except their approval step.
-- =============================================================================

insert into app.permissions (key, module, description_en, description_ar, is_sensitive) values
  ('refunds.issue',   'finance', 'Request and record refunds of payments', 'طلب المبالغ المستردة وتسجيلها', true),
  ('refunds.approve', 'finance', 'Approve or reject refunds above the approval threshold', 'اعتماد أو رفض المبالغ المستردة فوق حد الاعتماد', true);
insert into app.role_permissions (role_id, permission_key)
select r.id, g.perm from app.roles r
  join (values ('owner','refunds.issue'), ('owner','refunds.approve'), ('manager','refunds.issue'), ('manager','refunds.approve'),
               ('accountant','refunds.issue'), ('accountant','refunds.approve'), ('receptionist','refunds.issue')) as g(role_key, perm)
    on g.role_key = r.key
 where r.organization_id is null;

alter table app.document_sequences drop constraint document_sequences_doc_type_check;
alter table app.document_sequences add constraint document_sequences_doc_type_check
  check (doc_type in ('invoice','credit_note','receipt','payout','refund'));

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
                     when 'payout' then 'PAY' when 'refund' then 'RFD' else 'CN' end
    into v_prefix from app.organization_settings s where s.organization_id = p_org;
  return coalesce(v_prefix, case p_type when 'invoice' then 'INV' when 'receipt' then 'RCT' when 'payout' then 'PAY' when 'refund' then 'RFD' else 'CN' end)
         || '-' || v_year || '-' || lpad(v_n::text, 5, '0');
end $$;

create table app.finance_settings (
  organization_id       uuid primary key references app.organizations(id),
  refund_approval_minor bigint not null default 50000 check (refund_approval_minor between 0 and 100000000),
  updated_by            uuid,
  updated_at            timestamptz not null default now()
);

create table app.refunds (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  number          text not null check (number ~ '^[A-Z0-9-]{1,12}-[0-9]{4}-[0-9]{5}$'),
  payment_id      uuid not null,
  invoice_id      uuid,
  credit_note_id  uuid,
  amount_minor    bigint not null check (amount_minor > 0),
  currency        char(3) not null default 'AED',
  method          text not null check (method in ('cash','card_terminal','bank_transfer','cheque','other')),
  reason          text not null check (length(trim(reason)) between 3 and 500),
  status          text not null check (status in ('pending_approval','completed','rejected')),
  requested_by    uuid,
  requested_at    timestamptz not null default now(),
  decided_by      uuid,
  decided_at      timestamptz,
  decision_note   text check (decision_note is null or length(decision_note) <= 500),
  is_demo         boolean not null default false,
  unique (organization_id, id),
  unique (organization_id, number),
  foreign key (organization_id, payment_id) references app.payments(organization_id, id),
  foreign key (organization_id, invoice_id) references app.invoices(organization_id, id),
  foreign key (organization_id, credit_note_id) references app.credit_notes(organization_id, id),
  check ((status = 'pending_approval') = (decided_at is null))
);
create index refunds_payment_idx on app.refunds (payment_id);
create index refunds_org_idx on app.refunds (organization_id, requested_at desc);

-- Only the approval step changes a refund; everything else is immutable.
create or replace function app_private.guard_refunds()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' or old.status <> 'pending_approval' or new.amount_minor <> old.amount_minor or new.payment_id <> old.payment_id
     or new.method <> old.method or new.reason <> old.reason or new.number <> old.number then
    raise exception 'refunds are immutable once decided' using errcode = 'AW070';
  end if;
  return new;
end $$;
create trigger refunds_guard before update or delete on app.refunds for each row execute function app_private.guard_refunds();

do $$
declare t text;
begin
  foreach t in array array['refunds','finance_settings'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
    execute format('grant select on app.%I to authenticated', t);
    execute format('create policy %I on app.%I for select to authenticated using (app_private.has_permission(organization_id, %L))', t || '_select', t, 'invoices.read');
    execute format('create trigger %I after insert or update or delete on app.%I for each row execute function app_private.audit_row()', 'audit_' || t, t);
  end loop;
end $$;
create trigger refunds_demo_flag before insert on app.refunds for each row execute function app_private.force_demo_in_demo_org();
create trigger finance_settings_touch before update on app.finance_settings for each row execute function app_private.touch_updated_at();
grant insert (organization_id, refund_approval_minor, updated_by) on app.finance_settings to authenticated;
grant update (refund_approval_minor, updated_by) on app.finance_settings to authenticated;
create policy finance_settings_insert on app.finance_settings for insert to authenticated
  with check (app_private.has_permission(organization_id, 'refunds.approve') and app_private.has_permission(organization_id, 'invoices.issue')
              and updated_by = app_private.current_user_id());
create policy finance_settings_update on app.finance_settings for update to authenticated
  using (app_private.has_permission(organization_id, 'refunds.approve') and app_private.has_permission(organization_id, 'invoices.issue'))
  with check (updated_by = app_private.current_user_id());

-- Invoice amounts: paid = applied payments − completed refunds credited against the invoice.
create or replace function app_private.invoice_outstanding(p_invoice uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select i.total_minor
       - coalesce((select sum(c.total_minor) from app.credit_notes c where c.invoice_id = i.id), 0)
       - coalesce((select sum(a.amount_minor) from app.payment_allocations a join app.payments p on p.id = a.payment_id
                    where a.invoice_id = i.id and p.status = 'recorded'), 0)
       + coalesce((select sum(r.amount_minor) from app.refunds r where r.invoice_id = i.id and r.status = 'completed'), 0)
    from app.invoices i where i.id = p_invoice
$$;

create or replace view app.invoice_summary with (security_invoker = true) as
select i.id, i.organization_id, i.academy_id, i.contract_id, i.number, i.status, i.issue_date, i.due_date,
       i.period_start, i.period_end, i.currency, i.subtotal_minor, i.vat_minor, i.total_minor, i.is_demo, i.created_at,
       coalesce(c.credited, 0)::bigint as credited_minor,
       (coalesce(a.paid, 0) - coalesce(r.refunded, 0))::bigint as paid_minor,
       (i.total_minor - coalesce(c.credited, 0) - coalesce(a.paid, 0) + coalesce(r.refunded, 0))::bigint as outstanding_minor,
       case
         when i.status = 'draft' then 'draft'
         when i.total_minor - coalesce(c.credited, 0) - coalesce(a.paid, 0) + coalesce(r.refunded, 0) <= 0 and coalesce(c.credited, 0) >= i.total_minor then 'credited'
         when i.total_minor - coalesce(c.credited, 0) - coalesce(a.paid, 0) + coalesce(r.refunded, 0) <= 0 then 'paid'
         when i.due_date < (now() at time zone 'Asia/Dubai')::date then 'overdue'
         when coalesce(a.paid, 0) + coalesce(c.credited, 0) > 0 then 'partially_paid'
         else 'issued'
       end as display_status,
       i.booking_id, i.customer_id, i.bill_to_name
  from app.invoices i
  left join (select invoice_id, sum(total_minor) credited from app.credit_notes group by invoice_id) c on c.invoice_id = i.id
  left join (select a.invoice_id, sum(a.amount_minor) paid from app.payment_allocations a
               join app.payments p on p.id = a.payment_id where p.status = 'recorded' group by a.invoice_id) a on a.invoice_id = i.id
  left join (select invoice_id, sum(amount_minor) refunded from app.refunds where status = 'completed' and invoice_id is not null group by invoice_id) r
         on r.invoice_id = i.id;

-- Booking balances also show what was refunded (a refund does not reopen the balance: it gives money back).
create or replace view app.booking_balances with (security_invoker = true) as
select b.id as booking_id, b.organization_id, b.reference, b.status, b.contact_name, b.contact_phone, b.period, b.resource_id,
       b.price_total_minor, b.currency, b.is_demo,
       coalesce(p.paid, 0)::bigint as paid_minor,
       greatest(b.price_total_minor - coalesce(p.paid, 0), 0)::bigint as balance_minor,
       case when b.price_total_minor = 0 then 'free'
            when coalesce(p.paid, 0) >= b.price_total_minor then 'paid'
            when coalesce(p.paid, 0) > 0 then 'partial' else 'unpaid' end as payment_status,
       coalesce(r.refunded, 0)::bigint as refunded_minor
  from app.bookings b
  left join (select booking_id, sum(amount_minor) paid from app.payments where status = 'recorded' and booking_id is not null group by booking_id) p
         on p.booking_id = b.id
  left join (select p.booking_id, sum(r.amount_minor) refunded from app.refunds r join app.payments p on p.id = r.payment_id
              where r.status = 'completed' and p.booking_id is not null group by p.booking_id) r on r.booking_id = b.id;

-- Completes a refund: credit note when the payment was applied to an invoice (VAT share proportional to the invoice).
create or replace function app_private.complete_refund(p_refund uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare r app.refunds; i app.invoices; v_alloc bigint; v_prev bigint; v_cn uuid; v_vat bigint; v_amt bigint; v_inv uuid;
begin
  select * into r from app.refunds where id = p_refund;
  select a.invoice_id into v_inv from app.payment_allocations a where a.payment_id = r.payment_id order by a.created_at limit 1;
  if v_inv is not null then
    select * into i from app.invoices where id = v_inv;
    select coalesce(sum(amount_minor), 0) into v_alloc from app.payment_allocations where payment_id = r.payment_id and invoice_id = i.id;
    select coalesce(sum(amount_minor), 0) into v_prev from app.refunds where payment_id = r.payment_id and invoice_id = i.id and status = 'completed';
    v_amt := least(r.amount_minor, v_alloc - v_prev);
    if v_amt > 0 then
      v_vat := case when i.total_minor > 0 then (v_amt * i.vat_minor * 2 + i.total_minor) / (2 * i.total_minor) else 0 end;
      insert into app.credit_notes (organization_id, invoice_id, number, issue_date, reason, net_minor, vat_minor, total_minor, currency, created_by)
      values (r.organization_id, i.id, app_private.next_document_number(r.organization_id, 'credit_note', app_private.dubai_today()),
              app_private.dubai_today(), left('Refund ' || r.number || ': ' || r.reason, 500), v_amt - v_vat, v_vat, v_amt, i.currency,
              app_private.current_user_id())
      returning id into v_cn;
    end if;
  end if;
  update app.refunds set status = 'completed', decided_by = coalesce(decided_by, app_private.current_user_id()), decided_at = now(),
                         invoice_id = case when v_cn is not null then i.id end, credit_note_id = v_cn
   where id = r.id;
end $$;

-- refunds may set invoice_id / credit_note_id while completing (guard allows the pending → decided step only).
create or replace function app.request_refund(p_payment uuid, p_amount_minor bigint, p_method text, p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare p app.payments; v_left bigint; v_limit bigint; v_id uuid;
begin
  select * into p from app.payments where id = p_payment for update;
  if not found then raise exception 'payment not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(p.organization_id, 'refunds.issue');
  perform app_private.require_reason(p_reason);
  if p.status <> 'recorded' then raise exception 'the payment is reversed' using errcode = 'AW020'; end if;
  select p.amount_minor - coalesce(sum(amount_minor), 0) into v_left from app.refunds where payment_id = p.id and status <> 'rejected';
  if p_amount_minor is null or p_amount_minor <= 0 or p_amount_minor > v_left then
    raise exception 'a refund must be positive and at most what is left of the payment' using errcode = 'AW073';
  end if;
  select coalesce((select refund_approval_minor from app.finance_settings where organization_id = p.organization_id), 50000) into v_limit;
  insert into app.refunds (organization_id, number, payment_id, amount_minor, currency, method, reason, status, requested_by)
  values (p.organization_id, app_private.next_document_number(p.organization_id, 'refund', app_private.dubai_today()), p.id, p_amount_minor,
          p.currency, p_method, trim(p_reason), 'pending_approval', app_private.current_user_id())
  returning id into v_id;
  if p_amount_minor <= v_limit then perform app_private.complete_refund(v_id); end if;
  return v_id;
end $$;

create or replace function app.decide_refund(p_refund uuid, p_approve boolean, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r app.refunds;
begin
  select * into r from app.refunds where id = p_refund for update;
  if not found then raise exception 'refund not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(r.organization_id, 'refunds.approve');
  if r.status <> 'pending_approval' then raise exception 'already decided' using errcode = 'AW020'; end if;
  if r.requested_by = app_private.current_user_id() then raise exception 'a second person must approve' using errcode = 'AW096'; end if;
  if p_approve then
    update app.refunds set decided_by = app_private.current_user_id(), decision_note = nullif(trim(p_note), '') where id = r.id;
    -- (guard: still pending, only decision fields change)
    perform app_private.complete_refund(r.id);
  else
    perform app_private.require_reason(p_note);
    update app.refunds set status = 'rejected', decided_by = app_private.current_user_id(), decided_at = now(), decision_note = trim(p_note) where id = r.id;
  end if;
  return r.id;
end $$;

-- A payment that has refunds (pending or completed) cannot be reversed.
create or replace function app.reverse_payment(p_payment uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare p app.payments;
begin
  select * into p from app.payments where id = p_payment for update;
  if not found then raise exception 'payment not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(p.organization_id, 'invoices.issue');
  if p.status <> 'recorded' then raise exception 'payment already reversed' using errcode = 'AW020'; end if;
  if exists (select 1 from app.refunds where payment_id = p.id and status <> 'rejected') then
    raise exception 'this payment has refunds' using errcode = 'AW107';
  end if;
  perform app_private.require_reason(p_reason);
  update app.payments set status = 'reversed', reversed_reason = trim(p_reason), reversed_at = now(),
                          reversed_by = app_private.current_user_id()
   where id = p.id;
end $$;

revoke all on function app_private.complete_refund(uuid) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['app.request_refund(uuid, bigint, text, text)', 'app.decide_refund(uuid, boolean, text)'] loop
    execute 'revoke all on function ' || f || ' from public, anon';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
