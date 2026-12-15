-- Felicity 在售状态同步（依据 2026.12 供应商价格表）
-- 规则：价格表中的型号 → 在售(active)；库中其余 Felicity 型号 → 停售(inactive)
-- 例外：FLS,FLA24200,LFP,1P8S（对应库中 FLA24200WG2）被用户明确排除在"在售"之外 → 停售
-- 状态取值同 pdm/service.js STATUS_ENUM = ['active','inactive']
-- 型号映射备注：
--   价格表 IVAM8048-IP65  = 库中 IVAM8048P1G1（用户确认同款）
--   价格表 IVEM8048 II    = 库中 IVEM8048-II（080 新建）
--   价格表 IVEM12048 II   = 库中 IVEM12048-II（081 新建）
--   价格表 FLH48100UG2 1M6S Flexible Accessory 属 FLH48100UG2 系列在售，库中整机保持 active

-- 1) 价格表在售型号（库中已存在的 10 款）→ active
UPDATE products SET status = 'active'
WHERE brand = 'Felicity'
  AND model IN (
    'IVAM6048P1G1',      -- 6kW Eco Hybrid
    'IVAM8048P1G1',      -- 8kW Eco Hybrid（图 IVAM8048-IP65）
    'IVEM8048-II',       -- 8kW 离网（图 IVEM8048 II）
    'IVEM12048-II',      -- 12kW 离网（图 IVEM12048 II）
    'IVGM125KHP3G1',     -- 125kW 三相高压
    'FLA48100',          -- 48V 5kWh
    'FLA48200',          -- 48V 10kWh
    'FLA48300TG2',       -- 48V 15kWh
    'FLA48350TG2',       -- 48V 17.5kWh
    'FLH48100UG2'        -- 高压堆叠储能系统（图系列在售）
  );

-- 2) 其余 Felicity 型号（不在价格表中）→ 停售 inactive
--    预期命中 11 款：FLA24200WG2（图排除行）、FLA12100、IVAM12048P1G1、
--    IVGM25/29/30/40/50KHP3G2、IVGM75/80/100KHP3G1
UPDATE products SET status = 'inactive'
WHERE brand = 'Felicity'
  AND model NOT IN (
    'IVAM6048P1G1', 'IVAM8048P1G1', 'IVEM8048-II', 'IVEM12048-II',
    'IVGM125KHP3G1', 'FLA48100', 'FLA48200', 'FLA48300TG2',
    'FLA48350TG2', 'FLH48100UG2'
  );
