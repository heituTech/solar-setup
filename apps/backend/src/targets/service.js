'use strict';

const { withTransaction } = require('../common/db');
const { record } = require('../common/audit');
const {
  badRequest, notFound, conflict, pageParams, paged, sortClause, str,
} = require('../common/http');

const SEASONS = { peak: 1, off: 0.8 };
const TIERS = ['conservative', 'standard', 'challenge'];
const DOMAINS = ['lead', 'customer', 'order'];
const CATEGORIES = ['valid_lead', 'new_customer', 'deal', 'exclude'];

function isAdmin(user) { return user.role === 'admin'; }
function round2(value) { return Math.round((Number(value) || 0) * 100) / 100; }

function monthOf(value) {
  const month = str(value, { max: 7 }) || new Date().toISOString().slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(month)) badRequest('invalid_year_month');
  return month;
}

function monthRange(month) {
  const [year, mon] = month.split('-').map(Number);
  const start = `${month}-01`;
  const next = mon === 12 ? `${year + 1}-01-01` : `${year}-${String(mon + 1).padStart(2, '0')}-01`;
  return { start, end: next };
}

function targetStoreId(user, value, { required = true } = {}) {
  if (!isAdmin(user)) {
    const own = Number(user.store_id || 0);
    if (!own && required) badRequest('store_required');
    return own || null;
  }
  const storeId = Number(value || 0);
  if (required && !storeId) badRequest('store_required');
  return storeId || null;
}

function numberField(value, { field, min = 0, max = 99999999, required = false } = {}) {
  if (value === undefined || value === null || value === '') {
    if (required) badRequest(`${field}_required`);
    return 0;
  }
  const num = Number(value);
  if (!Number.isFinite(num) || num < min || num > max) badRequest(`invalid_${field}`);
  return num;
}

async function storeOf(db, storeId) {
  const [rows] = await db.query("SELECT id, code, name FROM stores WHERE id = ? AND status = 'active' LIMIT 1", [storeId]);
  if (!rows.length) badRequest('store_invalid');
  return rows[0];
}

async function activeStatuses(db, domain, category) {
  const [rows] = await db.query(
    `SELECT status FROM business_status_rules
     WHERE domain = ? AND category = ? AND enabled = 1`,
    [domain, category]
  );
  return rows.map((row) => row.status);
}

async function actualsOf(db, storeId, month, userId = null) {
  const { start, end } = monthRange(month);
  const leadOwner = userId ? ' AND owner_user_id = ?' : '';
  const leadOwnerParams = userId ? [userId] : [];

  const leadStatuses = await activeStatuses(db, 'lead', 'valid_lead');
  let validLeadCount = 0;
  if (leadStatuses.length) {
    const marks = leadStatuses.map(() => '?').join(',');
    const [[row]] = await db.query(
      `SELECT COUNT(*) AS total FROM leads
       WHERE store_id = ? AND created_at >= ? AND created_at < ?${leadOwner} AND status IN (${marks})`,
      [storeId, start, end, ...leadOwnerParams, ...leadStatuses]
    );
    validLeadCount = Number(row.total) || 0;
  }

  const customerRules = await activeStatuses(db, 'customer', 'new_customer');
  const customerOwner = userId ? ' AND c.owner_user_id = ?' : '';
  const customerOwnerParams = userId ? [userId] : [];
  let newCustomerCount = 0;
  let newCustomerWeighted = 0;
  if (customerRules.length) {
    const [[row]] = await db.query(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(COALESCE(cr.intent_weight, 1)), 0) AS weighted
       FROM customers c
       LEFT JOIN customer_conversion_rules cr
         ON cr.level_id = c.customer_level_id
        AND cr.customer_type = COALESCE(c.customer_type, 'residential')
        AND cr.status = 'active'
       WHERE c.store_id = ? AND c.created_at >= ? AND c.created_at < ?${customerOwner}`,
      [storeId, start, end, ...customerOwnerParams]
    );
    newCustomerCount = Number(row.total) || 0;
    newCustomerWeighted = round2(row.weighted);
  }

  const dealStatuses = await activeStatuses(db, 'order', 'deal');
  const dealOwner = userId ? ' AND o.created_by = ?' : '';
  const dealOwnerParams = userId ? [userId] : [];
  let dealCount = 0;
  let dealWeighted = 0;
  if (dealStatuses.length) {
    const marks = dealStatuses.map(() => '?').join(',');
    const [[row]] = await db.query(
      `SELECT COUNT(*) AS total,
              COALESCE(SUM(COALESCE(cr.deal_weight, 1)), 0) AS weighted
       FROM sales_orders o
       LEFT JOIN customers c ON c.id = o.customer_id
       LEFT JOIN customer_conversion_rules cr
         ON cr.level_id = c.customer_level_id
        AND cr.customer_type = COALESCE(c.customer_type, 'residential')
        AND cr.status = 'active'
       WHERE o.store_id = ?
         AND COALESCE(o.confirmed_at, o.created_at) >= ?
         AND COALESCE(o.confirmed_at, o.created_at) < ?${dealOwner}
         AND o.status IN (${marks})`,
      [storeId, start, end, ...dealOwnerParams, ...dealStatuses]
    );
    dealCount = Number(row.total) || 0;
    dealWeighted = round2(row.weighted);
  }

  const conversionRate = validLeadCount
    ? round2((dealWeighted / validLeadCount) * 100)
    : 0;

  return {
    valid_lead_count: validLeadCount,
    new_customer_count: newCustomerCount,
    new_customer_weighted: newCustomerWeighted,
    deal_count: dealCount,
    deal_weighted: dealWeighted,
    conversion_rate: conversionRate,
  };
}

function rate(actual, target) {
  const value = Number(target) || 0;
  if (!value) return 0;
  return round2((Number(actual) || 0) / value * 100);
}

async function buildSummary(db, store, month, target) {
  const actuals = await actualsOf(db, store.id, month);
  const coefficient = target ? Number(target.season_coefficient) : 0;
  const effective = target ? {
    converted_deal: round2(Number(target.converted_deal_target) * coefficient),
    new_customer: round2(Number(target.new_customer_target) * coefficient),
    valid_lead: Math.round(Number(target.valid_lead_target) * coefficient),
  } : { converted_deal: 0, new_customer: 0, valid_lead: 0 };

  return {
    store_id: Number(store.id),
    store_name: store.name,
    year_month: month,
    has_target: Boolean(target),
    target: target ? {
      id: Number(target.id),
      season_type: target.season_type,
      season_coefficient: Number(target.season_coefficient),
      target_tier: target.target_tier,
      converted_deal: Number(target.converted_deal_target),
      new_customer: Number(target.new_customer_target),
      valid_lead: Number(target.valid_lead_target),
      baseline_conversion_rate: Number(target.baseline_conversion_rate),
      adjust_remark: target.adjust_remark || '',
      updated_by_name: target.updated_by_name || '',
      updated_at: target.updated_at,
    } : null,
    effective_target: effective,
    actual: {
      converted_deal: actuals.deal_weighted,
      deal_count: actuals.deal_count,
      new_customer: actuals.new_customer_weighted,
      new_customer_count: actuals.new_customer_count,
      valid_lead: actuals.valid_lead_count,
      conversion_rate: actuals.conversion_rate,
    },
    achievement: {
      converted_deal: rate(actuals.deal_weighted, effective.converted_deal),
      new_customer: rate(actuals.new_customer_weighted, effective.new_customer),
      valid_lead: rate(actuals.valid_lead_count, effective.valid_lead),
    },
  };
}

function buildStaffSummary(user, month, target, actuals) {
  const effective = target ? {
    converted_deal: Number(target.converted_deal_target),
    new_customer: Number(target.new_customer_target),
    valid_lead: Number(target.valid_lead_target),
  } : { converted_deal: 0, new_customer: 0, valid_lead: 0 };

  return {
    user_id: Number(user.id),
    user_name: user.name,
    year_month: month,
    has_target: Boolean(target),
    target: target ? {
      id: Number(target.id),
      converted_deal: Number(target.converted_deal_target),
      new_customer: Number(target.new_customer_target),
      valid_lead: Number(target.valid_lead_target),
      updated_by_name: target.updated_by_name || '',
      updated_at: target.updated_at,
    } : null,
    effective_target: effective,
    actual: {
      converted_deal: actuals.deal_weighted,
      deal_count: actuals.deal_count,
      new_customer: actuals.new_customer_weighted,
      new_customer_count: actuals.new_customer_count,
      valid_lead: actuals.valid_lead_count,
      conversion_rate: actuals.conversion_rate,
    },
    achievement: {
      converted_deal: rate(actuals.deal_weighted, effective.converted_deal),
      new_customer: rate(actuals.new_customer_weighted, effective.new_customer),
      valid_lead: rate(actuals.valid_lead_count, effective.valid_lead),
    },
  };
}

async function staffSummaries(db, storeId, month) {
  const [users] = await db.query(
    "SELECT id, name FROM users WHERE store_id = ? AND role = 'store_clerk' AND status = 'active' ORDER BY name ASC, id ASC",
    [storeId]
  );
  if (!users.length) return [];
  const [targets] = await db.query(
    'SELECT * FROM staff_monthly_targets WHERE store_id = ? AND target_month = ?',
    [storeId, month]
  );
  const targetMap = new Map(targets.map((row) => [Number(row.user_id), row]));
  const members = [];
  for (const staff of users) {
    const actuals = await actualsOf(db, storeId, month, staff.id);
    members.push(buildStaffSummary(staff, month, targetMap.get(Number(staff.id)) || null, actuals));
  }
  return members;
}

async function selfTargetSummary(db, user, month) {
  const storeId = Number(user.store_id || 0);
  if (!storeId) {
    return {
      scope: 'self', user_id: Number(user.id), user_name: user.name, ...emptySummary(month),
    };
  }
  const store = await storeOf(db, storeId);
  const [rows] = await db.query(
    'SELECT * FROM staff_monthly_targets WHERE store_id = ? AND user_id = ? AND target_month = ? LIMIT 1',
    [storeId, user.id, month]
  );
  const actuals = await actualsOf(db, storeId, month, user.id);
  return {
    scope: 'self',
    store_id: Number(store.id),
    store_name: store.name,
    ...buildStaffSummary({ id: user.id, name: user.name }, month, rows[0] || null, actuals),
  };
}

async function listTargets(db, query, user) {
  const { page, pageSize, offset } = pageParams(query);
  const where = [];
  const params = [];
  const scopedStore = targetStoreId(user, query.store_id, { required: false });
  if (scopedStore) { where.push('t.store_id = ?'); params.push(scopedStore); }
  if (query.year_month) { where.push('t.target_month = ?'); params.push(monthOf(query.year_month)); }
  if (query.status) { where.push('t.status = ?'); params.push(String(query.status)); }
  if (query.keyword) { where.push('s.name LIKE ?'); params.push(`%${query.keyword}%`); }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const order = sortClause(query, {
    id: 't.id', store_name: 's.name', year_month: 't.target_month',
    converted_deal_target: 't.converted_deal_target', new_customer_target: 't.new_customer_target',
    valid_lead_target: 't.valid_lead_target', updated_at: 't.updated_at',
  }, 't.target_month DESC, t.id DESC');

  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total FROM store_monthly_targets t
     LEFT JOIN stores s ON s.id = t.store_id ${clause}`, params
  );
  const [rows] = await db.query(
    `SELECT t.*, s.name AS store_name FROM store_monthly_targets t
     LEFT JOIN stores s ON s.id = t.store_id
     ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  const items = [];
  for (const row of rows) {
    const summary = await buildSummary(db, { id: row.store_id, name: row.store_name }, row.target_month, row);
    items.push({
      ...row,
      year_month: row.target_month,
      season_coefficient: Number(row.season_coefficient),
      converted_deal_target: Number(row.converted_deal_target),
      new_customer_target: Number(row.new_customer_target),
      valid_lead_target: Number(row.valid_lead_target),
      baseline_conversion_rate: Number(row.baseline_conversion_rate),
      effective_converted_deal_target: summary.effective_target.converted_deal,
      effective_new_customer_target: summary.effective_target.new_customer,
      effective_valid_lead_target: summary.effective_target.valid_lead,
      actual_deal_weighted: summary.actual.converted_deal,
      actual_deal_count: summary.actual.deal_count,
      actual_new_customer_weighted: summary.actual.new_customer,
      actual_new_customer_count: summary.actual.new_customer_count,
      actual_valid_lead_count: summary.actual.valid_lead,
      actual_conversion_rate: summary.actual.conversion_rate,
      achievement_deal: summary.achievement.converted_deal,
      achievement_new_customer: summary.achievement.new_customer,
      achievement_valid_lead: summary.achievement.valid_lead,
    });
  }
  return paged(items, total, page, pageSize);
}

function emptySummary(month) {
  return {
    store_id: null,
    store_name: '',
    year_month: month,
    has_target: false,
    target: null,
    effective_target: { converted_deal: 0, new_customer: 0, valid_lead: 0 },
    actual: {
      converted_deal: 0, deal_count: 0, new_customer: 0,
      new_customer_count: 0, valid_lead: 0, conversion_rate: 0,
    },
    achievement: { converted_deal: 0, new_customer: 0, valid_lead: 0 },
  };
}

async function targetSummary(db, query, user) {
  const month = monthOf(query.year_month || query.month);
  // 店员仅可查看自己的销售目标与完成度
  if (user.role === 'store_clerk') return selfTargetSummary(db, user, month);
  let storeId = targetStoreId(user, query.store_id, { required: false });
  if (!storeId) {
    if (!isAdmin(user)) return emptySummary(month);
    const [stores] = await db.query("SELECT id FROM stores WHERE status = 'active' ORDER BY id LIMIT 1");
    storeId = stores[0] ? Number(stores[0].id) : 0;
  }
  if (!storeId) return emptySummary(month);
  const store = await storeOf(db, storeId);
  const [rows] = await db.query(
    'SELECT * FROM store_monthly_targets WHERE store_id = ? AND target_month = ? LIMIT 1',
    [storeId, month]
  );
  const summary = await buildSummary(db, store, month, rows[0] || null);
  summary.members = await staffSummaries(db, storeId, month);
  return summary;
}

function targetPayload(body, before = null) {
  const seasonType = str(body.season_type, { max: 10 }) || before?.season_type || 'peak';
  if (!SEASONS[seasonType]) badRequest('invalid_season_type');
  const tier = str(body.target_tier, { max: 40 }) || before?.target_tier || 'standard';
  if (!TIERS.includes(tier)) badRequest('invalid_target_tier');
  return {
    season_type: seasonType,
    season_coefficient: SEASONS[seasonType],
    target_tier: tier,
    converted_deal_target: numberField(
      body.converted_deal_target !== undefined ? body.converted_deal_target : before?.converted_deal_target,
      { field: 'converted_deal_target' }
    ),
    new_customer_target: numberField(
      body.new_customer_target !== undefined ? body.new_customer_target : before?.new_customer_target,
      { field: 'new_customer_target' }
    ),
    valid_lead_target: Math.round(numberField(
      body.valid_lead_target !== undefined ? body.valid_lead_target : before?.valid_lead_target,
      { field: 'valid_lead_target', max: 1000000 }
    )),
    baseline_conversion_rate: numberField(
      body.baseline_conversion_rate !== undefined ? body.baseline_conversion_rate : before?.baseline_conversion_rate,
      { field: 'baseline_conversion_rate', max: 100 }
    ),
    adjust_remark: str(body.adjust_remark, { max: 255 }) || before?.adjust_remark || null,
    status: body.status === 'inactive' ? 'inactive' : (before?.status || 'active'),
  };
}

async function createTarget(db, payload, user) {
  const storeId = targetStoreId(user, payload.store_id);
  const store = await storeOf(db, storeId);
  const month = monthOf(payload.year_month);
  const data = targetPayload(payload);
  return withTransaction(db, async (conn) => {
    const [dup] = await conn.query(
      'SELECT id FROM store_monthly_targets WHERE store_id = ? AND target_month = ? LIMIT 1',
      [storeId, month]
    );
    if (dup.length) conflict('monthly_target_exists');
    const [inserted] = await conn.query(
      `INSERT INTO store_monthly_targets
       (store_id, target_month, season_type, season_coefficient, target_tier,
        converted_deal_target, new_customer_target, valid_lead_target, baseline_conversion_rate,
        adjust_remark, status, created_by, created_by_name, updated_by, updated_by_name)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [storeId, month, data.season_type, data.season_coefficient, data.target_tier,
        data.converted_deal_target, data.new_customer_target, data.valid_lead_target,
        data.baseline_conversion_rate, data.adjust_remark, data.status,
        user.id || null, user.name || null, user.id || null, user.name || null]
    );
    const [rows] = await conn.query('SELECT * FROM store_monthly_targets WHERE id = ?', [inserted.insertId]);
    await record(conn, {
      module: 'targets', entity: 'store_monthly_target', entityId: inserted.insertId,
      action: 'create', actor: { id: user.id, name: user.name },
      after: { ...rows[0], store_name: store.name },
    });
    return rows[0];
  });
}

async function updateTarget(db, id, payload, user) {
  const targetId = Number(id);
  if (!targetId) notFound('monthly_target_not_found');
  const [rows] = await db.query('SELECT * FROM store_monthly_targets WHERE id = ? LIMIT 1', [targetId]);
  if (!rows.length) notFound('monthly_target_not_found');
  const before = rows[0];
  if (!isAdmin(user) && Number(before.store_id) !== Number(user.store_id)) failStore();
  const data = targetPayload(payload, before);
  return withTransaction(db, async (conn) => {
    await conn.query(
      `UPDATE store_monthly_targets SET
        season_type = ?, season_coefficient = ?, target_tier = ?,
        converted_deal_target = ?, new_customer_target = ?, valid_lead_target = ?,
        baseline_conversion_rate = ?, adjust_remark = ?, status = ?,
        updated_by = ?, updated_by_name = ?
       WHERE id = ?`,
      [data.season_type, data.season_coefficient, data.target_tier,
        data.converted_deal_target, data.new_customer_target, data.valid_lead_target,
        data.baseline_conversion_rate, data.adjust_remark, data.status,
        user.id || null, user.name || null, targetId]
    );
    const [afterRows] = await conn.query('SELECT * FROM store_monthly_targets WHERE id = ?', [targetId]);
    await record(conn, {
      module: 'targets', entity: 'store_monthly_target', entityId: targetId,
      action: 'update', actor: { id: user.id, name: user.name }, before, after: afterRows[0],
    });
    return afterRows[0];
  });
}

async function saveStaffTarget(db, payload, user) {
  const storeId = targetStoreId(user, payload.store_id);
  const userId = Number(payload.user_id || 0);
  if (!userId) badRequest('staff_required');
  const [staffRows] = await db.query(
    'SELECT id, name, store_id, role, status FROM users WHERE id = ? LIMIT 1',
    [userId]
  );
  const staff = staffRows[0];
  if (!staff || staff.role !== 'store_clerk' || staff.status !== 'active'
    || Number(staff.store_id) !== Number(storeId)) {
    badRequest('staff_invalid');
  }
  const month = monthOf(payload.year_month);
  const converted = numberField(payload.converted_deal_target, { field: 'converted_deal_target' });
  const newCustomer = numberField(payload.new_customer_target, { field: 'new_customer_target' });
  const validLead = Math.round(numberField(payload.valid_lead_target, {
    field: 'valid_lead_target', max: 1000000,
  }));

  return withTransaction(db, async (conn) => {
    await conn.query(
      `INSERT INTO staff_monthly_targets
         (store_id, user_id, target_month, converted_deal_target, new_customer_target,
          valid_lead_target, created_by, created_by_name, updated_by, updated_by_name)
       VALUES (?,?,?,?,?,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE
         converted_deal_target = VALUES(converted_deal_target),
         new_customer_target = VALUES(new_customer_target),
         valid_lead_target = VALUES(valid_lead_target),
         updated_by = VALUES(updated_by),
         updated_by_name = VALUES(updated_by_name)`,
      [storeId, userId, month, converted, newCustomer, validLead,
        user.id || null, user.name || null, user.id || null, user.name || null]
    );
    const [rows] = await conn.query(
      'SELECT * FROM staff_monthly_targets WHERE store_id = ? AND user_id = ? AND target_month = ? LIMIT 1',
      [storeId, userId, month]
    );
    await record(conn, {
      module: 'targets', entity: 'staff_monthly_target', entityId: rows[0].id,
      action: 'upsert', actor: { id: user.id, name: user.name },
      after: { ...rows[0], staff_name: staff.name },
    });
    return rows[0];
  });
}

function failStore() {
  const error = new Error('store_forbidden');
  error.status = 403;
  throw error;
}

async function removeTarget(db, id, user) {
  const targetId = Number(id);
  if (!targetId) notFound('monthly_target_not_found');
  const [rows] = await db.query('SELECT * FROM store_monthly_targets WHERE id = ? LIMIT 1', [targetId]);
  if (!rows.length) notFound('monthly_target_not_found');
  await withTransaction(db, async (conn) => {
    await conn.query('DELETE FROM store_monthly_targets WHERE id = ?', [targetId]);
    await record(conn, {
      module: 'targets', entity: 'store_monthly_target', entityId: targetId,
      action: 'delete', actor: { id: user.id, name: user.name }, before: rows[0],
    });
  });
  return { ok: true };
}

async function exportTargets(db, query, user) {
  const rows = [];
  for (let page = 1; ; page += 1) {
    const result = await listTargets(db, { ...query, page, page_size: 100 }, user);
    rows.push(...result.items);
    if (rows.length >= result.total || !result.items.length) break;
  }
  const header = ['门店', '年月', '季节', '目标档位', '折算成交目标', '折算成交实际', '成交达成率%',
    '新增客户目标', '新增客户实际', '新增客户达成率%', '有效线索目标', '有效线索实际', '有效线索达成率%',
    '基准转化率%', '实际转化率%', '调整说明'];
  const lines = [header];
  for (const row of rows) {
    lines.push([
      row.store_name || '', row.year_month,
      row.season_type === 'off' ? '淡季' : '旺季', row.target_tier,
      row.effective_converted_deal_target, row.actual_deal_weighted, row.achievement_deal,
      row.effective_new_customer_target, row.actual_new_customer_weighted, row.achievement_new_customer,
      row.effective_valid_lead_target, row.actual_valid_lead_count, row.achievement_valid_lead,
      row.baseline_conversion_rate, row.actual_conversion_rate, row.adjust_remark || '',
    ]);
  }
  const escape = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;
  return `\uFEFF${lines.map((line) => line.map(escape).join(',')).join('\r\n')}`;
}

async function listConversionRules(db) {
  const [items] = await db.query(
    `SELECT cr.id, cr.level_id, cr.customer_type, cr.intent_weight, cr.deal_weight, cr.status,
            l.code AS level_code, l.name AS level_name
     FROM customer_conversion_rules cr
     LEFT JOIN customer_levels l ON l.id = cr.level_id
     ORDER BY l.sort ASC, cr.level_id ASC, cr.customer_type ASC`
  );
  return { items };
}

async function updateConversionRule(db, id, payload, user) {
  const ruleId = Number(id);
  const [rows] = await db.query('SELECT * FROM customer_conversion_rules WHERE id = ? LIMIT 1', [ruleId]);
  if (!rows.length) notFound('conversion_rule_not_found');
  const before = rows[0];
  const intentWeight = numberField(payload.intent_weight, { field: 'intent_weight', max: 999 });
  const dealWeight = numberField(payload.deal_weight, { field: 'deal_weight', max: 999 });
  const status = payload.status === 'inactive' ? 'inactive' : 'active';
  return withTransaction(db, async (conn) => {
    await conn.query(
      'UPDATE customer_conversion_rules SET intent_weight = ?, deal_weight = ?, status = ? WHERE id = ?',
      [intentWeight, dealWeight, status, ruleId]
    );
    const [afterRows] = await conn.query('SELECT * FROM customer_conversion_rules WHERE id = ?', [ruleId]);
    await record(conn, {
      module: 'targets', entity: 'customer_conversion_rule', entityId: ruleId,
      action: 'update', actor: { id: user.id, name: user.name }, before, after: afterRows[0],
    });
    return afterRows[0];
  });
}

async function listStatusRules(db) {
  const [items] = await db.query('SELECT * FROM business_status_rules ORDER BY domain, id');
  return { items };
}

function statusRulePayload(payload, before = null) {
  const domain = str(payload.domain, { max: 20 }) || before?.domain;
  const status = str(payload.status, { max: 40, required: true });
  const category = str(payload.category, { max: 20 }) || before?.category;
  if (!DOMAINS.includes(domain)) badRequest('invalid_domain');
  if (!CATEGORIES.includes(category)) badRequest('invalid_category');
  return {
    domain,
    status,
    category,
    name: str(payload.name, { max: 80 }) || null,
    enabled: payload.enabled === undefined ? (before?.enabled ?? 1) : (payload.enabled ? 1 : 0),
    remark: str(payload.remark, { max: 255 }) || null,
  };
}

async function createStatusRule(db, payload, user) {
  const data = statusRulePayload(payload);
  return withTransaction(db, async (conn) => {
    const [dup] = await conn.query(
      'SELECT id FROM business_status_rules WHERE domain = ? AND status = ? LIMIT 1',
      [data.domain, data.status]
    );
    if (dup.length) conflict('status_rule_exists');
    const [inserted] = await conn.query(
      `INSERT INTO business_status_rules (domain, status, category, name, enabled, remark)
       VALUES (?,?,?,?,?,?)`,
      [data.domain, data.status, data.category, data.name, data.enabled, data.remark]
    );
    const [rows] = await conn.query('SELECT * FROM business_status_rules WHERE id = ?', [inserted.insertId]);
    await record(conn, {
      module: 'targets', entity: 'business_status_rule', entityId: inserted.insertId,
      action: 'create', actor: { id: user.id, name: user.name }, after: rows[0],
    });
    return rows[0];
  });
}

async function updateStatusRule(db, id, payload, user) {
  const ruleId = Number(id);
  const [rows] = await db.query('SELECT * FROM business_status_rules WHERE id = ? LIMIT 1', [ruleId]);
  if (!rows.length) notFound('status_rule_not_found');
  const before = rows[0];
  const data = statusRulePayload(payload, before);
  return withTransaction(db, async (conn) => {
    await conn.query(
      `UPDATE business_status_rules SET domain = ?, status = ?, category = ?, name = ?, enabled = ?, remark = ?
       WHERE id = ?`,
      [data.domain, data.status, data.category, data.name, data.enabled, data.remark, ruleId]
    );
    const [afterRows] = await conn.query('SELECT * FROM business_status_rules WHERE id = ?', [ruleId]);
    await record(conn, {
      module: 'targets', entity: 'business_status_rule', entityId: ruleId,
      action: 'update', actor: { id: user.id, name: user.name }, before, after: afterRows[0],
    });
    return afterRows[0];
  });
}

async function removeStatusRule(db, id, user) {
  const ruleId = Number(id);
  const [rows] = await db.query('SELECT * FROM business_status_rules WHERE id = ? LIMIT 1', [ruleId]);
  if (!rows.length) notFound('status_rule_not_found');
  await withTransaction(db, async (conn) => {
    await conn.query('DELETE FROM business_status_rules WHERE id = ?', [ruleId]);
    await record(conn, {
      module: 'targets', entity: 'business_status_rule', entityId: ruleId,
      action: 'delete', actor: { id: user.id, name: user.name }, before: rows[0],
    });
  });
  return { ok: true };
}

async function settings(db) {
  const [conversionRules] = await db.query(
    `SELECT cr.id, cr.level_id, cr.customer_type, cr.intent_weight, cr.deal_weight, cr.status,
            l.code AS level_code, l.name AS level_name
     FROM customer_conversion_rules cr
     LEFT JOIN customer_levels l ON l.id = cr.level_id
     ORDER BY l.sort ASC, cr.level_id ASC, cr.customer_type ASC`
  );
  const [statusRules] = await db.query('SELECT * FROM business_status_rules ORDER BY domain, id');
  return {
    conversion_rules: conversionRules,
    status_rules: statusRules,
    tiers: TIERS,
    seasons: [
      { value: 'peak', label: '旺季', coefficient: 1 },
      { value: 'off', label: '淡季', coefficient: 0.8 },
    ],
  };
}

module.exports = {
  listTargets, targetSummary, createTarget, updateTarget, removeTarget, exportTargets, saveStaffTarget,
  listConversionRules, updateConversionRule,
  listStatusRules, createStatusRule, updateStatusRule, removeStatusRule,
  settings,
};
