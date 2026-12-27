'use strict';

/**
 * 提成规则策略（长期 / 临时）管理与生效优先级解析。
 * 纯函数 pickEffectivePolicy / extractRateOverrides 不依赖 DB，可直接 node --test。
 */

const { badRequest, notFound, fail, pageParams, paged, sortClause } = require('../common/http');
const { isAdmin } = require('../common/scope');

const RULE_TYPES = ['long_term', 'temporary'];
// 2026-12-27 起「固定线索奖励」(fixed_reward/mode=fixed) 已下线：
// 可配置比率字段仅保留比例拆分与 V2 三项比率；mode 恒为 split（历史 fixed 数据读取时归一）。
const RATE_FIELDS = [
  'mode',
  'commission_rate',
  'provider_share_pct',
  'team_commission_rate',
  'owner_commission_rate',
  'lead_commission_rate',
  'manager_receipt_rate',
];
const DECIMAL_FIELDS = RATE_FIELDS.filter((f) => f !== 'mode');

function toDateStr(value) {
  if (!value) return null;
  if (value instanceof Date) {
    return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, '0')}-${String(value.getDate()).padStart(2, '0')}`;
  }
  return String(value).slice(0, 10);
}

/** 计算 rule_month(YYYY-MM) 用于匹配临时规则的参考日期：当月用今天，历史月用该月最后一天。 */
function referenceDateForMonth(ruleMonth, now = new Date()) {
  const current = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  if (!ruleMonth || ruleMonth === current) return toDateStr(now);
  const [y, m] = String(ruleMonth).split('-').map(Number);
  if (!y || !m) return toDateStr(now);
  const lastDay = new Date(y, m, 0).getDate();
  return `${y}-${String(m).padStart(2, '0')}-${String(lastDay).padStart(2, '0')}`;
}

/**
 * 从同门店启用规则中挑选生效策略：
 *   1) 覆盖 referenceDate 的临时规则（effective_start <= d <= effective_end，end 可空），
 *      同类型内 priority 大优先、id 大优先；
 *   2) 无命中临时规则时取启用中的长期规则（priority/id 排序）；
 *   3) 都没有返回 null（调用方回退 commission_rules 月度配置 / 系统默认）。
 * @param {Array} policies 已按 store + enabled=1 查出的策略行
 * @param {string} referenceDate YYYY-MM-DD
 */
function pickEffectivePolicy(policies = [], referenceDate) {
  const active = (policies || []).filter((p) => Number(p.enabled) === 1);
  const byPriority = (a, b) => (Number(b.priority) || 0) - (Number(a.priority) || 0)
    || Number(b.id) - Number(a.id);
  const inRange = (p) => {
    const start = toDateStr(p.effective_start);
    const end = toDateStr(p.effective_end);
    if (p.rule_type !== 'temporary') return false;
    if (start && referenceDate < start) return false;
    if (end && referenceDate > end) return false;
    return true;
  };
  const temporary = active.filter(inRange).sort(byPriority);
  if (temporary.length) return temporary[0];
  const longTerm = active.filter((p) => p.rule_type === 'long_term').sort(byPriority);
  return longTerm.length ? longTerm[0] : null;
}

/** 提取策略中显式配置（非 NULL）的提成字段，用于覆盖月度规则默认值。 */
function extractRateOverrides(policy) {
  if (!policy) return {};
  const out = { policy_id: Number(policy.id), policy_name: policy.name, policy_type: policy.rule_type };
  for (const field of RATE_FIELDS) {
    const value = policy[field];
    if (value === undefined || value === null || value === '') continue;
    if (field === 'mode') {
      // 固定线索奖励(fixed)已下线：历史政策行残留的 fixed 在覆盖层统一归一为唯一 split
      out.mode = value === 'fixed' ? 'split' : String(value);
    } else {
      out[field] = Number(value);
    }
  }
  return out;
}

function validatePayload(payload, { partial = false, currentType = null, currentStart = null, currentEnd = null } = {}) {
  const out = {};
  if (!partial || payload.name !== undefined) {
    const name = String(payload.name || '').trim();
    if (!name) badRequest('policy_name_required');
    if (name.length > 120) badRequest('policy_name_too_long');
    out.name = name;
  }
  if (!partial || payload.store_id !== undefined) {
    const storeId = Number(payload.store_id);
    if (!Number.isInteger(storeId) || storeId < 1) badRequest('policy_store_required');
    out.store_id = storeId;
  }
  if (payload.rule_type !== undefined) {
    if (!RULE_TYPES.includes(payload.rule_type)) badRequest('invalid_policy_type');
    out.rule_type = payload.rule_type;
  }
  if (payload.priority !== undefined && payload.priority !== null && payload.priority !== '') {
    const priority = Number(payload.priority);
    if (!Number.isFinite(priority) || priority < 0 || priority > 9999) badRequest('invalid_policy_priority');
    out.priority = Math.round(priority);
  }
  if (payload.enabled !== undefined) out.enabled = payload.enabled ? 1 : 0;
  if (payload.remark !== undefined) out.remark = String(payload.remark || '').slice(0, 500) || null;

  // 局部更新沿用已有规则类型，避免未显式传 rule_type 时被当作长期规则而丢弃时效字段
  const type = out.rule_type || payload.rule_type || currentType || 'long_term';
  const start = payload.effective_start !== undefined ? (payload.effective_start || null) : undefined;
  const end = payload.effective_end !== undefined ? (payload.effective_end || null) : undefined;
  if (type === 'temporary') {
    // 局部更新未传时效字段时按已有区间校验，只更新显式提交的字段
    const mergedStart = start !== undefined ? start : (toDateStr(currentStart) || null);
    const mergedEnd = end !== undefined ? end : (toDateStr(currentEnd) || null);
    if (!mergedStart) badRequest('temporary_policy_start_required');
    if (mergedEnd && mergedEnd < mergedStart) badRequest('policy_date_range_invalid');
    if (start !== undefined) out.effective_start = start;
    if (end !== undefined) out.effective_end = end;
  } else if (payload.rule_type === 'long_term' || (partial && payload.effective_start === undefined && payload.effective_end === undefined)) {
    // 长期规则不带时效；显式切换为长期时清空日期
    if (payload.rule_type === 'long_term') { out.effective_start = null; out.effective_end = null; }
  }
  for (const field of DECIMAL_FIELDS) {
    if (payload[field] === undefined || payload[field] === null || payload[field] === '') continue;
    const value = Number(payload[field]);
    if (!Number.isFinite(value) || value < 0 || value > 1000000) badRequest(`invalid_${field}`);
    out[field] = Math.round(value * 100) / 100;
  }
  if (payload.mode !== undefined) {
    // 兼容旧页面/脚本：fixed（固定线索奖励）已下线，统一归一为唯一的 split 比例拆分
    const normalizedMode = payload.mode === 'fixed' ? 'split' : payload.mode;
    if (!['split'].includes(normalizedMode)) badRequest('invalid_commission_mode');
    out.mode = normalizedMode;
  }
  return out;
}

async function listPolicies(db, query = {}, user) {
  const { page, pageSize, offset } = pageParams(query);
  const where = [];
  const params = [];
  // 数据权限：管理员全部门店；店长/店员强制本门店
  if (!isAdmin(user)) {
    if (!user.store_id) return paged([], 0, page, pageSize);
    where.push('store_id = ?');
    params.push(Number(user.store_id));
  } else if (query.store_id) {
    where.push('store_id = ?');
    params.push(Number(query.store_id));
  }
  if (query.rule_type) {
    if (!RULE_TYPES.includes(query.rule_type)) badRequest('invalid_policy_type');
    where.push('rule_type = ?');
    params.push(query.rule_type);
  }
  if (query.enabled === '1' || query.enabled === '0') {
    where.push('enabled = ?');
    params.push(Number(query.enabled));
  }
  if (query.keyword) {
    where.push('(name LIKE ? OR remark LIKE ?)');
    params.push(`%${String(query.keyword).slice(0, 80)}%`, `%${String(query.keyword).slice(0, 80)}%`);
  }
  // 按月份筛选「该月处于生效期」的规则（长期规则始终计入）
  if (query.month && /^\d{4}-(0[1-9]|1[0-2])$/.test(String(query.month))) {
    const [y, m] = String(query.month).split('-').map(Number);
    const monthStart = `${y}-${String(m).padStart(2, '0')}-01`;
    const monthEnd = `${y}-${String(m).padStart(2, '0')}-${new Date(y, m, 0).getDate()}`;
    where.push(`(
      rule_type = 'long_term'
      OR (effective_start IS NOT NULL AND effective_start <= ? AND (effective_end IS NULL OR effective_end >= ?))
    )`);
    params.push(monthEnd, monthStart);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const order = sortClause(query, { id: 'id', priority: 'priority', enabled: 'enabled', created_at: 'created_at' }, 'priority DESC, id DESC');
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM commission_rule_policies ${clause}`, params);
  const [items] = await db.query(
    `SELECT * FROM commission_rule_policies ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  const today = toDateStr(new Date());
  const decorated = items.map((row) => ({
    ...row,
    effective_state: !row.enabled ? 'disabled'
      : (row.rule_type === 'long_term' ? 'active'
        : (row.effective_start && today < toDateStr(row.effective_start) ? 'upcoming'
          : (row.effective_end && today > toDateStr(row.effective_end) ? 'expired' : 'active'))),
  }));
  return paged(decorated, total, page, pageSize);
}

async function getPolicy(db, id, user) {
  const [rows] = await db.query('SELECT * FROM commission_rule_policies WHERE id = ? LIMIT 1', [id]);
  if (!rows.length) notFound('policy_not_found');
  const policy = rows[0];
  if (!isAdmin(user) && Number(policy.store_id) !== Number(user.store_id)) fail('policy_forbidden', 403);
  return policy;
}

async function createPolicy(db, payload, user) {
  if (!isAdmin(user)) fail('commission_policy_admin_only', 403);
  const data = validatePayload(payload);
  if (!data.name || !data.store_id) badRequest('policy_name_and_store_required');
  const [result] = await db.query(
    `INSERT INTO commission_rule_policies
     (store_id, name, rule_type, effective_start, effective_end, enabled, priority, mode,
      commission_rate, provider_share_pct, team_commission_rate,
      owner_commission_rate, lead_commission_rate, manager_receipt_rate, remark,
      created_by, created_by_name, updated_by, updated_by_name)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [
      data.store_id, data.name, data.rule_type || 'long_term',
      data.effective_start || null, data.effective_end || null,
      data.enabled === undefined ? 1 : data.enabled, data.priority === undefined ? 100 : data.priority,
      data.mode || 'split',
      data.commission_rate ?? null, data.provider_share_pct ?? null,
      data.team_commission_rate ?? null, data.owner_commission_rate ?? null,
      data.lead_commission_rate ?? null, data.manager_receipt_rate ?? null, data.remark || null,
      user.id || null, user.name || null, user.id || null, user.name || null,
    ]
  );
  return getPolicy(db, result.insertId, user);
}

async function updatePolicy(db, id, payload, user) {
  if (!isAdmin(user)) fail('commission_policy_admin_only', 403);
  const existing = await getPolicy(db, id, user);
  const data = validatePayload(payload, {
    partial: true,
    currentType: existing.rule_type,
    currentStart: existing.effective_start,
    currentEnd: existing.effective_end,
  });
  const merged = { ...existing, ...payload, ...data };
  // 切换类型时补齐日期约束校验
  if (merged.rule_type === 'temporary' && !merged.effective_start) badRequest('temporary_policy_start_required');
  if (merged.effective_start && merged.effective_end && merged.effective_end < merged.effective_start) {
    badRequest('policy_date_range_invalid');
  }
  const fields = [];
  const params = [];
  const allowed = [
    'name', 'store_id', 'rule_type', 'effective_start', 'effective_end', 'enabled', 'priority', 'mode',
    ...DECIMAL_FIELDS, 'remark',
  ];
  for (const field of allowed) {
    if (data[field] !== undefined) { fields.push(`${field} = ?`); params.push(data[field]); }
  }
  fields.push('updated_by = ?', 'updated_by_name = ?');
  params.push(user.id || null, user.name || null, id);
  await db.query(`UPDATE commission_rule_policies SET ${fields.join(', ')} WHERE id = ?`, params);
  return getPolicy(db, id, user);
}

async function deletePolicy(db, id, user) {
  if (!isAdmin(user)) fail('commission_policy_admin_only', 403);
  await getPolicy(db, id, user);
  await db.query('DELETE FROM commission_rule_policies WHERE id = ?', [id]);
  return { id: Number(id), deleted: true };
}

/**
 * 供 commission-service.ruleFor 调用：返回某月参考日期生效策略的字段覆盖，
 * 无策略时返回 null。任何异常由调用方吞掉以保证计提主流程不被策略模块影响。
 */
async function resolvePolicyOverrides(db, storeId, ruleMonth) {
  const referenceDate = referenceDateForMonth(ruleMonth);
  const [policies] = await db.query(
    'SELECT * FROM commission_rule_policies WHERE store_id = ? AND enabled = 1',
    [Number(storeId)]
  );
  const effective = pickEffectivePolicy(policies, referenceDate);
  return effective ? extractRateOverrides(effective) : null;
}

module.exports = {
  RULE_TYPES,
  RATE_FIELDS,
  toDateStr,
  referenceDateForMonth,
  pickEffectivePolicy,
  extractRateOverrides,
  listPolicies,
  getPolicy,
  createPolicy,
  updatePolicy,
  deletePolicy,
  resolvePolicyOverrides,
};
