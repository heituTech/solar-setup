-- 客户分级恢复四维评分口径：规模 / 紧迫度 / 回款可靠性 / 施工难度，各 25 分，总分 100
-- 分级阈值：>=80 A；60-79 B；40-59 C；<40 D，与线索问卷 80/60/40 口径保持一致
-- 065 引入的五维评分子段（score/level/tags/score_budget/score_site）停止写入，列保留以兼容历史数据

UPDATE customer_levels SET min_score = 80, max_score = 100 WHERE code = 'LV0001';
UPDATE customer_levels SET min_score = 60, max_score = 79  WHERE code = 'LV0002';
UPDATE customer_levels SET min_score = 40, max_score = 59  WHERE code = 'LV0003';
UPDATE customer_levels SET min_score = 0,  max_score = 39  WHERE code = 'LV0004';
