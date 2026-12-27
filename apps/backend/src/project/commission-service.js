'use strict';

const { withTransaction } = require('../common/db');
const { record } = require('../common/audit');
const {
  badRequest, notFound, fail, str, pageParams, paged, sortClause,
} = require('../common/http');
const { isAdmin, storeFilter } = require('../common/scope');
const salesRules = require('./sales-rules');

// 默认规则：个人提成总额 2.5%，其中线索归属人 16%（=0.4%），商机归属人 84%（=2.1%，同一人全额领取）；
// 门店团队提成 1%，需月度成交金额达成目标后发放。比例支持管理员按月维护。
// 注：provider_share_pct 为 V1 线索侧拆分系数的内部列名（历史命名），界面已下线该配置项。
const DEFAULT_RULE = {
  mode: 'split', commission_rate: 2.5, provider_share_pct: 16, fixed_reward: 0,
  team_commission_rate: 1,
  // v2 商机维度：商机归属人 / 线索归属人独立比例；店长当月已确认到账提成比例
  owner_commission_rate: 2.1, lead_commission_rate: 0.4, manager_receipt_rate: 2.5,
};
// 2026-12-27 起「固定线索奖励」(mode=fixed/fixed_reward) 已从提成体系完全移除，
// 仅保留唯一的「固定比例拆分」模式；历史库里的 fixed 值在读取/保存时统一归一为 split。
const MODES = ['split'];

function round2(value) { return Math.round((Number(value) || 0) * 100) / 100; }
function round3(value) { return Math.round((Number(value) || 0) * 1000) / 1000; }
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
  const base = rows.length ? rows[0] : { store_id: storeId, rule_month: ruleMonth, ...DEFAULT_RULE };
  // 提成规则策略（长期/临时优先级）覆盖月度规则：生效中的临时规则优先，过期回退长期规则。
  // 策略模块异常不得影响订单确认/结算主流程。
  try {
    const policyService = require('./commission-rule-policy-service');
    const overrides = await policyService.resolvePolicyOverrides(db, storeId, ruleMonth);
    if (overrides) return { ...base, ...overrides };
  } catch {
    // 策略表未迁移或查询异常时回退月度规则/默认规则，不阻断计提
  }
  return base;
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
 * 订单确认成交时分配个人提成与成交当量（在确认订单事务内调用）。
 * 核算规则（2026-12）：
 *   - 仅已绑定商机的订单（已绑定商机的项目订单、门店零售订单）参与个人销售提成，
 *     按商机归属的跟进成交人与对应线索提供人分配；
 *   - 未绑定商机的订单（含所有未绑商机的门店零售单）一律不生成 commission_records，
 *     其金额仍计入门店/团队销售业绩（目标达成、团队业绩榜、团队提成池均按 sales_orders 汇总）。
 * 提供人须为线索创建人，或有真实的提供人移交日志，否则不分配线索贡献。
 */
async function allocateForOrder(conn, {
  orderId, orderNo, storeId, customerId, prospectId = null, totalAmount, actor,
}) {
  const [exists] = await conn.query('SELECT id FROM commission_records WHERE order_id = ? LIMIT 1', [orderId]);
  if (exists.length) return null;

  // 未绑定商机：只计团队销售业绩，不纳入任何个人提成核算
  if (!prospectId) {
    return { skipped: true, reason: 'unbound_order_team_performance_only' };
  }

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
  }

  let providerAmount = 0;
  let ownerAmount = total;
  let providerCredit = 0;
  let ownerCredit = 1;
  if (providerId) {
    // 唯一分配模式：按固定比例拆分提成与成交当量（原 fixed 固定奖励模式已下线）
    const pct = Math.min(100, Math.max(0, Number(rule.provider_share_pct) || 0));
    providerAmount = round2(total * pct / 100);
    ownerAmount = round2(total - providerAmount);
    providerCredit = Math.round(pct * 10) / 1000;
    ownerCredit = Math.round((100 - pct) * 10) / 1000;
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

/**
 * 成交 + 全额付款触发的提成核算（2026-12 规则，实时链路唯一入口）。
 *
 * 触发时机（由调用方保证，不得提前/延后）：
 *   - 订单确认(confirmed=成交)事务内：零售单开单即全款，此处满足闸口即核算；
 *   - 财务收款确认事务内：最后一笔收款确认后累计已确认回款达到订单总额，立即核算。
 *
 * 资格与基数全部来自 sales-rules 纯判定：
 *   - 零售订单：不产生任何个人提成（仅门店团队业绩/团队到账提成）；
 *   - 未绑商机的项目工单：无线索提成，工单创建人取得全部个人提成；
 *   - 绑商机订单：线索提成唯一归「线索转商机操作人」，跟进提成归商机 owner；
 *   - 店长全程独立完成转化+下单：个人提成全部豁免，仅保留团队当月到账提成；
 *   - 核算基数唯一取触发时该订单「累计已确认实际回款」。
 *
 * 幂等：commission_records.uk_commission_order 保证一单一记录；作废走 reverseForOrder。
 * @returns {Promise<object|null>} deferred/skipped/落库结果
 */
async function settleOrderAfterPayment(conn, orderId, { actor = {}, trigger = 'receipt_paid' } = {}) {
  const id = Number(orderId);
  if (!id) return null;
  const [orderRows] = await conn.query('SELECT * FROM sales_orders WHERE id = ? LIMIT 1', [id]);
  if (!orderRows.length) return null;
  const order = orderRows[0];

  const [exists] = await conn.query(
    'SELECT id, status FROM commission_records WHERE order_id = ? LIMIT 1', [id]
  );
  if (exists.length) return { skipped: true, reason: 'already_allocated', record_id: Number(exists[0].id) };

  // 该订单关联的项目工单（项目订单以 projects.sales_order_id 反向识别；无项目=零售单）
  const [projectRows] = await conn.query(
    'SELECT * FROM projects WHERE sales_order_id = ? LIMIT 1', [id]
  );
  const project = projectRows[0] || null;
  const kind = project ? 'project' : 'retail';

  // 实际回款：收款单可挂销售单或项目（项目尾款收款仅挂项目+应收），OR 匹配不会重复计行
  const [[paidRow]] = await conn.query(
    `SELECT COALESCE(SUM(amount), 0) AS total FROM receipts
     WHERE status = 'confirmed' AND (sales_order_id = ? OR (? IS NOT NULL AND project_id = ?))`,
    [id, project ? project.id : null, project ? project.id : null]
  );
  const paidAmount = round2(paidRow.total);
  const gate = salesRules.isOrderFullyPaid({
    status: order.status, totalAmount: order.total_amount, paidAmount,
  });
  if (!gate.complete) {
    return { deferred: true, reason: gate.reason, paid_amount: paidAmount, total_amount: round2(order.total_amount) };
  }

  const prospectId = order.prospect_id || (project && project.prospect_id) || null;
  let prospect = null;
  let lead = null;
  if (prospectId) {
    const [prospectRows] = await conn.query(
      `SELECT p.*, l.id AS lead_row_id, l.owner_user_id AS lead_owner_user_id, l.owner_user_name AS lead_owner_user_name
       FROM prospects p LEFT JOIN leads l ON l.id = p.lead_id
       WHERE p.id = ? LIMIT 1`,
      [prospectId]
    );
    if (prospectRows.length) {
      const row = prospectRows[0];
      prospect = row;
      lead = row.lead_id ? {
        id: row.lead_row_id || row.lead_id,
        owner_user_id: row.lead_owner_user_id,
        owner_user_name: row.lead_owner_user_name,
      } : null;
    }
  }

  const userIds = [...new Set([
    order.created_by, project && project.created_by, project && project.sales_user_id,
    prospect && prospect.owner_user_id, prospect && prospect.converter_user_id,
    lead && lead.owner_user_id,
  ].map(salesRules.toId).filter(Boolean))];
  const userMap = new Map();
  if (userIds.length) {
    const [userRows] = await conn.query(
      `SELECT id, name, role FROM users WHERE id IN (${userIds.map(() => '?').join(',')})`, userIds
    );
    for (const row of userRows) userMap.set(Number(row.id), row);
  }

  const decision = salesRules.resolveCommissionParties({
    kind, order, project, prospect, lead, users: userMap, paidAmount, trigger,
  });

  // 零售单：不写个人提成记录（团队业绩由 sales_orders 汇总，团队/店长提成走月度快照）
  if (!decision.personal) {
    return { skipped: true, reason: decision.skip_reason, paid_amount: paidAmount };
  }

  const ruleMonth = currentMonth();
  const storeId = Number(order.store_id || (project && project.store_id) || 0);
  const rule = await ruleFor(conn, storeId, ruleMonth);
  const mode = MODES.includes(rule.mode) ? rule.mode : 'split';
  const basis = decision.basis;
  const total = round2(basis * (Number(rule.commission_rate) || 0) / 100);

  let providerAmount = 0;
  let ownerAmount = total;
  let providerCredit = 0;
  let ownerCredit = 1;
  const leadParty = decision.lead;
  const ownerParty = decision.owner;

  if (decision.suppress_personal) {
    // 店长全程独立完成：个人提成全部为 0，仅保留审计记录与团队到账提成
    providerAmount = 0; ownerAmount = 0; providerCredit = 0; ownerCredit = 0;
  } else if (decision.mode === 'unbound_project_creator_full') {
    // 未绑商机工单：创建人取得全部个人提成，无线索部分
    providerAmount = 0; providerCredit = 0;
    ownerAmount = total; ownerCredit = 1;
  } else if (leadParty && ownerParty) {
    // 唯一分配模式：固定比例拆分（固定线索奖励模式已下线）
    const pct = Math.min(100, Math.max(0, Number(rule.provider_share_pct) || 0));
    providerAmount = round2(total * pct / 100);
    ownerAmount = round2(total - providerAmount);
    providerCredit = Math.round(pct * 10) / 1000;
    ownerCredit = Math.round((100 - pct) * 10) / 1000;
  } else if (leadParty && !ownerParty) {
    providerAmount = total; providerCredit = 1; ownerAmount = 0; ownerCredit = 0;
  } else {
    providerAmount = 0; providerCredit = 0;
    ownerAmount = total; ownerCredit = 1;
  }

  const qualification = {
    ...decision,
    gate,
    rule: {
      mode, commission_rate: Number(rule.commission_rate) || 0,
      provider_share_pct: Number(rule.provider_share_pct) || 0,
    },
    evaluated_at: new Date().toISOString(),
  };

  const [inserted] = await conn.query(
    `INSERT INTO commission_records
     (order_id, order_no, store_id, lead_id, customer_id, rule_month, amount_basis, commission_total, mode,
      provider_user_id, provider_user_name, provider_amount, provider_credit,
      owner_user_id, owner_user_name, owner_amount, owner_credit, status,
      trigger_stage, paid_basis, qualification_json, settled_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,'active',?,?,?,NOW())`,
    [id, order.order_no, storeId, prospect && prospect.lead_id ? Number(prospect.lead_id) : null,
      order.customer_id || null, ruleMonth, basis, total, mode,
      leadParty ? leadParty.id : null, leadParty ? leadParty.name : null,
      providerAmount, providerCredit,
      ownerParty ? ownerParty.id : null, ownerParty ? ownerParty.name : null,
      ownerAmount, ownerCredit,
      trigger, paidAmount, JSON.stringify(qualification)]
  );
  return {
    id: Number(inserted.insertId),
    order_id: id,
    rule_month: ruleMonth,
    basis,
    trigger,
    provider_amount: providerAmount,
    owner_amount: ownerAmount,
    suppressed: Boolean(decision.suppress_personal),
    mode: decision.mode,
  };
}

/** 作废/删单：同步冲正该订单的提成与当量。 */
async function reverseForOrder(conn, orderId) {
  await conn.query(
    "UPDATE commission_records SET status = 'reversed', reversed_at = NOW() WHERE order_id = ? AND status = 'active'",
    [orderId]
  );
}

/**
 * 纯函数：计算一次退款事件后订单提成记录的下一状态，以及各受益人的本次冲减增量（负数）。
 * 累计比例数学与历史实现保持一致：多次部分退款按「本次退款 / 退款前剩余未退金额」缩放剩余提成与成交当量。
 * 入参 record 允许是叠加了历史负向调整后的「虚拟记录」（锁账月多次退款场景）。
 * @returns {null|{full:boolean, next:object, delta:object}}
 */
function computeRefundReversalState(record, { refundAmount, refundedTotal, orderTotal }) {
  if (!record || record.status !== 'active') return null;
  const amount = Number(refundAmount) || 0;
  const refunded = Number(refundedTotal) || 0;
  const total = Number(orderTotal) || 0;
  if (total > 0 && refunded >= total) {
    // 全额退款：记录置 reversed（保留原金额快照不清零，历史审计可追溯）；
    // delta 给出各受益人剩余提成/当量的全额负向增量，供锁账月写入调整台账。
    return {
      full: true,
      next: { status: 'reversed' },
      delta: {
        provider_amount: round2(-Number(record.provider_amount || 0)),
        owner_amount: round2(-Number(record.owner_amount || 0)),
        provider_credit: round3(-Number(record.provider_credit || 0)),
        owner_credit: round3(-Number(record.owner_credit || 0)),
      },
    };
  }
  const previousRefunded = Math.max(0, refunded - amount);
  const remainingBefore = Math.max(0, total - previousRefunded);
  if (!remainingBefore || !amount) return null;
  const ratio = Math.min(1, amount / remainingBefore);
  const providerAmount = round2(Number(record.provider_amount || 0) * (1 - ratio));
  const ownerAmount = round2(Number(record.owner_amount || 0) * (1 - ratio));
  const providerCredit = round3(Number(record.provider_credit || 0) * (1 - ratio));
  const ownerCredit = round3(Number(record.owner_credit || 0) * (1 - ratio));
  return {
    full: false,
    next: {
      status: 'active',
      provider_amount: providerAmount,
      owner_amount: ownerAmount,
      provider_credit: providerCredit,
      owner_credit: ownerCredit,
    },
    delta: {
      provider_amount: round2(providerAmount - Number(record.provider_amount || 0)),
      owner_amount: round2(ownerAmount - Number(record.owner_amount || 0)),
      provider_credit: round3(providerCredit - Number(record.provider_credit || 0)),
      owner_credit: round3(ownerCredit - Number(record.owner_credit || 0)),
    },
  };
}

/** 该店该提成月是否已锁账；返回锁账 id 或 null。 */
async function isMonthLocked(conn, storeId, ruleMonth) {
  if (!storeId || !ruleMonth) return null;
  const [rows] = await conn.query(
    'SELECT id FROM commission_month_locks WHERE store_id = ? AND rule_month = ? LIMIT 1',
    [storeId, ruleMonth]
  );
  return rows.length ? Number(rows[0].id) : null;
}

/** 锁账月发生退款：把本次冲减增量写入退款完成月的负向调整台账（不改写已锁月份的提成记录）。 */
async function recordRefundAdjustments(conn, { record, reversal, refundId, adjustMonth, user }) {
  const delta = reversal.delta || {};
  const parties = [
    { userId: record.provider_user_id, userName: record.provider_user_name, amount: delta.provider_amount, credit: delta.provider_credit },
    { userId: record.owner_user_id, userName: record.owner_user_name, amount: delta.owner_amount, credit: delta.owner_credit },
  ].filter((p) => p.userId && (Math.abs(Number(p.amount) || 0) > 0.0001 || Math.abs(Number(p.credit) || 0) > 0.0001));
  const ids = [];
  for (const party of parties) {
    const [inserted] = await conn.query(
      `INSERT INTO commission_refund_adjustments
       (store_id, rule_month, refund_id, order_id, commission_id, user_id, user_name,
        amount, credit, kind, reason, status, created_by, created_by_name)
       VALUES (?,?,?,?,?,?,?,?,?, 'refund_reversal', ?, 'active', ?, ?)`,
      [
        record.store_id, adjustMonth, Number(refundId) || 0, record.order_id, record.id,
        party.userId, party.userName, party.amount, party.credit,
        `退款单 #${refundId || '-'} 提成冲正（锁账提成月 ${record.rule_month}，计入 ${adjustMonth}）`,
        user?.id || null, user?.name || null,
      ]
    );
    ids.push(Number(inserted.insertId));
  }
  return ids;
}

/**
 * 退款完成冲正提成（在退款审批事务内调用）。
 * - 未锁账月：按纯函数结果实时缩放提成金额与成交当量；全额退款置 reversed。
 * - 已锁账月：原 commission_records 冻结不改写，按退款事件生成退款月负向调整；
 *   同一订单锁账后发生多次退款时，叠加该订单历史负向调整得到虚拟剩余口径，保证累计冲正不重复。
 */
async function refundForOrder(conn, {
  orderId, refundAmount, refundedTotal, orderTotal, refundId = null, user = null,
}) {
  const [rows] = await conn.query(
    'SELECT * FROM commission_records WHERE order_id = ? FOR UPDATE', [orderId]
  );
  if (!rows.length || rows[0].status !== 'active') return null;
  const current = rows[0];

  if (await isMonthLocked(conn, current.store_id, current.rule_month)) {
    const [priorRows] = await conn.query(
      `SELECT user_id, SUM(amount) AS amount, SUM(credit) AS credit
       FROM commission_refund_adjustments
       WHERE commission_id = ? AND status = 'active'
       GROUP BY user_id`,
      [current.id]
    );
    const virtual = { ...current };
    for (const prior of priorRows) {
      if (Number(prior.user_id) === Number(current.provider_user_id)) {
        virtual.provider_amount = round2(Number(current.provider_amount || 0) + Number(prior.amount || 0));
        virtual.provider_credit = round3(Number(current.provider_credit || 0) + Number(prior.credit || 0));
      }
      if (Number(prior.user_id) === Number(current.owner_user_id)) {
        virtual.owner_amount = round2(Number(current.owner_amount || 0) + Number(prior.amount || 0));
        virtual.owner_credit = round3(Number(current.owner_credit || 0) + Number(prior.credit || 0));
      }
    }
    const reversal = computeRefundReversalState(virtual, { refundAmount, refundedTotal, orderTotal });
    if (!reversal) return { id: Number(current.id), locked: true, adjustment_ids: [] };
    const adjustmentIds = await recordRefundAdjustments(conn, {
      record: current, reversal, refundId, adjustMonth: currentMonth(), user,
    });
    return { id: Number(current.id), status: current.status, locked: true, adjustment_ids: adjustmentIds };
  }

  const reversal = computeRefundReversalState(current, { refundAmount, refundedTotal, orderTotal });
  if (!reversal) return null;
  if (reversal.full) {
    await conn.query(
      "UPDATE commission_records SET status = 'reversed', reversed_at = NOW() WHERE id = ?",
      [current.id]
    );
  } else {
    await conn.query(
      `UPDATE commission_records
       SET provider_amount = ?, owner_amount = ?, provider_credit = ?, owner_credit = ?
       WHERE id = ?`,
      [
        reversal.next.provider_amount, reversal.next.owner_amount,
        reversal.next.provider_credit, reversal.next.owner_credit, current.id,
      ]
    );
  }
  return { id: Number(current.id), locked: false, full: Boolean(reversal.full), ...reversal.next };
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
       UNION ALL
       -- 锁账后跨月退款生成的负向提成/当量调整，计入退款发生月；order_id 置 NULL 不参与成交单数
       SELECT NULL AS order_id, user_id AS uid, user_name AS name,
              amount, credit, 0 AS basis
       FROM commission_refund_adjustments
       WHERE store_id = ? AND rule_month = ? AND status = 'active' AND user_id IS NOT NULL
     ) t
     GROUP BY uid, name`,
    [storeId, month, storeId, month, storeId, month]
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
  // 固定线索奖励(fixed)已下线：兼容旧客户端提交，统一归一为唯一的 split 模式
  const ruleMode = payload.mode === 'fixed' ? 'split' : payload.mode;
  if (!MODES.includes(ruleMode)) badRequest('invalid_commission_mode');
  const rate = Number(payload.commission_rate);
  // 「线索提供人占比」配置项已下线，界面不再提交 provider_share_pct：
  // 保存其他规则时原样保留该门店月存量拆分比例（新规则取默认 16，等价线索侧 0.4%）；
  // 旧客户端/脚本显式提交合法值时仍兼容采用。
  let pct;
  if (payload.provider_share_pct === undefined || payload.provider_share_pct === null || payload.provider_share_pct === '') {
    const [existingShare] = await db.query(
      'SELECT provider_share_pct FROM commission_rules WHERE store_id = ? AND rule_month = ? LIMIT 1',
      [storeId, ruleMonth]
    );
    pct = existingShare.length ? Number(existingShare[0].provider_share_pct) : Number(DEFAULT_RULE.provider_share_pct);
  } else {
    pct = Number(payload.provider_share_pct);
    if (!Number.isFinite(pct) || pct < 0 || pct > 100) badRequest('invalid_provider_share');
  }
  const teamRate = Number(payload.team_commission_rate ?? DEFAULT_RULE.team_commission_rate);
  const ownerRate = Number(payload.owner_commission_rate ?? DEFAULT_RULE.owner_commission_rate);
  const leadRate = Number(payload.lead_commission_rate ?? DEFAULT_RULE.lead_commission_rate);
  const managerRate = Number(payload.manager_receipt_rate ?? DEFAULT_RULE.manager_receipt_rate);
  if (!Number.isFinite(rate) || rate < 0 || rate > 100) badRequest('invalid_commission_rate');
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
    [storeId, ruleMonth, ruleMode, rate, pct, 0, teamRate,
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

/** 月度提成锁账列表：admin 可查全部门店，店长限本店；可按月份过滤。 */
async function listMonthLocks(db, query, user) {
  const month = query.rule_month ? validMonth(query.rule_month) : null;
  const where = [];
  const params = [];
  const scope = storeFilter(user, 'store_id');
  if (scope.sql) { where.push(scope.sql); params.push(...scope.params); }
  else if (query.store_id) { where.push('store_id = ?'); params.push(Number(query.store_id)); }
  if (month) { where.push('rule_month = ?'); params.push(month); }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [items] = await db.query(
    `SELECT * FROM commission_month_locks ${clause} ORDER BY rule_month DESC, store_id ASC, id DESC`,
    params
  );
  return { items };
}

/** 确认月度账单并锁账（admin/店长）；幂等：同店同月已锁则直接返回已有记录。 */
async function lockMonth(db, payload, user) {
  const storeId = await ruleStore(db, user, payload.store_id);
  const ruleMonth = validMonth(payload.rule_month || payload.month);
  const note = str(payload.note, { max: 255 }) || null;
  return withTransaction(db, async (conn) => {
    const [existing] = await conn.query(
      'SELECT * FROM commission_month_locks WHERE store_id = ? AND rule_month = ? LIMIT 1',
      [storeId, ruleMonth]
    );
    if (existing.length) {
      return { ...existing[0], already_locked: true };
    }
    const [inserted] = await conn.query(
      `INSERT INTO commission_month_locks (store_id, rule_month, note, locked_by, locked_by_name)
       VALUES (?,?,?,?,?)`,
      [storeId, ruleMonth, note, user.id, user.name]
    );
    await record(conn, {
      module: 'project', entity: 'commission_month_lock', entityId: inserted.insertId, action: 'lock',
      actor: { id: user.id, name: user.name },
      after: { store_id: storeId, rule_month: ruleMonth, note },
    });
    const [rows] = await conn.query('SELECT * FROM commission_month_locks WHERE id = ?', [inserted.insertId]);
    return rows[0];
  });
}

/** 解锁仅系统管理员（账单纠错通道），保留 audit 轨迹。 */
async function unlockMonth(db, id, user) {
  if (!isAdmin(user)) fail('commission_lock_unlock_forbidden', 403);
  const lockId = Number(id);
  if (!lockId) badRequest('lock_id_required');
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query('SELECT * FROM commission_month_locks WHERE id = ? LIMIT 1', [lockId]);
    if (!rows.length) notFound('month_lock_not_found');
    await conn.query('DELETE FROM commission_month_locks WHERE id = ?', [lockId]);
    await record(conn, {
      module: 'project', entity: 'commission_month_lock', entityId: lockId, action: 'unlock',
      actor: { id: user.id, name: user.name }, before: rows[0],
    });
    return { ok: true, id: lockId };
  });
}

module.exports = {
  DEFAULT_RULE, currentMonth, ruleFor, allocateForOrder, settleOrderAfterPayment,
  reverseForOrder, refundForOrder, computeRefundReversalState,
  isMonthLocked, listMonthLocks, lockMonth, unlockMonth,
  personalCommissionsOf,
  listRecords, getRule, putRule, adjust, listAdjustments,
};
