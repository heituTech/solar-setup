-- Felicity 供应商价格表（2026.12，Installer Only）成本录入
-- 规则：售价 = ROUND(cost_price / 0.7, 2)（毛利率 30%，同 024 迁移）
-- IVAM8048-IP65 即 IVAM8048P1G1（用户 2026-12-15 确认同款）

UPDATE products SET cost_price = 380.00, sale_price = 542.86   WHERE model = 'IVAM6048P1G1';
UPDATE products SET cost_price = 530.00, sale_price = 757.14   WHERE model = 'IVAM8048P1G1';
UPDATE products SET cost_price = 6300.00, sale_price = 9000.00 WHERE model = 'IVGM125KHP3G1';
UPDATE products SET cost_price = 580.00, sale_price = 828.57   WHERE model = 'FLA48100';
UPDATE products SET cost_price = 980.00, sale_price = 1400.00  WHERE model = 'FLA48200';
UPDATE products SET cost_price = 1275.00, sale_price = 1821.43 WHERE model = 'FLA48300TG2';
UPDATE products SET cost_price = 1380.00, sale_price = 1971.43 WHERE model = 'FLA48350TG2';
