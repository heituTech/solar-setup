-- 客户档案 / 线索新增 Telegram 联系方式字段
ALTER TABLE customers
  ADD COLUMN telegram VARCHAR(120) NULL AFTER email;

ALTER TABLE leads
  ADD COLUMN telegram VARCHAR(120) NULL AFTER phone;
