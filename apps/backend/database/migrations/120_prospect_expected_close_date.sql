-- 120: 商机补充「预计成交日期」（销售预测/商机看板本月预计成交强需求，PRD §7.4 Q3）
-- 仅新增可空字段与索引，不改动历史数据；历史商机油值为 NULL，由编辑表单补录。
ALTER TABLE prospects
  ADD COLUMN expected_close_date DATE NULL AFTER expected_amount,
  ADD KEY idx_prospects_expected_close (expected_close_date);
