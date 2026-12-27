-- 销售定价扩展服务项：复用 sales_product_pricing 保存服务价格快照。
-- 服务固定价使用 margin_mode='manual'；按比例计价服务的售价由套餐基数动态计算，
-- 比例字段和最低服务价仍以 products 表为准。本迁移仅修正字段注释，不改变存量数据。
ALTER TABLE `sales_product_pricing`
  MODIFY COLUMN `margin_mode` VARCHAR(20) NOT NULL DEFAULT 'rate'
  COMMENT '定价/毛利配置方式：rate=毛利率(%)，amount=固定毛利额，manual=服务直接定价';
