-- 产品毛利润率：售价 ×（1 - 毛利润率）= 成本价；新建产品默认毛利润率 30%
ALTER TABLE products
  ADD COLUMN gross_margin DECIMAL(6,2) NOT NULL DEFAULT 30.00 AFTER cost_price;

-- 存量产品按当前售价与成本回填毛利润率，保持既有成本价不变
UPDATE products
SET gross_margin = ROUND((sale_price - cost_price) / sale_price * 100, 2)
WHERE sale_price > 0;
