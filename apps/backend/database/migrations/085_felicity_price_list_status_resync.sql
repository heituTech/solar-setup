-- Felicity Solar Local Price List for Installer Only（2026.12）价格与在售状态复核
-- 查重与匹配仅按品牌 Felicity + 型号，不看供应商
-- 价格表 Installer Only 为成本价；售价 = ROUND(cost_price / 0.7, 2)，保持 30% 毛利率
-- IVGM8KLP2G1-EU 对应库中基础型号 IVGM8KLP2G1（EU 为同机型单相别名）
-- IVAM8048-IP65 对应 IVAM8048P1G1；IVEM8048 II / IVEM12048 II / IVEM4024 II 对应连字符型号
-- FLH48100UG2 1M6S Flexible Accessory 仅证明该系列在售，85 美元是配件价，不作为整机成本
-- FLS,FLA24200,LFP,1P8S 价格空白，对应 FLA24200WG2 停售；其余未列入有效价格表的 Felicity 产品均停售

-- 1) 同步价格表中有明确价格的 11 款库内产品
UPDATE products SET cost_price = 380.00, sale_price = 542.86 WHERE brand = 'Felicity' AND model = 'IVAM6048P1G1';
UPDATE products SET cost_price = 530.00, sale_price = 757.14 WHERE brand = 'Felicity' AND model = 'IVAM8048P1G1';
UPDATE products SET cost_price = 480.00, sale_price = 685.71 WHERE brand = 'Felicity' AND model = 'IVEM8048-II';
UPDATE products SET cost_price = 580.00, sale_price = 828.57 WHERE brand = 'Felicity' AND model = 'IVEM12048-II';
UPDATE products SET cost_price = 235.00, sale_price = 335.71 WHERE brand = 'Felicity' AND model = 'IVEM4024-II';
UPDATE products SET cost_price = 870.00, sale_price = 1242.86 WHERE brand = 'Felicity' AND model = 'IVGM8KLP2G1';
UPDATE products SET cost_price = 6300.00, sale_price = 9000.00 WHERE brand = 'Felicity' AND model = 'IVGM125KHP3G1';
UPDATE products SET cost_price = 580.00, sale_price = 828.57 WHERE brand = 'Felicity' AND model = 'FLA48100';
UPDATE products SET cost_price = 980.00, sale_price = 1400.00 WHERE brand = 'Felicity' AND model = 'FLA48200';
UPDATE products SET cost_price = 1275.00, sale_price = 1821.43 WHERE brand = 'Felicity' AND model = 'FLA48300TG2';
UPDATE products SET cost_price = 1380.00, sale_price = 1971.43 WHERE brand = 'Felicity' AND model = 'FLA48350TG2';

-- 2) 价格表列出的库内型号全部在售（含仅有系列配件价格的 FLH48100UG2）
UPDATE products SET status = 'active'
WHERE brand = 'Felicity' AND model IN (
  'IVGM8KLP2G1',
  'IVAM6048P1G1', 'IVAM8048P1G1',
  'IVEM8048-II', 'IVEM12048-II', 'IVEM4024-II',
  'IVGM125KHP3G1',
  'FLA48100', 'FLA48200', 'FLA48300TG2', 'FLA48350TG2',
  'FLH48100UG2'
);

-- 3) 其余 Felicity 型号全部停售
UPDATE products SET status = 'inactive'
WHERE brand = 'Felicity' AND model NOT IN (
  'IVGM8KLP2G1',
  'IVAM6048P1G1', 'IVAM8048P1G1',
  'IVEM8048-II', 'IVEM12048-II', 'IVEM4024-II',
  'IVGM125KHP3G1',
  'FLA48100', 'FLA48200', 'FLA48300TG2', 'FLA48350TG2',
  'FLH48100UG2'
);
