-- 134: 项目订单毛利率独立于门店零售毛利率，默认 30%，并提供全局可维护规则。
--      sales_product_pricing.project_margin_rate 作为销售状态和价格表中的项目毛利率快照；
--      零售毛利率仍使用 margin_rate（按物料标签默认 34/40/40，可逐产品配置）。

ALTER TABLE sales_product_pricing
  ADD COLUMN project_margin_rate DECIMAL(5,2) NOT NULL DEFAULT 30.00
    COMMENT '项目订单毛利率（%），默认取项目渠道全局规则' AFTER margin_rate;

INSERT IGNORE INTO sales_margin_default_rules
  (channel, material_tag, margin_rate, remark)
VALUES
  ('project', 'default', 30.00, '项目订单统一默认毛利率');
