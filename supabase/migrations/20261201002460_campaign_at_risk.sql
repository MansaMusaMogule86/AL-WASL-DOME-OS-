-- =============================================================================
-- D-059: campaigns can target the retention page's "at risk" group (last visit 14–30 days ago), so its win-back button
-- reaches exactly the customers it shows (consent still required).
-- =============================================================================

alter table app.campaigns drop constraint campaigns_segment_check;
alter table app.campaigns add constraint campaigns_segment_check
  check (segment in ('all','members','new','regulars','at_risk','lapsed','birthdays'));

create or replace function app_private.segment_members(p_org uuid, p_segment text, p_channel text)
returns table (customer_id uuid) language sql stable set search_path = '' as $$
  select c.id from app.customers c join app_private.customer_activity(p_org) a on a.customer_id = c.id
   where c.organization_id = p_org and c.status = 'active' and c.marketing_consent
     and (case p_channel when 'whatsapp' then c.phone is not null else c.email is not null end)
     and case p_segment
           when 'all' then true
           when 'members' then exists (select 1 from app.memberships m where m.customer_id = c.id and m.status = 'active'
                                         and (now() at time zone 'Asia/Dubai')::date between m.starts_on and m.ends_on)
           when 'new' then c.created_at > now() - interval '30 days'
           when 'regulars' then a.visits_90 >= 3
           when 'at_risk' then a.last_visit < now() - interval '14 days' and a.last_visit >= now() - interval '30 days'
           when 'lapsed' then a.last_visit is not null and a.last_visit < now() - interval '30 days'
           when 'birthdays' then extract(month from c.date_of_birth) = extract(month from (now() at time zone 'Asia/Dubai'))
           else false end
$$;
revoke all on function app_private.segment_members(uuid, text, text) from public, anon, authenticated;

create or replace function app.segment_sizes(p_org uuid, p_channel text)
returns table (segment text, customers int) language plpgsql stable security definer set search_path = '' as $$
begin
  perform app_private.require_permission(p_org, 'marketing.read');
  return query select s, (select count(*)::int from app_private.segment_members(p_org, s, p_channel))
    from unnest(array['all','members','new','regulars','at_risk','lapsed','birthdays']) s;
end $$;
