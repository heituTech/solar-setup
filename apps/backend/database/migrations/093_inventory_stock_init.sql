-- 库存管理数据初始化：为每个门店补齐可入库产品（最小单元物料）的库存记录
-- 仅补齐缺失记录，已有库存（数量/安全库存/成本）保持不变
-- 初始数量按计量单位给出演示基线：米 300（安全 100）、套 5（安全 2）、其余 20（安全 5）
INSERT INTO stocks (store_id, product_id, qty, safety_qty, cost_price)
SELECT s.id,
       p.id,
       CASE p.unit WHEN 'm' THEN 300 WHEN 'set' THEN 5 ELSE 20 END,
       CASE p.unit WHEN 'm' THEN 100 WHEN 'set' THEN 2 ELSE 5 END,
       p.cost_price
FROM stores s
JOIN products p
  ON p.product_type = 'material'
 AND p.category <> 'service'
LEFT JOIN stocks st
  ON st.store_id = s.id
 AND st.product_id = p.id
WHERE st.id IS NULL;
