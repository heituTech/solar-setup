-- 提成口径调整：单笔订单个人提成总额 2.5%（线索提供人 0.4% + 跟进成交人 2.1%），
-- 门店团队提成 1%（月度达成成交金额目标后按在职销售店员平分）。
-- 个人提成总额与提供人占比仍由 commission_rate / provider_share_pct 维护，
-- 新增门店团队提成比例，缺省 1%，支持管理员后台按月维护。

ALTER TABLE commission_rules
  ADD COLUMN team_commission_rate DECIMAL(5,2) NOT NULL DEFAULT 1.00 AFTER fixed_reward;

-- 历史月份规则保持原有配置不回写；新月份未配置时使用系统默认（2.5% / 16% / 1%）。
