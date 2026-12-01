-- =============================================================================
-- D-059 (part 6): customer retention — read-only figures from visits (bookings matched to customers by phone).
--   * Groups (exclusive): active (last visit within 14 days), at risk (last visit 14–30 days ago), lapsed (30+ days),
--     never visited (customer record but no visit yet). Repeat rate = customers with 2+ visits / customers with a visit.
--   * Monthly cohorts by first visit (last 6 months): how many came back in each following month.
--   * Totals / cohorts need marketing.read (no personal data); the customer lists need customers.read or marketing.manage.
-- =============================================================================

create or replace function app.retention_summary(p_org uuid)
returns table (customers int, visited int, active int, at_risk int, lapsed int, never int, repeaters int, visits_90 int, spend_90_minor bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app_private.require_permission(p_org, 'marketing.read');
  return query
    select count(*)::int, count(*) filter (where a.visits_total > 0)::int,
           count(*) filter (where a.last_visit >= now() - interval '14 days')::int,
           count(*) filter (where a.last_visit < now() - interval '14 days' and a.last_visit >= now() - interval '30 days')::int,
           count(*) filter (where a.last_visit < now() - interval '30 days')::int,
           count(*) filter (where a.visits_total = 0)::int,
           count(*) filter (where a.visits_total >= 2)::int,
           coalesce(sum(a.visits_90), 0)::int,
           coalesce((select sum(b.price_total_minor) from app.bookings b join app.customers c on c.organization_id = b.organization_id and c.phone = b.contact_phone
                      where b.organization_id = p_org and c.status = 'active' and b.status in ('confirmed','checked_in','completed')
                        and lower(b.period) < now() and lower(b.period) > now() - interval '90 days'), 0)::bigint
      from app_private.customer_activity(p_org) a;
end $$;

-- Cohorts: customers by month of first visit (Dubai time), and how many visited again in month +1, +2, +3.
create or replace function app.retention_cohorts(p_org uuid)
returns table (cohort date, size int, m1 int, m2 int, m3 int)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app_private.require_permission(p_org, 'marketing.read');
  return query
    with v as (select c.id as cid, date_trunc('month', lower(b.period) at time zone 'Asia/Dubai')::date as mon
                 from app.bookings b join app.customers c on c.organization_id = b.organization_id and c.phone = b.contact_phone
                where b.organization_id = p_org and c.status = 'active' and b.status in ('confirmed','checked_in','completed') and lower(b.period) < now()),
         f as (select cid, min(mon) as first from v group by cid)
    select f.first, count(*)::int,
           count(*) filter (where exists (select 1 from v where v.cid = f.cid and v.mon = (f.first + interval '1 month')::date))::int,
           count(*) filter (where exists (select 1 from v where v.cid = f.cid and v.mon = (f.first + interval '2 months')::date))::int,
           count(*) filter (where exists (select 1 from v where v.cid = f.cid and v.mon = (f.first + interval '3 months')::date))::int
      from f where f.first >= (date_trunc('month', now() at time zone 'Asia/Dubai') - interval '5 months')::date
     group by f.first order by f.first desc;
end $$;

-- Customers in one group, with visits, last visit, spend and consent (personal data ⇒ customers.read or marketing.manage).
create or replace function app.retention_customers(p_org uuid, p_group text)
returns table (customer_id uuid, full_name text, phone text, marketing_consent boolean, visits_total int, visits_90 int,
               last_visit timestamptz, spend_minor bigint)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not (app_private.has_permission(p_org, 'customers.read') or app_private.has_permission(p_org, 'marketing.manage')) then
    raise exception 'permission denied: retention list' using errcode = '42501';
  end if;
  if p_group not in ('active','at_risk','lapsed','never','top') then raise exception 'unknown group' using errcode = '22023'; end if;
  return query
    select c.id, c.full_name, c.phone, c.marketing_consent, a.visits_total, a.visits_90, a.last_visit, a.spend_minor
      from app_private.customer_activity(p_org) a join app.customers c on c.id = a.customer_id
     where case p_group
             when 'active' then a.last_visit >= now() - interval '14 days'
             when 'at_risk' then a.last_visit < now() - interval '14 days' and a.last_visit >= now() - interval '30 days'
             when 'lapsed' then a.last_visit < now() - interval '30 days'
             when 'never' then a.visits_total = 0
             else a.visits_total > 0 end
     order by case when p_group = 'top' then -a.spend_minor else 0 end, a.last_visit desc nulls last, c.full_name
     limit case when p_group = 'top' then 20 else 200 end;
end $$;

do $$
declare f text;
begin
  foreach f in array array['app.retention_summary(uuid)', 'app.retention_cohorts(uuid)', 'app.retention_customers(uuid, text)'] loop
    execute 'revoke all on function ' || f || ' from public, anon';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
