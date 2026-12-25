'use strict';

/**
 * 线索 / 商机状态统计的唯一口径源（2026-12-25 口径统一）。
 *
 * 业务规则：
 * 1. 线索成功转化为商机后：leads 行保留 status='qualified'，但必须从「待跟进线索」
 *    统计维度移除（判定：qualified 且存在 prospects.lead_id 关联），完整计入商机统计，
 *    禁止线索/商机双向重复统计。该排除条件与 Kanban（orgchart/service.js）完全一致。
 * 2. provider_user_id 只是「线索来源/提供人」标记（用于提成贡献与通知干系人），
 *    统计归属一律使用 owner_user_id；提供线索不会自动成为 owner，也不触发自动分配。
 * 3. 商机六态全覆盖：in_progress 待跟进、quoted/negotiating 跟进中、won 已成交、
 *    lost 已失效（已流失）、on_hold 暂缓（独立计数，不混入待跟进/成交/失效）。
 */

const LEAD_FOLLOWUP_STATUSES = Object.freeze([
  'new', 'unassigned', 'assigned', 'contacted', 'qualified',
]);
const LEAD_TERMINAL_STATUSES = Object.freeze(['disqualified', 'lost_lead']);
const LEAD_BUCKET_ORDER = Object.freeze([
  'new', 'unassigned', 'assigned', 'contacted', 'qualified', 'converted',
  'disqualified', 'lost_lead',
]);
const LEAD_BUCKET_LABEL = Object.freeze({
  new: '新建',
  unassigned: '未分配',
  assigned: '已分配',
  contacted: '已联系',
  qualified: '已合格待转化',
  converted: '已转化（商机）',
  disqualified: '不合格',
  lost_lead: '已流失',
  unknown: '未知',
});

const PROSPECT_STATUS_ORDER = Object.freeze([
  'in_progress', 'quoted', 'negotiating', 'won', 'lost', 'on_hold',
]);
const PROSPECT_STATUS_LABEL = Object.freeze({
  in_progress: '进行中',
  quoted: '已报价',
  negotiating: '谈判中',
  won: '已成交',
  lost: '已流失',
  on_hold: '暂缓',
  unknown: '未知',
});
// 概览分层口径：「待跟进商机」=刚转化、仍在进行中；报价/谈判归入「跟进中」；
// lost 即业务口径中的「已失效」；on_hold 是主动暂缓，单独展示，不混入失效。
const PROSPECT_GROUP_STATUS = Object.freeze({
  pending: ['in_progress'],
  following: ['quoted', 'negotiating'],
  won: ['won'],
  lost: ['lost'],
  on_hold: ['on_hold'],
});

const IDENT_RE = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
function safeAlias(alias, fallback = 'l') {
  return IDENT_RE.test(String(alias || '')) ? String(alias) : fallback;
}

function toPositiveId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

/**
 * Kanban 同款「线索尚未转化为商机」SQL 条件。
 * 已合格且存在对应商机的线索视为已转化；qualified 但尚未转商机的线索仍保留。
 */
function leadNotConvertedCondition(alias = 'l') {
  const a = safeAlias(alias, 'l');
  return `NOT (${a}.status = 'qualified' AND EXISTS (`
    + `SELECT 1 FROM prospects lps WHERE lps.lead_id = ${a}.id))`;
}

/**
 * 构造统计查询（抽出纯函数便于单测锁定归属字段：只用 owner_user_id，不用 provider_user_id）。
 * scope: { storeId?: number, ownerId?: number }
 */
function buildLeadProspectQueries(scope = {}) {
  const storeId = toPositiveId(scope.storeId);
  const ownerId = toPositiveId(scope.ownerId);

  const leadWhere = ['1=1'];
  const leadParams = [];
  if (storeId) {
    leadWhere.push('l.store_id = ?');
    leadParams.push(storeId);
  }
  if (ownerId) {
    leadWhere.push('l.owner_user_id = ?');
    leadParams.push(ownerId);
  }

  const prospectWhere = ['1=1'];
  const prospectParams = [];
  if (storeId) {
    prospectWhere.push('p.store_id = ?');
    prospectParams.push(storeId);
  }
  if (ownerId) {
    prospectWhere.push('p.owner_user_id = ?');
    prospectParams.push(ownerId);
  }

  return {
    leadSql: `SELECT CASE
        WHEN l.status = 'qualified' AND EXISTS (
          SELECT 1 FROM prospects lp WHERE lp.lead_id = l.id
        ) THEN 'converted'
        ELSE COALESCE(l.status, 'unknown')
      END AS bucket,
      COUNT(*) AS total
      FROM leads l
      WHERE ${leadWhere.join(' AND ')}
      GROUP BY 1`,
    leadParams,
    prospectSql: `SELECT COALESCE(p.status, 'unknown') AS bucket, COUNT(*) AS total
      FROM prospects p
      WHERE ${prospectWhere.join(' AND ')}
      GROUP BY 1`,
    prospectParams,
  };
}

function groupsToCountMap(groups) {
  const map = new Map();
  for (const row of Array.isArray(groups) ? groups : []) {
    const key = String(row && row.bucket != null ? row.bucket : 'unknown');
    map.set(key, (map.get(key) || 0) + (Number(row && row.total) || 0));
  }
  return map;
}

/** 线索分组计数 → 待跟进/已转化/终态与图表数据。 */
function summarizeLeadGroups(groups) {
  const map = groupsToCountMap(groups);
  const counts = {};
  for (const key of LEAD_BUCKET_ORDER) counts[key] = map.get(key) || 0;
  counts.unknown = map.get('unknown') || 0;

  const pending = LEAD_FOLLOWUP_STATUSES.reduce((sum, status) => sum + (counts[status] || 0), 0);
  const converted = counts.converted;
  const terminal = LEAD_TERMINAL_STATUSES.reduce((sum, status) => sum + (counts[status] || 0), 0);
  // 总数以 SQL/内存返回的全部分组为准，未知/新增状态也不漏统
  const total = [...map.values()].reduce((sum, value) => sum + value, 0);

  return {
    total,
    pending,
    converted,
    terminal,
    counts,
    // 待跟进线索状态环图：只含仍需跟进/待转化的状态，已转化的在线索维度不重复展示
    pending_breakdown: LEAD_FOLLOWUP_STATUSES.map((status) => ({
      key: status,
      label: LEAD_BUCKET_LABEL[status],
      value: counts[status] || 0,
    })),
  };
}

/** 商机分组计数 → 六态与分层计数。 */
function summarizeProspectGroups(groups) {
  const map = groupsToCountMap(groups);
  const counts = {};
  for (const status of PROSPECT_STATUS_ORDER) counts[status] = map.get(status) || 0;
  counts.unknown = map.get('unknown') || 0;

  const sumStatuses = (statuses) => statuses.reduce((sum, status) => sum + (counts[status] || 0), 0);
  const pending = sumStatuses(PROSPECT_GROUP_STATUS.pending);
  const following = sumStatuses(PROSPECT_GROUP_STATUS.following);
  const won = sumStatuses(PROSPECT_GROUP_STATUS.won);
  const lost = sumStatuses(PROSPECT_GROUP_STATUS.lost);
  const onHold = sumStatuses(PROSPECT_GROUP_STATUS.on_hold);
  // 总数以全部分组求和，未知/未来新增状态不会被漏统
  const total = [...map.values()].reduce((sum, value) => sum + value, 0);

  return {
    total,
    pending,
    following,
    won,
    lost,
    on_hold: onHold,
    // 未结案活跃商机：待跟进 + 跟进中（暂缓单独列示，不计入活跃跟进）
    active: pending + following,
    closed: won + lost,
    counts,
    status_breakdown: PROSPECT_STATUS_ORDER.map((status) => ({
      key: status,
      label: PROSPECT_STATUS_LABEL[status],
      value: counts[status] || 0,
    })),
  };
}

/** 概览页统一队列柱状图：线索/商机各业务维度一行，保证口径可核对。 */
function buildQueueBuckets(lead, prospect) {
  return [
    { key: 'pending_leads', label: '待跟进线索', group: 'lead', value: lead.pending },
    { key: 'pending_prospects', label: '待跟进商机', group: 'prospect', value: prospect.pending },
    { key: 'following_prospects', label: '跟进中商机', group: 'prospect', value: prospect.following },
    { key: 'won_prospects', label: '已成交商机', group: 'prospect', value: prospect.won },
    { key: 'lost_prospects', label: '已失效商机', group: 'prospect', value: prospect.lost },
    { key: 'on_hold_prospects', label: '暂缓商机', group: 'prospect', value: prospect.on_hold },
  ];
}

function buildLeadProspectStats({ leadGroups = [], prospectGroups = [] } = {}) {
  const lead = summarizeLeadGroups(leadGroups);
  const prospect = summarizeProspectGroups(prospectGroups);
  return { lead, prospect, queue: buildQueueBuckets(lead, prospect) };
}

/** 行级分类（供纯逻辑边界测试/内存聚合使用；SQL 聚合走 buildLeadProspectQueries）。 */
function classifyLeadRow(row = {}) {
  const status = String(row.status || 'unknown');
  const hasProspect = row.has_prospect === true
    || row.prospect_id != null
    || Number(row.prospect_count) > 0;
  if (status === 'qualified' && hasProspect) {
    return { bucket: 'converted', pending: false, converted: true, terminal: false };
  }
  if (LEAD_TERMINAL_STATUSES.includes(status)) {
    return { bucket: status, pending: false, converted: false, terminal: true };
  }
  if (LEAD_FOLLOWUP_STATUSES.includes(status)) {
    return { bucket: status, pending: true, converted: false, terminal: false };
  }
  return { bucket: 'unknown', pending: false, converted: false, terminal: false };
}

function classifyProspectStatus(status) {
  const s = String(status || 'unknown');
  for (const [group, statuses] of Object.entries(PROSPECT_GROUP_STATUS)) {
    if (statuses.includes(s)) return group;
  }
  return 'unknown';
}

/** 从原始行在内存中聚合（不做权限过滤；调用方应先按 owner/store 取数）。 */
function summarizeLeadProspectRows({ leads = [], prospects = [] } = {}) {
  const leadGroups = new Map();
  for (const row of leads) {
    const { bucket } = classifyLeadRow(row);
    leadGroups.set(bucket, (leadGroups.get(bucket) || 0) + 1);
  }
  const prospectGroups = new Map();
  for (const row of prospects) {
    const bucket = String(row.status || 'unknown');
    prospectGroups.set(bucket, (prospectGroups.get(bucket) || 0) + 1);
  }
  return buildLeadProspectStats({
    leadGroups: [...leadGroups.entries()].map(([bucket, total]) => ({ bucket, total })),
    prospectGroups: [...prospectGroups.entries()].map(([bucket, total]) => ({ bucket, total })),
  });
}

/** Dashboard 调用：按门店/负责人范围从数据库加载统一统计。 */
async function loadLeadProspectStats(db, scope = {}) {
  const queries = buildLeadProspectQueries(scope);
  const [leadRows] = await db.query(queries.leadSql, queries.leadParams);
  const [prospectRows] = await db.query(queries.prospectSql, queries.prospectParams);
  return buildLeadProspectStats({ leadGroups: leadRows, prospectGroups: prospectRows });
}

module.exports = {
  LEAD_FOLLOWUP_STATUSES,
  LEAD_TERMINAL_STATUSES,
  LEAD_BUCKET_LABEL,
  PROSPECT_STATUS_ORDER,
  PROSPECT_STATUS_LABEL,
  PROSPECT_GROUP_STATUS,
  leadNotConvertedCondition,
  buildLeadProspectQueries,
  classifyLeadRow,
  classifyProspectStatus,
  summarizeLeadGroups,
  summarizeProspectGroups,
  summarizeLeadProspectRows,
  buildLeadProspectStats,
  loadLeadProspectStats,
};
