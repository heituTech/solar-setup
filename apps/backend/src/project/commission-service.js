'use strict';

const { withTransaction } = require('../common/db');
const { record } = require('../common/audit');
const {
  badRequest, notFound, fail, str, pageParams, paged, sortClause,
} = require('../common/http');
const { isAdmin, storeFilter } = require('../common/scope');

// 默认规则：个人提成总额 2.5%，其中线索提供人 16%（=0.4%），跟进成交人 84%（=2.1%）；
// 门店团队提成 1%，需月度成交金额达成目标后发放。占位与比例均支持管理员按月维护。
const DEFAULT_RULE = {
  mode: 'split', commission_rate: 2.5, provider_share_pct: 16, fixed_reward: 0,
  team_commission_rate: 1,
  // v2 商机维度：商机归属人 / 线索归属人独立比例；店长当月已确认到账提成比例
  owner_commission_rate: 2.1, lead_commission_rate: 0.4, manager_receipt_rate: 2.5,
};
const MODES = ['split', 'fixed'];

function round2(value) { return Math.round((Number(value) || 0) * 100) / 100; }
function currentMonth(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}
function validMonth(value) {
  const month = str(value, { max: 7 }) || currentMonth();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) badRequest('invalid_rule_month');
  return month;
}

async function ruleFor(db, storeId, ruleMonth = currentMonth()) {
  const [rows] = await db.query(
    'SELECT * FROM commission_rules WHERE store_id = ? AND rule_month = ? LIMIT 1',
    [storeId, ruleMonth]
  );
  return rows.length ? rows[0] : { store_id: storeId, rule_month: ruleMonth, ...DEFAULT_RULE };
}

async function ruleStore(db, user, requestedStoreId) {
  if (!isAdmin(user)) {
    if (!user.store_id) badRequest('store_required');
    return Number(user.store_id);
  }
  const requested = Number(requestedStoreId || user.store_id || 0);
  if (requested) return requested;
  const [stores] = await db.query('SELECT id FROM stores ORDER BY id LIMIT 1');
  if (!stores.length) badRequest('store_required');
  return Number(stores[0].id);
}

/**
 * 订单确认成交时分配提成与成交当量（在确认订单事务内调用）。
 * 订单绑定商机时按该商机归属（跟进成交人）与对应线索提供人分配；
 * 未绑定商机的历史订单退回客户首单追溯线索归属。
 * 提供人须为线索创建人，或有真实的提供人移交日志，否则不分配线索贡献。
 */
async function allocateForOrder(conn, {
  orderId, orderNo, storeId, customerId, prospectId = null, totalAmount, actor,
}) {
  const [exists] = await conn.query('SELECT id FROM commission_records WHERE order_id = ? LIMIT 1', [orderId]);
  if (exists.length) return null;

  const ruleMonth = currentMonth();
  const rule = await ruleFor(conn, storeId, ruleMonth);
  const mode = MODES.includes(rule.mode) ? rule.mode : 'split';
  const basis = round2(totalAmount);
  const total = round2(basis * (Number(rule.commission_rate) || 0) / 100);

  let ownerId = actor.id || null;
  let ownerName = actor.name || null;
  let providerId = null;
  let providerName = null;
  let leadId = null;

  if (prospectId) {
    // 以订单绑定的商机为准：商机跟进人拿跟进提成，线索提供人拿线索奖励
    const [rows] = await conn.query(
      `SELECT p.id, p.lead_id, p.owner_user_id, p.owner_user_name,
              l.provider_user_id, l.provider_user_name, l.created_by AS lead_created_by
       FROM prospects p LEFT JOIN leads l ON l.id = p.lead_id
       WHERE p.id = ? LIMIT 1`,
      [prospectId]
    );
    if (rows.length) {
      const prospect = rows[0];
      leadId = prospect.lead_id || null;
      if (prospect.owner_user_id) {
        ownerId = prospect.owner_user_id;
        ownerName = prospect.owner_user_name;
      }
      providerId = prospect.provider_user_id || null;
      providerName = prospect.provider_user_name || null;
      if (providerId && Number(providerId) !== Number(ownerId)) {
        const [transfers] = await conn.query(
          `SELECT id FROM lead_transfers
           WHERE lead_id = ? AND to_provider_id = ?
             AND (from_provider_id IS NULL OR from_provider_id <> to_provider_id)
           LIMIT 1`,
          [prospect.lead_id, providerId]
        );
        const legit = Number(prospect.lead_created_by) === Number(providerId) || transfers.length > 0;
        if (!legit) { providerId = null; providerName = null; }
      }
      if (providerId && Number(providerId) === Number(ownerId)) {
        providerId = null;
        providerName = null;
      }
    }
  } else {
    const [[{ cnt }]] = await conn.query(
      "SELECT COUNT(*) AS cnt FROM sales_orders WHERE customer_id = ? AND id <> ? AND status <> 'cancelled'",
      [customerId || 0, orderId]
    );
    if (customerId && Number(cnt) === 0) {
      const [leads] = await conn.query(
        `SELECT l.* FROM prospects p JOIN leads l ON l.id = p.lead_id
         WHERE p.customer_id = ? AND p.status = 'won' ORDER BY p.id DESC LIMIT 1`,
        [customerId]
      );
      if (leads.length) {
        const lead = leads[0];
        leadId = lead.id;
        if (lead.owner_user_id) { ownerId = lead.owner_user_id; ownerName = lead.owner_user_name; }
        providerId = lead.provider_user_id || null;
        providerName = lead.provider_user_name || null;
        if (providerId && Number(providerId) !== Number(ownerId)) {
          const [transfers] = await conn.query(
            `SELECT id FROM lead_transfers
             WHERE lead_id = ? AND to_provider_id = ?
               AND (from_provider_id IS NULL OR from_provider_id <> to_provider_id)
             LIMIT 1`,
            [lead.id, providerId]
          );
          const legit = Number(lead.created_by) === Number(providerId) || transfers.length > 0;
          if (!legit) { providerId = null; providerName = null; }
        }
        if (providerId && Number(providerId) === Number(ownerId)) {
          providerId = null;
          providerName = null;
        }
      }
    }
  }

  let providerAmount = 0;
  let ownerAmount = total;
  let providerCredit = 0;
  let ownerCredit = 1;
  if (providerId) {
    if (mode === 'fixed') {
      // 模式②：固定线索奖励为额外奖励，不扣跟进人的提成与当量
      providerAmount = round2(rule.fixed_reward);
      ownerAmount = total;
      providerCredit = 0;
      ownerCredit = 1;
    } else {
      // 模式①：按固定比例拆分提成与成交当量
      const pct = Math.min(100, Math.max(0, Number(rule.provider_share_pct) || 0));
      providerAmount = round2(total * pct / 100);
      ownerAmount = round2(total - providerAmount);
      providerCredit = Math.round(pct * 10) / 1000;
      ownerCredit = Math.round((100 - pct) * 10) / 1000;
    }
  }

  const [inserted] = await conn.query(
    `INSERT INTO commission_records
     (order_id, order_no, store_id, lead_id, customer_id, rule_month, amount_basis, commission_total, mode,
      provider_user_id, provider_user_name, provider_amount, provider_credit,
      owner_user_id, owner_user_name, owner_amount, owner_credit)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    [orderId, orderNo, storeId, leadId, customerId, ruleMonth, basis, total, mode,
      providerId, providerName, providerAmount, providerCredit,
      ownerId, ownerName, ownerAmount, ownerCredit]
  );
  return {
    id: inserted.insertId, rule_month: ruleMonth,
    provider_amount: providerAmount, owner_amount: ownerAmount,
    provider_credit: providerCredit, owner_credit: ownerCredit,
  };
}

/** 作废/删单：同步冲正该订单的提成与当量。 */
async function reverseForOrder(conn, orderId) {
  await conn.query(
    "UPDATE commission_records SET status = 'reversed', reversed_at = NOW() WHERE order_id = ? AND status = 'active'",
    [orderId]
  );
}

/** 退款完成：部分退款按比例扣减提成，全额退款冲正提成和成交当量。 */
async function refundForOrder(conn, {
  orderId, refundAmount, refundedTotal, orderTotal,
}) {
  const [rows] = await conn.query(
    'SELECT * FROM commission_records WHERE order_id = ? FOR UPDATE', [orderId]
  );
  if (!rows.length || rows[0].status !== 'active') return null;
  const current = rows[0];
  if (orderTotal > 0 && refundedTotal >= orderTotal) {
    await conn.query(
      "UPDATE commission_records SET status = 'reversed', reversed_at = NOW() WHERE id = ?",
      [current.id]
    );
    return { id: Number(current.id), status: 'reversed', full: true };
  }

  const previousRefunded = Math.max(0, refundedTotal - refundAmount);
  const remainingBefore = Math.max(0, orderTotal - previousRefunded);
  if (!remainingBefore || !refundAmount) return null;
  const ratio = Math.min(1, refundAmount / remainingBefore);
  const providerAmount = round2(Number(current.provider_amount) * (1 - ratio));
  const ownerAmount = round2(Number(current.owner_amount) * (1 - ratio));
  await conn.query(
    'UPDATE commission_records SET provider_amount = ?, owner_amount = ? WHERE id = ?',
    [providerAmount, ownerAmount, current.id]
  );
  return {
    id: Number(current.id), status: 'active', full: false,
    provider_amount: providerAmount, owner_amount: ownerAmount,
  };
}

/**
 * 月度个人提成汇总（供目标达成页展示）：
 * 按线索提供人 / 跟进成交人分别累计有效记录，订单金额按订单去重。
 * 退单冲正记录状态为 reversed，不计入；部分退款已按比例扣减金额。
 */
async function personalCommissionsOf(db, storeId, month) {
  const [rows] = await db.query(
    `SELECT uid, name,
            SUM(amount) AS amount, SUM(credit) AS credit,
            SUM(basis) AS basis, COUNT(DISTINCT order_id) AS deal_count
     FROM (
       SELECT order_id, provider_user_id AS uid, provider_user_name AS name,
              provider_amount AS amount, provider_credit AS credit, amount_basis AS basis
       FROM commission_records
       WHERE store_id = ? AND rule_month = ? AND status = 'active' AND provider_user_id IS NOT NULL
       UNION ALL
       SELECT order_id, owner_user_id, owner_user_name,
              owner_amount, owner_credit, amount_basis
       FROM commission_records
       WHERE store_id = ? AND rule_month = ? AND status = 'active' AND owner_user_id IS NOT NULL
     ) t
     GROUP BY uid, name`,
    [storeId, month, storeId, month]
  );
  const map = new Map();
  for (const row of rows) {
    map.set(String(row.uid), {
      user_id: Number(row.uid),
      name: row.name,
      amount: round2(row.amount),
      credit: Math.round(Number(row.credit || 0) * 1000) / 1000,
      basis: round2(row.basis),
      deal_count: Number(row.deal_count) || 0,
    });
  }
  return map;
}

async function listRecords(db, query, user) {
  const { page, pageSize, offset } = pageParams(query);
  const baseWhere = [];
  const baseParams = [];
  const scope = storeFilter(user, 'store_id');
  if (scope.sql) { baseWhere.push(scope.sql); baseParams.push(...scope.params); }
  else if (query.store_id) { baseWhere.push('store_id = ?'); baseParams.push(Number(query.store_id)); }
  if (query.rule_month) { baseWhere.push('rule_month = ?'); baseParams.push(validMonth(query.rule_month)); }
  if (query.user_id) {
    baseWhere.push('(provider_user_id = ? OR owner_user_id = ?)');
    baseParams.push(Number(query.user_id), Number(query.user_id));
  }
  if (query.keyword) {
    baseWhere.push('(order_no LIKE ? OR provider_user_name LIKE ? OR owner_user_name LIKE ?)');
    const like = `%${query.keyword}%`;
    baseParams.push(like, like, like);
  }

  const where = [...baseWhere];
  const params = [...baseParams];
  if (query.status) { where.push('status = ?'); params.push(String(query.status)); }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM commission_records ${clause}`, params);
  const order = sortClause(query, {
    id: 'id', order_no: 'order_no', rule_month: 'rule_month', amount_basis: 'amount_basis',
    commission_total: 'commission_total', provider_amount: 'provider_amount',
    owner_amount: 'owner_amount', status: 'status', created_at: 'created_at',
  }, 'id DESC');
  const [items] = await db.query(
    `SELECT * FROM commission_records ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );

  // 汇总仅统计有效提成，不受列表“已冲正”筛选影响
  const sumWhere = [...baseWhere, "status = 'active'"];
  const sumClause = `WHERE ${sumWhere.join(' AND ')}`;
  const [providerRows] = await db.query(
    `SELECT provider_user_id AS uid, provider_user_name AS name,
            SUM(provider_amount) AS amount, SUM(provider_credit) AS credit
     FROM commission_records ${sumClause} AND provider_user_id IS NOT NULL
     GROUP BY provider_user_id, provider_user_name`, baseParams
  );
  const [ownerRows] = await db.query(
    `SELECT owner_user_id AS uid, owner_user_name AS name,
            SUM(owner_amount) AS amount, SUM(owner_credit) AS credit
     FROM commission_records ${sumClause} AND owner_user_id IS NOT NULL
     GROUP BY owner_user_id, owner_user_name`, baseParams
  );
  const summaryMap = new Map();
  for (const row of [...providerRows, ...ownerRows]) {
    const key = String(row.uid);
    const entry = summaryMap.get(key) || { user_id: row.uid, name: row.name, amount: 0, credit: 0 };
    entry.amount += Number(row.amount || 0);
    entry.credit += Number(row.credit || 0);
    summaryMap.set(key, entry);
  }
  const summary = [...summaryMap.values()].map((entry) => ({
    ...entry, amount: round2(entry.amount), credit: Math.round(entry.credit * 1000) / 1000,
  }));
  return { ...paged(items, total, page, pageSize), summary };
}

async function getRule(db, query, user) {
  const storeId = await ruleStore(db, user, query.store_id);
  const ruleMonth = validMonth(query.rule_month);
  const rule = await ruleFor(db, storeId, ruleMonth);
  return {
    ...rule,
    commission_rate: Number(rule.commission_rate) || 0,
    provider_share_pct: Number(rule.provider_share_pct) || 0,
    fixed_reward: Number(rule.fixed_reward) || 0,
    team_commission_rate: Number(rule.team_commission_rate ?? DEFAULT_RULE.team_commission_rate) || 0,
    owner_commission_rate: Number(rule.owner_commission_rate ?? DEFAULT_RULE.owner_commission_rate) || 0,
    lead_commission_rate: Number(rule.lead_commission_rate ?? DEFAULT_RULE.lead_commission_rate) || 0,
    manager_receipt_rate: Number(rule.manager_receipt_rate ?? DEFAULT_RULE.manager_receipt_rate) || 0,
    read_only: isAdmin(user) && ruleMonth < currentMonth(),
    can_edit: isAdmin(user) && ruleMonth >= currentMonth(),
  };
}

async function putRule(db, payload, user) {
  if (!isAdmin(user)) fail('commission_rule_forbidden', 403);
  const storeId = Number(payload.store_id || user.store_id || 0);
  if (!storeId) badRequest('store_required');
  const [stores] = await db.query('SELECT id FROM stores WHERE id = ? LIMIT 1', [storeId]);
  if (!stores.length) badRequest('store_not_found');
  const ruleMonth = validMonth(payload.rule_month);
  if (ruleMonth < currentMonth()) fail('commission_rule_month_readonly', 409);
  if (!MODES.includes(payload.mode)) badRequest('invalid_commission_mode');
  const rate = Number(payload.commission_rate);
  const pct = Number(payload.provider_share_pct);
  const fixed = Number(payload.fixed_reward || 0);
  const teamRate = Number(payload.team_commission_rate ?? DEFAULT_RULE.team_commission_rate);
  const ownerRate = Number(payload.owner_commission_rate ?? DEFAULT_RULE.owner_commission_rate);
  const leadRate = Number(payload.lead_commission_rate ?? DEFAULT_RULE.lead_commission_rate);
  const managerRate = Number(payload.manager_receipt_rate ?? DEFAULT_RULE.manager_receipt_rate);
  if (!Number.isFinite(rate) || rate < 0 || rate > 100) badRequest('invalid_commission_rate');
  if (!Number.isFinite(pct) || pct < 0 || pct > 100) badRequest('invalid_provider_share');
  if (!Number.isFinite(fixed) || fixed < 0) badRequest('invalid_fixed_reward');
  if (!Number.isFinite(teamRate) || teamRate < 0 || teamRate > 100) badRequest('invalid_team_commission_rate');
  if (!Number.isFinite(ownerRate) || ownerRate < 0 || ownerRate > 100) badRequest('invalid_owner_commission_rate');
  if (!Number.isFinite(leadRate) || leadRate < 0 || leadRate > 100) badRequest('invalid_lead_commission_rate');
  if (!Number.isFinite(managerRate) || managerRate < 0 || managerRate > 100) badRequest('invalid_manager_receipt_rate');
  await db.query(
    `INSERT INTO commission_rules
     (store_id, rule_month, mode, commission_rate, provider_share_pct, fixed_reward,
      team_commission_rate, owner_commission_rate, lead_commission_rate, manager_receipt_rate,
      updated_by, updated_by_name)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE mode = VALUES(mode), commission_rate = VALUES(commission_rate),
       provider_share_pct = VALUES(provider_share_pct), fixed_reward = VALUES(fixed_reward),
       team_commission_rate = VALUES(team_commission_rate),
       owner_commission_rate = VALUES(owner_commission_rate),
       lead_commission_rate = VALUES(lead_commission_rate),
       manager_receipt_rate = VALUES(manager_receipt_rate),
       updated_by = VALUES(updated_by), updated_by_name = VALUES(updated_by_name)`,
    [storeId, ruleMonth, payload.mode, rate, pct, round2(fixed), teamRate,
      ownerRate, leadRate, managerRate, user.id, user.name]
  );
  return ruleFor(db, storeId, ruleMonth);
}

/** 店长/管理员仲裁：调整贡献分配并保留前后快照。 */
async function adjust(db, id, payload, user) {
  if (!isAdmin(user) && user.role !== 'store_manager') fail('commission_adjust_forbidden', 403);
  const [rows] = await db.query('SELECT * FROM commission_records WHERE id = ? LIMIT 1', [id]);
  if (!rows.length) notFound('commission_not_found');
  const before = rows[0];
  if (!isAdmin(user) && Number(before.store_id) !== Number(user.store_id)) fail('commission_forbidden', 403);
  if (before.status !== 'active') fail('commission_not_adjustable', 409);
  const reason = str(payload.reason, { max: 500 });
  if (!reason) badRequest('adjust_reason_required');

  const after = {
    provider_amount: payload.provider_amount !== undefined ? Number(payload.provider_amount) : Number(before.provider_amount),
    owner_amount: payload.owner_amount !== undefined ? Number(payload.owner_amount) : Number(before.owner_amount),
    provider_credit: payload.provider_credit !== undefined ? Number(payload.provider_credit) : Number(before.provider_credit),
    owner_credit: payload.owner_credit !== undefined ? Number(payload.owner_credit) : Number(before.owner_credit),
  };
  for (const key of Object.keys(after)) {
    if (!Number.isFinite(after[key]) || after[key] < 0) badRequest('invalid_adjust_amount');
  }
  after.provider_amount = round2(after.provider_amount);
  after.owner_amount = round2(after.owner_amount);

  return withTransaction(db, async (conn) => {
    await conn.query(
      `UPDATE commission_records SET provider_amount = ?, owner_amount = ?, provider_credit = ?, owner_credit = ?
       WHERE id = ?`,
      [after.provider_amount, after.owner_amount, after.provider_credit, after.owner_credit, before.id]
    );
    await conn.query(
      `INSERT INTO commission_adjustments
       (commission_id, store_id, before_json, after_json, reason, created_by, created_by_name)
       VALUES (?,?,?,?,?,?,?)`,
      [before.id, before.store_id,
        JSON.stringify({
          provider_amount: Number(before.provider_amount), owner_amount: Number(before.owner_amount),
          provider_credit: Number(before.provider_credit), owner_credit: Number(before.owner_credit),
        }),
        JSON.stringify(after), reason, user.id, user.name]
    );
    await record(conn, {
      module: 'project', entity: 'commission', entityId: before.id, action: 'adjust',
      actor: { id: user.id, name: user.name },
      before: {
        provider_amount: Number(before.provider_amount), owner_amount: Number(before.owner_amount),
        provider_credit: Number(before.provider_credit), owner_credit: Number(before.owner_credit),
      },
      after,
    });
    const [updated] = await conn.query('SELECT * FROM commission_records WHERE id = ?', [before.id]);
    return updated[0];
  });
}

async function listAdjustments(db, id, query, user) {
  const [rows] = await db.query('SELECT store_id FROM commission_records WHERE id = ? LIMIT 1', [id]);
  if (!rows.length) notFound('commission_not_found');
  if (!isAdmin(user) && Number(rows[0].store_id) !== Number(user.store_id)) fail('commission_forbidden', 403);
  const { page, pageSize, offset } = pageParams(query);
  const [[{ total }]] = await db.query(
    'SELECT COUNT(*) AS total FROM commission_adjustments WHERE commission_id = ?', [id]
  );
  const order = sortClause(query, { id: 'id', created_at: 'created_at' }, 'id DESC');
  const [items] = await db.query(
    `SELECT * FROM commission_adjustments WHERE commission_id = ? ${order} LIMIT ? OFFSET ?`,
    [id, pageSize, offset]
  );
  return paged(items, total, page, pageSize);
}

module.exports = {
  DEFAULT_RULE, currentMonth, ruleFor, allocateForOrder, reverseForOrder, refundForOrder,
  personalCommissionsOf,
  listRecords, getRule, putRule, adjust, listAdjustments,
};
