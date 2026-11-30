-- =============================================================================
-- D-058 (part 3): referral codes and booking referrals.
--   * Each affiliate has one or more codes (e.g. KARIM10). There is no public booking site yet (D-047: no landing page),
--     so a code is not a tracked web link: customers quote it (or show its QR) and staff record it against the booking.
--     Click tracking arrives with online booking (Phase 05).
--   * One referral per booking (unique). Recording checks: active code of an active affiliate, booking of the same
--     organization, not cancelled / expired. A wrong referral can be removed with a reason until its commission is
--     approved (enforced once commissions exist, migration 2330).
-- =============================================================================

create table app.affiliate_links (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  affiliate_id    uuid not null,
  code            text not null check (code ~ '^[A-Z0-9][A-Z0-9-]{2,19}$'),
  campaign        text check (campaign is null or length(trim(campaign)) between 2 and 80),
  active          boolean not null default true,
  expires_on      date,
  is_demo         boolean not null default false,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, affiliate_id) references app.affiliates(organization_id, id)
);
create unique index affiliate_links_code_uniq on app.affiliate_links (organization_id, code);

create table app.booking_referrals (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  booking_id      uuid not null,
  affiliate_id    uuid not null,
  link_id         uuid not null,
  note            text check (note is null or length(note) <= 300),
  is_demo         boolean not null default false,
  recorded_by     uuid,
  recorded_at     timestamptz not null default now(),
  unique (organization_id, id),
  unique (booking_id),
  foreign key (organization_id, booking_id) references app.bookings(organization_id, id),
  foreign key (organization_id, affiliate_id) references app.affiliates(organization_id, id),
  foreign key (organization_id, link_id) references app.affiliate_links(organization_id, id)
);
create index booking_referrals_affiliate_idx on app.booking_referrals (organization_id, affiliate_id, recorded_at desc);

do $$
declare t text;
begin
  foreach t in array array['affiliate_links','booking_referrals'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
    execute format('grant select on app.%I to authenticated', t);
    execute format('create policy %I on app.%I for select to authenticated using (app_private.has_permission(organization_id, %L))', t || '_select', t, 'affiliates.read');
    execute format('create trigger %I after insert or update or delete on app.%I for each row execute function app_private.audit_row()', 'audit_' || t, t);
    execute format('create trigger %I before insert on app.%I for each row execute function app_private.force_demo_in_demo_org()', t || '_demo_flag', t);
  end loop;
end $$;
create trigger affiliate_links_touch before update on app.affiliate_links for each row execute function app_private.touch_updated_at();

-- Codes are reference data managed directly (affiliates.manage); stored upper-case.
create or replace function app_private.affiliate_link_normalize()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.code := upper(trim(new.code));
  if tg_op = 'INSERT' and not exists (select 1 from app.affiliates a where a.id = new.affiliate_id and a.organization_id = new.organization_id) then
    raise exception 'affiliate not found' using errcode = 'AW023';
  end if;
  return new;
end $$;
create trigger affiliate_links_normalize before insert or update on app.affiliate_links for each row execute function app_private.affiliate_link_normalize();

grant insert (organization_id, affiliate_id, code, campaign, expires_on, created_by) on app.affiliate_links to authenticated;
grant update (campaign, active, expires_on) on app.affiliate_links to authenticated;
create policy affiliate_links_insert on app.affiliate_links for insert to authenticated
  with check (app_private.has_permission(organization_id, 'affiliates.manage') and created_by = app_private.current_user_id());
create policy affiliate_links_update on app.affiliate_links for update to authenticated
  using (app_private.has_permission(organization_id, 'affiliates.manage'))
  with check (app_private.has_permission(organization_id, 'affiliates.manage'));

-- Records that a booking (by its reference) came through a referral code.
create or replace function app.record_booking_referral(p_org uuid, p_reference text, p_code text, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare b app.bookings; l app.affiliate_links; a app.affiliates; v_id uuid;
begin
  perform app_private.require_permission(p_org, 'referrals.record');
  select * into b from app.bookings where organization_id = p_org and reference = upper(trim(p_reference)) for update;
  if not found then raise exception 'booking not found' using errcode = 'AW023'; end if;
  if b.status in ('cancelled','expired') then raise exception 'the booking is cancelled' using errcode = 'AW091'; end if;
  select * into l from app.affiliate_links where organization_id = p_org and code = upper(trim(p_code));
  if not found then raise exception 'unknown referral code' using errcode = 'AW092'; end if;
  select * into a from app.affiliates where id = l.affiliate_id;
  if not l.active or (l.expires_on is not null and l.expires_on < (now() at time zone 'Asia/Dubai')::date) or a.status <> 'active' then
    raise exception 'the referral code is not active' using errcode = 'AW092';
  end if;
  if exists (select 1 from app.booking_referrals where booking_id = b.id) then
    raise exception 'this booking already has a referral' using errcode = '23505';
  end if;
  insert into app.booking_referrals (organization_id, booking_id, affiliate_id, link_id, note, recorded_by)
  values (p_org, b.id, a.id, l.id, nullif(trim(p_note), ''), app_private.current_user_id())
  returning id into v_id;
  return v_id;
end $$;

-- Removes a wrongly recorded referral (reason required; audited).
create or replace function app.remove_booking_referral(p_referral uuid, p_reason text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r app.booking_referrals;
begin
  select * into r from app.booking_referrals where id = p_referral for update;
  if not found then raise exception 'referral not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(r.organization_id, 'affiliates.manage');
  perform app_private.require_reason(p_reason);
  delete from app.booking_referrals where id = r.id;
  return r.id;
end $$;

do $$
declare f text;
begin
  foreach f in array array['app.record_booking_referral(uuid, text, text, text)', 'app.remove_booking_referral(uuid, text)'] loop
    execute 'revoke all on function ' || f || ' from public, anon';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
