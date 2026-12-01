-- =============================================================================
-- D-060: align finance grants with docs/PERMISSION_MATRIX.md (the seed's source of truth):
--   finance.export is not a manager permission (OW, AC, AU only); inventory is read-only for the accountant (no manage).
-- =============================================================================
delete from app.role_permissions rp using app.roles r
 where rp.role_id = r.id and r.organization_id is null
   and ((r.key = 'manager' and rp.permission_key = 'finance.export') or (r.key = 'accountant' and rp.permission_key = 'inventory.manage'));
