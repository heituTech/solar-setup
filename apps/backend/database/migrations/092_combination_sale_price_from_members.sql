-- 产品组合售价 = Σ(成员售价)，组合成本 = Σ(成员成本)
-- 组合此前只维护成本，sale_price 恒为 0，导致引用组合的套餐售价偏低
UPDATE products p
JOIN (
  SELECT b.parent_product_id AS id,
         ROUND(SUM(b.qty * c.sale_price), 2) AS sale,
         ROUND(SUM(b.qty * c.cost_price), 2) AS cost
  FROM product_bom_items b
  JOIN products c ON c.id = b.component_product_id
  WHERE b.bom_type = 'combination'
  GROUP BY b.parent_product_id
) s ON s.id = p.id
SET p.sale_price = s.sale, p.cost_price = s.cost
WHERE p.product_type = 'combination';

-- 组合价格回填后，同步刷新引用组合的套餐价格快照
UPDATE products p
JOIN (
  SELECT b.parent_product_id AS id,
         ROUND(SUM(b.qty * c.sale_price), 2) AS sale,
         ROUND(SUM(b.qty * c.cost_price), 2) AS cost
  FROM product_bom_items b
  JOIN products c ON c.id = b.component_product_id
  WHERE b.bom_type = 'sales'
  GROUP BY b.parent_product_id
) s ON s.id = p.id
SET p.sale_price = s.sale, p.cost_price = s.cost
WHERE p.product_type = 'package';
