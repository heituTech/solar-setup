-- 线索意向打分问卷（Quiz）
-- 5 个维度单选计分，每个维度 0-20 分，总分 100 分；
-- 根据总分自动匹配 customer_levels 的 A/B/C/D 分数区间。
-- 维度：安装意愿 / 需求明确度 / 预算准备度 / 安装时间 / 决策权

ALTER TABLE leads
  ADD COLUMN quiz_willingness INT NULL COMMENT '安装意愿 0-20' AFTER intent,
  ADD COLUMN quiz_requirement INT NULL COMMENT '需求明确度 0-20' AFTER quiz_willingness,
  ADD COLUMN quiz_budget INT NULL COMMENT '预算准备度 0-20' AFTER quiz_requirement,
  ADD COLUMN quiz_timeline INT NULL COMMENT '安装时间 0-20' AFTER quiz_budget,
  ADD COLUMN quiz_authority INT NULL COMMENT '决策权 0-20' AFTER quiz_timeline,
  ADD COLUMN quiz_total INT NULL COMMENT '问卷总分 0-100' AFTER quiz_authority,
  ADD COLUMN customer_level_id BIGINT UNSIGNED NULL COMMENT '自动匹配的客户等级' AFTER quiz_total,
  ADD COLUMN customer_level_name VARCHAR(80) NULL COMMENT '客户等级名称冗余' AFTER customer_level_id,
  ADD KEY idx_leads_quiz_total (quiz_total),
  ADD KEY idx_leads_level (customer_level_id);
