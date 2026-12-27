-- 服务定价职责收敛到销售定价后的存量快照对账（2026-12-27）。
-- PDM 早期也可直接修改 products 中的服务固定价，可能导致 sales_product_pricing.sale_price 快照陈旧。
-- 本迁移补齐缺失的服务定价行，并以 products 当前运行时价格校准快照；
-- 比例计价服务的 products.sale_price 按既有规则为 0，实际价格仍在套餐/订单测算时动态计算。

INSERT IGNORE INTO sales_product_pricing
  (product_id, margin_mode, margin_rate, margin_amount, cost_price, sale_price,
   cost_synced_at, calculated_at, updated_by, updated_by_name)
SELECT
  p.id,
  'manual',
  0.00,
  0.00,
  0.00,
  COALESCE(p.sale_price, 0.00),
  NOW(),
  NOW(),
  NULL,
  NULL
FROM products p
WHERE p.product_type = 'service';

UPDATE sales_product_pricing sp
JOIN products p ON p.id = sp.product_id
SET sp.margin_mode = 'manual',
    sp.margin_rate = 0.00,
    sp.margin_amount = 0.00,
    sp.cost_price = 0.00,
    sp.sale_price = COALESCE(p.sale_price, 0.00),
    sp.calculated_at = COALESCE(sp.calculated_at, NOW())
WHERE p.product_type = 'service';
