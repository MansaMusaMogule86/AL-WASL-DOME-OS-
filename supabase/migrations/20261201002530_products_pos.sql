-- =============================================================================
-- D-060 (part 4): Finance — products (add-ons and goods), stock and point-of-sale sales (no provider).
--   * products: add-ons (rentals such as balls, bibs) and goods (drinks, merchandise). Price per unit INCLUDES VAT.
--     Goods can track stock; stock on hand = sum of immutable stock movements (purchase, sale, adjustment, return, waste).
--   * pos_sales + pos_sale_lines: a sale (POS-YYYY-NNNNN) is paid at once (cash / card terminal / other) — the payment is
--     a normal receipt (payments.sale_id) so it appears in Payments, refunds and the daily reconciliation. A sale can be
--     linked to a booking (add-ons for that game) without changing the booking's price (booking engine untouched).
--   * Selling more than the stock on hand of a tracked product is refused (AW108). A sale can be voided with a reason
--     the same day (invoices.issue): its payment is reversed and the stock comes back.
--   * Permissions: pos.sell (owner, manager, receptionist), inventory.manage (owner, manager, operations, accountant).
-- =============================================================================

insert into app.permissions (key, module, description_en, description_ar, is_sensitive) values
  ('pos.sell',         'finance', 'Sell products and add-ons at the point of sale', 'بيع المنتجات والإضافات في نقطة البيع', true),
  ('inventory.manage', 'finance', 'Manage products, prices and stock', 'إدارة المنتجات والأسعار والمخزون', false);
insert into app.role_permissions (role_id, permission_key)
select r.id, g.perm from app.roles r
  join (values ('owner','pos.sell'), ('owner','inventory.manage'), ('manager','pos.sell'), ('manager','inventory.manage'),
               ('receptionist','pos.sell'), ('operations','inventory.manage'), ('accountant','inventory.manage')) as g(role_key, perm)
    on g.role_key = r.key
 where r.organization_id is null;

alter table app.document_sequences drop constraint document_sequences_doc_type_check;
alter table app.document_sequences add constraint document_sequences_doc_type_check
  check (doc_type in ('invoice','credit_note','receipt','payout','refund','sale'));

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
                     when 'payout' then 'PAY' when 'refund' then 'RFD' when 'sale' then 'POS' else 'CN' end
    into v_prefix from app.organization_settings s where s.organization_id = p_org;
  return coalesce(v_prefix, case p_type when 'invoice' then 'INV' when 'receipt' then 'RCT' when 'payout' then 'PAY' when 'refund' then 'RFD'
                                        when 'sale' then 'POS' else 'CN' end)
         || '-' || v_year || '-' || lpad(v_n::text, 5, '0');
end $$;

create table app.products (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  kind            text not null check (kind in ('addon','good')),
  sku             text check (sku is null or sku ~ '^[A-Z0-9-]{2,24}$'),
  name_en         text not null check (length(trim(name_en)) between 2 and 120),
  name_ar         text check (name_ar is null or length(trim(name_ar)) between 2 and 120),
  category        text check (category is null or length(trim(category)) between 2 and 60),
  price_minor     bigint not null check (price_minor between 0 and 100000000),
  currency        char(3) not null default 'AED',
  track_stock     boolean not null default false,
  reorder_level   int check (reorder_level is null or reorder_level >= 0),
  active          boolean not null default true,
  is_demo         boolean not null default false,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, id)
);
create unique index products_sku_uniq on app.products (organization_id, sku) where sku is not null;
create unique index products_name_uniq on app.products (organization_id, lower(trim(name_en)));

create table app.stock_movements (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  product_id      uuid not null,
  quantity        int not null check (quantity <> 0),
  reason          text not null check (reason in ('purchase','sale','adjustment','return','waste','void')),
  unit_cost_minor bigint check (unit_cost_minor is null or unit_cost_minor >= 0),
  sale_id         uuid,
  note            text check (note is null or length(note) <= 300),
  is_demo         boolean not null default false,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, product_id) references app.products(organization_id, id)
);
create index stock_movements_product_idx on app.stock_movements (product_id, created_at desc);

create table app.pos_sales (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  number          text not null check (number ~ '^[A-Z0-9-]{1,12}-[0-9]{4}-[0-9]{5}$'),
  booking_id      uuid,
  customer_id     uuid,
  total_minor     bigint not null check (total_minor >= 0),
  vat_minor       bigint not null check (vat_minor >= 0),
  currency        char(3) not null default 'AED',
  status          text not null default 'completed' check (status in ('completed','voided')),
  void_reason     text,
  voided_by       uuid,
  voided_at       timestamptz,
  is_demo         boolean not null default false,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  unique (organization_id, id),
  unique (organization_id, number),
  foreign key (organization_id, booking_id) references app.bookings(organization_id, id),
  foreign key (organization_id, customer_id) references app.customers(organization_id, id),
  check ((status = 'voided') = (voided_at is not null and void_reason is not null))
);
create index pos_sales_org_idx on app.pos_sales (organization_id, created_at desc);

create table app.pos_sale_lines (
  id               uuid primary key default gen_random_uuid(),
  organization_id  uuid not null references app.organizations(id),
  sale_id          uuid not null,
  product_id       uuid not null,
  description      text not null,
  quantity         int not null check (quantity between 1 and 1000),
  unit_price_minor bigint not null check (unit_price_minor >= 0),
  vat_rate_bp      smallint not null check (vat_rate_bp between 0 and 10000),
  total_minor      bigint not null check (total_minor >= 0),
  vat_minor        bigint not null check (vat_minor >= 0),
  unique (organization_id, id),
  foreign key (organization_id, sale_id) references app.pos_sales(organization_id, id),
  foreign key (organization_id, product_id) references app.products(organization_id, id),
  check (total_minor = quantity::bigint * unit_price_minor)
);
create index pos_sale_lines_sale_idx on app.pos_sale_lines (sale_id);
alter table app.stock_movements add constraint stock_movements_sale_fk foreign key (organization_id, sale_id) references app.pos_sales(organization_id, id);

-- Payments for POS sales (receipts like any other payment).
alter table app.payments add column sale_id uuid;
alter table app.payments add constraint payments_sale_fk foreign key (organization_id, sale_id) references app.pos_sales(organization_id, id);
alter table app.payments drop constraint payments_one_payer;
alter table app.payments add constraint payments_one_payer check (num_nonnulls(academy_id, booking_id, sale_id) = 1);
create index payments_sale_idx on app.payments (sale_id) where sale_id is not null;

create or replace function app_private.guard_payments()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then raise exception 'payments cannot be deleted; reverse them' using errcode = 'AW070'; end if;
  if old.status = 'reversed'
     or new.amount_minor <> old.amount_minor or new.method <> old.method or new.received_on <> old.received_on
     or new.academy_id is distinct from old.academy_id or new.booking_id is distinct from old.booking_id
     or new.sale_id is distinct from old.sale_id
     or new.customer_id is distinct from old.customer_id or new.receipt_number <> old.receipt_number or new.currency <> old.currency
     or new.reference is distinct from old.reference or new.notes is distinct from old.notes then
    raise exception 'a recorded payment cannot be changed; reverse it instead' using errcode = 'AW070';
  end if;
  return new;
end $$;

-- Immutability: movements and lines never change; a sale only changes completed → voided.
create trigger stock_movements_immutable before update or delete on app.stock_movements for each row execute function app_private.immutable_document();
create trigger pos_sale_lines_immutable before update or delete on app.pos_sale_lines for each row execute function app_private.immutable_document();
create or replace function app_private.guard_pos_sales()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- totals may be written only by the transaction that created the sale (create_pos_sale), from 0
  if tg_op = 'DELETE' or old.status = 'voided' or new.number <> old.number or new.booking_id is distinct from old.booking_id
     or ((new.total_minor <> old.total_minor or new.vat_minor <> old.vat_minor) and not (old.created_at = now() and old.total_minor = 0)) then
    raise exception 'sales can only be voided' using errcode = 'AW070';
  end if;
  return new;
end $$;
create trigger pos_sales_guard before update or delete on app.pos_sales for each row execute function app_private.guard_pos_sales();

create view app.product_stock with (security_invoker = true) as
select p.id as product_id, p.organization_id, coalesce(sum(m.quantity), 0)::int as on_hand,
       coalesce(sum(-m.quantity) filter (where m.reason = 'sale' and m.created_at > now() - interval '30 days'), 0)::int as sold_30
  from app.products p left join app.stock_movements m on m.product_id = p.id
 group by p.id, p.organization_id;

do $$
declare t text;
begin
  foreach t in array array['products','stock_movements','pos_sales','pos_sale_lines'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
    execute format('grant select on app.%I to authenticated', t);
    execute format('create trigger %I after insert or update or delete on app.%I for each row execute function app_private.audit_row()', 'audit_' || t, t);
  end loop;
  foreach t in array array['products','stock_movements','pos_sales'] loop
    execute format('create trigger %I before insert on app.%I for each row execute function app_private.force_demo_in_demo_org()', t || '_demo_flag', t);
  end loop;
end $$;
create policy products_select on app.products for select to authenticated using (app_private.is_member(organization_id));
create policy stock_movements_select on app.stock_movements for select to authenticated
  using (app_private.has_permission(organization_id, 'inventory.manage') or app_private.has_permission(organization_id, 'pos.sell')
         or app_private.has_permission(organization_id, 'invoices.read'));
create policy pos_sales_select on app.pos_sales for select to authenticated
  using (app_private.has_permission(organization_id, 'pos.sell') or app_private.has_permission(organization_id, 'invoices.read'));
create policy pos_sale_lines_select on app.pos_sale_lines for select to authenticated
  using (app_private.has_permission(organization_id, 'pos.sell') or app_private.has_permission(organization_id, 'invoices.read'));
grant select on app.product_stock to authenticated;
create trigger products_touch before update on app.products for each row execute function app_private.touch_updated_at();
grant insert (organization_id, kind, sku, name_en, name_ar, category, price_minor, track_stock, reorder_level, created_by) on app.products to authenticated;
grant update (sku, name_en, name_ar, category, price_minor, track_stock, reorder_level, active) on app.products to authenticated;
create policy products_insert on app.products for insert to authenticated
  with check (app_private.has_permission(organization_id, 'inventory.manage') and created_by = app_private.current_user_id());
create policy products_update on app.products for update to authenticated
  using (app_private.has_permission(organization_id, 'inventory.manage')) with check (app_private.has_permission(organization_id, 'inventory.manage'));

create or replace function app.record_stock(p_product uuid, p_quantity int, p_reason text, p_unit_cost_minor bigint, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare p app.products; v_id uuid; v_on int;
begin
  select * into p from app.products where id = p_product for update;
  if not found then raise exception 'product not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(p.organization_id, 'inventory.manage');
  if not p.track_stock then raise exception 'this product does not track stock' using errcode = 'AW020'; end if;
  if p_reason not in ('purchase','adjustment','return','waste') or p_quantity is null or p_quantity = 0
     or (p_reason in ('purchase','return') and p_quantity < 0) or (p_reason = 'waste' and p_quantity > 0) then
    raise exception 'invalid stock movement' using errcode = '22023';
  end if;
  if p_reason = 'adjustment' then perform app_private.require_reason(p_note); end if;
  select coalesce(sum(quantity), 0) into v_on from app.stock_movements where product_id = p.id;
  if v_on + p_quantity < 0 then raise exception 'not enough stock' using errcode = 'AW108'; end if;
  insert into app.stock_movements (organization_id, product_id, quantity, reason, unit_cost_minor, note, created_by)
  values (p.organization_id, p.id, p_quantity, p_reason, p_unit_cost_minor, nullif(trim(p_note), ''), app_private.current_user_id())
  returning id into v_id;
  return v_id;
end $$;

-- A sale: lines as parallel arrays (product ids, quantities); paid at once. Returns the sale id.
create or replace function app.create_pos_sale(p_org uuid, p_products uuid[], p_quantities int[], p_method text,
  p_booking_reference text, p_payment_reference text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_sale uuid; v_bp smallint := app_private.org_vat_bp(p_org); v_total bigint := 0; v_vat bigint := 0; i int; pr app.products;
        v_line_total bigint; v_line_vat bigint; v_on int; v_booking uuid; v_customer uuid; v_phone text; v_today date := app_private.dubai_today();
begin
  perform app_private.require_permission(p_org, 'pos.sell');
  if p_products is null or cardinality(p_products) = 0 or cardinality(p_products) <> cardinality(p_quantities) or cardinality(p_products) > 50 then
    raise exception 'a sale needs at least one product' using errcode = 'AW071';
  end if;
  if p_method not in ('cash','card_terminal','bank_transfer','other') then raise exception 'bad method' using errcode = '22023'; end if;
  if nullif(trim(p_booking_reference), '') is not null then
    select id, contact_phone into v_booking, v_phone from app.bookings where organization_id = p_org and reference = upper(trim(p_booking_reference))
       and status not in ('cancelled','expired');
    if v_booking is null then raise exception 'booking not found' using errcode = 'AW023'; end if;
    select id into v_customer from app.customers where organization_id = p_org and phone = v_phone;
  end if;
  insert into app.pos_sales (organization_id, number, booking_id, customer_id, total_minor, vat_minor, created_by)
  values (p_org, app_private.next_document_number(p_org, 'sale', v_today), v_booking, v_customer, 0, 0, app_private.current_user_id())
  returning id into v_sale;
  for i in 1 .. cardinality(p_products) loop
    select * into pr from app.products where id = p_products[i] and organization_id = p_org for update;
    if not found or not pr.active then raise exception 'product not available' using errcode = 'AW023'; end if;
    if p_quantities[i] is null or p_quantities[i] < 1 or p_quantities[i] > 1000 then raise exception 'bad quantity' using errcode = '22023'; end if;
    if pr.track_stock then
      select coalesce(sum(quantity), 0) into v_on from app.stock_movements where product_id = pr.id;
      if v_on < p_quantities[i] then raise exception 'not enough stock of %', pr.name_en using errcode = 'AW108'; end if;
      insert into app.stock_movements (organization_id, product_id, quantity, reason, sale_id, created_by)
      values (p_org, pr.id, -p_quantities[i], 'sale', v_sale, app_private.current_user_id());
    end if;
    v_line_total := p_quantities[i]::bigint * pr.price_minor;
    v_line_vat := (v_line_total * v_bp * 2 + (10000 + v_bp)) / (2 * (10000 + v_bp));
    insert into app.pos_sale_lines (organization_id, sale_id, product_id, description, quantity, unit_price_minor, vat_rate_bp, total_minor, vat_minor)
    values (p_org, v_sale, pr.id, pr.name_en, p_quantities[i], pr.price_minor, v_bp, v_line_total, v_line_vat);
    v_total := v_total + v_line_total; v_vat := v_vat + v_line_vat;
  end loop;
  update app.pos_sales set total_minor = v_total, vat_minor = v_vat where id = v_sale;   -- same transaction ⇒ allowed by the guard
  if v_total > 0 then
    insert into app.payments (organization_id, sale_id, customer_id, receipt_number, method, amount_minor, received_on, reference, created_by)
    values (p_org, v_sale, v_customer, app_private.next_document_number(p_org, 'receipt', v_today), p_method, v_total, v_today,
            nullif(trim(p_payment_reference), ''), app_private.current_user_id());
  end if;
  return v_sale;
end $$;

create or replace function app.void_pos_sale(p_sale uuid, p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare s app.pos_sales; m record;
begin
  select * into s from app.pos_sales where id = p_sale for update;
  if not found then raise exception 'sale not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(s.organization_id, 'invoices.issue');
  perform app_private.require_reason(p_reason);
  if s.status = 'voided' then raise exception 'already voided' using errcode = 'AW020'; end if;
  if (s.created_at at time zone 'Asia/Dubai')::date <> app_private.dubai_today() then
    raise exception 'only today''s sales can be voided; refund it instead' using errcode = 'AW109';
  end if;
  if exists (select 1 from app.refunds r join app.payments p on p.id = r.payment_id where p.sale_id = s.id and r.status <> 'rejected') then
    raise exception 'this sale has refunds' using errcode = 'AW107';
  end if;
  update app.payments set status = 'reversed', reversed_reason = left('Sale voided: ' || trim(p_reason), 500), reversed_at = now(),
                          reversed_by = app_private.current_user_id()
   where sale_id = s.id and status = 'recorded';
  for m in select product_id, quantity from app.stock_movements where sale_id = s.id and reason = 'sale' loop
    insert into app.stock_movements (organization_id, product_id, quantity, reason, sale_id, note, created_by)
    values (s.organization_id, m.product_id, -m.quantity, 'void', s.id, 'Sale voided', app_private.current_user_id());
  end loop;
  update app.pos_sales set status = 'voided', void_reason = trim(p_reason), voided_by = app_private.current_user_id(), voided_at = now() where id = s.id;
  return s.id;
end $$;

do $$
declare f text;
begin
  foreach f in array array['app.record_stock(uuid, int, text, bigint, text)', 'app.create_pos_sale(uuid, uuid[], int[], text, text, text)',
    'app.void_pos_sale(uuid, text)'] loop
    execute 'revoke all on function ' || f || ' from public, anon';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
