-- =============================================================================
-- D-059 (part 1): marketing & communications — permissions and the shared message log.
--   * No provider is connected (Gmail / WhatsApp Business API need written authorization + credentials, CLAUDE.md rule 13):
--     the WhatsApp and email desks PREPARE messages that open in the staff member's own WhatsApp / Gmail, and LOG them.
--   * The existing communications log (D-056) now also links to customers, campaigns (migration 2430) and automations
--     (migration 2440). An automation key is unique per organization ⇒ an automated message is never logged twice.
--   * marketing.read / marketing.manage: campaigns, promotions, coupons, automations, retention (segment counts).
--     Reading or messaging individual customers still needs customers.read / communications.manage (D-052, PDPL).
-- =============================================================================

insert into app.permissions (key, module, description_en, description_ar, is_sensitive) values
  ('marketing.read',   'marketing', 'View campaigns, promotions, coupons, automations and retention figures',
                                    'عرض الحملات والعروض الترويجية والكوبونات والأتمتة وأرقام الاحتفاظ بالعملاء', false),
  ('marketing.manage', 'marketing', 'Create and run campaigns, coupons and automations',
                                    'إنشاء الحملات والكوبونات والأتمتة وتشغيلها', false);

insert into app.role_permissions (role_id, permission_key)
select r.id, g.perm from app.roles r
  join (values
    ('owner','marketing.read'), ('owner','marketing.manage'),
    ('manager','marketing.read'), ('manager','marketing.manage'),
    ('marketing','marketing.read'), ('marketing','marketing.manage'),
    ('receptionist','marketing.read'),
    ('auditor','marketing.read')
  ) as g(role_key, perm) on g.role_key = r.key
 where r.organization_id is null;

alter table app.communications
  add column customer_id    uuid,
  add column campaign_id    uuid,
  add column automation_key text check (automation_key is null or automation_key ~ '^[a-z_]+:[0-9a-f-]{36}(:[0-9-]{4,10})?$'),
  add constraint communications_customer_fk foreign key (organization_id, customer_id) references app.customers(organization_id, id);
create unique index communications_automation_once on app.communications (organization_id, automation_key) where automation_key is not null;
create index communications_customer_idx on app.communications (organization_id, customer_id, created_at desc) where customer_id is not null;
create index communications_channel_idx on app.communications (organization_id, channel, created_at desc);

grant insert (customer_id) on app.communications to authenticated;
