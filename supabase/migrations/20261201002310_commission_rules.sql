-- =============================================================================
-- D-058 (part 2): commission rules.
--   * A rule is an identity (name, scope); its terms live in VERSIONS that can never be changed (spec §4). Changing a
--     rate creates a new version from a date; commissions keep the version they were calculated with, forever.
--   * Precedence: affiliate-specific > category > global. Inactive rules are skipped.
--   * Base (L0, until Phase 04 collected payments): the booking's recorded price, net of VAT at the version's vat_bp
--     (half-up). ⚖ base definition and VAT treatment to be confirmed by the accountant (spec §5, B-07).
--   * Money: bigint minor units; percentages in basis points; rounding half-up.
-- =============================================================================

create table app.commission_rules (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  name            text not null check (length(trim(name)) between 2 and 80),
  scope           text not null check (scope in ('global','category','affiliate')),
  affiliate_id    uuid,
  category        text check (category in ('individual','influencer','football_organizer','coach','academy','hotel','school','corporate','agency')),
  active          boolean not null default true,
  is_demo         boolean not null default false,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, id),
  foreign key (organization_id, affiliate_id) references app.affiliates(organization_id, id),
  check ((scope = 'affiliate') = (affiliate_id is not null)),
  check ((scope = 'category') = (category is not null))
);
create unique index commission_rules_name_uniq on app.commission_rules (organization_id, lower(trim(name)));

create table app.commission_rule_versions (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  rule_id         uuid not null,
  version         int not null check (version >= 1),
  kind            text not null check (kind in ('percentage','fixed')),
  rate_bps        int check (rate_bps between 1 and 10000),
  amount_minor    bigint check (amount_minor between 1 and 100000000),
  currency        char(3) not null default 'AED' check (currency ~ '^[A-Z]{3}$'),
  applies_to      text not null default 'every_booking' check (applies_to in ('every_booking','first_booking')),
  cap_minor       bigint check (cap_minor is null or cap_minor > 0),
  min_base_minor  bigint check (min_base_minor is null or min_base_minor > 0),
  vat_bp          int not null default 500 check (vat_bp between 0 and 10000),
  effective_from  date not null,
  note            text check (note is null or length(note) <= 500),
  is_demo         boolean not null default false,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  unique (organization_id, id),
  unique (rule_id, version),
  unique (rule_id, effective_from),
  foreign key (organization_id, rule_id) references app.commission_rules(organization_id, id),
  check ((kind = 'percentage') = (rate_bps is not null and amount_minor is null)),
  check ((kind = 'fixed') = (amount_minor is not null and rate_bps is null))
);
create trigger commission_rule_versions_immutable before update or delete on app.commission_rule_versions
  for each row execute function app_private.immutable_document();

do $$
declare t text;
begin
  foreach t in array array['commission_rules','commission_rule_versions'] loop
    execute format('alter table app.%I enable row level security', t);
    execute format('alter table app.%I force row level security', t);
    execute format('revoke all on app.%I from public, anon, authenticated', t);
    execute format('grant select on app.%I to authenticated', t);
    execute format('create policy %I on app.%I for select to authenticated using (app_private.has_permission(organization_id, %L))', t || '_select', t, 'affiliates.read');
    execute format('create trigger %I after insert or update or delete on app.%I for each row execute function app_private.audit_row()', 'audit_' || t, t);
    execute format('create trigger %I before insert on app.%I for each row execute function app_private.force_demo_in_demo_org()', t || '_demo_flag', t);
  end loop;
end $$;
create trigger commission_rules_touch before update on app.commission_rules for each row execute function app_private.touch_updated_at();

-- Commission for a gross (VAT-inclusive) amount under one version. 0 when below the minimum base.
create or replace function app_private.commission_for(p_version uuid, p_gross_minor bigint)
returns table (base_minor bigint, amount_minor bigint) language plpgsql stable security definer set search_path = '' as $$
declare v app.commission_rule_versions; b bigint; a bigint;
begin
  select * into v from app.commission_rule_versions where id = p_version;
  if not found or p_gross_minor is null or p_gross_minor < 0 then raise exception 'invalid commission input' using errcode = '22023'; end if;
  b := (p_gross_minor * 10000 + (10000 + v.vat_bp) / 2) / (10000 + v.vat_bp);
  if v.min_base_minor is not null and b < v.min_base_minor then a := 0;
  elsif v.kind = 'percentage' then a := (b * v.rate_bps + 5000) / 10000;
  else a := v.amount_minor; end if;
  if v.cap_minor is not null and a > v.cap_minor then a := v.cap_minor; end if;
  return query select b, a;
end $$;

-- The version that applies to an affiliate on a date: affiliate rule > category rule > global rule; latest version in force.
create or replace function app_private.resolve_commission_version(p_affiliate uuid, p_on date)
returns uuid language sql stable security definer set search_path = '' as $$
  select v.id
    from app.affiliates a
    join app.commission_rules r on r.organization_id = a.organization_id and r.active
     and (r.scope = 'global' or (r.scope = 'category' and r.category = a.category) or (r.scope = 'affiliate' and r.affiliate_id = a.id))
    join lateral (select * from app.commission_rule_versions x where x.rule_id = r.id and x.effective_from <= p_on
                   order by x.effective_from desc limit 1) v on true
   where a.id = p_affiliate
   order by case r.scope when 'affiliate' then 0 when 'category' then 1 else 2 end, r.created_at
   limit 1
$$;

-- Creates a rule with its first version, or (p_rule given) adds a new version to an existing rule.
create or replace function app.save_commission_rule(p_org uuid, p_rule uuid, p_name text, p_scope text, p_affiliate uuid, p_category text,
  p_kind text, p_rate_bps int, p_amount_minor bigint, p_applies_to text, p_cap_minor bigint, p_min_base_minor bigint,
  p_effective_from date, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r app.commission_rules; v_org uuid; v_next int;
begin
  if p_rule is null then
    v_org := p_org;
    perform app_private.require_permission(v_org, 'commissions.approve');
    if p_scope = 'affiliate' and not exists (select 1 from app.affiliates where id = p_affiliate and organization_id = v_org) then
      raise exception 'affiliate not found' using errcode = 'AW023';
    end if;
    insert into app.commission_rules (organization_id, name, scope, affiliate_id, category, created_by)
    values (v_org, trim(p_name), p_scope, case when p_scope = 'affiliate' then p_affiliate end,
            case when p_scope = 'category' then p_category end, app_private.current_user_id())
    returning * into r;
  else
    select * into r from app.commission_rules where id = p_rule for update;
    if not found or r.organization_id <> p_org then raise exception 'rule not found' using errcode = 'AW023'; end if;
    perform app_private.require_permission(r.organization_id, 'commissions.approve');
  end if;
  if p_effective_from is null then raise exception 'an effective date is required' using errcode = '22023'; end if;
  select coalesce(max(version), 0) + 1 into v_next from app.commission_rule_versions where rule_id = r.id;
  if exists (select 1 from app.commission_rule_versions where rule_id = r.id and effective_from >= p_effective_from) then
    raise exception 'a new version must start after the latest one' using errcode = 'AW090';
  end if;
  insert into app.commission_rule_versions (organization_id, rule_id, version, kind, rate_bps, amount_minor, applies_to, cap_minor,
    min_base_minor, effective_from, note, created_by)
  values (r.organization_id, r.id, v_next, p_kind, case when p_kind = 'percentage' then p_rate_bps end,
    case when p_kind = 'fixed' then p_amount_minor end, coalesce(p_applies_to, 'every_booking'), p_cap_minor, p_min_base_minor,
    p_effective_from, nullif(trim(p_note), ''), app_private.current_user_id());
  return r.id;
end $$;

create or replace function app.set_commission_rule_active(p_rule uuid, p_active boolean)
returns uuid language plpgsql security definer set search_path = '' as $$
declare r app.commission_rules;
begin
  select * into r from app.commission_rules where id = p_rule for update;
  if not found then raise exception 'rule not found' using errcode = 'AW023'; end if;
  perform app_private.require_permission(r.organization_id, 'commissions.approve');
  update app.commission_rules set active = p_active where id = r.id;
  return r.id;
end $$;

-- Preview for the rules page: what an affiliate would earn on a gross amount today.
create or replace function app.preview_commission(p_affiliate uuid, p_gross_minor bigint)
returns table (version_id uuid, base_minor bigint, amount_minor bigint) language plpgsql stable security definer set search_path = '' as $$
declare v_org uuid; v uuid;
begin
  select organization_id into v_org from app.affiliates where id = p_affiliate;
  perform app_private.require_permission(v_org, 'affiliates.read');
  v := app_private.resolve_commission_version(p_affiliate, (now() at time zone 'Asia/Dubai')::date);
  if v is null then return; end if;
  return query select v, c.base_minor, c.amount_minor from app_private.commission_for(v, p_gross_minor) c;
end $$;

revoke all on function app_private.commission_for(uuid, bigint) from public, anon, authenticated;
revoke all on function app_private.resolve_commission_version(uuid, date) from public, anon, authenticated;
do $$
declare f text;
begin
  foreach f in array array['app.save_commission_rule(uuid, uuid, text, text, uuid, text, text, int, bigint, text, bigint, bigint, date, text)',
    'app.set_commission_rule_active(uuid, boolean)', 'app.preview_commission(uuid, bigint)'] loop
    execute 'revoke all on function ' || f || ' from public, anon';
    execute 'grant execute on function ' || f || ' to authenticated';
  end loop;
end $$;
