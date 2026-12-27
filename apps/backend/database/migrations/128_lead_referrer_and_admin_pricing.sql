-- 2026-12-27
-- 1) 线索新增中间人/介绍人敏感信息字段组。
--    数据库允许历史线索为空；新线索与编辑表单由应用层强制三项必填。
ALTER TABLE leads
  ADD COLUMN referrer_name VARCHAR(120) NULL COMMENT '中间人/介绍人姓名' AFTER wechat,
  ADD COLUMN referrer_contact VARCHAR(120) NULL COMMENT '中间人/介绍人联系方式' AFTER referrer_name,
  ADD COLUMN referrer_relationship VARCHAR(80) NULL COMMENT '与客户关系' AFTER referrer_contact;

-- 2) 销售定价模块（页面 + 其管理 API）收紧为仅系统管理员。
--    后端启动同步目录时也会把 page:sales-pricing 的默认角色写为 []（仅 admin）。
UPDATE permissions
SET default_roles = '[]'
WHERE code = 'page:sales-pricing';

UPDATE permissions
SET default_roles = '["admin"]'
WHERE code LIKE 'api:%/sales/product-pricing%'
   OR code LIKE 'api:%/sales/pricing/quote%';

-- 删除任何角色对销售定价页面/API 的显式授权覆盖，防止旧覆盖继续放行非管理员。
DELETE rp
FROM role_permissions rp
INNER JOIN permissions p ON p.code = rp.permission_code
WHERE p.code = 'page:sales-pricing'
   OR p.code LIKE 'api:%/sales/product-pricing%'
   OR p.code LIKE 'api:%/sales/pricing/quote%';
