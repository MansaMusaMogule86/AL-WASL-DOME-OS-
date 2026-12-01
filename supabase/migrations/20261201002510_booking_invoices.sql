-- =============================================================================
-- D-060 (part 2): Finance — invoices for bookings (customer tax invoices), alongside academy invoices (D-055).
--   * An invoice belongs to exactly one of: academy, booking. At most one invoice per booking.
--   * Booking prices include VAT (pricing_rules.tax_inclusive), so booking lines are VAT-INCLUSIVE: the VAT share is
--     gross × rate / (1 + rate), half-up to the fil, and net = gross − VAT (the line total equals the price exactly).
--   * Issuing a booking invoice applies the booking's recorded payments to it; later booking payments are applied too.
--   * Same document rules: gap-free INV-YYYY-NNNNN, immutable once issued, corrections by credit note. ⚖ VAT treatment
--     and tax-invoice fields to be confirmed by a UAE accountant.
-- =============================================================================

alter table app.invoices alter column academy_id drop not null;
alter table app.invoices add column booking_id uuid, add column customer_id uuid,
  add column bill_to_trn text check (bill_to_trn is null or bill_to_trn ~ '^[0-9]{15}$');
alter table app.invoices add constraint invoices_booking_fk foreign key (organization_id, booking_id) references app.bookings(organization_id, id);
alter table app.invoices add constraint invoices_customer_fk foreign key (organization_id, customer_id) references app.customers(organization_id, id);
alter table app.invoices add constraint invoices_one_party check (num_nonnulls(academy_id, booking_id) = 1);
create unique index invoices_one_per_booking on app.invoices (booking_id) where booking_id is not null;

alter table app.invoice_lines add column vat_inclusive boolean not null default false;

create or replace function app_private.compute_invoice_line()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_gross bigint;
begin
  if new.vat_inclusive then
    v_gross := new.quantity::bigint * new.unit_price_minor;
    new.vat_minor := (v_gross * new.vat_rate_bp * 2 + (10000 + new.vat_rate_bp)) / (2 * (10000 + new.vat_rate_bp));
    new.net_minor := v_gross - new.vat_minor;
  else
    new.net_minor := new.quantity::bigint * new.unit_price_minor;
    new.vat_minor := (new.net_minor * new.vat_rate_bp + 5000) / 10000;
  end if;
  new.total_minor := new.net_minor + new.vat_minor;
  return new;
end $$;

-- invoice_summary gains the booking / customer link (new columns at the end; dependent views keep working).
create or replace view app.invoice_summary with (security_invoker = true) as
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
       end as display_status,
       i.booking_id, i.customer_id, i.bill_to_name
  from app.invoices i
  left join (select invoice_id, sum(total_minor) credited from app.credit_notes group by invoice_id) c on c.invoice_id = i.id
  left join (select a.invoice_id, sum(a.amount_minor) paid from app.payment_allocations a
               join app.payments p on p.id = a.payment_id where p.status = 'recorded' group by a.invoice_id) a on a.invoice_id = i.id;

-- Applies a booking's unallocated recorded payments to its issued invoice (oldest first).
create or replace function app_private.apply_booking_payments(p_invoice uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare i app.invoices; p record; v_out bigint; v_amt bigint;
begin
  select * into i from app.invoices where id = p_invoice;
  if i.booking_id is null or i.status <> 'issued' then return; end if;
  for p in select x.id from app.payments x where x.booking_id = i.booking_id and x.status = 'recorded' order by x.received_on, x.created_at loop
    v_out := app_private.invoice_outstanding(i.id);
    exit when v_out <= 0;
    v_amt := least(app_private.payment_unallocated(p.id), v_out);
    if v_amt > 0 then
      insert into app.payment_allocations (organization_id, payment_id, invoice_id, amount_minor, created_by)
      values (i.organization_id, p.id, i.id, v_amt, app_private.current_user_id());
    end if;
  end loop;
end $$;

create or replace function app.create_booking_invoice(p_org uuid, p_reference text, p_bill_to text, p_bill_to_trn text, p_notes text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare b app.bookings; f app.facility_resources; v_id uuid; v_customer uuid;
begin
  perform app_private.require_permission(p_org, 'invoices.issue');
  select * into b from app.bookings where organization_id = p_org and reference = upper(trim(p_reference));
  if not found then raise exception 'booking not found' using errcode = 'AW023'; end if;
  if b.status in ('cancelled','expired') then raise exception 'the booking is cancelled' using errcode = 'AW091'; end if;
  if b.price_total_minor <= 0 then raise exception 'the booking has no price' using errcode = 'AW071'; end if;
  if exists (select 1 from app.invoices where booking_id = b.id) then raise exception 'this booking already has an invoice' using errcode = '23505'; end if;
  select * into f from app.facility_resources where id = b.resource_id;
  select id into v_customer from app.customers where organization_id = p_org and phone = b.contact_phone;
  insert into app.invoices (organization_id, booking_id, customer_id, due_date, period_start, period_end, bill_to_name, bill_to_trn, notes, created_by)
  values (p_org, b.id, v_customer, app_private.dubai_today(), (lower(b.period) at time zone 'Asia/Dubai')::date, (lower(b.period) at time zone 'Asia/Dubai')::date,
          coalesce(nullif(trim(p_bill_to), ''), (select full_name from app.customers where id = v_customer), b.contact_name),
          nullif(trim(p_bill_to_trn), ''), nullif(trim(p_notes), ''), app_private.current_user_id())
  returning id into v_id;
  insert into app.invoice_lines (organization_id, invoice_id, position, description, quantity, unit_price_minor, vat_rate_bp, vat_inclusive)
  values (p_org, v_id, 1,
          left('Pitch booking ' || b.reference || ' — ' || f.name_en || ', ' || to_char(lower(b.period) at time zone 'Asia/Dubai', 'DD Mon YYYY HH24:MI')
               || '–' || to_char(upper(b.period) at time zone 'Asia/Dubai', 'HH24:MI'), 300),
          1, b.price_total_minor, app_private.org_vat_bp(p_org), true);
  return v_id;
end $$;

-- issue_invoice: bill-to for booking invoices; applies the booking's payments after issuing.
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
  if i.academy_id is not null then
    select ac.name_en into v_name from app.academies ac where ac.id = i.academy_id;
  else
    v_name := coalesce(i.bill_to_name, (select contact_name from app.bookings where id = i.booking_id));
  end if;
  select o.trn into v_trn from app.organizations o where o.id = i.organization_id;
  v_number := app_private.next_document_number(i.organization_id, 'invoice', v_today);
  update app.invoices
     set status = 'issued', number = v_number, issue_date = v_today, due_date = greatest(i.due_date, v_today),
         bill_to_name = v_name, supplier_trn = v_trn, issued_by = app_private.current_user_id(), issued_at = now()
   where id = i.id;
  perform app_private.apply_booking_payments(i.id);
  return v_number;
end $$;

-- allocate_payment: the payment must belong to the same academy / booking as the invoice.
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
  if i.academy_id is distinct from p.academy_id or i.booking_id is distinct from p.booking_id then
    raise exception 'payment and invoice belong to different payers' using errcode = 'AW072';
  end if;
  if i.currency <> p.currency then raise exception 'currencies differ' using errcode = 'AW016'; end if;
  v_left := app_private.payment_unallocated(p.id);
  v_out := app_private.invoice_outstanding(i.id);
  v_amt := least(coalesce(p_amount_minor, v_left), v_left, v_out);
  if v_amt is null or v_amt <= 0 then raise exception 'nothing left to allocate' using errcode = 'AW073'; end if;
  insert into app.payment_allocations (organization_id, payment_id, invoice_id, amount_minor, created_by)
  values (p.organization_id, p.id, i.id, v_amt, app_private.current_user_id());
  return v_amt;
end $$;

-- record_booking_payment: also applies the new payment to the booking's issued invoice.
create or replace function app.record_booking_payment(p_org uuid, p_reference text, p_method text, p_amount_minor bigint,
  p_received_on date, p_payment_reference text, p_notes text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare b app.bookings; v_paid bigint; v_id uuid; v_customer uuid; v_inv uuid;
begin
  perform app_private.require_permission(p_org, 'payments.collect');
  select * into b from app.bookings where organization_id = p_org and reference = upper(trim(p_reference)) for update;
  if not found then raise exception 'booking not found' using errcode = 'AW023'; end if;
  if b.status in ('cancelled','expired') or (b.status in ('held','pending_payment') and b.hold_expires_at <= now()) then
    raise exception 'the booking is cancelled or expired' using errcode = 'AW091';
  end if;
  if p_amount_minor is null or p_amount_minor <= 0 then raise exception 'amount must be positive' using errcode = 'AW073'; end if;
  if p_received_on is null or p_received_on > app_private.dubai_today() then
    raise exception 'payments cannot be dated in the future' using errcode = 'AW013';
  end if;
  select coalesce(sum(amount_minor), 0) into v_paid from app.payments where booking_id = b.id and status = 'recorded';
  if v_paid + p_amount_minor > b.price_total_minor then
    raise exception 'the payment is more than the booking balance' using errcode = 'AW073';
  end if;
  select id into v_customer from app.customers where organization_id = p_org and phone = b.contact_phone;
  insert into app.payments (organization_id, booking_id, customer_id, receipt_number, method, amount_minor, currency, received_on,
                            reference, notes, created_by)
  values (p_org, b.id, v_customer, app_private.next_document_number(p_org, 'receipt', p_received_on), p_method, p_amount_minor, b.currency,
          p_received_on, nullif(trim(p_payment_reference), ''), nullif(trim(p_notes), ''), app_private.current_user_id())
  returning id into v_id;
  if v_paid + p_amount_minor = b.price_total_minor and b.status in ('held','pending_payment') then
    perform app.transition_booking(b.id, 'confirmed', null);
  end if;
  select id into v_inv from app.invoices where booking_id = b.id and status = 'issued';
  if v_inv is not null then perform app_private.apply_booking_payments(v_inv); end if;
  return v_id;
end $$;

revoke all on function app_private.apply_booking_payments(uuid) from public, anon, authenticated;
do $$
begin
  execute 'revoke all on function app.create_booking_invoice(uuid, text, text, text, text) from public, anon';
  execute 'grant execute on function app.create_booking_invoice(uuid, text, text, text, text) to authenticated';
end $$;
