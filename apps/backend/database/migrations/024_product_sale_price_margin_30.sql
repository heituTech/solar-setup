-- 统一毛利率 30%：售价 = 成本 / 0.7
-- 成本为 0 的产品保持原售价不变
UPDATE products
SET sale_price = ROUND(cost_price / 0.7, 2)
WHERE cost_price > 0;
