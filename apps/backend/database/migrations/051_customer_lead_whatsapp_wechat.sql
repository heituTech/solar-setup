-- 客户档案 / 线索新增 WhatsApp、WeChat 联系方式字段
ALTER TABLE customers
  ADD COLUMN whatsapp VARCHAR(120) NULL AFTER telegram,
  ADD COLUMN wechat VARCHAR(120) NULL AFTER whatsapp;

ALTER TABLE leads
  ADD COLUMN whatsapp VARCHAR(120) NULL AFTER telegram,
  ADD COLUMN wechat VARCHAR(120) NULL AFTER whatsapp;
