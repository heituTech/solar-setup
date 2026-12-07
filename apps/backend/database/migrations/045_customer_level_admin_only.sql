-- 客户分级写操作仅管理员可用（店员/店长只读）
UPDATE permissions
SET default_roles = '["admin"]'
WHERE code IN (
  'api:POST /pv/api/erp/project/customer-levels',
  'api:PATCH /pv/api/erp/project/customer-levels/:id',
  'api:DELETE /pv/api/erp/project/customer-levels/:id'
);

DELETE FROM role_permissions
WHERE permission_code IN (
  'api:POST /pv/api/erp/project/customer-levels',
  'api:PATCH /pv/api/erp/project/customer-levels/:id',
  'api:DELETE /pv/api/erp/project/customer-levels/:id'
);
