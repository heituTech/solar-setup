-- 商机等级改为由线索问卷总分驱动：问卷更新即刷新商机等级
-- 历史数据按线索问卷总分重新回填；未做问卷的商机清空等级（未评级）

UPDATE prospects p
JOIN leads l ON l.id = p.lead_id
SET p.level_score = l.quiz_total,
    p.level_id = NULL,
    p.level_name = NULL;

UPDATE prospects p
JOIN prospect_levels pl
  ON pl.status = 'active' AND pl.min_score IS NOT NULL AND pl.max_score IS NOT NULL
 AND p.level_score BETWEEN pl.min_score AND pl.max_score
SET p.level_id = pl.id, p.level_name = pl.name
WHERE p.level_score IS NOT NULL;
