-- 统一 commission_rules 的列默认值，与系统默认规则保持一致：
-- 个人提成总额 2.5%、线索提供人占比 16%（即 0.4%，跟进成交人 2.1%）。
-- 仅调整列默认值，不回写历史月份已保存的规则。

ALTER TABLE commission_rules
  MODIFY COLUMN commission_rate DECIMAL(5,2) NOT NULL DEFAULT 2.50,
  MODIFY COLUMN provider_share_pct DECIMAL(5,2) NOT NULL DEFAULT 16.00;
