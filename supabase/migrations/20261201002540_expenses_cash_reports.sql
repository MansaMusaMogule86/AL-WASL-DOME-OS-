-- =============================================================================
-- D-060 (part 5): Finance — expenses, cash drawer sessions (reconciliation) and audited exports.
--   * expenses (EXP-YYYY-NNNNN): date, category, supplier (+ TRN), total paid, input VAT (entered, or computed from a
--     rate on the VAT-inclusive total, half-up), method; "paid from the drawer" cash expenses reduce the expected cash.
--     Recorded expenses are immutable; a mistake is voided with a reason (row kept).
--   * cash_sessions: open with a float, close with a BLIND count (expected is computed only at close):
--     expected = float + cash receipts − cash refunds − drawer expenses during the session; variance = counted − expected.
--     A variance above finance_settings.cash_variance_minor (default AED 20) waits for a different approver.
--   * Exports (CSV) are permission-gated (finance.export) and each one writes an audit_logs row.
--   * Permissions: expenses.record (owner, manager, accountant), cash.manage (owner, manager, accountant, receptionist),
--     finance.export (owner, manager, accountant, auditor). Cash variance approval: invoices.issue (different person).
-- =============================================================================

insert into app.permissions (key, module, description_en, description_ar, is_sensitive) values
  ('expenses.record', 'finance', 'Record and void expenses', 'تسجيل المصروفات وإلغاؤها', true),
  ('cash.manage',     'finance', 'Open and close the cash drawer', 'فتح درج النقد وإغلاقه', true),
  ('finance.export',  'finance', 'Export financial reports (CSV)', 'تصدير التقارير المالية (CSV)', true);
insert into app.role_permissions (role_id, permission_key)
select r.id, g.perm from app.roles r
  join (values ('owner','expenses.record'), ('owner','cash.manage'), ('owner','finance.export'),
               ('manager','expenses.record'), ('manager','cash.manage'), ('manager','finance.export'),
               ('accountant','expenses.record'), ('accountant','cash.manage'), ('accountant','finance.export'),
               ('receptionist','cash.manage'), ('auditor','finance.export')) as g(role_key, perm)
    on g.role_key = r.key
 where r.organization_id is null;

alter table app.document_sequences drop constraint document_sequences_doc_type_check;
alter table app.document_sequences add constraint document_sequences_doc_type_check
  check (doc_type in ('invoice','credit_note','receipt','payout','refund','sale','expense'));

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
                     when 'payout' then 'PAY' when 'refund' then 'RFD' when 'sale' then 'POS' when 'expense' then 'EXP' else 'CN' end
    into v_prefix from app.organization_settings s where s.organization_id = p_org;
  return coalesce(v_prefix, case p_type when 'invoice' then 'INV' when 'receipt' then 'RCT' when 'payout' then 'PAY' when 'refund' then 'RFD'
                                        when 'sale' then 'POS' when 'expense' then 'EXP' else 'CN' end)
         || '-' || v_year || '-' || lpad(v_n::text, 5, '0');
end $$;

alter table app.finance_settings add column cash_variance_minor bigint not null default 2000 check (cash_variance_minor between 0 and 10000000);
grant insert (cash_variance_minor) on app.finance_settings to authenticated;
grant update (cash_variance_minor) on app.finance_settings to authenticated;

-- ================================================================ expenses
create table app.expenses (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  number          text not null check (number ~ '^[A-Z0-9-]{1,12}-[0-9]{4}-[0-9]{5}$'),
  expense_date    date not null,
  category        text not null check (category in ('utilities','maintenance','staff','rent','marketing','supplies','equipment','cleaning',
                                                     'professional_fees','bank_fees','stock_purchase','other')),
  supplier        text not null check (length(trim(supplier)) between 2 and 160),
  supplier_trn    text check (supplier_trn is null or supplier_trn ~ '^[0-9]{15}$'),
  description     text check (description is null or length(description) <= 500),
  supplier_invoice text check (supplier_invoice is null or length(supplier_invoice) <= 60),
  total_minor     bigint not null check (total_minor > 0),
  vat_minor       bigint not null default 0 check (vat_minor >= 0),
  net_minor       bigint not null,
  currency        char(3) not null default 'AED',
  method          text not null check (method in ('cash','bank_transfer','card','cheque','other')),
  paid_from_drawer boolean not null default false,
  status          text not null default 'recorded' check (status in ('recorded','voided')),
  void_reason     text,
  voided_by       uuid,
  voided_at       timestamptz,
  is_demo         boolean not null default false,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, number),
  check (net_minor = total_minor - vat_minor and vat_minor <= total_minor),
  check (not paid_from_drawer or method = 'cash'),
  check ((status = 'voided') = (voided_at is not null and void_reason is not null))
);
create index expenses_org_date_idx on app.expenses (organization_id, expense_date desc);

create or replace function app_private.guard_expenses()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' or old.status = 'voided' or new.total_minor <> old.total_minor or new.vat_minor <> old.vat_minor
     or new.expense_date <> old.expense_date or new.category <> old.category or new.supplier <> old.supplier or new.number <> old.number
     or new.method <> old.method or new.paid_from_drawer <> old.paid_from_drawer then
    raise exception 'expenses can only be voided' using errcode = 'AW070';
  end if;
  return new;
end $$;
create trigger expenses_guard before update or delete on app.expenses for each row execute function app_private.guard_expenses();

create or replace function app.record_expense(p_org uuid, p_date date, p_category text, p_supplier text, p_supplier_trn text, p_description text,
  p_supplier_invoice text, p_total_minor bigint, p_vat_minor bigint, p_vat_rate_bp int, p_method text, p_from_drawer boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_vat bigint; v_id uuid;
begin
  perform app_private.require_permission(p_org, 'expenses.record');
  if p_date is null or p_date > app_private.dubai_today() then raise exception 'expenses cannot be dated in the future' using errcode = 'AW013'; end if;
  if p_total_minor is null or p_total_minor <= 0 then raise exception 'amount must be positive' using errcode = 'AW073'; end if;
  v_vat := coalesce(p_vat_minor, case when coalesce(p_vat_rate_bp, 0) > 0
                                      then (p_total_minor * p_vat_rate_bp * 2 + (10000 + p_vat_rate_bp)) / (2 * (10000 + p_vat_rate_bp)) else 0 end);
  if v_vat < 0 or v_vat > p_total_minor then raise exception 'VAT cannot be more than the total' using errcode = 'AW073'; end if;
  insert into app.expenses (organization_id, number, expense_date, category, supplier, supplier_trn, description, supplier_invoice,
                            total_minor, vat_minor, net_minor, method, paid_from_drawer, created_by)
  values (p_org, app_private.next_document_number(p_org, 'expense', p_date), p_date, p_category, trim(p_supplier), nullif(trim(p_supplier_trn), ''),
          nullif(trim(p_description), ''), nullif(trim(p_supplier_invoice), ''), p_total_minor, v_vat, p_total_minor - v_vat, p_method,
          coalesce(p_from_drawer, false) and p_method = 'cash', app_private.current_user_id())
  returning id into v_id;
  return v_id;
end $$;

create or replace function app.void_expense(p_expense uuid, p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare e app.expenses;
begin
  select * into e from app.expenses where id = p_expense for update;
  if not found then raise exception 'expense not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(e.organization_id, 'expenses.record');
  perform app_private.require_reason(p_reason);
  if e.status = 'voided' then raise exception 'already voided' using errcode = 'AW020'; end if;
  update app.expenses set status = 'voided', void_reason = trim(p_reason), voided_by = app_private.current_user_id(), voided_at = now() where id = e.id;
  return e.id;
end $$;

-- ============================================================ cash sessions
create table app.cash_sessions (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  register        text not null default 'Main desk' check (length(trim(register)) between 2 and 60),
  opened_by       uuid not null,
  opened_at       timestamptz not null default now(),
  float_minor     bigint not null check (float_minor between 0 and 10000000),
  closed_by       uuid,
  closed_at       timestamptz,
  counted_minor   bigint check (counted_minor is null or counted_minor >= 0),
  expected_minor  bigint,
  variance_minor  bigint,
  close_note      text check (close_note is null or length(close_note) <= 500),
  status          text not null default 'open' check (status in ('open','pending_approval','closed')),
  approved_by     uuid,
  approved_at     timestamptz,
  approval_note   text check (approval_note is null or length(approval_note) <= 500),
  is_demo         boolean not null default false,
  unique (organization_id, id),
  check ((status = 'open') = (closed_at is null)),
  check (status = 'open' or (counted_minor is not null and expected_minor is not null and variance_minor = counted_minor - expected_minor))
);
create unique index cash_sessions_one_open on app.cash_sessions (organization_id, lower(register)) where status = 'open';
create index cash_sessions_org_idx on app.cash_sessions (organization_id, opened_at desc);

create or replace function app_private.guard_cash_sessions()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' or old.status = 'closed' or new.float_minor <> old.float_minor or new.opened_at <> old.opened_at
     or (old.status = 'pending_approval' and (new.counted_minor <> old.counted_minor or new.expected_minor <> old.expected_minor)) then
    raise exception 'a closed cash session cannot be changed' using errcode = 'AW070';
  end if;
  return new;
end $$;
create trigger cash_sessions_guard before update or delete on app.cash_sessions for each row execute function app_private.guard_cash_sessions();

-- Cash movements of an organization in a time window (for one drawer: the whole venue's cash, single-desk L0).
create or replace function app_private.cash_movements(p_org uuid, p_from timestamptz, p_to timestamptz)
returns table (receipts bigint, refunds bigint, expenses bigint)
language sql stable security definer set search_path = '' as $$
  select coalesce((select sum(amount_minor) from app.payments where organization_id = p_org and method = 'cash' and status = 'recorded'
                    and created_at >= p_from and created_at < p_to), 0)::bigint,
         coalesce((select sum(amount_minor) from app.refunds where organization_id = p_org and method = 'cash' and status = 'completed'
                    and decided_at >= p_from and decided_at < p_to), 0)::bigint,
         coalesce((select sum(total_minor) from app.expenses where organization_id = p_org and paid_from_drawer and status = 'recorded'
                    and created_at >= p_from and created_at < p_to), 0)::bigint
$$;

create or replace function app.open_cash_session(p_org uuid, p_register text, p_float_minor bigint)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  perform app_private.require_permission(p_org, 'cash.manage');
  if p_float_minor is null or p_float_minor < 0 then raise exception 'bad float' using errcode = 'AW073'; end if;
  if exists (select 1 from app.cash_sessions where organization_id = p_org and lower(register) = lower(trim(coalesce(p_register, 'Main desk'))) and status = 'open') then
    raise exception 'this drawer is already open' using errcode = '23505';
  end if;
  insert into app.cash_sessions (organization_id, register, opened_by, float_minor)
  values (p_org, trim(coalesce(nullif(p_register, ''), 'Main desk')), app_private.current_user_id(), p_float_minor)
  returning id into v_id;
  return v_id;
end $$;

create or replace function app.close_cash_session(p_session uuid, p_counted_minor bigint, p_note text)
returns text language plpgsql security definer set search_path = '' as $$
declare s app.cash_sessions; m record; v_expected bigint; v_var bigint; v_limit bigint; v_status text;
begin
  select * into s from app.cash_sessions where id = p_session for update;
  if not found then raise exception 'session not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(s.organization_id, 'cash.manage');
  if s.status <> 'open' then raise exception 'already closed' using errcode = 'AW020'; end if;
  if p_counted_minor is null or p_counted_minor < 0 then raise exception 'bad count' using errcode = 'AW073'; end if;
  select * into m from app_private.cash_movements(s.organization_id, s.opened_at, now() + interval '1 second');
  v_expected := s.float_minor + m.receipts - m.refunds - m.expenses;
  v_var := p_counted_minor - v_expected;
  select coalesce((select cash_variance_minor from app.finance_settings where organization_id = s.organization_id), 2000) into v_limit;
  v_status := case when abs(v_var) > v_limit then 'pending_approval' else 'closed' end;
  if v_status = 'pending_approval' then perform app_private.require_reason(p_note); end if;
  update app.cash_sessions set status = v_status, closed_by = app_private.current_user_id(), closed_at = now(), counted_minor = p_counted_minor,
                               expected_minor = v_expected, variance_minor = v_var, close_note = nullif(trim(p_note), '')
   where id = s.id;
  return v_status;
end $$;

create or replace function app.approve_cash_session(p_session uuid, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare s app.cash_sessions;
begin
  select * into s from app.cash_sessions where id = p_session for update;
  if not found then raise exception 'session not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(s.organization_id, 'invoices.issue');
  if s.status <> 'pending_approval' then raise exception 'nothing to approve' using errcode = 'AW020'; end if;
  if s.closed_by = app_private.current_user_id() then raise exception 'a second person must approve' using errcode = 'AW096'; end if;
  perform app_private.require_reason(p_note);
  update app.cash_sessions set status = 'closed', approved_by = app_private.current_user_id(), approved_at = now(), approval_note = trim(p_note) where id = s.id;
  return s.id;
end $$;

-- Live (expected-so-far) figures of an open session are NOT shown to the person counting (blind count); managers can see them.
create or replace function app.cash_session_expected(p_session uuid)
returns table (receipts bigint, refunds bigint, expenses bigint, expected bigint)
language plpgsql stable security definer set search_path = '' as $$
declare s app.cash_sessions; m record;
begin
  select * into s from app.cash_sessions where id = p_session;
  if not found then raise exception 'session not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(s.organization_id, 'invoices.issue');
  select * into m from app_private.cash_movements(s.organization_id, s.opened_at, coalesce(s.closed_at, now()) + interval '1 second');
  return query select m.receipts, m.refunds, m.expenses, s.float_minor + m.receipts - m.refunds - m.expenses;
end $$;

-- ================================================================ exports
create or replace function app.record_export(p_org uuid, p_report text, p_period text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app_private.require_permission(p_org, 'finance.export');
  if p_report !~ '^[a-z_]{2,40}$' or coalesce(p_period, '') !~ '^[0-9-]{0,21}$' then raise exception 'bad export' using errcode = '22023'; end if;
  insert into app.audit_logs (organization_id, actor_user_id, actor_type, action, entity_type, entity_id, after)
  values (p_org, app_private.current_user_id(), 'user', 'finance.export', 'report', p_report, jsonb_build_object('period', p_period));
end $$;

do $$
declare t text;
begin
  foreach t in array array['expenses','cash_sessions'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
    execute format('grant select on app.%I to authenticated', t);
    execute format('create trigger %I after insert or update or delete on app.%I for each row execute function app_private.audit_row()', 'audit_' || t, t);
    execute format('create trigger %I before insert on app.%I for each row execute function app_private.force_demo_in_demo_org()', t || '_demo_flag', t);
  end loop;
end $$;
create policy expenses_select on app.expenses for select to authenticated
  using (app_private.has_permission(organization_id, 'expenses.record') or app_private.has_permission(organization_id, 'finance.export'));
create policy cash_sessions_select on app.cash_sessions for select to authenticated
  using (app_private.has_permission(organization_id, 'cash.manage') or app_private.has_permission(organization_id, 'invoices.read'));

revoke all on function app_private.cash_movements(uuid, timestamptz, timestamptz) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array[
    'app.record_expense(uuid, date, text, text, text, text, text, bigint, bigint, int, text, boolean)', 'app.void_expense(uuid, text)',
    'app.open_cash_session(uuid, text, bigint)', 'app.close_cash_session(uuid, bigint, text)', 'app.approve_cash_session(uuid, text)',
    'app.cash_session_expected(uuid)', 'app.record_export(uuid, text, text)'] loop
    execute 'revoke all on function ' || f || ' from public, anon';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
