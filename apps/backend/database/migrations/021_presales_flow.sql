-- 售前流程：商机需求描述 + 报价付款条件
-- 迁移只执行一次，直接 ALTER 即可

ALTER TABLE projects ADD COLUMN requirements VARCHAR(1000) NULL AFTER remark;

ALTER TABLE quotes ADD COLUMN payment_terms JSON NULL AFTER remark;
