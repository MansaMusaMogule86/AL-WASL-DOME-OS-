-- =============================================================================
-- D-059 (part 4): campaigns — a message to an audience segment of customers who gave marketing consent.
--   * No provider is connected (rule 13): staff work through the recipient list; each message opens in their own
--     WhatsApp / Gmail and is LOGGED (communications.campaign_id). One logged message per customer per campaign.
--   * Audiences are computed live from consent + visits (bookings matched by phone): everyone, members, new, regulars,
--     lapsed, birthdays this month. Customers without consent or without a phone / e-mail for the channel are never listed.
--   * Optional coupon: its code fills {code} in the text and its uses by recipients count as results.
--   * Results: messaged recipients who booked within 14 days of their message, the value of those bookings, coupon uses.
--   * marketing.manage runs campaigns (it may see the names / numbers of consenting recipients to message them).
-- =============================================================================

-- Visits per customer: bookings with the customer's phone that started and were not cancelled / no-show.
create or replace function app_private.customer_activity(p_org uuid)
returns table (customer_id uuid, visits_total int, visits_90 int, last_visit timestamptz, first_visit timestamptz, spend_minor bigint)
language sql stable set search_path = '' as $$
  select c.id, count(b.id)::int, count(b.id) filter (where lower(b.period) > now() - interval '90 days')::int,
         max(lower(b.period)), min(lower(b.period)), coalesce(sum(b.price_total_minor), 0)::bigint
    from app.customers c
    left join app.bookings b on b.organization_id = c.organization_id and b.contact_phone = c.phone
         and b.status in ('confirmed','checked_in','completed') and lower(b.period) < now()
   where c.organization_id = p_org and c.status = 'active'
   group by c.id
$$;

create table app.campaigns (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  name            text not null check (length(trim(name)) between 2 and 120),
  channel         text not null check (channel in ('whatsapp','email')),
  segment         text not null check (segment in ('all','members','new','regulars','lapsed','birthdays')),
  subject         text check (subject is null or length(subject) <= 200),
  body            text not null check (length(trim(body)) between 2 and 2000),
  coupon_id       uuid,
  status          text not null default 'active' check (status in ('active','completed','cancelled')),
  closed_at       timestamptz,
  is_demo         boolean not null default false,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, coupon_id) references app.coupons(organization_id, id),
  check ((status = 'active') = (closed_at is null)),
  check (channel <> 'email' or subject is not null)
);

alter table app.communications add constraint communications_campaign_fk
  foreign key (organization_id, campaign_id) references app.campaigns(organization_id, id);
create unique index communications_campaign_once on app.communications (campaign_id, customer_id) where campaign_id is not null;

alter table app.campaigns enable row level security;
alter table app.campaigns force row level security;
revoke all on app.campaigns from public, anon, authenticated;
grant select on app.campaigns to authenticated;
create policy campaigns_select on app.campaigns for select to authenticated using (app_private.has_permission(organization_id, 'marketing.read'));
grant insert (organization_id, name, channel, segment, subject, body, coupon_id, created_by) on app.campaigns to authenticated;
create policy campaigns_insert on app.campaigns for insert to authenticated
  with check (app_private.has_permission(organization_id, 'marketing.manage') and created_by = app_private.current_user_id());
create trigger audit_campaigns after insert or update or delete on app.campaigns for each row execute function app_private.audit_row();
create trigger campaigns_touch before update on app.campaigns for each row execute function app_private.touch_updated_at();
create trigger campaigns_demo_flag before insert on app.campaigns for each row execute function app_private.force_demo_in_demo_org();

-- Consenting, reachable customers of a segment.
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
           when 'lapsed' then a.last_visit is not null and a.last_visit < now() - interval '30 days'
           when 'birthdays' then extract(month from c.date_of_birth) = extract(month from (now() at time zone 'Asia/Dubai'))
           else false end
$$;

-- Size of every segment for a channel (no personal data).
create or replace function app.segment_sizes(p_org uuid, p_channel text)
returns table (segment text, customers int) language plpgsql stable security definer set search_path = '' as $$
begin
  perform app_private.require_permission(p_org, 'marketing.read');
  return query select s, (select count(*)::int from app_private.segment_members(p_org, s, p_channel))
    from unnest(array['all','members','new','regulars','lapsed','birthdays']) s;
end $$;

-- Recipients of a campaign: the segment now plus anyone already messaged (who may have left the segment since).
create or replace function app.campaign_recipients(p_campaign uuid)
returns table (customer_id uuid, full_name text, phone text, email text, message_id uuid, messaged_at timestamptz, message_body text, booked_after boolean)
language plpgsql stable security definer set search_path = '' as $$
declare k app.campaigns;
begin
  select * into k from app.campaigns where id = p_campaign;
  if not found then raise exception 'campaign not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(k.organization_id, 'marketing.manage');
  return query
    with ids as (select s.customer_id from app_private.segment_members(k.organization_id, k.segment, k.channel) s
                 union select m.customer_id from app.communications m where m.campaign_id = k.id)
    select c.id, c.full_name, c.phone, c.email, m.id, m.created_at, m.body,
           m.id is not null and exists (select 1 from app.bookings b where b.organization_id = k.organization_id and b.contact_phone = c.phone
                                          and b.status not in ('cancelled','expired') and b.created_at between m.created_at and m.created_at + interval '14 days')
      from ids join app.customers c on c.id = ids.customer_id
      left join app.communications m on m.campaign_id = k.id and m.customer_id = c.id
     order by m.created_at nulls first, c.full_name;
end $$;

-- Logs the campaign message to one recipient (text filled server-side) and returns it for opening in WhatsApp / Gmail.
create or replace function app.log_campaign_message(p_campaign uuid, p_customer uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare k app.campaigns; c app.customers; v_venue text; v_code text; v_body text; v_id uuid;
begin
  select * into k from app.campaigns where id = p_campaign for update;
  if not found then raise exception 'campaign not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(k.organization_id, 'marketing.manage');
  if k.status <> 'active' then raise exception 'the campaign is closed' using errcode = 'AW020'; end if;
  select * into c from app.customers where id = p_customer and organization_id = k.organization_id;
  if not found then raise exception 'customer not found' using errcode = 'AW023'; end if;
  if not exists (select 1 from app_private.segment_members(k.organization_id, k.segment, k.channel) s where s.customer_id = c.id) then
    raise exception 'the customer is not in the audience (or has no marketing consent)' using errcode = 'AW105';
  end if;
  select display_name_en into v_venue from app.organizations where id = k.organization_id;
  select code into v_code from app.coupons where id = k.coupon_id;
  v_body := replace(replace(replace(replace(k.body, '{name}', c.full_name), '{first_name}', split_part(regexp_replace(trim(c.full_name), '^DEMO\s+', ''), ' ', 1)),
                    '{venue}', coalesce(v_venue, '')), '{code}', coalesce(v_code, ''));
  insert into app.communications (organization_id, customer_id, contact_name, contact_phone, contact_email, channel, direction, subject, body,
                                  campaign_id, created_by)
  values (k.organization_id, c.id, c.full_name, case when k.channel = 'whatsapp' then c.phone end, case when k.channel = 'email' then c.email end,
          k.channel, 'outbound', k.subject, left(v_body, 4000), k.id, app_private.current_user_id())
  returning id into v_id;
  return v_id;
end $$;

create or replace function app.close_campaign(p_campaign uuid, p_status text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare k app.campaigns;
begin
  select * into k from app.campaigns where id = p_campaign for update;
  if not found then raise exception 'campaign not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(k.organization_id, 'marketing.manage');
  if k.status <> 'active' then raise exception 'already closed' using errcode = 'AW020'; end if;
  if p_status not in ('completed','cancelled') then raise exception 'bad status' using errcode = '22023'; end if;
  update app.campaigns set status = p_status, closed_at = now() where id = k.id;
  return k.id;
end $$;

-- Results per campaign (no personal data).
create or replace function app.campaign_results(p_org uuid)
returns table (campaign_id uuid, messaged int, booked int, bookings_minor bigint, coupon_uses int)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app_private.require_permission(p_org, 'marketing.read');
  return query
    with m as (select m.campaign_id, m.customer_id, m.created_at, c.phone
                 from app.communications m join app.customers c on c.id = m.customer_id
                where m.organization_id = p_org and m.campaign_id is not null),
         b as (select m.campaign_id, m.customer_id, b.id, b.price_total_minor
                 from m join app.bookings b on b.organization_id = p_org and b.contact_phone = m.phone
                  and b.status not in ('cancelled','expired') and b.created_at between m.created_at and m.created_at + interval '14 days')
    select k.id, (select count(*)::int from m where m.campaign_id = k.id),
           (select count(distinct b.customer_id)::int from b where b.campaign_id = k.id),
           (select coalesce(sum(x.price_total_minor), 0)::bigint from (select distinct b.id, b.price_total_minor from b where b.campaign_id = k.id) x),
           (select count(*)::int from app.coupon_redemptions r where r.coupon_id = k.coupon_id and r.voided_at is null
               and exists (select 1 from m where m.campaign_id = k.id and m.phone = r.customer_phone and r.redeemed_at >= m.created_at))
      from app.campaigns k where k.organization_id = p_org;
end $$;

revoke all on function app_private.customer_activity(uuid) from public, anon, authenticated;
revoke all on function app_private.segment_members(uuid, text, text) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['app.segment_sizes(uuid, text)', 'app.campaign_recipients(uuid)', 'app.log_campaign_message(uuid, uuid)',
    'app.close_campaign(uuid, text)', 'app.campaign_results(uuid)'] loop
    execute 'revoke all on function ' || f || ' from public, anon';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
