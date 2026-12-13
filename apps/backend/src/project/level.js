'use strict';

/**
 * 按分数区间匹配启用的商机等级。
 * 商机等级的分数来源是线索问卷总分（0-100），问卷更新时据此重算。
 */
async function resolveProspectLevelByScore(db, score) {
  if (score === null || score === undefined || score === '' || Number.isNaN(Number(score))) {
    return { id: null, name: null, score: null };
  }
  const value = Number(score);
  const [rows] = await db.query(
    `SELECT id, name FROM prospect_levels
     WHERE status = 'active' AND min_score IS NOT NULL AND max_score IS NOT NULL
       AND ? BETWEEN min_score AND max_score
     ORDER BY min_score DESC LIMIT 1`,
    [value]
  );
  return rows[0]
    ? { id: rows[0].id, name: rows[0].name, score: value }
    : { id: null, name: null, score: value };
}

module.exports = { resolveProspectLevelByScore };
