'use strict';

/**
 * 商机维度提成结算服务（v2，增量层，不替换原有逐单 commission-service）。
 *
 * 职责：
 *  - 维护「商机 ↔ 1 个项目订单 + N 个零售订单」权威映射 prospect_order_links（含一致性校验/修复）；
 *  - 按商机聚合全部关联订单有效金额，调用 commission-calc 纯核心计算
 *    商机归属人 / 线索归属人两笔相互隔离的提成；
 *  - 店长月度「已确认实际到账」提成；
 *  - 结算结果版本化快照（规则快照 + 订单快照 + 分步计算日志）永久保留，支持审计与追溯；
 *  - 月度批量重算并写 commission_calc_runs 批次日志。
 */

const { withTransaction } = require('../common/db');
const { record } = require('../common/audit');
const {
  badRequest, notFound, fail, pageParams, paged, sortClause,
} = require('../common/http');
const { isAdmin } = require('../common/scope');
const commissionService = require('./commission-service');
const calc = require('./commission-calc');
// 顶层 require 会与定时任务链形成循环依赖（notification ← project ← scheduled-jobs ← project），
// 通知模块在 runMonth 成功回调内延迟 require，避免加载期环引用。
let notificationService = null;
function getNotificationService() {
  if (!notificationService) notificationService = require('../notification/service');
  return notificationService;
}

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

function validMonth(value) {
  const month = String(value || commissionService.currentMonth());
  if (!MONTH_RE.test(month)) badRequest('invalid_rule_month');
  return month;
}

function parseJson(value, fallback) {
  if (value == null) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

/** 非管理员强制限定本人门店；管理员可指定任意门店。 */
function resolveScopeStore(user, requestedStoreId) {
  if (isAdmin(user)) return requestedStoreId ? Number(requestedStoreId) : null;
  if (!user.store_id) fail('store_required', 403);
  return Number(user.store_id);
}

// ---------------------------------------------------------------------------
// 商机 ↔ 订单映射
// ---------------------------------------------------------------------------

/** 从权威业务数据发现商机的应有关联订单（项目订单优先，其余绑定商机的为零售订单）。 */
async function discoverCanonicalOrders(db, prospectId) {
  const [projectOrders] = await db.query(
    `SELECT so.id AS order_id, so.order_no, so.status, so.total_amount, so.store_id,
            'project' AS order_kind
     FROM projects p
     JOIN sales_orders so ON so.id = p.sales_order_id
     WHERE p.prospect_id = ? AND p.sales_order_id IS NOT NULL`,
    [prospectId]
  );
  const projectIds = projectOrders.map((row) => Number(row.order_id));
  const [retailOrders] = await db.query(
    `SELECT so.id AS order_id, so.order_no, so.status, so.total_amount, so.store_id,
            'retail' AS order_kind
     FROM sales_orders so
     WHERE so.prospect_id = ?
       AND so.id NOT IN (${projectIds.length ? projectIds.map(() => '?').join(',') : '0'})`,
    projectIds.length ? [prospectId, ...projectIds] : [prospectId]
  );
  return [...projectOrders, ...retailOrders];
}

/**
 * 同步映射（幂等修复）：补齐业务数据中已绑定但映射表缺失的订单；
 * 已归属其他商机的订单不抢占，记入 conflicts 由人工处理。
 */
async function syncProspectLinks(conn, prospectId, actor = null) {
  const canonical = await discoverCanonicalOrders(conn, prospectId);
  const synced = [];
  const conflicts = [];
  for (const order of canonical) {
    const orderId = Number(order.order_id);
    const [existing] = await conn.query(
      'SELECT id, prospect_id, order_kind FROM prospect_order_links WHERE order_id = ? LIMIT 1',
      [orderId]
    );
    if (!existing.length) {
      await conn.query(
        `INSERT INTO prospect_order_links (prospect_id, order_id, order_kind, store_id, created_by, created_by_name)
         VALUES (?,?,?,?,?,?)`,
        [prospectId, orderId, order.order_kind, order.store_id || null,
          actor?.id || null, actor?.name || null]
      );
      synced.push({ order_id: orderId, order_kind: order.order_kind, action: 'inserted' });
    } else if (Number(existing[0].prospect_id) === Number(prospectId)) {
      if (existing[0].order_kind !== order.order_kind) {
        await conn.query('UPDATE prospect_order_links SET order_kind = ? WHERE id = ?',
          [order.order_kind, existing[0].id]);
        synced.push({ order_id: orderId, order_kind: order.order_kind, action: 'kind_updated' });
      }
    } else {
      conflicts.push({
        order_id: orderId,
        linked_prospect_id: Number(existing[0].prospect_id),
        canonical_prospect_id: Number(prospectId),
      });
    }
  }
  return { order_count: canonical.length, synced, conflicts };
}

async function listOrderLinks(db, prospectId, user) {
  const [prospects] = await db.query(
    'SELECT id, store_id, owner_user_id FROM prospects WHERE id = ? LIMIT 1', [prospectId]
  );
  if (!prospects.length) notFound('prospect_not_found');
  const scopeStore = resolveScopeStore(user, null);
  if (scopeStore && Number(prospects[0].store_id) !== scopeStore) fail('cross_store_forbidden', 403);
  const [rows] = await db.query(
    `SELECT pol.*, so.order_no, so.status, so.total_amount
     FROM prospect_order_links pol
     LEFT JOIN sales_orders so ON so.id = pol.order_id
     WHERE pol.prospect_id = ?
     ORDER BY pol.order_kind DESC, pol.id DESC`,
    [prospectId]
  );
  return { items: rows, total: rows.length };
}

/** 手工建立商机-订单关联（带完整一致性校验）。 */
async function createOrderLink(db, payload, user) {
  const prospectId = Number(payload.prospect_id);
  const orderId = Number(payload.order_id);
  let kind = String(payload.order_kind || 'retail');
  if (!prospectId) badRequest('prospect_id_required');
  if (!orderId) badRequest('order_id_required');
  if (!calc.ORDER_KINDS.includes(kind)) badRequest('invalid_order_kind');
  // 2026-12 规则：零售订单一律不与商机建立关联（历史 retail 映射仅保留用于旧快照只读追溯）
  if (kind === 'retail') badRequest('retail_order_prospect_forbidden');

  return withTransaction(db, async (conn) => {
    const [prospectRows] = await conn.query(
      'SELECT id, store_id FROM prospects WHERE id = ? LIMIT 1', [prospectId]
    );
    if (!prospectRows.length) notFound('prospect_not_found');
    const prospect = prospectRows[0];
    const scopeStore = resolveScopeStore(user, null);
    if (scopeStore && Number(prospect.store_id) !== scopeStore) fail('cross_store_forbidden', 403);

    const [orderRows] = await conn.query(
      'SELECT id, order_no, store_id, status FROM sales_orders WHERE id = ? LIMIT 1', [orderId]
    );
    if (!orderRows.length) notFound('sales_order_not_found');
    const order = orderRows[0];
    if (prospect.store_id && order.store_id && Number(prospect.store_id) !== Number(order.store_id)) {
      badRequest('order_store_mismatch');
    }

    const [linkRows] = await conn.query(
      'SELECT id, prospect_id FROM prospect_order_links WHERE order_id = ? LIMIT 1', [orderId]
    );
    if (linkRows.length && Number(linkRows[0].prospect_id) !== prospectId) {
      fail('order_already_linked_to_other_prospect', 409);
    }
    if (kind === 'project') {
      const [[cnt]] = await conn.query(
        "SELECT COUNT(*) AS total FROM prospect_order_links WHERE prospect_id = ? AND order_kind = 'project'",
        [prospectId]
      );
      if (Number(cnt.total) > 0) fail('project_order_already_linked', 409);
    }

    let linkId;
    if (linkRows.length) {
      linkId = linkRows[0].id;
      await conn.query('UPDATE prospect_order_links SET order_kind = ? WHERE id = ?', [kind, linkId]);
    } else {
      const [inserted] = await conn.query(
        `INSERT INTO prospect_order_links (prospect_id, order_id, order_kind, store_id, created_by, created_by_name)
         VALUES (?,?,?,?,?,?)`,
        [prospectId, orderId, kind, order.store_id || prospect.store_id || null, user.id, user.name]
      );
      linkId = inserted.insertId;
    }
    await record(conn, {
      module: 'project', entity: 'prospect_order_link', entityId: linkId, action: 'create',
      actor: { id: user.id, name: user.name },
      after: { prospect_id: prospectId, order_id: orderId, order_no: order.order_no, order_kind: kind },
    });
    const [rows] = await conn.query('SELECT * FROM prospect_order_links WHERE id = ?', [linkId]);
    return rows[0];
  });
}

async function removeOrderLink(db, linkId, user) {
  const [rows] = await db.query('SELECT * FROM prospect_order_links WHERE id = ? LIMIT 1', [linkId]);
  if (!rows.length) notFound('link_not_found');
  const link = rows[0];
  const scopeStore = resolveScopeStore(user, null);
  if (scopeStore && link.store_id && Number(link.store_id) !== scopeStore) fail('cross_store_forbidden', 403);
  return withTransaction(db, async (conn) => {
    await conn.query('DELETE FROM prospect_order_links WHERE id = ?', [linkId]);
    await record(conn, {
      module: 'project', entity: 'prospect_order_link', entityId: linkId, action: 'delete',
      actor: { id: user.id, name: user.name }, before: link,
    });
    return { ok: true, id: Number(linkId) };
  });
}

// ---------------------------------------------------------------------------
// 商机提成结算
// ---------------------------------------------------------------------------

/** 读取商机 + 线索负责人 + 全部关联订单（含已完成退款额）。 */
async function loadProspectBasis(db, prospectId) {
  const [prospectRows] = await db.query(
    `SELECT pr.*, l.id AS lead_row_id, l.owner_user_id, l.owner_user_name
     FROM prospects pr
     LEFT JOIN leads l ON l.id = pr.lead_id
     WHERE pr.id = ? LIMIT 1`,
    [prospectId]
  );
  if (!prospectRows.length) notFound('prospect_not_found');
  const row = prospectRows[0];
  const prospect = {
    id: row.id, prospect_no: row.prospect_no, store_id: row.store_id,
    lead_id: row.lead_id, owner_user_id: row.owner_user_id, owner_user_name: row.owner_user_name,
  };
  const lead = row.lead_id ? {
    id: row.lead_row_id || row.lead_id,
    owner_user_id: row.owner_user_id,
    owner_user_name: row.owner_user_name,
  } : null;

  const [orders] = await db.query(
    `SELECT pol.order_kind, so.id AS order_id, so.order_no, so.status, so.total_amount, so.store_id,
            COALESCE(rf.refunded_amount, 0) AS refunded_amount
     FROM prospect_order_links pol
     JOIN sales_orders so ON so.id = pol.order_id
     LEFT JOIN (
       SELECT order_id, SUM(amount) AS refunded_amount
       FROM customer_refunds WHERE status = 'completed'
       GROUP BY order_id
     ) rf ON rf.order_id = so.id
     WHERE pol.prospect_id = ?
     ORDER BY pol.order_kind DESC, so.id`,
    [prospectId]
  );
  return { prospect, lead, orders };
}

function buildSettlementPayload({ prospect, lead, orders, rule, month }) {
  const result = calc.computeProspectSettlement({
    prospect, lead, orders,
    rule: { ...rule, rule_month: month },
  });
  const ruleSnapshot = calc.buildRuleSnapshot({ ...rule, rule_month: month });
  return { result, ruleSnapshot };
}

/** 试算（不落库）：自动修复映射后返回完整计算结构。 */
async function previewSettlement(db, payload, user) {
  const prospectId = Number(payload.prospect_id);
  if (!prospectId) badRequest('prospect_id_required');
  const month = validMonth(payload.rule_month);
  return withTransaction(db, async (conn) => {
    const [prospectRows] = await conn.query(
      'SELECT id, store_id FROM prospects WHERE id = ? LIMIT 1', [prospectId]
    );
    if (!prospectRows.length) notFound('prospect_not_found');
    const scopeStore = resolveScopeStore(user, null);
    if (scopeStore && Number(prospectRows[0].store_id) !== scopeStore) fail('cross_store_forbidden', 403);
    const sync = await syncProspectLinks(conn, prospectId, user);
    const basis = await loadProspectBasis(conn, prospectId);
    const storeId = Number(basis.prospect.store_id || basis.orders[0]?.store_id || 0);
    if (!storeId) badRequest('store_required');
    const rule = await commissionService.ruleFor(conn, storeId, month);
    const { result, ruleSnapshot } = buildSettlementPayload({ ...basis, rule, month });
    return { rule_month: month, store_id: storeId, sync, rule: ruleSnapshot, settlement: result };
  });
}

/** 生成版本化结算快照（重算不覆盖历史）。 */
async function settleProspect(db, payload, user, internal = {}) {
  const prospectId = Number(payload.prospect_id);
  if (!prospectId) badRequest('prospect_id_required');
  const month = validMonth(payload.rule_month);
  const actor = internal.actor || user;

  return withTransaction(db, async (conn) => {
    const [prospectRows] = await conn.query(
      'SELECT id, store_id FROM prospects WHERE id = ? LIMIT 1', [prospectId]
    );
    if (!prospectRows.length) notFound('prospect_not_found');
    const scopeStore = internal.scopeStore !== undefined
      ? internal.scopeStore
      : resolveScopeStore(user, null);
    if (scopeStore && Number(prospectRows[0].store_id) !== scopeStore) fail('cross_store_forbidden', 403);

    const sync = await syncProspectLinks(conn, prospectId, actor);
    const basis = await loadProspectBasis(conn, prospectId);
    const storeId = Number(basis.prospect.store_id || basis.orders[0]?.store_id || 0);
    if (!storeId) badRequest('store_required');
    const rule = await commissionService.ruleFor(conn, storeId, month);
    const { result, ruleSnapshot } = buildSettlementPayload({ ...basis, rule, month });

    const [[versionRow]] = await conn.query(
      'SELECT COALESCE(MAX(version), 0) + 1 AS next_version FROM prospect_commission_settlements WHERE prospect_id = ? AND rule_month = ?',
      [prospectId, month]
    );
    const version = Number(versionRow.next_version) || 1;
    await conn.query(
      "UPDATE prospect_commission_settlements SET status = 'superseded' WHERE prospect_id = ? AND rule_month = ? AND status = 'active'",
      [prospectId, month]
    );

    const [inserted] = await conn.query(
      `INSERT INTO prospect_commission_settlements
       (prospect_id, prospect_no, store_id, rule_month, version, status,
        owner_user_id, owner_user_name, lead_id, lead_user_id, lead_user_name,
        order_count, project_order_count, retail_order_count,
        gross_amount, excluded_amount, owner_rate, lead_rate, owner_amount, lead_amount,
        order_snapshot_json, rule_snapshot_json, calc_log_json, created_by, created_by_name)
       VALUES (
         ?, ?, ?, ?, ?, 'active',
         ?, ?, ?, ?, ?,
         ?, ?, ?,
         ?, ?, ?, ?, ?, ?,
         ?, ?, ?,
         ?, ?
       )`,
      [
        prospectId, result.prospect_no, storeId, month, version,
        result.owner.user_id, result.owner.user_name,
        result.lead.lead_id, result.lead.user_id, result.lead.user_name,
        result.counts.order_count, result.counts.project_order_count, result.counts.retail_order_count,
        result.totals.gross_amount, result.totals.excluded_amount,
        result.owner.rate, result.lead.rate, result.owner.amount, result.lead.amount,
        JSON.stringify(result.order_lines), JSON.stringify(ruleSnapshot), JSON.stringify(result.calc_log),
        actor?.id || null, actor?.name || null,
      ]
    );
    await record(conn, {
      module: 'project', entity: 'prospect_commission_settlement', entityId: inserted.insertId,
      action: 'settle', actor: { id: actor?.id, name: actor?.name },
      after: {
        prospect_id: prospectId, rule_month: month, version,
        gross_amount: result.totals.gross_amount,
        owner_amount: result.owner.amount, lead_amount: result.lead.amount,
      },
    });
    return {
      id: inserted.insertId, prospect_id: prospectId, rule_month: month, version,
      store_id: storeId, sync, settlement: result,
    };
  });
}

async function listSettlements(db, query, user) {
  const { page, pageSize, offset } = pageParams(query);
  const where = [];
  const params = [];
  const scopeStore = resolveScopeStore(user, query.store_id);
  if (scopeStore) { where.push('store_id = ?'); params.push(scopeStore); }
  if (query.rule_month) { where.push('rule_month = ?'); params.push(validMonth(query.rule_month)); }
  if (query.prospect_id) { where.push('prospect_id = ?'); params.push(Number(query.prospect_id)); }
  if (query.user_id) {
    where.push('(owner_user_id = ? OR lead_user_id = ?)');
    params.push(Number(query.user_id), Number(query.user_id));
  }
  if (query.status) { where.push('status = ?'); params.push(String(query.status)); }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total FROM prospect_commission_settlements ${clause}`, params
  );
  const order = sortClause(query, {
    id: 'id', prospect_id: 'prospect_id', rule_month: 'rule_month', version: 'version',
    gross_amount: 'gross_amount', owner_amount: 'owner_amount', lead_amount: 'lead_amount',
    created_at: 'created_at',
  }, 'id DESC');
  const [items] = await db.query(
    `SELECT id, prospect_id, prospect_no, store_id, rule_month, version, status,
            owner_user_id, owner_user_name, lead_id, lead_user_id, lead_user_name,
            order_count, project_order_count, retail_order_count,
            gross_amount, excluded_amount, owner_rate, lead_rate, owner_amount, lead_amount,
            created_by_name, created_at
     FROM prospect_commission_settlements ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(items, total, page, pageSize);
}

async function getSettlement(db, id, user) {
  const [rows] = await db.query(
    'SELECT * FROM prospect_commission_settlements WHERE id = ? LIMIT 1', [id]
  );
  if (!rows.length) notFound('settlement_not_found');
  const row = rows[0];
  const scopeStore = resolveScopeStore(user, null);
  if (scopeStore && Number(row.store_id) !== scopeStore) fail('cross_store_forbidden', 403);
  return {
    ...row,
    order_snapshot: parseJson(row.order_snapshot_json, []),
    rule_snapshot: parseJson(row.rule_snapshot_json, {}),
    calc_log: parseJson(row.calc_log_json, {}),
  };
}

// ---------------------------------------------------------------------------
// 店长月度到账提成
// ---------------------------------------------------------------------------

async function managerReceiptBase(db, storeId, month) {
  // 收款单本身无门店字段：依次经应收单 / 项目 / 销售单归属门店；仅统计已确认收款
  const [receipts] = await db.query(
    `SELECT r.id, r.receipt_no, r.amount, r.received_at, r.confirmed_at,
            COALESCE(rcv.store_id, p.store_id, so.store_id) AS store_id
     FROM receipts r
     LEFT JOIN receivables rcv ON rcv.id = r.receivable_id
     LEFT JOIN projects p ON p.id = r.project_id
     LEFT JOIN sales_orders so ON so.id = r.sales_order_id
     WHERE r.status = 'confirmed'
       AND DATE_FORMAT(COALESCE(r.received_at, DATE(r.confirmed_at), DATE(r.created_at)), '%Y-%m') = ?
       AND COALESCE(rcv.store_id, p.store_id, so.store_id) = ?
     ORDER BY r.id`,
    [month, storeId]
  );
  const [[refundRow]] = await db.query(
    `SELECT COALESCE(SUM(amount), 0) AS total FROM customer_refunds
     WHERE store_id = ? AND status = 'completed'
       AND DATE_FORMAT(COALESCE(completed_at, updated_at), '%Y-%m') = ?`,
    [storeId, month]
  );
  return { receipts, refundTotal: Number(refundRow.total) || 0 };
}

async function settleManagerForStore(db, { storeId, month, user, version = null }) {
  const [managers] = await db.query(
    "SELECT id, name FROM users WHERE role = 'store_manager' AND status = 'active' AND store_id = ? ORDER BY id",
    [storeId]
  );
  const rule = await commissionService.ruleFor(db, storeId, month);
  const rate = Number(rule.manager_receipt_rate ?? calc.DEFAULT_MANAGER_RECEIPT_RATE);
  const { receipts, refundTotal } = await managerReceiptBase(db, storeId, month);
  const computed = calc.computeManagerCommission({ receipts, refund_total: refundTotal, rate, rule_month: month });
  const ruleSnapshot = calc.buildRuleSnapshot({ ...rule, rule_month: month });

  const targets = managers.length ? managers : [{ id: null, name: null }];
  const saved = [];
  for (const manager of targets) {
    let nextVersion = version;
    if (!nextVersion) {
      const [[v]] = await db.query(
        `SELECT COALESCE(MAX(version), 0) + 1 AS next_version
         FROM manager_commission_snapshots
         WHERE store_id = ? AND rule_month = ?
           AND ((? IS NULL AND manager_user_id IS NULL) OR manager_user_id = ?)`,
        [storeId, month, manager.id, manager.id]
      );
      nextVersion = Number(v.next_version) || 1;
    }
    await db.query(
      `UPDATE manager_commission_snapshots SET status = 'superseded'
       WHERE store_id = ? AND rule_month = ?
         AND ((? IS NULL AND manager_user_id IS NULL) OR manager_user_id = ?) AND status = 'active'`,
      [storeId, month, manager.id, manager.id]
    );
    const [inserted] = await db.query(
      `INSERT INTO manager_commission_snapshots
       (store_id, rule_month, version, status, manager_user_id, manager_user_name,
        receipt_count, receipt_total, refund_total, rate, commission_amount,
        receipt_snapshot_json, rule_snapshot_json, calc_log_json, created_by, created_by_name)
       VALUES (
         ?, ?, ?, 'active',
         ?, ?,
         ?, ?, ?, ?, ?,
         ?, ?, ?,
         ?, ?
       )`,
      [
        storeId, month, nextVersion, manager.id, manager.name,
        computed.receipt_count, computed.receipt_total, computed.refund_total,
        computed.rate, computed.commission_amount,
        JSON.stringify(receipts), JSON.stringify(ruleSnapshot), JSON.stringify(computed.calc_log),
        user?.id || null, user?.name || null,
      ]
    );
    saved.push({
      id: inserted.insertId, manager_user_id: manager.id, manager_user_name: manager.name,
      version: nextVersion, commission_amount: computed.commission_amount,
      receipt_total: computed.receipt_total, receipt_count: computed.receipt_count,
    });
  }
  return { store_id: storeId, rule_month: month, rate, ...computed, managers: saved };
}

async function settleManager(db, payload, user) {
  const month = validMonth(payload.rule_month);
  const storeId = Number(payload.store_id || user.store_id || 0);
  if (!storeId) badRequest('store_required');
  const scopeStore = resolveScopeStore(user, null);
  if (scopeStore && storeId !== scopeStore) fail('cross_store_forbidden', 403);
  return withTransaction(db, async (conn) => settleManagerForStore(conn, { storeId, month, user }));
}

async function listManagerCommissions(db, query, user) {
  const { page, pageSize, offset } = pageParams(query);
  const where = [];
  const params = [];
  const scopeStore = resolveScopeStore(user, query.store_id);
  if (scopeStore) { where.push('store_id = ?'); params.push(scopeStore); }
  if (query.rule_month) { where.push('rule_month = ?'); params.push(validMonth(query.rule_month)); }
  if (query.manager_user_id) { where.push('manager_user_id = ?'); params.push(Number(query.manager_user_id)); }
  if (query.status) { where.push('status = ?'); params.push(String(query.status)); }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total FROM manager_commission_snapshots ${clause}`, params
  );
  const [items] = await db.query(
    `SELECT id, store_id, rule_month, version, status, manager_user_id, manager_user_name,
            receipt_count, receipt_total, refund_total, rate, commission_amount, created_at
     FROM manager_commission_snapshots ${clause}
     ORDER BY rule_month DESC, id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(items, total, page, pageSize);
}

// ---------------------------------------------------------------------------
// 月度批量结算
// ---------------------------------------------------------------------------

async function runMonth(db, payload, user, app = null) {
  const month = validMonth(payload.rule_month);
  const requestedStore = payload.store_id ? Number(payload.store_id) : null;
  const scopeStore = resolveScopeStore(user, requestedStore);

  let stores;
  if (scopeStore) {
    const [rows] = await db.query('SELECT id, name FROM stores WHERE id = ? LIMIT 1', [scopeStore]);
    if (!rows.length) notFound('store_not_found');
    stores = rows;
  } else {
    [stores] = await db.query("SELECT id, name FROM stores WHERE status = 'active' ORDER BY id");
  }

  const runResult = { month, stores: [], totals: { prospects: 0, managers: 0, owner_amount: 0, lead_amount: 0, manager_amount: 0 } };
  const inputJson = { rule_month: month, store_id: scopeStore, triggered_by: { id: user.id, name: user.name } };
  // 收集「当月有提成金额」的接收人：商机 owner / lead（销售人员）+ 店长快照接收人。
  // 仅给实际生成金额的人发通知，避免零金额骚扰；同一人在多个商机重复出现时累加金额。
  const recipientMap = new Map();
  const addRecipient = (userId, userName, kind, amount) => {
    const id = Number(userId || 0);
    if (!id) return;
    const value = Number(amount || 0);
    if (Math.abs(value) < 0.005) return;
    const entry = recipientMap.get(id) || { user_id: id, name: userName || `#${id}`, kinds: new Set(), prospect_amount: 0, manager_amount: 0 };
    if (userName && (!entry.name || entry.name.startsWith('#'))) entry.name = userName;
    entry.kinds.add(kind);
    if (kind === 'manager') entry.manager_amount = calc.round2(entry.manager_amount + value);
    else entry.prospect_amount = calc.round2(entry.prospect_amount + value);
    recipientMap.set(id, entry);
  };

  try {
    for (const store of stores) {
      const storeId = Number(store.id);
      const storeSummary = {
        store_id: storeId, store_name: store.name,
        prospect_ids: [], settlements: 0, manager_snapshots: 0,
        owner_amount: 0, lead_amount: 0, manager_amount: 0, errors: [],
      };
      // 该门店全部存在商机绑定来源的商机（项目订单或零售订单）
      const [prospectRows] = await db.query(
        `SELECT prospect_id FROM (
           SELECT prospect_id FROM projects WHERE store_id = ? AND prospect_id IS NOT NULL
           UNION
           SELECT prospect_id FROM sales_orders WHERE store_id = ? AND prospect_id IS NOT NULL
         ) AS candidates GROUP BY prospect_id`,
        [storeId, storeId]
      );
      for (const row of prospectRows) {
        const prospectId = Number(row.prospect_id);
        try {
          const saved = await settleProspect(db, { prospect_id: prospectId, rule_month: month }, user,
            { scopeStore: storeId, actor: user });
          storeSummary.prospect_ids.push(prospectId);
          storeSummary.settlements += 1;
          storeSummary.owner_amount = calc.round2(storeSummary.owner_amount + saved.settlement.owner.amount);
          storeSummary.lead_amount = calc.round2(storeSummary.lead_amount + saved.settlement.lead.amount);
          addRecipient(saved.settlement.owner.user_id, saved.settlement.owner.user_name, 'prospect', saved.settlement.owner.amount);
          addRecipient(saved.settlement.lead.user_id, saved.settlement.lead.user_name, 'prospect', saved.settlement.lead.amount);
        } catch (error) {
          storeSummary.errors.push({ prospect_id: prospectId, error: error.message || String(error) });
        }
      }
      try {
        const managerResult = await settleManager(db, { store_id: storeId, rule_month: month }, user);
        storeSummary.manager_snapshots = managerResult.managers.length;
        storeSummary.manager_amount = managerResult.managers
          .reduce((sum, item) => sum + Number(item.commission_amount || 0), 0);
        for (const mgr of managerResult.managers) {
          addRecipient(mgr.manager_user_id, mgr.manager_user_name, 'manager', mgr.commission_amount);
        }
      } catch (error) {
        storeSummary.errors.push({ scope: 'manager_commission', error: error.message || String(error) });
      }
      runResult.totals.prospects += storeSummary.settlements;
      runResult.totals.managers += storeSummary.manager_snapshots;
      runResult.totals.owner_amount = calc.round2(runResult.totals.owner_amount + storeSummary.owner_amount);
      runResult.totals.lead_amount = calc.round2(runResult.totals.lead_amount + storeSummary.lead_amount);
      runResult.totals.manager_amount = calc.round2(runResult.totals.manager_amount + storeSummary.manager_amount);
      runResult.stores.push(storeSummary);
    }
    await db.query(
      `INSERT INTO commission_calc_runs (run_type, rule_month, store_id, actor_id, actor_name, input_json, result_json, status)
       VALUES ('month_batch', ?, ?, ?, ?, ?, ?, 'success')`,
      [month, scopeStore, user.id, user.name, JSON.stringify(inputJson), JSON.stringify(runResult)]
    );
    // 结算成功后：向当月实际产生提成金额的销售人员与店长发送站内消息 + 邮件（dispatch 自动附带）。
    // 通知失败不影响结算主流程；app 为空（如纯脚本调用）时跳过通知。
    if (app && typeof app.db === 'object') {
      try {
        const ns = getNotificationService();
        for (const rec of recipientMap.values()) {
          const isManager = rec.kinds.has('manager');
          const kindLabel = isManager
            ? (rec.kinds.has('prospect') ? '店长到账提成与商机提成' : '店长到账提成')
            : '商机提成';
          const lines = [
            `提成月份：${month}`,
            `操作人：${user.name || `#${user.id}`} 已完成当月结算保存`,
          ];
          if (rec.prospect_amount) lines.push(`商机归属/线索归属提成（试算台账口径）：$${Number(rec.prospect_amount).toFixed(2)}`);
          if (rec.manager_amount) lines.push(`当月门店到账提成：$${Number(rec.manager_amount).toFixed(2)}`);
          lines.push(`通知类型：${kindLabel}；详情请到「提成与成交量」页查看。`);
          await ns.dispatch(app, {
            userIds: [rec.user_id],
            title: `当月提成已保存（${month}）`,
            content: lines.join('\n'),
            type: 'commission', bizType: 'monthly_commission_saved', bizId: null,
          }).catch((e) => app.logger?.warn?.('commission saved notify failed: %s', e?.message));
        }
        runResult.notified = recipientMap.size;
      } catch (error) {
        app.logger?.warn?.('commission saved notify failed: %s', error?.message);
      }
    }
    return runResult;
  } catch (error) {
    await db.query(
      `INSERT INTO commission_calc_runs (run_type, rule_month, store_id, actor_id, actor_name, input_json, status, error)
       VALUES ('month_batch', ?, ?, ?, ?, ?, 'failed', ?)`,
      [month, scopeStore, user.id, user.name, JSON.stringify(inputJson), String(error.message || error).slice(0, 2000)]
    ).catch(() => {});
    throw error;
  }
}

module.exports = {
  validMonth,
  syncProspectLinks,
  listOrderLinks,
  createOrderLink,
  removeOrderLink,
  previewSettlement,
  settleProspect,
  listSettlements,
  getSettlement,
  managerReceiptBase,
  settleManager,
  listManagerCommissions,
  runMonth,
};
