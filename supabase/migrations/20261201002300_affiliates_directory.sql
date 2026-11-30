-- =============================================================================
-- D-058 (part 1): affiliates & commissions, built ahead of Phase 04 on the owner's request (as academy billing, D-055).
-- This migration: the permission set for the whole module + the affiliate directory.
--   * Affiliates are people/companies that refer business (coach, influencer, hotel, school, corporate…).
--   * No bank details are stored (spec §4: payout details live outside the app until a payout provider, D-010).
--   * No payout is ever executed by the system; payouts are recorded after a human-approved transfer (later migration).
-- =============================================================================

insert into app.permissions (key, module, description_en, description_ar, is_sensitive) values
  ('affiliates.read',     'affiliates', 'View affiliates, referral codes, commissions and payouts',
                                        'عرض المسوّقين بالعمولة ورموز الإحالة والعمولات والمدفوعات', false),
  ('affiliates.manage',   'affiliates', 'Add and edit affiliates and their referral codes',
                                        'إضافة المسوّقين بالعمولة وتعديلهم ورموز الإحالة الخاصة بهم', false),
  ('referrals.record',    'affiliates', 'Record that a booking was referred by an affiliate code',
                                        'تسجيل أن الحجز جاء عن طريق رمز إحالة', false),
  ('commissions.approve', 'affiliates', 'Set commission rules; approve, reject and adjust commissions',
                                        'تحديد قواعد العمولة واعتماد العمولات ورفضها وتعديلها', true),
  ('payouts.request',     'affiliates', 'Prepare affiliate payouts from approved commissions',
                                        'تحضير مدفوعات المسوّقين من العمولات المعتمدة', true),
  ('payouts.approve',     'affiliates', 'Approve and record affiliate payouts (two different approvers)',
                                        'اعتماد مدفوعات المسوّقين وتسجيلها (معتمدان مختلفان)', true),
  ('partners.manage',     'affiliates', 'Manage partner programmes and their offers',
                                        'إدارة برامج الشركاء وعروضهم', false),
  ('vouchers.redeem',     'affiliates', 'Redeem partner vouchers at the desk',
                                        'استبدال قسائم الشركاء في الاستقبال', false);

insert into app.role_permissions (role_id, permission_key)
select r.id, g.perm from app.roles r
  join (values
    ('owner','affiliates.read'), ('owner','affiliates.manage'), ('owner','referrals.record'), ('owner','commissions.approve'),
    ('owner','payouts.request'), ('owner','payouts.approve'), ('owner','partners.manage'), ('owner','vouchers.redeem'),
    ('manager','affiliates.read'), ('manager','affiliates.manage'), ('manager','referrals.record'), ('manager','commissions.approve'),
    ('manager','payouts.request'), ('manager','payouts.approve'), ('manager','partners.manage'), ('manager','vouchers.redeem'),
    ('accountant','affiliates.read'), ('accountant','commissions.approve'), ('accountant','payouts.request'), ('accountant','payouts.approve'),
    ('receptionist','affiliates.read'), ('receptionist','referrals.record'), ('receptionist','vouchers.redeem'),
    ('marketing','affiliates.read'), ('marketing','affiliates.manage'), ('marketing','referrals.record'), ('marketing','partners.manage'),
    ('auditor','affiliates.read')
  ) as g(role_key, perm) on g.role_key = r.key
 where r.organization_id is null;

create table app.affiliates (
  id              uuid primary key default gen_random_uuid(),
  organization_id uuid not null references app.organizations(id),
  display_name    text not null check (length(trim(display_name)) between 2 and 120),
  category        text not null check (category in ('individual','influencer','football_organizer','coach','academy','hotel',
                                                    'school','corporate','agency')),
  contact_name    text check (contact_name is null or length(contact_name) <= 120),
  phone           text check (phone is null or phone ~ '^\+[1-9][0-9]{6,14}$'),
  email           text check (email is null or (length(email) <= 254 and email like '%_@_%')),
  status          text not null default 'active' check (status in ('active','suspended','terminated')),
  payout_method   text not null default 'bank_transfer' check (payout_method in ('bank_transfer','cash','other')),
  joined_on       date not null default ((now() at time zone 'Asia/Dubai')::date),
  notes           text check (notes is null or length(notes) <= 2000),
  is_demo         boolean not null default false,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now(),
  unique (organization_id, id)
);
create unique index affiliates_name_uniq on app.affiliates (organization_id, lower(trim(display_name)));

alter table app.affiliates enable row level security;
alter table app.affiliates force row level security;
revoke all on app.affiliates from public, anon, authenticated;
grant select on app.affiliates to authenticated;
grant insert (organization_id, display_name, category, contact_name, phone, email, payout_method, joined_on, notes, created_by)
  on app.affiliates to authenticated;
grant update (display_name, category, contact_name, phone, email, status, payout_method, notes) on app.affiliates to authenticated;
create policy affiliates_select on app.affiliates for select to authenticated
  using (app_private.has_permission(organization_id, 'affiliates.read'));
create policy affiliates_insert on app.affiliates for insert to authenticated
  with check (app_private.has_permission(organization_id, 'affiliates.manage') and created_by = app_private.current_user_id());
create policy affiliates_update on app.affiliates for update to authenticated
  using (app_private.has_permission(organization_id, 'affiliates.manage'))
  with check (app_private.has_permission(organization_id, 'affiliates.manage'));
create trigger audit_affiliates after insert or update or delete on app.affiliates for each row execute function app_private.audit_row();
create trigger affiliates_touch before update on app.affiliates for each row execute function app_private.touch_updated_at();
create trigger affiliates_demo_flag before insert on app.affiliates for each row execute function app_private.force_demo_in_demo_org();
