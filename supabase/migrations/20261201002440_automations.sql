-- =============================================================================
-- D-059 (part 5): automations — rule-based WhatsApp messages that come due by themselves.
--   * Rules: booking reminder (starts within 24 h), thank-you (played in the last 48 h), membership expiring (ends within
--     7 days), win-back (lapsed: last visit 30+ days ago; once a month), birthday (today; once a year).
--   * No provider is connected (rule 13): the system computes the DUE QUEUE; staff log + open each message in their own
--     WhatsApp, or skip it. communications.automation_key is unique ⇒ a message is never logged twice; a skip is recorded too.
--   * Reminders and membership notices are service messages (no marketing consent needed); thank-you, win-back and
--     birthday messages are marketing and require consent (customer matched by phone).
--   * Managed by marketing.manage; the queue can be worked by marketing.manage or communications.manage (reception).
-- =============================================================================

create table app.automation_rules (
  organization_id uuid not null references app.organizations(id),
  kind            text not null check (kind in ('booking_reminder','thank_you','membership_expiring','win_back','birthday')),
  enabled         boolean not null default true,
  body            text not null check (length(trim(body)) between 2 and 1000),
  coupon_id       uuid,
  is_demo         boolean not null default false,
  updated_by      uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  primary key (organization_id, kind),
  foreign key (organization_id, coupon_id) references app.coupons(organization_id, id)
);

create table app.automation_skips (
  organization_id uuid not null references app.organizations(id),
  automation_key  text not null check (automation_key ~ '^[a-z_]+:[0-9a-f-]{36}(:[0-9-]{4,10})?$'),
  skipped_by      uuid,
  skipped_at      timestamptz not null default now(),
  is_demo         boolean not null default false,
  primary key (organization_id, automation_key)
);

do $$
declare t text;
begin
  foreach t in array array['automation_rules','automation_skips'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
    execute format('grant select on app.%I to authenticated', t);
    execute format('create policy %I on app.%I for select to authenticated using (app_private.has_permission(organization_id, %L) or app_private.has_permission(organization_id, %L))',
                   t || '_select', t, 'marketing.read', 'communications.manage');
    execute format('create trigger %I after insert or update or delete on app.%I for each row execute function app_private.audit_row()', 'audit_' || t, t);
    execute format('create trigger %I before insert on app.%I for each row execute function app_private.force_demo_in_demo_org()', t || '_demo_flag', t);
  end loop;
end $$;
create trigger automation_rules_touch before update on app.automation_rules for each row execute function app_private.touch_updated_at();

grant insert (organization_id, kind, enabled, body, coupon_id, updated_by) on app.automation_rules to authenticated;
grant update (enabled, body, coupon_id, updated_by) on app.automation_rules to authenticated;
create policy automation_rules_insert on app.automation_rules for insert to authenticated
  with check (app_private.has_permission(organization_id, 'marketing.manage') and updated_by = app_private.current_user_id());
create policy automation_rules_update on app.automation_rules for update to authenticated
  using (app_private.has_permission(organization_id, 'marketing.manage'))
  with check (app_private.has_permission(organization_id, 'marketing.manage') and updated_by = app_private.current_user_id());

create or replace function app_private.require_queue_worker(p_org uuid)
returns void language plpgsql stable security definer set search_path = '' as $$
begin
  if p_org is null or not (app_private.has_permission(p_org, 'marketing.manage') or app_private.has_permission(p_org, 'communications.manage')) then
    raise exception 'permission denied: automations' using errcode = '42501';
  end if;
end $$;

-- Every message currently due (enabled rules, not yet logged or skipped), text filled in.
create or replace function app_private.automation_due(p_org uuid)
returns table (automation_key text, kind text, customer_id uuid, contact_name text, phone text, context text, body text)
language sql stable set search_path = '' as $$
  with today as (select (now() at time zone 'Asia/Dubai')::date as d),
  consenting as (select c.* from app.customers c where c.organization_id = p_org and c.status = 'active' and c.marketing_consent and c.phone is not null),
  items as (
    -- booking reminders (service message)
    select 'booking_reminder:' || b.id as k, 'booking_reminder' as kind, cu.id as customer_id, coalesce(cu.full_name, b.contact_name) as name, b.contact_phone as phone,
           b.reference || ' · ' || f.code || ' · ' || to_char(lower(b.period) at time zone 'Asia/Dubai', 'DD Mon HH24:MI') as ctx,
           to_char(lower(b.period) at time zone 'Asia/Dubai', 'DD Mon') as d, to_char(lower(b.period) at time zone 'Asia/Dubai', 'HH24:MI') as t,
           f.name_en as pitch, b.reference as ref, null::date as ends_on
      from app.bookings b join app.facility_resources f on f.id = b.resource_id
      left join app.customers cu on cu.organization_id = b.organization_id and cu.phone = b.contact_phone
     where b.organization_id = p_org and b.status in ('confirmed','pending_payment') and b.contact_phone is not null
       and lower(b.period) between now() and now() + interval '24 hours'
    union all
    -- thank-you after playing (marketing ⇒ consent)
    select 'thank_you:' || b.id, 'thank_you', cu.id, cu.full_name, cu.phone,
           b.reference || ' · ' || f.code || ' · ' || to_char(lower(b.period) at time zone 'Asia/Dubai', 'DD Mon HH24:MI'),
           to_char(lower(b.period) at time zone 'Asia/Dubai', 'DD Mon'), to_char(lower(b.period) at time zone 'Asia/Dubai', 'HH24:MI'), f.name_en, b.reference, null
      from app.bookings b join app.facility_resources f on f.id = b.resource_id join consenting cu on cu.phone = b.contact_phone
     where b.organization_id = p_org and b.status in ('checked_in','completed') and upper(b.period) between now() - interval '48 hours' and now()
    union all
    -- membership expiring (service message)
    select 'membership_expiring:' || m.id, 'membership_expiring', cu.id, cu.full_name, cu.phone,
           mp.name_en || ' · ' || to_char(m.ends_on, 'DD Mon YYYY'), null, null, null, null, m.ends_on
      from app.memberships m join app.customers cu on cu.id = m.customer_id join app.membership_plans mp on mp.id = m.plan_id, today
     where m.organization_id = p_org and m.status = 'active' and cu.phone is not null and cu.status = 'active'
       and m.ends_on between today.d and today.d + 7
       and not exists (select 1 from app.memberships n where n.customer_id = m.customer_id and n.status = 'active' and n.starts_on > m.ends_on - 1 and n.id <> m.id)
    union all
    -- win-back: lapsed 30+ days, once a month
    select 'win_back:' || cu.id || ':' || to_char(today.d, 'YYYY-MM'), 'win_back', cu.id, cu.full_name, cu.phone,
           to_char(a.last_visit at time zone 'Asia/Dubai', 'DD Mon YYYY'), null, null, null, null, null
      from consenting cu join app_private.customer_activity(p_org) a on a.customer_id = cu.id, today
     where a.last_visit is not null and a.last_visit < now() - interval '30 days'
    union all
    -- birthday today, once a year
    select 'birthday:' || cu.id || ':' || to_char(today.d, 'YYYY'), 'birthday', cu.id, cu.full_name, cu.phone, to_char(cu.date_of_birth, 'DD Mon'),
           null, null, null, null, null
      from consenting cu, today
     where to_char(cu.date_of_birth, 'MM-DD') = to_char(today.d, 'MM-DD')
  )
  select i.k, i.kind, i.customer_id, i.name, i.phone, i.ctx,
         replace(replace(replace(replace(replace(replace(replace(replace(replace(r.body,
           '{name}', coalesce(i.name, '')), '{first_name}', split_part(regexp_replace(trim(coalesce(i.name, '')), '^DEMO\s+', ''), ' ', 1)),
           '{venue}', o.display_name_en), '{code}', coalesce(cp.code, '')), '{date}', coalesce(i.d, '')), '{time}', coalesce(i.t, '')),
           '{pitch}', coalesce(i.pitch, '')), '{reference}', coalesce(i.ref, '')), '{ends_on}', coalesce(to_char(i.ends_on, 'DD Mon YYYY'), ''))
    from items i
    join app.automation_rules r on r.organization_id = p_org and r.kind = i.kind and r.enabled
    join app.organizations o on o.id = p_org
    left join app.coupons cp on cp.id = r.coupon_id
   where not exists (select 1 from app.communications m where m.organization_id = p_org and m.automation_key = i.k)
     and not exists (select 1 from app.automation_skips s where s.organization_id = p_org and s.automation_key = i.k)
$$;

create or replace function app.automation_queue(p_org uuid)
returns table (automation_key text, kind text, customer_id uuid, contact_name text, phone text, context text, body text)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app_private.require_queue_worker(p_org);
  return query select * from app_private.automation_due(p_org) d order by d.kind, d.context;
end $$;

-- Counts only (no personal data) for anyone with marketing.read.
create or replace function app.automation_counts(p_org uuid)
returns table (kind text, due int, sent_30 int, skipped_30 int)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app_private.require_permission(p_org, 'marketing.read');
  return query
    select k, (select count(*)::int from app_private.automation_due(p_org) d where d.kind = k),
           (select count(*)::int from app.communications m where m.organization_id = p_org and m.automation_key like k || ':%' and m.created_at > now() - interval '30 days'),
           (select count(*)::int from app.automation_skips s where s.organization_id = p_org and s.automation_key like k || ':%' and s.skipped_at > now() - interval '30 days')
      from unnest(array['booking_reminder','thank_you','membership_expiring','win_back','birthday']) k;
end $$;

create or replace function app.log_automation_message(p_org uuid, p_key text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare d record; v_id uuid;
begin
  perform app_private.require_queue_worker(p_org);
  select * into d from app_private.automation_due(p_org) x where x.automation_key = p_key;
  if not found then
    if exists (select 1 from app.communications where organization_id = p_org and automation_key = p_key) then
      raise exception 'already sent' using errcode = '23505';
    end if;
    raise exception 'this message is not due' using errcode = 'AW106';
  end if;
  insert into app.communications (organization_id, customer_id, contact_name, contact_phone, channel, direction, body, automation_key, created_by)
  values (p_org, d.customer_id, d.contact_name, d.phone, 'whatsapp', 'outbound', left(d.body, 4000), d.automation_key, app_private.current_user_id())
  returning id into v_id;
  return v_id;
end $$;

create or replace function app.skip_automation_message(p_org uuid, p_key text)
returns text language plpgsql security definer set search_path = '' as $$
begin
  perform app_private.require_queue_worker(p_org);
  if not exists (select 1 from app_private.automation_due(p_org) x where x.automation_key = p_key) then
    raise exception 'this message is not due' using errcode = 'AW106';
  end if;
  insert into app.automation_skips (organization_id, automation_key, skipped_by) values (p_org, p_key, app_private.current_user_id());
  return p_key;
end $$;

-- The automated message just logged, to open it in WhatsApp (marketing staff cannot read the whole message log).
create or replace function app.automation_message(p_org uuid, p_id uuid)
returns table (contact_name text, phone text, body text) language plpgsql stable security definer set search_path = '' as $$
begin
  perform app_private.require_queue_worker(p_org);
  return query select m.contact_name, m.contact_phone, m.body from app.communications m
    where m.id = p_id and m.organization_id = p_org and m.automation_key is not null and m.created_at > now() - interval '1 day';
end $$;

revoke all on function app_private.automation_due(uuid) from public, anon, authenticated;
revoke all on function app_private.require_queue_worker(uuid) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['app.automation_queue(uuid)', 'app.automation_counts(uuid)', 'app.log_automation_message(uuid, text)',
    'app.skip_automation_message(uuid, text)', 'app.automation_message(uuid, uuid)'] loop
    execute 'revoke all on function ' || f || ' from public, anon';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
