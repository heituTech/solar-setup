-- 门店月度目标增加销售漏斗指标
ALTER TABLE store_monthly_targets
  ADD COLUMN new_lead_target INT NOT NULL DEFAULT 0 AFTER valid_lead_target,
  ADD COLUMN lead_to_prospect_target INT NOT NULL DEFAULT 0 AFTER new_lead_target,
  ADD COLUMN prospect_deal_target INT NOT NULL DEFAULT 0 AFTER lead_to_prospect_target,
  ADD COLUMN deal_amount_target DECIMAL(12,2) NOT NULL DEFAULT 0 AFTER prospect_deal_target;
