-- 供应商补充：售后邮箱（与销售邮箱一样为非必填）
ALTER TABLE suppliers
  ADD COLUMN service_email VARCHAR(120) NULL AFTER service_phone;
