-- CECEP 光伏组件：CEC6-66E-710TDV（710W）
-- 供应商：CECEP Solar（SUP0104）
-- 仅录入 710W 一款；其余功率型号不录入
-- 型号查重：CEC6-66E-710TDV 不存在时才录入，可重复执行
-- 编码按当前最大产品编号自动顺延

INSERT INTO products
  (code, name, name_en, name_km, category, product_type, brand, model, spec, spec_json, unit, sale_price, cost_price, supplier_id, status)
SELECT
  CONCAT('PRD', LPAD((SELECT COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) + 1 FROM products), 4, '0')),
  'CECEP CEC6-66E-710TDV Bifacial Module 710W',
  'CECEP CEC6-66E-710TDV Bifacial Module 710W',
  NULL,
  'module', 'material', 'CECEP', 'CEC6-66E-710TDV',
  '710W monocrystalline bifacial double-glass, 132 cells (6×22) / efficiency 22.9% / 2384×1303×33/35 mm / bifaciality 70±5%',
  '{"power_w":710,"vmp_v":40.9,"imp_a":17.36,"voc_v":49.0,"isc_a":18.40,"efficiency":22.9,"power_tolerance":"0/+5W","test_condition":"STC (25°C, AM1.5, 1000W/m²)","cell_type":"210×105mm monocrystalline silicon solar cells","cells":132,"cell_layout":"6×22","height_mm":2384,"width_mm":1303,"thickness_mm":"33/35","weight_kg":38.3,"front_glass":"2.0 mm low-iron tempered glass with high light transmittance","bifaciality":"70±5%","junction_box":"IP68","cable":"280 mm (customizable)","mounting_hole":"400×1264, 790×1264, 1400×1264 mm","max_system_voltage":"1500V DC","max_series_fuse":"25A","operating_temp":"-40~+85°C","nmot":"42±2°C","temp_coeff_pmax":"-0.30%/°C","temp_coeff_voc":"-0.25%/°C","temp_coeff_isc":"0.045%/°C","packing":"33 pcs/pallet, 18 pallets/40HQ, 594 pcs/40HQ","bifacial_gain_reference":"Reference 700W model: +5% 735W, +10% 770W, +15% 805W, +20% 840W, +25% 875W"}',
  'pcs', 0, 0,
  (SELECT id FROM suppliers WHERE code = 'SUP0104' LIMIT 1),
  'active'
FROM DUAL
WHERE NOT EXISTS (SELECT 1 FROM products WHERE model = 'CEC6-66E-710TDV');

-- 校准产品编码序号
INSERT INTO sys_sequences (name, period, seq_value)
SELECT 'product', 'ALL', COALESCE(MAX(CAST(REGEXP_REPLACE(code, '[^0-9]', '') AS UNSIGNED)), 0) FROM products
ON DUPLICATE KEY UPDATE seq_value = GREATEST(seq_value, VALUES(seq_value));
