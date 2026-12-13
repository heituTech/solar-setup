-- 客户评分与等级重构：等级绑定客户主体，线索保持独立
-- 五维评分：紧迫度 25 + 预算 25 + 回款 20 + 场地 20 + 规模 10，总分 100
-- 等级阈值：>=80 A；55-79 B；30-54 C；<30 D

ALTER TABLE customers
  ADD COLUMN score INT NULL,
  ADD COLUMN level ENUM('A','B','C','D') NULL,
  ADD COLUMN tags JSON NULL,
  ADD COLUMN score_update_at DATETIME NULL,
  ADD COLUMN score_budget INT NULL,
  ADD COLUMN score_site INT NULL,
  ADD KEY idx_customers_grade (level),
  ADD KEY idx_customers_score2 (score);

-- 旧数据回填：总分、等级、标签、评分更新时间
UPDATE customers SET score = total_score WHERE score IS NULL AND total_score IS NOT NULL;

UPDATE customers SET level = CASE
  WHEN score >= 80 THEN 'A'
  WHEN score >= 55 THEN 'B'
  WHEN score >= 30 THEN 'C'
  ELSE 'D'
END
WHERE score IS NOT NULL AND level IS NULL;

UPDATE customers SET tags = JSON_ARRAY()
WHERE tags IS NULL AND score IS NOT NULL;

UPDATE customers SET score_update_at = COALESCE(created_at, NOW())
WHERE score IS NOT NULL AND score_update_at IS NULL;

-- 分级字典分数区间切换到新口径
UPDATE customer_levels SET min_score = 80, max_score = 100 WHERE code = 'LV0001';
UPDATE customer_levels SET min_score = 55, max_score = 79  WHERE code = 'LV0002';
UPDATE customer_levels SET min_score = 30, max_score = 54  WHERE code = 'LV0003';
UPDATE customer_levels SET min_score = 0,  max_score = 29  WHERE code = 'LV0004';

-- 分级变更申请增加评分快照，店长审批通过后一次性生效
ALTER TABLE customer_level_change_requests
  ADD COLUMN new_score INT NULL,
  ADD COLUMN new_level ENUM('A','B','C','D') NULL,
  ADD COLUMN score_urgency INT NULL,
  ADD COLUMN score_budget INT NULL,
  ADD COLUMN score_payment INT NULL,
  ADD COLUMN score_site INT NULL,
  ADD COLUMN score_scale INT NULL,
  ADD COLUMN tags JSON NULL;
