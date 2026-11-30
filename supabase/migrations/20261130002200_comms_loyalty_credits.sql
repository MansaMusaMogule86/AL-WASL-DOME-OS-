-- =============================================================================
-- D-056: academy communications desk, loyalty points and customer credits.
-- * Communications: message templates + a log. Nothing is SENT by the system (no email/WhatsApp provider is authorized,
--   Phase 07): staff open their own WhatsApp / email client with the prepared text, and the log records what was done.
-- * Loyalty: points ledger per customer (not money), a reward catalogue, tiers derived from lifetime points.
-- * Customer credits: store-credit ledger in fils (money: bigint + currency). Entries are immutable; a mistake is
--   corrected with a reversing entry; the balance can never go negative (row lock on the customer).
--   ⚖ Treatment of credit top-ups (deferred revenue / VAT point, D-017) must be confirmed by the accountant.
-- =============================================================================

insert into app.permissions (key, module, description_en, description_ar, is_sensitive) values
  ('communications.read',   'communications', 'View message templates and the communications log',
                                              'عرض قوالب الرسائل وسجل التواصل', false),
  ('communications.manage', 'communications', 'Prepare and log messages; manage templates',
                                              'تحضير الرسائل وتسجيلها وإدارة القوالب', false),
  ('loyalty.manage',        'customers', 'Award and redeem loyalty points; manage rewards and loyalty settings',
                                         'منح نقاط الولاء واستبدالها وإدارة المكافآت وإعدادات الولاء', false),
  ('credits.use',           'finance', 'Record credit top-ups received and use customer credit',
                                       'تسجيل شحن الرصيد المستلم واستخدام رصيد العميل', true),
  ('credits.issue',         'finance', 'Issue goodwill / refund credit and reverse credit entries',
                                       'منح رصيد تعويض أو استرداد وعكس قيود الرصيد', true);

insert into app.role_permissions (role_id, permission_key)
select r.id, g.perm from app.roles r
  join (values
    ('owner','communications.read'), ('owner','communications.manage'), ('owner','loyalty.manage'), ('owner','credits.use'), ('owner','credits.issue'),
    ('manager','communications.read'), ('manager','communications.manage'), ('manager','loyalty.manage'), ('manager','credits.use'), ('manager','credits.issue'),
    ('accountant','communications.read'), ('accountant','credits.use'), ('accountant','credits.issue'),
    ('receptionist','communications.read'), ('receptionist','communications.manage'), ('receptionist','loyalty.manage'), ('receptionist','credits.use'),
    ('operations','communications.read'),
    ('auditor','communications.read')
  ) as g(role_key, perm) on g.role_key = r.key
 where r.organization_id is null;

-- ======================================================== communications
create table app.message_templates (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  name            text not null check (length(trim(name)) between 2 and 80),
  channel         text not null default 'any' check (channel in ('any','whatsapp','email')),
  subject         text check (subject is null or length(subject) <= 200),
  body_en         text not null check (length(trim(body_en)) between 2 and 4000),
  body_ar         text check (body_ar is null or length(body_ar) <= 4000),
  active          boolean not null default true,
  is_demo         boolean not null default false,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, id)
);
create unique index message_templates_name_uniq on app.message_templates (organization_id, lower(trim(name)));

create table app.communications (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  academy_id      uuid,
  contact_id      uuid,
  contact_name    text check (contact_name is null or length(contact_name) <= 160),
  contact_phone   text check (contact_phone is null or contact_phone ~ '^\+[1-9][0-9]{6,14}$'),
  contact_email   text check (contact_email is null or length(contact_email) <= 254),
  channel         text not null check (channel in ('whatsapp','email','phone_call','sms','in_person','other')),
  direction       text not null default 'outbound' check (direction in ('outbound','inbound')),
  subject         text check (subject is null or length(subject) <= 200),
  body            text not null check (length(trim(body)) between 1 and 4000),
  template_id     uuid,
  is_demo         boolean not null default false,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, academy_id) references app.academies(organization_id, id),
  foreign key (organization_id, contact_id) references app.academy_contacts(organization_id, id),
  foreign key (organization_id, template_id) references app.message_templates(organization_id, id),
  check (channel <> 'whatsapp' or contact_phone is not null),
  check (channel <> 'email' or contact_email is not null)
);
create index communications_academy_idx on app.communications (organization_id, academy_id, created_at desc);

-- ================================================================ loyalty
create table app.loyalty_settings (
  organization_id uuid primary key references app.organizations(id),
  enabled         boolean not null default true,
  points_per_visit int not null default 10 check (points_per_visit between 0 and 1000),
  silver_at       int not null default 500 check (silver_at > 0),
  gold_at         int not null default 1500 check (gold_at > silver_at),
  updated_at      timestamptz not null default now()
);

create table app.loyalty_rewards (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  name_en         text not null check (length(trim(name_en)) between 2 and 80),
  name_ar         text check (name_ar is null or length(trim(name_ar)) between 2 and 80),
  points_cost     int not null check (points_cost between 1 and 1000000),
  description     text check (description is null or length(description) <= 500),
  active          boolean not null default true,
  is_demo         boolean not null default false,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, id)
);
create unique index loyalty_rewards_name_uniq on app.loyalty_rewards (organization_id, lower(trim(name_en)));

create table app.loyalty_entries (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  customer_id     uuid not null,
  points          int not null check (points <> 0 and points between -1000000 and 1000000),
  kind            text not null check (kind in ('earn','redeem','adjust')),
  reason          text not null check (length(trim(reason)) between 2 and 300),
  reward_id       uuid,
  is_demo         boolean not null default false,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, customer_id) references app.customers(organization_id, id),
  foreign key (organization_id, reward_id) references app.loyalty_rewards(organization_id, id),
  check ((kind = 'earn' and points > 0) or (kind = 'redeem' and points < 0) or kind = 'adjust')
);
create index loyalty_entries_customer_idx on app.loyalty_entries (customer_id, created_at desc);

-- ======================================================= customer credits
create table app.customer_credit_entries (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  customer_id     uuid not null,
  kind            text not null check (kind in ('topup','goodwill','refund_credit','use','reversal')),
  amount_minor    bigint not null check (amount_minor <> 0),
  currency        char(3) not null default 'AED' check (currency ~ '^[A-Z]{3}$'),
  method          text check (method in ('bank_transfer','cash','card_terminal','cheque','other')),
  reference       text check (reference is null or length(reference) <= 120),
  reason          text check (reason is null or length(reason) <= 500),
  reverses_id     uuid,
  is_demo         boolean not null default false,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, customer_id) references app.customers(organization_id, id),
  foreign key (organization_id, reverses_id) references app.customer_credit_entries(organization_id, id),
  check ((kind in ('topup','goodwill','refund_credit') and amount_minor > 0) or (kind = 'use' and amount_minor < 0) or kind = 'reversal'),
  check ((kind = 'topup') = (method is not null)),
  check ((kind = 'reversal') = (reverses_id is not null))
);
create unique index customer_credit_one_reversal on app.customer_credit_entries (reverses_id) where reverses_id is not null;
create index customer_credit_customer_idx on app.customer_credit_entries (customer_id, created_at desc);

-- ===================================================== immutability, RLS
create trigger communications_immutable before update or delete on app.communications
  for each row execute function app_private.immutable_document();
create trigger loyalty_entries_immutable before update or delete on app.loyalty_entries
  for each row execute function app_private.immutable_document();
create trigger customer_credit_entries_immutable before update or delete on app.customer_credit_entries
  for each row execute function app_private.immutable_document();

do $$
declare t text; p text;
begin
  foreach t in array array['message_templates','communications','loyalty_settings','loyalty_rewards','loyalty_entries','customer_credit_entries'] loop
    p := case when t in ('message_templates','communications') then 'communications.read' else 'customers.read' end;
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
    execute format('grant select on app.%I to authenticated', t);
    execute format('create policy %I on app.%I for select to authenticated using (app_private.has_permission(organization_id, %L))', t || '_select', t, p);
    execute format('create trigger %I after insert or update or delete on app.%I for each row execute function app_private.audit_row()', 'audit_' || t, t);
    if t not in ('loyalty_settings') then
      execute format('create trigger %I before insert on app.%I for each row execute function app_private.force_demo_in_demo_org()', t || '_demo_flag', t);
    end if;
  end loop;
end $$;
create trigger message_templates_touch before update on app.message_templates for each row execute function app_private.touch_updated_at();
create trigger loyalty_rewards_touch before update on app.loyalty_rewards for each row execute function app_private.touch_updated_at();
create trigger loyalty_settings_touch before update on app.loyalty_settings for each row execute function app_private.touch_updated_at();

-- Directly editable reference data.
grant insert (organization_id, name, channel, subject, body_en, body_ar, created_by) on app.message_templates to authenticated;
grant update (name, channel, subject, body_en, body_ar, active) on app.message_templates to authenticated;
create policy message_templates_insert on app.message_templates for insert to authenticated
  with check (app_private.has_permission(organization_id, 'communications.manage') and created_by = app_private.current_user_id());
create policy message_templates_update on app.message_templates for update to authenticated
  using (app_private.has_permission(organization_id, 'communications.manage'))
  with check (app_private.has_permission(organization_id, 'communications.manage'));

grant insert (organization_id, academy_id, contact_id, contact_name, contact_phone, contact_email, channel, direction, subject, body,
              template_id, created_by) on app.communications to authenticated;
create policy communications_insert on app.communications for insert to authenticated
  with check (app_private.has_permission(organization_id, 'communications.manage') and created_by = app_private.current_user_id());

grant insert (organization_id, enabled, points_per_visit, silver_at, gold_at) on app.loyalty_settings to authenticated;
grant update (enabled, points_per_visit, silver_at, gold_at) on app.loyalty_settings to authenticated;
create policy loyalty_settings_insert on app.loyalty_settings for insert to authenticated
  with check (app_private.has_permission(organization_id, 'loyalty.manage'));
create policy loyalty_settings_update on app.loyalty_settings for update to authenticated
  using (app_private.has_permission(organization_id, 'loyalty.manage')) with check (app_private.has_permission(organization_id, 'loyalty.manage'));

grant insert (organization_id, name_en, name_ar, points_cost, description) on app.loyalty_rewards to authenticated;
grant update (name_en, name_ar, points_cost, description, active) on app.loyalty_rewards to authenticated;
create policy loyalty_rewards_insert on app.loyalty_rewards for insert to authenticated
  with check (app_private.has_permission(organization_id, 'loyalty.manage'));
create policy loyalty_rewards_update on app.loyalty_rewards for update to authenticated
  using (app_private.has_permission(organization_id, 'loyalty.manage')) with check (app_private.has_permission(organization_id, 'loyalty.manage'));

-- ================================================================== views
create view app.loyalty_balances with (security_invoker = true) as
select c.organization_id, c.id as customer_id, c.full_name, c.phone,
       coalesce(sum(e.points), 0)::int as points,
       coalesce(sum(e.points) filter (where e.points > 0 and e.kind <> 'adjust'), 0)::int as lifetime_earned,
       case when coalesce(sum(e.points) filter (where e.points > 0 and e.kind <> 'adjust'), 0) >= coalesce(s.gold_at, 1500) then 'gold'
            when coalesce(sum(e.points) filter (where e.points > 0 and e.kind <> 'adjust'), 0) >= coalesce(s.silver_at, 500) then 'silver'
            else 'bronze' end as tier,
       max(e.created_at) as last_activity
  from app.customers c
  left join app.loyalty_entries e on e.customer_id = c.id
  left join app.loyalty_settings s on s.organization_id = c.organization_id
 group by c.organization_id, c.id, c.full_name, c.phone, s.gold_at, s.silver_at;

create view app.customer_credit_balances with (security_invoker = true) as
select c.organization_id, c.id as customer_id, c.full_name, c.phone,
       coalesce(sum(e.amount_minor), 0)::bigint as balance_minor,
       coalesce(sum(e.amount_minor) filter (where e.amount_minor > 0 and e.kind <> 'reversal'), 0)::bigint as total_added_minor,
       coalesce(-sum(e.amount_minor) filter (where e.kind = 'use'), 0)::bigint as total_used_minor,
       max(e.created_at) as last_activity
  from app.customers c
  left join app.customer_credit_entries e on e.customer_id = c.id
 group by c.organization_id, c.id, c.full_name, c.phone;
grant select on app.loyalty_balances, app.customer_credit_balances to authenticated;

-- ============================================================== functions
create or replace function app.loyalty_award(p_customer uuid, p_points int, p_reason text)
returns int language plpgsql security definer set search_path = '' as $$
declare c app.customers; v_bal int;
begin
  select * into c from app.customers where id = p_customer for update;   -- serialises points per customer
  if not found then raise exception 'customer not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(c.organization_id, 'loyalty.manage');
  if c.status <> 'active' then raise exception 'customer is archived' using errcode = 'AW060'; end if;
  if coalesce((select enabled from app.loyalty_settings where organization_id = c.organization_id), true) is false then
    raise exception 'the loyalty programme is switched off' using errcode = 'AW080';
  end if;
  if p_points is null or p_points < 1 or p_points > 100000 then raise exception 'invalid points' using errcode = 'AW073'; end if;
  insert into app.loyalty_entries (organization_id, customer_id, points, kind, reason, created_by)
  values (c.organization_id, c.id, p_points, 'earn', trim(coalesce(nullif(p_reason, ''), 'Visit')), app_private.current_user_id());
  select coalesce(sum(points), 0) into v_bal from app.loyalty_entries where customer_id = c.id;
  return v_bal;
end $$;

create or replace function app.loyalty_redeem(p_customer uuid, p_reward uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare c app.customers; r app.loyalty_rewards; v_bal int;
begin
  select * into c from app.customers where id = p_customer for update;
  if not found then raise exception 'customer not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(c.organization_id, 'loyalty.manage');
  select * into r from app.loyalty_rewards where id = p_reward and organization_id = c.organization_id and active;
  if not found then raise exception 'reward not found' using errcode = 'AW023'; end if;
  select coalesce(sum(points), 0) into v_bal from app.loyalty_entries where customer_id = c.id;
  if v_bal < r.points_cost then raise exception 'not enough points' using errcode = 'AW051'; end if;
  insert into app.loyalty_entries (organization_id, customer_id, points, kind, reason, reward_id, created_by)
  values (c.organization_id, c.id, -r.points_cost, 'redeem', left('Reward: ' || r.name_en, 300), r.id, app_private.current_user_id());
  return v_bal - r.points_cost;
end $$;

-- Manual correction (+/-) with a reason; never below zero.
create or replace function app.loyalty_adjust(p_customer uuid, p_points int, p_reason text)
returns int language plpgsql security definer set search_path = '' as $$
declare c app.customers; v_bal int;
begin
  select * into c from app.customers where id = p_customer for update;
  if not found then raise exception 'customer not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(c.organization_id, 'loyalty.manage');
  perform app_private.require_reason(p_reason);
  if p_points is null or p_points = 0 or abs(p_points) > 100000 then raise exception 'invalid points' using errcode = 'AW073'; end if;
  select coalesce(sum(points), 0) into v_bal from app.loyalty_entries where customer_id = c.id;
  if v_bal + p_points < 0 then raise exception 'points cannot go below zero' using errcode = 'AW051'; end if;
  insert into app.loyalty_entries (organization_id, customer_id, points, kind, reason, created_by)
  values (c.organization_id, c.id, p_points, 'adjust', trim(p_reason), app_private.current_user_id());
  return v_bal + p_points;
end $$;

create or replace function app_private.credit_balance(p_customer uuid)
returns bigint language sql stable security definer set search_path = '' as $$
  select coalesce(sum(amount_minor), 0)::bigint from app.customer_credit_entries where customer_id = p_customer
$$;

-- Adds credit: 'topup' = money received (needs a method; credits.use); 'goodwill' / 'refund_credit' = issued (credits.issue).
create or replace function app.add_customer_credit(p_customer uuid, p_kind text, p_amount_minor bigint, p_method text,
                                                   p_reference text, p_reason text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare c app.customers;
begin
  select * into c from app.customers where id = p_customer for update;
  if not found then raise exception 'customer not found' using errcode = 'AW023'; end if;
  if p_kind = 'topup' then
    perform app_private.require_permission(c.organization_id, 'credits.use');
    if p_method is null then raise exception 'a payment method is required' using errcode = '22023'; end if;
  elsif p_kind in ('goodwill','refund_credit') then
    perform app_private.require_permission(c.organization_id, 'credits.issue');
    perform app_private.require_reason(p_reason);
  else
    raise exception 'invalid credit kind' using errcode = '22023';
  end if;
  if c.status <> 'active' then raise exception 'customer is archived' using errcode = 'AW060'; end if;
  if p_amount_minor is null or p_amount_minor <= 0 or p_amount_minor > 10000000 then raise exception 'invalid amount' using errcode = 'AW073'; end if;
  insert into app.customer_credit_entries (organization_id, customer_id, kind, amount_minor, method, reference, reason, created_by)
  values (c.organization_id, c.id, p_kind, p_amount_minor, case when p_kind = 'topup' then p_method end,
          nullif(trim(p_reference), ''), nullif(trim(p_reason), ''), app_private.current_user_id());
  return app_private.credit_balance(c.id);
end $$;

create or replace function app.use_customer_credit(p_customer uuid, p_amount_minor bigint, p_reference text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare c app.customers; v_bal bigint;
begin
  select * into c from app.customers where id = p_customer for update;   -- serialises spending per customer
  if not found then raise exception 'customer not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(c.organization_id, 'credits.use');
  if p_amount_minor is null or p_amount_minor <= 0 then raise exception 'invalid amount' using errcode = 'AW073'; end if;
  v_bal := app_private.credit_balance(c.id);
  if p_amount_minor > v_bal then raise exception 'not enough credit' using errcode = 'AW051'; end if;
  if nullif(trim(p_reference), '') is null then raise exception 'what the credit paid for is required' using errcode = 'AW024'; end if;
  insert into app.customer_credit_entries (organization_id, customer_id, kind, amount_minor, reference, created_by)
  values (c.organization_id, c.id, 'use', -p_amount_minor, trim(p_reference), app_private.current_user_id());
  return v_bal - p_amount_minor;
end $$;

-- Reverses one entry with the opposite amount (once). Reversing an addition is refused if the credit is already spent.
create or replace function app.reverse_credit_entry(p_entry uuid, p_reason text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare e app.customer_credit_entries; c app.customers; v_bal bigint;
begin
  select * into e from app.customer_credit_entries where id = p_entry;
  if not found then raise exception 'entry not found' using errcode = 'AW023'; end if;
  select * into c from app.customers where id = e.customer_id for update;
  perform app_private.require_permission(e.organization_id, 'credits.issue');
  perform app_private.require_reason(p_reason);
  if e.kind = 'reversal' then raise exception 'a reversal cannot be reversed' using errcode = 'AW020'; end if;
  if exists (select 1 from app.customer_credit_entries where reverses_id = e.id) then
    raise exception 'entry already reversed' using errcode = 'AW020';
  end if;
  v_bal := app_private.credit_balance(c.id);
  if v_bal - e.amount_minor < 0 then raise exception 'the credit has already been used' using errcode = 'AW051'; end if;
  insert into app.customer_credit_entries (organization_id, customer_id, kind, amount_minor, reason, reverses_id, reference, created_by)
  values (e.organization_id, e.customer_id, 'reversal', -e.amount_minor, trim(p_reason), e.id, e.reference, app_private.current_user_id());
  return v_bal - e.amount_minor;
end $$;

revoke all on function app_private.credit_balance(uuid) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['app.loyalty_award(uuid, int, text)', 'app.loyalty_redeem(uuid, uuid)', 'app.loyalty_adjust(uuid, int, text)',
    'app.add_customer_credit(uuid, text, bigint, text, text, text)', 'app.use_customer_credit(uuid, bigint, text)',
    'app.reverse_credit_entry(uuid, text)'] loop
    execute 'revoke all on function ' || f || ' from public, anon';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
