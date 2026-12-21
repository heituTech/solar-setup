-- 补齐产品选择器展示所需的关键规格字段（仅补齐缺失项，不覆盖已有值）

-- 逆变器：输出功率（W）
UPDATE products
SET spec_json = JSON_SET(
  COALESCE(spec_json, JSON_OBJECT()),
  '$.rated_power_w',
  COALESCE(
    CAST(JSON_UNQUOTE(JSON_EXTRACT(spec_json, '$.rated_kw')) AS DECIMAL(12,2)) * 1000,
    CAST(JSON_UNQUOTE(JSON_EXTRACT(spec_json, '$.rated_power_battery_w')) AS DECIMAL(12,2)),
    CAST(JSON_UNQUOTE(JSON_EXTRACT(spec_json, '$.rated_power_va')) AS DECIMAL(12,2))
  )
)
WHERE product_type = 'material'
  AND category = 'inverter'
  AND JSON_EXTRACT(spec_json, '$.rated_power_w') IS NULL
  AND COALESCE(
    JSON_EXTRACT(spec_json, '$.rated_kw'),
    JSON_EXTRACT(spec_json, '$.rated_power_battery_w'),
    JSON_EXTRACT(spec_json, '$.rated_power_va')
  ) IS NOT NULL;

-- 逆变器：MPPT 通道数（优先沿用 mppt_trackers）
UPDATE products
SET spec_json = JSON_SET(
  COALESCE(spec_json, JSON_OBJECT()),
  '$.mppt',
  CAST(JSON_UNQUOTE(JSON_EXTRACT(spec_json, '$.mppt_trackers')) AS UNSIGNED)
)
WHERE product_type = 'material'
  AND category = 'inverter'
  AND JSON_EXTRACT(spec_json, '$.mppt') IS NULL
  AND JSON_EXTRACT(spec_json, '$.mppt_trackers') IS NOT NULL;

-- 逆变器：IVEM 系列无单独 MPPT 字段，按说明书统一为单路 MPPT
UPDATE products
SET spec_json = JSON_SET(COALESCE(spec_json, JSON_OBJECT()), '$.mppt', 1)
WHERE product_type = 'material'
  AND category = 'inverter'
  AND JSON_EXTRACT(spec_json, '$.mppt') IS NULL;

-- 逆变器：可连电池电压（沿用标称直流输入电压）
UPDATE products
SET spec_json = JSON_SET(
  COALESCE(spec_json, JSON_OBJECT()),
  '$.battery_voltage',
  JSON_UNQUOTE(JSON_EXTRACT(spec_json, '$.nominal_dc_input_voltage'))
)
WHERE product_type = 'material'
  AND category = 'inverter'
  AND JSON_EXTRACT(spec_json, '$.battery_voltage') IS NULL
  AND JSON_EXTRACT(spec_json, '$.nominal_dc_input_voltage') IS NOT NULL;
