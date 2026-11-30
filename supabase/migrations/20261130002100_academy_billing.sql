-- =============================================================================
-- D-055: academy billing — invoices, payments (recorded manually: bank transfer, cash, card terminal, cheque),
-- payment allocations, credit notes and outstanding balances. Owner-authorized slice of Phase 04 that needs NO
-- payment provider (D-010 stays open): nothing here moves money or talks to a gateway.
--
-- Financial rules (FINANCIAL_ARCHITECTURE.md): bigint fils + currency; issued invoices, credit notes, receipts and
-- allocations are immutable (corrections = credit note or payment reversal); gap-free numbering per document type and
-- Dubai calendar year under a row lock; VAT per line, half-up to the fil; every write is audited (audit_row).
-- Not yet: double-entry journal postings (Phase 04 ledger) — the balances here are derived from the documents.
-- ⚖ VAT treatment, numbering format and tax-invoice fields must be confirmed by a UAE accountant before real use.
-- =============================================================================

-- ------------------------------------------------------------- permissions
insert into app.permissions (key, module, description_en, description_ar, is_sensitive) values
  ('invoices.read',      'finance', 'View invoices, payments, credit notes and outstanding balances',
                                    'عرض الفواتير والمدفوعات وإشعارات الدائن والأرصدة المستحقة', false),
  ('invoices.issue',     'finance', 'Create and issue invoices; reverse recorded payments',
                                    'إنشاء الفواتير وإصدارها وعكس المدفوعات المسجلة', true),
  ('payments.collect',   'finance', 'Record received payments (bank transfer, cash, card terminal, cheque)',
                                    'تسجيل المدفوعات المستلمة (تحويل بنكي، نقد، جهاز بطاقات، شيك)', true),
  ('credit_notes.issue', 'finance', 'Issue credit notes against invoices',
                                    'إصدار إشعارات دائن على الفواتير', true);

-- PERMISSION_MATRIX: invoices.issue OW F, MG F, AC F (MFA); payments.collect OW MG AC RC; credit notes OW MG AC;
-- read for those roles and the auditor (R).
insert into app.role_permissions (role_id, permission_key)
select r.id, g.perm from app.roles r
  join (values
    ('owner','invoices.read'), ('owner','invoices.issue'), ('owner','payments.collect'), ('owner','credit_notes.issue'),
    ('manager','invoices.read'), ('manager','invoices.issue'), ('manager','payments.collect'), ('manager','credit_notes.issue'),
    ('accountant','invoices.read'), ('accountant','invoices.issue'), ('accountant','payments.collect'), ('accountant','credit_notes.issue'),
    ('receptionist','invoices.read'), ('receptionist','payments.collect'),
    ('auditor','invoices.read')
  ) as g(role_key, perm) on g.role_key = r.key
 where r.organization_id is null;

-- ------------------------------------------------------------ numbering
create table app.document_sequences (
  organization_id uuid not null references app.organizations(id),
  doc_type        text not null check (doc_type in ('invoice','credit_note','receipt')),
  year            int  not null check (year between 2000 and 2999),
  next_value      int  not null default 1 check (next_value >= 1),
  primary key (organization_id, doc_type, year)
);

-- Next number for a document type in the Dubai calendar year of p_date, e.g. INV-2026-00001. Gap-free: the counter row
-- is locked and advanced in the issuing transaction, so a rolled-back issue never consumes a number.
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
                     when 'receipt' then coalesce(s.receipt_prefix, 'RCT') else 'CN' end
    into v_prefix from app.organization_settings s where s.organization_id = p_org;
  return coalesce(v_prefix, case p_type when 'invoice' then 'INV' when 'receipt' then 'RCT' else 'CN' end)
         || '-' || v_year || '-' || lpad(v_n::text, 5, '0');
end $$;

-- VAT rate for new lines: 5% (UAE standard rate) when the organization is VAT registered, else 0. ⚖
create or replace function app_private.org_vat_bp(p_org uuid)
returns smallint language sql stable security definer set search_path = '' as $$
  select case when coalesce((select s.vat_registered from app.organization_settings s where s.organization_id = p_org), false)
              then 500 else 0 end::smallint
$$;

-- ============================================================== invoices
create table app.invoices (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  academy_id      uuid not null,
  contract_id     uuid,
  number          text check (number is null or number ~ '^[A-Z0-9-]{1,12}-[0-9]{4}-[0-9]{5}$'),
  status          text not null default 'draft' check (status in ('draft','issued')),
  issue_date      date,
  due_date        date not null,
  period_start    date,
  period_end      date,
  bill_to_name    text,
  supplier_trn    text,
  currency        char(3) not null default 'AED' check (currency ~ '^[A-Z]{3}$'),
  subtotal_minor  bigint not null default 0 check (subtotal_minor >= 0),
  vat_minor       bigint not null default 0 check (vat_minor >= 0),
  total_minor     bigint not null default 0 check (total_minor >= 0),
  notes           text check (notes is null or length(notes) <= 2000),
  is_demo         boolean not null default false,
  created_by      uuid,
  issued_by       uuid,
  issued_at       timestamptz,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, number),
  foreign key (organization_id, academy_id) references app.academies(organization_id, id),
  foreign key (organization_id, contract_id) references app.academy_contracts(organization_id, id),
  check (total_minor = subtotal_minor + vat_minor),
  check ((status = 'issued') = (number is not null and issue_date is not null and issued_at is not null)),
  check (period_end is null or period_start is null or period_end >= period_start),
  check (issue_date is null or due_date >= issue_date)
);
create index invoices_academy_idx on app.invoices (organization_id, academy_id, status);

create table app.invoice_lines (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references app.organizations(id),
  invoice_id       uuid not null,
  position         smallint not null default 1 check (position between 1 and 200),
  description      text not null check (length(trim(description)) between 2 and 300),
  quantity         int not null check (quantity between 1 and 10000),
  unit_price_minor bigint not null check (unit_price_minor >= 0),
  vat_rate_bp      smallint not null check (vat_rate_bp between 0 and 10000),
  net_minor        bigint not null default 0,
  vat_minor        bigint not null default 0,
  total_minor      bigint not null default 0,
  created_at       timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, invoice_id) references app.invoices(organization_id, id) on delete cascade,
  check (total_minor = net_minor + vat_minor)
);
create index invoice_lines_invoice_idx on app.invoice_lines (invoice_id, position);

-- Line amounts are always computed here (never trusted from the client): net = qty × unit; VAT half-up to the fil.
create or replace function app_private.compute_invoice_line()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.net_minor := new.quantity::bigint * new.unit_price_minor;
  new.vat_minor := (new.net_minor * new.vat_rate_bp + 5000) / 10000;
  new.total_minor := new.net_minor + new.vat_minor;
  return new;
end $$;
create trigger invoice_lines_compute before insert or update on app.invoice_lines
  for each row execute function app_private.compute_invoice_line();

-- Lines change only while their invoice is a draft; the draft's totals follow its lines.
create or replace function app_private.guard_invoice_lines()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_inv uuid := coalesce(new.invoice_id, old.invoice_id); v_status text;
begin
  select status into v_status from app.invoices where id = v_inv;
  if v_status = 'issued' then
    raise exception 'an issued invoice cannot be changed' using errcode = 'AW070';
  end if;
  return coalesce(new, old);
end $$;
create trigger invoice_lines_guard before insert or update or delete on app.invoice_lines
  for each row execute function app_private.guard_invoice_lines();

create or replace function app_private.sum_invoice_lines()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_inv uuid := coalesce(new.invoice_id, old.invoice_id);
begin
  update app.invoices i
     set subtotal_minor = coalesce(s.net, 0), vat_minor = coalesce(s.vat, 0), total_minor = coalesce(s.net, 0) + coalesce(s.vat, 0)
    from (select sum(net_minor) net, sum(vat_minor) vat from app.invoice_lines where invoice_id = v_inv) s
   where i.id = v_inv and i.status = 'draft';
  return null;
end $$;
create trigger invoice_lines_sum after insert or update or delete on app.invoice_lines
  for each row execute function app_private.sum_invoice_lines();

-- An issued invoice is immutable and cannot be deleted; a draft can be discarded.
create or replace function app_private.guard_invoices()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.status = 'issued' then raise exception 'an issued invoice cannot be deleted' using errcode = 'AW070'; end if;
    return old;
  end if;
  if old.status = 'issued' then raise exception 'an issued invoice cannot be changed' using errcode = 'AW070'; end if;
  return new;
end $$;
create trigger invoices_guard before update or delete on app.invoices
  for each row execute function app_private.guard_invoices();

-- ============================================================== payments
create table app.payments (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  academy_id      uuid not null,
  receipt_number  text not null check (receipt_number ~ '^[A-Z0-9-]{1,12}-[0-9]{4}-[0-9]{5}$'),
  method          text not null check (method in ('bank_transfer','cash','card_terminal','cheque','other')),
  amount_minor    bigint not null check (amount_minor > 0),
  currency        char(3) not null default 'AED' check (currency ~ '^[A-Z]{3}$'),
  received_on     date not null,
  reference       text check (reference is null or length(reference) <= 120),
  notes           text check (notes is null or length(notes) <= 1000),
  status          text not null default 'recorded' check (status in ('recorded','reversed')),
  reversed_reason text,
  reversed_by     uuid,
  reversed_at     timestamptz,
  is_demo         boolean not null default false,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, receipt_number),
  foreign key (organization_id, academy_id) references app.academies(organization_id, id),
  check ((status = 'reversed') = (reversed_reason is not null and reversed_at is not null))
);
create index payments_academy_idx on app.payments (organization_id, academy_id, received_on desc);

-- A payment is never edited or deleted; the only change is recorded → reversed (with reason).
create or replace function app_private.guard_payments()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'payments cannot be deleted; reverse them' using errcode = 'AW070'; end if;
  if old.status = 'reversed'
     or new.amount_minor <> old.amount_minor or new.method <> old.method or new.received_on <> old.received_on
     or new.academy_id <> old.academy_id or new.receipt_number <> old.receipt_number or new.currency <> old.currency
     or new.reference is distinct from old.reference or new.notes is distinct from old.notes then
    raise exception 'a recorded payment cannot be changed; reverse it instead' using errcode = 'AW070';
  end if;
  return new;
end $$;
create trigger payments_guard before update or delete on app.payments
  for each row execute function app_private.guard_payments();

create table app.payment_allocations (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  payment_id      uuid not null,
  invoice_id      uuid not null,
  amount_minor    bigint not null check (amount_minor > 0),
  created_by      uuid,
  created_at      timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, payment_id) references app.payments(organization_id, id),
  foreign key (organization_id, invoice_id) references app.invoices(organization_id, id)
);
create index payment_allocations_invoice_idx on app.payment_allocations (invoice_id);
create index payment_allocations_payment_idx on app.payment_allocations (payment_id);

-- ============================================================ credit notes
create table app.credit_notes (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  invoice_id      uuid not null,
  number          text not null check (number ~ '^[A-Z0-9-]{1,12}-[0-9]{4}-[0-9]{5}$'),
  issue_date      date not null,
  reason          text not null check (length(trim(reason)) between 3 and 500),
  net_minor       bigint not null check (net_minor >= 0),
  vat_minor       bigint not null check (vat_minor >= 0),
  total_minor     bigint not null check (total_minor > 0),
  currency        char(3) not null default 'AED' check (currency ~ '^[A-Z]{3}$'),
  is_demo         boolean not null default false,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, number),
  foreign key (organization_id, invoice_id) references app.invoices(organization_id, id),
  check (total_minor = net_minor + vat_minor)
);
create index credit_notes_invoice_idx on app.credit_notes (invoice_id);

create or replace function app_private.immutable_document()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  raise exception '% rows are immutable', tg_table_name using errcode = 'AW070';
end $$;
create trigger payment_allocations_immutable before update or delete on app.payment_allocations
  for each row execute function app_private.immutable_document();
create trigger credit_notes_immutable before update or delete on app.credit_notes
  for each row execute function app_private.immutable_document();

-- ------------------------------------------------------------- derived amounts
-- Outstanding = total − credit notes − allocations of recorded (not reversed) payments.
create or replace function app_private.invoice_outstanding(p_invoice uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select i.total_minor
       - coalesce((select sum(c.total_minor) from app.credit_notes c where c.invoice_id = i.id), 0)
       - coalesce((select sum(a.amount_minor) from app.payment_allocations a join app.payments p on p.id = a.payment_id
                    where a.invoice_id = i.id and p.status = 'recorded'), 0)
    from app.invoices i where i.id = p_invoice
$$;
create or replace function app_private.payment_unallocated(p_payment uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select p.amount_minor - coalesce((select sum(a.amount_minor) from app.payment_allocations a where a.payment_id = p.id), 0)
    from app.payments p where p.id = p_payment
$$;

create view app.invoice_summary with (security_invoker = true) as
select i.id, i.organization_id, i.academy_id, i.contract_id, i.number, i.status, i.issue_date, i.due_date,
       i.period_start, i.period_end, i.currency, i.subtotal_minor, i.vat_minor, i.total_minor, i.is_demo, i.created_at,
       coalesce(c.credited, 0)::bigint as credited_minor,
       coalesce(a.paid, 0)::bigint as paid_minor,
       (i.total_minor - coalesce(c.credited, 0) - coalesce(a.paid, 0))::bigint as outstanding_minor,
       case
         when i.status = 'draft' then 'draft'
         when i.total_minor - coalesce(c.credited, 0) - coalesce(a.paid, 0) <= 0 and coalesce(c.credited, 0) >= i.total_minor then 'credited'
         when i.total_minor - coalesce(c.credited, 0) - coalesce(a.paid, 0) <= 0 then 'paid'
         when i.due_date < (now() at time zone 'Asia/Dubai')::date then 'overdue'
         when coalesce(a.paid, 0) + coalesce(c.credited, 0) > 0 then 'partially_paid'
         else 'issued'
       end as display_status
  from app.invoices i
  left join (select invoice_id, sum(total_minor) credited from app.credit_notes group by invoice_id) c on c.invoice_id = i.id
  left join (select a.invoice_id, sum(a.amount_minor) paid from app.payment_allocations a
               join app.payments p on p.id = a.payment_id where p.status = 'recorded' group by a.invoice_id) a on a.invoice_id = i.id;

-- Per-academy statement totals with aging of the outstanding amount by days past due (Dubai calendar).
create view app.academy_balances with (security_invoker = true) as
with inv as (
  select s.*, ((now() at time zone 'Asia/Dubai')::date - s.due_date) as days_late
    from app.invoice_summary s where s.status = 'issued'
), pay as (
  select p.organization_id, p.academy_id,
         sum(p.amount_minor) filter (where p.status = 'recorded') as received,
         sum(p.amount_minor - coalesce(al.allocated, 0)) filter (where p.status = 'recorded') as unallocated
    from app.payments p
    left join (select payment_id, sum(amount_minor) allocated from app.payment_allocations group by payment_id) al on al.payment_id = p.id
   group by p.organization_id, p.academy_id
)
select ac.organization_id, ac.id as academy_id, ac.name_en, ac.name_ar, ac.is_demo,
       coalesce(sum(inv.total_minor), 0)::bigint as invoiced_minor,
       coalesce(sum(inv.credited_minor), 0)::bigint as credited_minor,
       coalesce(sum(inv.paid_minor), 0)::bigint as paid_minor,
       coalesce(sum(inv.outstanding_minor), 0)::bigint as outstanding_minor,
       coalesce(sum(inv.outstanding_minor) filter (where inv.days_late <= 0), 0)::bigint as current_minor,
       coalesce(sum(inv.outstanding_minor) filter (where inv.days_late between 1 and 30), 0)::bigint as overdue_1_30_minor,
       coalesce(sum(inv.outstanding_minor) filter (where inv.days_late between 31 and 60), 0)::bigint as overdue_31_60_minor,
       coalesce(sum(inv.outstanding_minor) filter (where inv.days_late between 61 and 90), 0)::bigint as overdue_61_90_minor,
       coalesce(sum(inv.outstanding_minor) filter (where inv.days_late > 90), 0)::bigint as overdue_90_plus_minor,
       count(inv.id) filter (where inv.outstanding_minor > 0)::int as open_invoices,
       min(inv.due_date) filter (where inv.outstanding_minor > 0) as oldest_due,
       coalesce(max(pay.received), 0)::bigint as received_minor,
       coalesce(max(pay.unallocated), 0)::bigint as unallocated_minor
  from app.academies ac
  left join inv on inv.academy_id = ac.id
  left join pay on pay.academy_id = ac.id
 group by ac.organization_id, ac.id, ac.name_en, ac.name_ar, ac.is_demo;

-- ======================================================== audit, RLS, grants
do $$
declare t text;
begin
  foreach t in array array['invoices','invoice_lines','payments','payment_allocations','credit_notes','document_sequences'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
    if t <> 'document_sequences' then
      execute format('create trigger %I after insert or update or delete on app.%I for each row execute function app_private.audit_row()', 'audit_' || t, t);
      execute format('grant select on app.%I to authenticated', t);
      execute format('create policy %I on app.%I for select to authenticated using (app_private.has_permission(organization_id, %L))',
                     t || '_select', t, 'invoices.read');
    end if;
  end loop;
end $$;
create trigger invoices_touch before update on app.invoices for each row execute function app_private.touch_updated_at();
create trigger invoices_demo_flag before insert on app.invoices for each row execute function app_private.force_demo_in_demo_org();
create trigger payments_demo_flag before insert on app.payments for each row execute function app_private.force_demo_in_demo_org();
create trigger credit_notes_demo_flag before insert on app.credit_notes for each row execute function app_private.force_demo_in_demo_org();
grant select on app.invoice_summary, app.academy_balances to authenticated;
-- Numbering counters are written only by next_document_number(); finance readers may see them (no writes).
grant select on app.document_sequences to authenticated;
create policy document_sequences_select on app.document_sequences for select to authenticated
  using (app_private.has_permission(organization_id, 'invoices.read'));
-- All writes go through the functions below (no table write grants).

-- ================================================================ functions
create or replace function app.create_academy_invoice(
  p_academy uuid, p_contract uuid, p_due_date date, p_period_start date, p_period_end date, p_notes text
) returns uuid language plpgsql security definer set search_path = '' as $$
declare a app.academies; k app.academy_contracts; v_id uuid; v_qty int; v_bp smallint; v_desc text;
begin
  select * into a from app.academies where id = p_academy;
  if not found then raise exception 'academy not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(a.organization_id, 'invoices.issue');
  if p_contract is not null then
    select * into k from app.academy_contracts where id = p_contract and academy_id = a.id;
    if not found then raise exception 'contract not found' using errcode = 'AW023'; end if;
  end if;
  insert into app.invoices (organization_id, academy_id, contract_id, due_date, period_start, period_end, notes, created_by)
  values (a.organization_id, a.id, p_contract, coalesce(p_due_date, app_private.dubai_today() + 14), p_period_start, p_period_end,
          nullif(trim(p_notes), ''), app_private.current_user_id())
  returning id into v_id;

  -- A contract with a recorded rate pre-fills one line (staff can edit the draft before issuing).
  if k.id is not null and k.rate_minor is not null and k.rate_minor > 0 and k.billing_basis <> 'revenue_share' then
    v_bp := app_private.org_vat_bp(a.organization_id);
    if k.billing_basis = 'per_session' then
      select count(*) into v_qty
        from app.bookings b join app.recurring_bookings r on r.id = b.recurring_booking_id
       where r.academy_contract_id = k.id and b.status not in ('cancelled','expired')
         and (p_period_start is null or (lower(b.period) at time zone 'Asia/Dubai')::date >= p_period_start)
         and (p_period_end is null or (lower(b.period) at time zone 'Asia/Dubai')::date <= p_period_end);
      v_desc := left('Pitch sessions — ' || k.title || coalesce(' (' || p_period_start || ' – ' || p_period_end || ')', ''), 300);
    else
      v_qty := 1;
      v_desc := left(case k.billing_basis when 'monthly_fixed' then 'Monthly fee — ' else 'Season fee — ' end || k.title
                     || coalesce(' (' || p_period_start || ' – ' || p_period_end || ')', ''), 300);
    end if;
    if v_qty > 0 then
      insert into app.invoice_lines (organization_id, invoice_id, position, description, quantity, unit_price_minor, vat_rate_bp)
      values (a.organization_id, v_id, 1, v_desc, v_qty, k.rate_minor, v_bp);
    end if;
  end if;
  return v_id;
end $$;

create or replace function app.add_invoice_line(p_invoice uuid, p_description text, p_quantity int, p_unit_price_minor bigint)
returns uuid language plpgsql security definer set search_path = '' as $$
declare i app.invoices; v_id uuid;
begin
  select * into i from app.invoices where id = p_invoice for update;
  if not found then raise exception 'invoice not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(i.organization_id, 'invoices.issue');
  insert into app.invoice_lines (organization_id, invoice_id, position, description, quantity, unit_price_minor, vat_rate_bp)
  values (i.organization_id, i.id,
          coalesce((select max(position) from app.invoice_lines where invoice_id = i.id), 0) + 1,
          trim(p_description), p_quantity, p_unit_price_minor, app_private.org_vat_bp(i.organization_id))
  returning id into v_id;
  return v_id;
end $$;

create or replace function app.remove_invoice_line(p_line uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare l app.invoice_lines;
begin
  select * into l from app.invoice_lines where id = p_line;
  if not found then raise exception 'line not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(l.organization_id, 'invoices.issue');
  delete from app.invoice_lines where id = l.id;
end $$;

create or replace function app.update_invoice_draft(p_invoice uuid, p_due_date date, p_notes text)
returns void language plpgsql security definer set search_path = '' as $$
declare i app.invoices;
begin
  select * into i from app.invoices where id = p_invoice for update;
  if not found then raise exception 'invoice not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(i.organization_id, 'invoices.issue');
  update app.invoices set due_date = p_due_date, notes = nullif(trim(p_notes), '') where id = i.id;
end $$;

create or replace function app.discard_invoice_draft(p_invoice uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare i app.invoices;
begin
  select * into i from app.invoices where id = p_invoice for update;
  if not found then raise exception 'invoice not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(i.organization_id, 'invoices.issue');
  delete from app.invoices where id = i.id;   -- refused by the guard once issued
end $$;

create or replace function app.issue_invoice(p_invoice uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare i app.invoices; v_today date := app_private.dubai_today(); v_number text; v_name text; v_trn text;
begin
  select * into i from app.invoices where id = p_invoice for update;
  if not found then raise exception 'invoice not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(i.organization_id, 'invoices.issue');
  if i.status <> 'draft' then raise exception 'invoice already issued' using errcode = 'AW020'; end if;
  if i.total_minor <= 0 or not exists (select 1 from app.invoice_lines where invoice_id = i.id) then
    raise exception 'an invoice needs at least one line with an amount' using errcode = 'AW071';
  end if;
  select ac.name_en into v_name from app.academies ac where ac.id = i.academy_id;
  select o.trn into v_trn from app.organizations o where o.id = i.organization_id;
  v_number := app_private.next_document_number(i.organization_id, 'invoice', v_today);
  update app.invoices
     set status = 'issued', number = v_number, issue_date = v_today, due_date = greatest(i.due_date, v_today),
         bill_to_name = v_name, supplier_trn = v_trn, issued_by = app_private.current_user_id(), issued_at = now()
   where id = i.id;
  return v_number;
end $$;

-- Allocates part of a payment to an issued invoice of the same academy, never beyond either side's remaining amount.
create or replace function app.allocate_payment(p_payment uuid, p_invoice uuid, p_amount_minor bigint)
returns bigint language plpgsql security definer set search_path = '' as $$
declare p app.payments; i app.invoices; v_left bigint; v_out bigint; v_amt bigint;
begin
  select * into p from app.payments where id = p_payment for update;
  if not found then raise exception 'payment not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(p.organization_id, 'payments.collect');
  select * into i from app.invoices where id = p_invoice for update;
  if not found or i.organization_id <> p.organization_id then raise exception 'invoice not found' using errcode = 'AW023'; end if;
  if p.status <> 'recorded' then raise exception 'the payment is reversed' using errcode = 'AW020'; end if;
  if i.status <> 'issued' then raise exception 'only issued invoices take payments' using errcode = 'AW020'; end if;
  if i.academy_id <> p.academy_id then raise exception 'payment and invoice belong to different academies' using errcode = 'AW072'; end if;
  if i.currency <> p.currency then raise exception 'currencies differ' using errcode = 'AW016'; end if;
  v_left := app_private.payment_unallocated(p.id);
  v_out := app_private.invoice_outstanding(i.id);
  v_amt := least(coalesce(p_amount_minor, v_left), v_left, v_out);
  if v_amt is null or v_amt <= 0 then raise exception 'nothing left to allocate' using errcode = 'AW073'; end if;
  insert into app.payment_allocations (organization_id, payment_id, invoice_id, amount_minor, created_by)
  values (p.organization_id, p.id, i.id, v_amt, app_private.current_user_id());
  return v_amt;
end $$;

create or replace function app.record_payment(
  p_academy uuid, p_method text, p_amount_minor bigint, p_received_on date, p_reference text, p_notes text,
  p_invoice uuid default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare a app.academies; v_id uuid;
begin
  select * into a from app.academies where id = p_academy;
  if not found then raise exception 'academy not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(a.organization_id, 'payments.collect');
  if p_amount_minor is null or p_amount_minor <= 0 then raise exception 'amount must be positive' using errcode = 'AW073'; end if;
  if p_received_on is null or p_received_on > app_private.dubai_today() then
    raise exception 'payments cannot be dated in the future' using errcode = 'AW013';
  end if;
  insert into app.payments (organization_id, academy_id, receipt_number, method, amount_minor, received_on, reference, notes, created_by)
  values (a.organization_id, a.id, app_private.next_document_number(a.organization_id, 'receipt', p_received_on), p_method,
          p_amount_minor, p_received_on, nullif(trim(p_reference), ''), nullif(trim(p_notes), ''), app_private.current_user_id())
  returning id into v_id;
  if p_invoice is not null then perform app.allocate_payment(v_id, p_invoice, null); end if;
  return v_id;
end $$;

create or replace function app.reverse_payment(p_payment uuid, p_reason text)
returns void language plpgsql security definer set search_path = '' as $$
declare p app.payments;
begin
  select * into p from app.payments where id = p_payment for update;
  if not found then raise exception 'payment not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(p.organization_id, 'invoices.issue');
  if p.status <> 'recorded' then raise exception 'payment already reversed' using errcode = 'AW020'; end if;
  perform app_private.require_reason(p_reason);
  update app.payments set status = 'reversed', reversed_reason = trim(p_reason), reversed_at = now(),
                          reversed_by = app_private.current_user_id()
   where id = p.id;
end $$;

-- Credit note for part or all of an invoice's OUTSTANDING amount (a paid invoice needs its payment reversed first).
-- The VAT share is proportional to the invoice's own VAT, half-up to the fil.
create or replace function app.issue_credit_note(p_invoice uuid, p_amount_minor bigint, p_reason text)
returns text language plpgsql security definer set search_path = '' as $$
declare i app.invoices; v_out bigint; v_vat bigint; v_number text; v_today date := app_private.dubai_today();
begin
  select * into i from app.invoices where id = p_invoice for update;
  if not found then raise exception 'invoice not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(i.organization_id, 'credit_notes.issue');
  if i.status <> 'issued' then raise exception 'only issued invoices can be credited' using errcode = 'AW020'; end if;
  perform app_private.require_reason(p_reason);
  v_out := app_private.invoice_outstanding(i.id);
  if p_amount_minor is null or p_amount_minor <= 0 or p_amount_minor > v_out then
    raise exception 'credit must be between 0 and the outstanding amount' using errcode = 'AW073';
  end if;
  v_vat := case when i.total_minor > 0 then (p_amount_minor * i.vat_minor * 2 + i.total_minor) / (2 * i.total_minor) else 0 end;
  v_number := app_private.next_document_number(i.organization_id, 'credit_note', v_today);
  insert into app.credit_notes (organization_id, invoice_id, number, issue_date, reason, net_minor, vat_minor, total_minor, currency, created_by)
  values (i.organization_id, i.id, v_number, v_today, trim(p_reason), p_amount_minor - v_vat, v_vat, p_amount_minor, i.currency,
          app_private.current_user_id());
  return v_number;
end $$;

revoke all on function app_private.next_document_number(uuid, text, date) from public, anon, authenticated;
revoke all on function app_private.org_vat_bp(uuid) from public, anon, authenticated;
revoke all on function app_private.compute_invoice_line() from public, anon, authenticated;
revoke all on function app_private.guard_invoice_lines() from public, anon, authenticated;
revoke all on function app_private.sum_invoice_lines() from public, anon, authenticated;
revoke all on function app_private.guard_invoices() from public, anon, authenticated;
revoke all on function app_private.guard_payments() from public, anon, authenticated;
revoke all on function app_private.immutable_document() from public, anon, authenticated;
revoke all on function app_private.invoice_outstanding(uuid) from public, anon, authenticated;
revoke all on function app_private.payment_unallocated(uuid) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array[
    'app.create_academy_invoice(uuid, uuid, date, date, date, text)', 'app.add_invoice_line(uuid, text, int, bigint)',
    'app.remove_invoice_line(uuid)', 'app.update_invoice_draft(uuid, date, text)', 'app.discard_invoice_draft(uuid)',
    'app.issue_invoice(uuid)', 'app.allocate_payment(uuid, uuid, bigint)',
    'app.record_payment(uuid, text, bigint, date, text, text, uuid)', 'app.reverse_payment(uuid, text)',
    'app.issue_credit_note(uuid, bigint, text)'] loop
    execute 'revoke all on function ' || f || ' from public, anon';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
