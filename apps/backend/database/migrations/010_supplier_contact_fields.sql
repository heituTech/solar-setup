-- 供应商补充：销售邮箱、售后联系人/电话
ALTER TABLE suppliers
  ADD COLUMN email VARCHAR(120) NULL AFTER phone,
  ADD COLUMN service_contact VARCHAR(80) NULL AFTER email,
  ADD COLUMN service_phone VARCHAR(40) NULL AFTER service_contact;
