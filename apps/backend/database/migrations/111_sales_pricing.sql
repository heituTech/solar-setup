-- 销售定价：成本价由采购管理统一输出，销售管理在此配置毛利并自动核算销售价
CREATE TABLE IF NOT EXISTS sales_product_pricing (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  product_id BIGINT UNSIGNED NOT NULL,
  margin_mode VARCHAR(20) NOT NULL DEFAULT 'rate' COMMENT '毛利配置方式：rate=毛利率(%)，amount=固定毛利额',
  margin_rate DECIMAL(6,2) NOT NULL DEFAULT 30.00 COMMENT '毛利率(%)',
  margin_amount DECIMAL(14,2) NOT NULL DEFAULT 0.00 COMMENT '固定毛利额',
  cost_price DECIMAL(14,2) NOT NULL DEFAULT 0.00 COMMENT '采购管理同步的成本价快照',
  sale_price DECIMAL(14,2) NOT NULL DEFAULT 0.00 COMMENT '销售管理自动核算并确认的销售价',
  cost_synced_at DATETIME NULL COMMENT '最近一次同步采购成本价时间',
  calculated_at DATETIME NULL COMMENT '最近一次销售价核算确认时间',
  updated_by BIGINT UNSIGNED NULL,
  updated_by_name VARCHAR(80) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  PRIMARY KEY (id),
  UNIQUE KEY uk_sales_pricing_product (product_id),
  CONSTRAINT fk_sales_pricing_product FOREIGN KEY (product_id) REFERENCES products (id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COMMENT='销售定价：采购成本同步与毛利配置、销售价自动核算';

-- 回填存量物料产品：沿用现有毛利润率与销售价口径，确保迁移后价格一致
INSERT IGNORE INTO sales_product_pricing
  (product_id, margin_mode, margin_rate, margin_amount, cost_price, sale_price, cost_synced_at, calculated_at)
SELECT
  p.id,
  'rate',
  CASE WHEN p.gross_margin IS NULL OR p.gross_margin <= 0 OR p.gross_margin >= 100 THEN 30 ELSE p.gross_margin END,
  0,
  COALESCE(p.cost_price, 0),
  ROUND(
    COALESCE(p.cost_price, 0) / (1 - (
      CASE WHEN p.gross_margin IS NULL OR p.gross_margin <= 0 OR p.gross_margin >= 100 THEN 30 ELSE p.gross_margin END
    ) / 100),
    2
  ),
  NOW(),
  NOW()
FROM products p
WHERE p.product_type = 'material';
