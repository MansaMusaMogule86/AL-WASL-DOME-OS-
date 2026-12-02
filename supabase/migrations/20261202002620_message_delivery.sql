-- =============================================================================
-- D-066: message delivery through providers — e-mail via Resend, WhatsApp via the WhatsApp Cloud API (Meta).
--   * Off by default, per venue (delivery_settings) AND only when the server has the provider keys. Until then the desks keep
--     working as before: prepare + log, staff send from their own WhatsApp / Gmail (D-056, D-059).
--   * Every system-sent message is first a normal row in app.communications (immutable log); the provider result is a
--     separate immutable row in app.message_deliveries (sent with the provider id, or failed with the reason). A message is
--     sent at most once (unique sent delivery per communication).
--   * Staff send logged outbound messages (communications.manage). Customers can trigger exactly one thing: the booking
--     confirmation of their own portal booking, whose text is generated here from the booking (they cannot set the text or
--     the address).
--   * WhatsApp free text is accepted by Meta only within 24 h of the customer's last message; booking confirmations use an
--     approved template (name configured per venue) or are sent by e-mail only.
-- =============================================================================

create table app.delivery_settings (
  organization_id       uuid primary key references app.organizations(id),
  email_enabled         boolean not null default false,
  whatsapp_enabled      boolean not null default false,
  booking_confirmations boolean not null default false,
  whatsapp_template     text check (whatsapp_template is null or whatsapp_template ~ '^[a-z0-9_]{1,512}$'),
  whatsapp_template_lang text not null default 'en' check (whatsapp_template_lang ~ '^[a-z]{2}(_[A-Z]{2})?$'),
  updated_at            timestamptz not null default now()
);
alter table app.delivery_settings enable row level security;
alter table app.delivery_settings force row level security;
revoke all on app.delivery_settings from public, anon, authenticated;
grant select on app.delivery_settings to authenticated;
create policy delivery_settings_select on app.delivery_settings for select to authenticated
  using (app_private.has_permission(organization_id, 'communications.read') or app_private.has_permission(organization_id, 'organization.settings'));
create trigger audit_delivery_settings after insert or update on app.delivery_settings for each row execute function app_private.audit_row();
create trigger delivery_settings_touch before update on app.delivery_settings for each row execute function app_private.touch_updated_at();

create table app.message_deliveries (
  id                  uuid primary key default gen_random_uuid(),
  organization_id     uuid not null references app.organizations(id),
  communication_id    uuid not null,
  provider            text not null check (provider in ('resend','whatsapp_cloud')),
  status              text not null check (status in ('sent','failed')),
  provider_message_id text check (provider_message_id is null or length(provider_message_id) <= 200),
  error               text check (error is null or length(error) <= 500),
  is_demo             boolean not null default false,
  created_by          uuid,
  created_at          timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, communication_id) references app.communications(organization_id, id),
  check ((status = 'sent') = (provider_message_id is not null))
);
create unique index message_deliveries_sent_once on app.message_deliveries (communication_id) where status = 'sent';
create index message_deliveries_comm_idx on app.message_deliveries (communication_id, created_at desc);
alter table app.message_deliveries enable row level security;
alter table app.message_deliveries force row level security;
revoke all on app.message_deliveries from public, anon, authenticated;
grant select on app.message_deliveries to authenticated;
create policy message_deliveries_select on app.message_deliveries for select to authenticated
  using (app_private.has_permission(organization_id, 'communications.read'));
create trigger message_deliveries_immutable before update or delete on app.message_deliveries for each row execute function app_private.immutable_document();
create trigger audit_message_deliveries after insert on app.message_deliveries for each row execute function app_private.audit_row();
create trigger message_deliveries_demo_flag before insert on app.message_deliveries for each row execute function app_private.force_demo_in_demo_org();

create or replace function app.set_delivery_settings(p_org uuid, p_email boolean, p_whatsapp boolean, p_confirmations boolean,
  p_template text, p_template_lang text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform app_private.require_permission(p_org, 'organization.settings');
  insert into app.delivery_settings (organization_id, email_enabled, whatsapp_enabled, booking_confirmations, whatsapp_template, whatsapp_template_lang)
  values (p_org, p_email, p_whatsapp, p_confirmations, nullif(trim(p_template), ''), coalesce(nullif(trim(p_template_lang), ''), 'en'))
  on conflict (organization_id) do update set email_enabled = excluded.email_enabled, whatsapp_enabled = excluded.whatsapp_enabled,
    booking_confirmations = excluded.booking_confirmations, whatsapp_template = excluded.whatsapp_template,
    whatsapp_template_lang = excluded.whatsapp_template_lang;
end $$;

-- What a staff sender needs to send one logged outbound message (communications.manage; channel enabled; not yet sent).
create or replace function app.delivery_prepare(p_communication uuid)
returns table (communication_id uuid, channel text, to_address text, subject text, body text)
language plpgsql stable security definer set search_path = '' as $$
declare m app.communications; s app.delivery_settings;
begin
  select * into m from app.communications where id = p_communication;
  if not found then raise exception 'message not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(m.organization_id, 'communications.manage');
  select * into s from app.delivery_settings where organization_id = m.organization_id;
  if m.direction <> 'outbound' or m.channel not in ('email','whatsapp') then raise exception 'only outbound e-mail / WhatsApp' using errcode = 'AW118'; end if;
  if not coalesce(case m.channel when 'email' then s.email_enabled else s.whatsapp_enabled end, false) then
    raise exception 'sending is not switched on for this channel' using errcode = 'AW118';
  end if;
  if exists (select 1 from app.message_deliveries d where d.communication_id = m.id and d.status = 'sent') then
    raise exception 'already sent' using errcode = 'AW119';
  end if;
  return query select m.id, m.channel, case m.channel when 'email' then m.contact_email else m.contact_phone end, m.subject, m.body;
end $$;

create or replace function app.record_delivery(p_communication uuid, p_provider text, p_status text, p_provider_id text, p_error text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare m app.communications; v_id uuid;
begin
  select * into m from app.communications where id = p_communication;
  if not found then raise exception 'message not found' using errcode = 'AW023'; end if;
  -- staff with communications.manage, or the customer who triggered their own booking confirmation
  if not (app_private.has_permission(m.organization_id, 'communications.manage')
          or (m.automation_key like 'portal_confirm:%' and m.created_by = app_private.current_user_id())) then
    raise exception 'permission denied: delivery' using errcode = '42501';
  end if;
  insert into app.message_deliveries (organization_id, communication_id, provider, status, provider_message_id, error, created_by)
  values (m.organization_id, m.id, p_provider, p_status, left(p_provider_id, 200), left(p_error, 500), app_private.current_user_id())
  returning id into v_id;
  return v_id;
end $$;

-- Customer: log (and return for sending) the confirmation of their own portal booking — text generated here.
create or replace function app.portal_confirmation(p_booking uuid, p_locale text)
returns table (communication_id uuid, channel text, to_address text, subject text, body text, template text, template_lang text, params jsonb)
language plpgsql security definer set search_path = '' as $$
declare b app.bookings; c app.customers; s app.delivery_settings; r app.facility_resources; o app.organizations;
  v_when text; v_total text; v_subject text; v_body text; v_id uuid; v_ch text;
begin
  select * into b from app.bookings where id = p_booking;
  if not found then raise exception 'booking not found' using errcode = 'AW023'; end if;
  c := app_private.portal_customer(b.organization_id);
  if b.contact_phone is distinct from c.phone or b.channel <> 'online' or b.status not in ('confirmed','pending_payment') then
    raise exception 'booking not found' using errcode = 'AW023';
  end if;
  select * into s from app.delivery_settings where organization_id = b.organization_id;
  if not coalesce(s.booking_confirmations, false) then return; end if;
  select * into r from app.facility_resources where id = b.resource_id;
  select * into o from app.organizations where id = b.organization_id;
  v_when := to_char(lower(b.period) at time zone 'Asia/Dubai', 'Dy DD Mon YYYY, HH24:MI') || '–' || to_char(upper(b.period) at time zone 'Asia/Dubai', 'HH24:MI');
  v_total := b.currency || ' ' || to_char(b.price_total_minor / 100.0, 'FM999,999,990.00');
  if p_locale = 'ar' then
    v_subject := o.display_name_ar || ' — تأكيد الحجز ' || b.reference;
    v_body := 'مرحباً ' || c.full_name || E'،\n\nتم تأكيد حجزك ' || b.reference || E':\n' || coalesce(r.name_ar, r.name_en) || E'\n' || v_when
              || E' (توقيت دبي)\nالإجمالي: ' || v_total || E'\n\nنراك في الملعب!\n' || o.display_name_ar;
  else
    v_subject := o.display_name_en || ' — booking ' || b.reference || ' confirmed';
    v_body := 'Hello ' || c.full_name || E',\n\nYour booking ' || b.reference || E' is confirmed:\n' || r.name_en || E'\n' || v_when
              || E' (Dubai time)\nTotal: ' || v_total || E'\n\nSee you on the pitch!\n' || o.display_name_en;
  end if;
  foreach v_ch in array array['email','whatsapp'] loop
    if v_ch = 'email' and (not s.email_enabled or c.email is null) then continue; end if;
    if v_ch = 'whatsapp' and (not s.whatsapp_enabled or s.whatsapp_template is null or c.phone is null) then continue; end if;
    insert into app.communications (organization_id, customer_id, contact_name, contact_phone, contact_email, channel, direction, subject, body,
                                    automation_key, created_by)
    values (b.organization_id, c.id, c.full_name, case when v_ch = 'whatsapp' then c.phone end, case when v_ch = 'email' then c.email end,
            v_ch, 'outbound', case when v_ch = 'email' then v_subject end, v_body, 'portal_confirm:' || b.id || ':' || case v_ch when 'email' then '1' else '2' end || '000',
            app_private.current_user_id())
    on conflict do nothing
    returning id into v_id;
    if v_id is not null then
      communication_id := v_id; channel := v_ch; to_address := case v_ch when 'email' then c.email else c.phone end;
      subject := v_subject; body := v_body;
      template := case when v_ch = 'whatsapp' then s.whatsapp_template end; template_lang := s.whatsapp_template_lang;
      params := jsonb_build_array(c.full_name, b.reference, coalesce(r.name_en, ''), v_when);
      return next;
    end if;
    v_id := null;
  end loop;
end $$;

-- Staff view: latest delivery per message (for the desks).
create or replace function app.delivery_status(p_org uuid, p_ids uuid[])
returns table (communication_id uuid, status text, provider text, error text, at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  perform app_private.require_permission(p_org, 'communications.read');
  return query
    select distinct on (d.communication_id) d.communication_id, d.status, d.provider, d.error, d.created_at
      from app.message_deliveries d
     where d.organization_id = p_org and d.communication_id = any(p_ids)
     order by d.communication_id, (d.status = 'sent') desc, d.created_at desc;
end $$;

do $$
declare f text;
begin
  foreach f in array array['app.set_delivery_settings(uuid, boolean, boolean, boolean, text, text)', 'app.delivery_prepare(uuid)',
    'app.record_delivery(uuid, text, text, text, text)', 'app.portal_confirmation(uuid, text)', 'app.delivery_status(uuid, uuid[])'] loop
    execute 'revoke all on function ' || f || ' from public, anon';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
