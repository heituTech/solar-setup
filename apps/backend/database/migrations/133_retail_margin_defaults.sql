-- 133: 门店零售毛利率按物料标签差异化默认（主材 34% / 电气辅材 40% / 结构材料 40%）
--      规则落库可在「销售管理 - 销售状态和价格」页维护；项目订单报价毛利率仍统一 30%，不受影响。
-- 存量 rate 模式物料的 sales_product_pricing.margin_rate 与售价 sale_price 按新规则联动重算：
--   售价 = ROUND(成本 / (1 - 毛利率/100), 2)，并同步 products 快照 gross_margin/sale_price。

CREATE TABLE IF NOT EXISTS sales_margin_default_rules (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  channel VARCHAR(20) NOT NULL DEFAULT 'retail' COMMENT '渠道：retail=门店零售',
  material_tag VARCHAR(30) NOT NULL COMMENT '物料标签：main_material/electrical_auxiliary/structural_material',
  margin_rate DECIMAL(5,2) NOT NULL COMMENT '默认毛利率百分比 (0,100)',
  remark VARCHAR(255) NULL,
  updated_by BIGINT UNSIGNED NULL,
  updated_by_name VARCHAR(80) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  UNIQUE KEY uk_smdr_channel_tag (channel, material_tag)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
  COMMENT='分渠道/物料标签的默认毛利率规则（可维护）';

INSERT IGNORE INTO sales_margin_default_rules (channel, material_tag, margin_rate, remark) VALUES
  ('retail', 'main_material', 34.00, '主材门店零售默认毛利率'),
  ('retail', 'electrical_auxiliary', 40.00, '电器辅材门店零售默认毛利率'),
  ('retail', 'structural_material', 40.00, '结构材料门店零售默认毛利率');

-- 存量联动：rate 模式物料按所属标签统一毛利率并重算零售售价
UPDATE sales_product_pricing sp
JOIN products p ON p.id = sp.product_id
JOIN sales_margin_default_rules r
  ON r.channel = 'retail' AND r.material_tag = p.material_tag
SET sp.margin_mode = 'rate',
    sp.margin_rate = r.margin_rate,
    sp.margin_amount = 0,
    sp.sale_price = ROUND(COALESCE(p.cost_price, 0) / (1 - r.margin_rate / 100), 2),
    sp.calculated_at = NOW()
WHERE p.product_type = 'material'
  AND sp.margin_mode = 'rate';

-- 同步产品主数据价格/毛利快照（门店开单与选择器读取 products.sale_price）
UPDATE products p
JOIN sales_product_pricing sp ON sp.product_id = p.id
JOIN sales_margin_default_rules r
  ON r.channel = 'retail' AND r.material_tag = p.material_tag
SET p.gross_margin = r.margin_rate,
    p.sale_price = sp.sale_price
WHERE p.product_type = 'material'
  AND sp.margin_mode = 'rate';
