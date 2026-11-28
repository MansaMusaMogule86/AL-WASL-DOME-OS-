-- =============================================================================
-- Phase 01 / Migration 0400: permission catalogue + system role templates
-- Source: docs/PERMISSION_MATRIX.md. Each phase appends its own permissions.
-- Reference data (not demo data, not operational data).
-- =============================================================================

insert into app.permissions (key, module, description_en, description_ar, is_sensitive) values
  ('dashboard.access',       'dashboard',     'Access the staff dashboard',                    'الوصول إلى لوحة تحكم الموظفين', false),
  ('organization.settings',  'organizations', 'Manage organization settings',                  'إدارة إعدادات المؤسسة',          true),
  ('organization.ownership', 'organizations', 'Grant or revoke the owner role',                'منح دور المالك أو سحبه',          true),
  ('venues.manage',          'organizations', 'Create and edit venues',                        'إنشاء المرافق وتعديلها',          false),
  ('staff.read',             'permissions',   'View staff members and invitations',            'عرض الموظفين والدعوات',           false),
  ('staff.manage',           'permissions',   'Invite staff, change roles, suspend members',   'دعوة الموظفين وتغيير الأدوار وإيقاف الأعضاء', true),
  ('roles.manage',           'permissions',   'Create and edit custom roles',                  'إنشاء الأدوار المخصصة وتعديلها',  true),
  ('audit.read',             'audit',         'View the audit log',                            'عرض سجل التدقيق',                 false);

-- System role templates (organization_id null, immutable at runtime).
insert into app.roles (organization_id, key, name_en, name_ar, is_system, is_staff) values
  (null, 'owner',        'Owner',                 'المالك',            true, true),
  (null, 'manager',      'Manager',               'المدير',            true, true),
  (null, 'accountant',   'Accountant',            'المحاسب',           true, true),
  (null, 'receptionist', 'Receptionist',          'موظف الاستقبال',    true, true),
  (null, 'operations',   'Operations',            'العمليات',          true, true),
  (null, 'marketing',    'Marketing',             'التسويق',           true, true),
  (null, 'auditor',      'Auditor',               'المدقق',            true, true),
  (null, 'academy_rep',  'Academy representative','ممثل الأكاديمية',   true, false),
  (null, 'organizer',    'Game organizer',        'منظم المباريات',    true, false),
  (null, 'affiliate',    'Affiliate',             'شريك تسويق',        true, false),
  (null, 'partner_user', 'Partner user',          'مستخدم شريك',       true, false),
  (null, 'customer',     'Customer',              'العميل',            true, false);

-- Role → permission grants for Phase 01 permissions (PERMISSION_MATRIX.md).
-- Interpretation recorded in D-022: roles.manage and organization.ownership are
-- owner-only; managers manage staff but cannot touch the owner role.
insert into app.role_permissions (role_id, permission_key)
select r.id, p.key
  from app.roles r
  join (values
    ('owner','dashboard.access'), ('owner','organization.settings'), ('owner','organization.ownership'),
    ('owner','venues.manage'), ('owner','staff.read'), ('owner','staff.manage'),
    ('owner','roles.manage'), ('owner','audit.read'),
    ('manager','dashboard.access'), ('manager','venues.manage'), ('manager','staff.read'),
    ('manager','staff.manage'), ('manager','audit.read'),
    ('accountant','dashboard.access'), ('accountant','audit.read'),
    ('receptionist','dashboard.access'),
    ('operations','dashboard.access'),
    ('marketing','dashboard.access'),
    ('auditor','dashboard.access'), ('auditor','staff.read'), ('auditor','audit.read')
  ) as g(role_key, perm) on g.role_key = r.key
  join app.permissions p on p.key = g.perm
 where r.organization_id is null;
