'use strict';

/**
 * 提成 v2 纯计算核心（无 DB / 无框架依赖，可直接 node --test）。
 *
 * 业务口径（与 docs/commission/COMMISSION_V2_DESIGN.md 一致）：
 * 1. 一个商机聚合其全部关联订单（1 个项目订单 + N 个零售订单）；
 * 2. 有效金额：cancelled 订单整单排除；draft（未确认）不计提；
 *    已完成退款(customer_refunds.status='completed')按累计退款额冲减，全额退款计 0；
 * 3. 商机归属人(prospects.owner_user_id)与线索归属人(leads.provider_user_id)
 *    使用各自独立比例，基于同一有效合计分别计算，互不拆分、互不影响；
 *    线索必须已转化为商机（存在 prospects 行且 lead_id 非空）才有线索提成；
 * 4. 店长提成 = 门店当月已确认收款(receipts.status='confirmed')合计 × 店长比例。
 *
 * 所有函数只做数值计算并输出结构化日志，便于审计与快照。
 */

const ORDER_KINDS = ['project', 'retail'];
// 不计入有效业绩的订单状态：cancelled=作废/取消；draft=未确认
const EXCLUDED_ORDER_STATUSES = ['cancelled', 'draft'];

const DEFAULT_OWNER_RATE = 2.1;
const DEFAULT_LEAD_RATE = 0.4;
const DEFAULT_MANAGER_RECEIPT_RATE = 2.5;

function round2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function rateOf(value, fallback) {
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) return fallback;
  return Math.round(num * 100) / 100;
}

/**
 * 计算单个订单的有效计入金额。
 * @param {object} order { total_amount, status }
 * @param {number} refundedAmount 该订单已完成退款累计
 * @returns {{effective:number, refunded:number, excluded:boolean, reason:string|null}}
 */
function orderEffectiveAmount(order, refundedAmount) {
  const total = round2(order && order.total_amount);
  const status = String((order && order.status) || '').toLowerCase();
  if (status === 'cancelled') {
    return { effective: 0, refunded: 0, excluded: true, reason: 'order_cancelled' };
  }
  if (status === 'draft') {
    return { effective: 0, refunded: 0, excluded: true, reason: 'order_draft_unconfirmed' };
  }
  // 兼容两种调用：显式第二参数，或直接读取 order.refunded_amount
  const refundInput = refundedAmount === undefined ? Number(order && order.refunded_amount) || 0 : refundedAmount;
  const refunded = round2(Math.min(total, Math.max(0, refundInput)));
  const effective = round2(Math.max(0, total - refunded));
  let reason = null;
  if (refunded >= total && total > 0) reason = 'fully_refunded';
  else if (refunded > 0) reason = 'partial_refund';
  return { effective, refunded, excluded: effective === 0, reason };
}

/**
 * 商机维度提成计算（纯函数）。
 *
 * @param {object} input
 * @param {object} input.prospect  { id, prospect_no, owner_user_id, owner_user_name }
 * @param {object|null} input.lead { id, provider_user_id, provider_user_name } 线索归属人（转化后有效）
 * @param {Array}  input.orders    [{ order_id, order_no, order_kind, status, total_amount, refunded_amount }]
 * @param {object} input.rule      { rule_month, owner_commission_rate, lead_commission_rate, [rule_version] }
 * @returns {object} 可直接序列化入库的结果（含 order_lines / totals / owner / lead / calc_log）
 */
function computeProspectSettlement(input = {}) {
  const prospect = input.prospect || {};
  const lead = input.lead || null;
  const orders = Array.isArray(input.orders) ? input.orders : [];
  const rule = input.rule || {};
  const ownerRate = rateOf(rule.owner_commission_rate, DEFAULT_OWNER_RATE);
  const leadRate = rateOf(rule.lead_commission_rate, DEFAULT_LEAD_RATE);
  const ruleMonth = String(rule.rule_month || '');

  const steps = [];
  steps.push({
    step: 'load_rule',
    rule_month: ruleMonth,
    owner_commission_rate: ownerRate,
    lead_commission_rate: leadRate,
    rule_version: rule.rule_version || rule.updated_at || null,
  });

  // 第一步：逐单计算有效金额（订单维度可追溯）
  const orderLines = orders.map((raw) => {
    const kind = ORDER_KINDS.includes(raw.order_kind) ? raw.order_kind : 'retail';
    const amount = orderEffectiveAmount(raw, raw.refunded_amount);
    return {
      order_id: Number(raw.order_id),
      order_no: raw.order_no || null,
      order_kind: kind,
      status: raw.status || null,
      total_amount: round2(raw.total_amount),
      refunded_amount: amount.refunded,
      effective_amount: amount.effective,
      excluded: amount.excluded,
      exclude_reason: amount.reason,
    };
  });
  steps.push({
    step: 'order_effective_amounts',
    order_count: orderLines.length,
    lines: orderLines.map((line) => ({
      order_id: line.order_id, order_no: line.order_no, kind: line.order_kind,
      status: line.status, total: line.total_amount, refunded: line.refunded_amount,
      effective: line.effective_amount, reason: line.exclude_reason,
    })),
  });

  // 第二步：汇总有效合计（项目/零售分类计数）
  const projectOrders = orderLines.filter((line) => line.order_kind === 'project');
  const retailOrders = orderLines.filter((line) => line.order_kind === 'retail');
  const gross = round2(orderLines.reduce((sum, line) => sum + line.effective_amount, 0));
  const orderTotalSum = round2(orderLines.reduce((sum, line) => sum + line.total_amount, 0));
  const refundedSum = round2(orderLines.reduce((sum, line) => sum + line.refunded_amount, 0));
  const excludedAmount = round2(Math.max(0, orderTotalSum - gross));
  steps.push({
    step: 'sum_effective_base',
    order_count: orderLines.length,
    project_order_count: projectOrders.length,
    retail_order_count: retailOrders.length,
    order_total_sum: orderTotalSum,
    refunded_sum: refundedSum,
    excluded_amount: excludedAmount,
    gross_amount: gross,
  });

  // 第三步：商机归属人提成（独立计算）
  const ownerUserId = prospect.owner_user_id ? Number(prospect.owner_user_id) : null;
  const ownerAmount = ownerUserId ? round2(gross * ownerRate / 100) : 0;
  steps.push({
    step: 'calc_owner_commission',
    owner_user_id: ownerUserId,
    base: gross,
    rate_pct: ownerRate,
    formula: `${gross} × ${ownerRate}%`,
    result: ownerAmount,
  });

  // 第四步：线索归属人提成（独立计算；线索必须已转化为商机）
  const leadId = lead && lead.id ? Number(lead.id) : (prospect.lead_id ? Number(prospect.lead_id) : null);
  const leadUserId = lead && lead.provider_user_id ? Number(lead.provider_user_id) : null;
  // 结算对象本身就是 prospect；lead_id 非空即代表线索已转化（prospects.uk_prospects_lead 保证 1:1）
  const leadEligible = Boolean(leadId && leadUserId);
  const leadAmount = leadEligible ? round2(gross * leadRate / 100) : 0;
  steps.push({
    step: 'calc_lead_commission',
    lead_id: leadId,
    lead_user_id: leadUserId,
    eligible: leadEligible,
    base: gross,
    rate_pct: leadRate,
    formula: leadEligible ? `${gross} × ${leadRate}%` : 'lead_not_converted_or_missing_owner => 0',
    result: leadAmount,
  });

  return {
    prospect_id: Number(prospect.id),
    prospect_no: prospect.prospect_no || null,
    owner: {
      user_id: ownerUserId,
      user_name: prospect.owner_user_name || null,
      rate: ownerRate,
      amount: ownerAmount,
    },
    lead: {
      lead_id: leadId,
      user_id: leadUserId,
      user_name: lead && lead.provider_user_name ? lead.provider_user_name : null,
      eligible: leadEligible,
      rate: leadRate,
      amount: leadAmount,
    },
    counts: {
      order_count: orderLines.length,
      project_order_count: projectOrders.length,
      retail_order_count: retailOrders.length,
    },
    totals: {
      order_total_sum: orderTotalSum,
      refunded_sum: refundedSum,
      excluded_amount: excludedAmount,
      gross_amount: gross,
    },
    order_lines: orderLines,
    calc_log: {
      version: 2,
      rule_month: ruleMonth,
      computed_at: new Date().toISOString(),
      steps,
      final: { owner_amount: ownerAmount, lead_amount: leadAmount, gross_amount: gross },
    },
  };
}

/**
 * 店长月度到账提成（纯函数）。
 * 调用方负责按「门店 + 月份 + status='confirmed'」过滤收款记录。
 * @param {object} input { receipts:[{amount}], refund_total?:number, rate?:number, rule_month?:string }
 */
function computeManagerCommission(input = {}) {
  const receipts = Array.isArray(input.receipts) ? input.receipts : [];
  const rate = rateOf(input.rate, DEFAULT_MANAGER_RECEIPT_RATE);
  const ruleMonth = String(input.rule_month || '');
  const receiptTotal = round2(receipts.reduce((sum, item) => sum + (Number(item.amount) || 0), 0));
  const refundTotal = round2(input.refund_total || 0);
  const commissionAmount = round2(receiptTotal * rate / 100);
  return {
    receipt_count: receipts.length,
    receipt_total: receiptTotal,
    refund_total: refundTotal,
    rate,
    commission_amount: commissionAmount,
    calc_log: {
      version: 2,
      rule_month: ruleMonth,
      steps: [
        { step: 'sum_confirmed_receipts', receipt_count: receipts.length, receipt_total: receiptTotal },
        { step: 'refunds_for_audit_only', refund_total: refundTotal, note: '退款仅审计列示，到账口径按已确认收款总额' },
        {
          step: 'calc_manager_commission',
          base: receiptTotal, rate_pct: rate,
          formula: `${receiptTotal} × ${rate}%`, result: commissionAmount,
        },
      ],
      final: { receipt_total: receiptTotal, commission_amount: commissionAmount },
    },
  };
}

/** 构造规则快照（永久随结算保存，后续规则修改不影响历史快照）。 */
function buildRuleSnapshot(rule = {}) {
  return {
    rule_month: rule.rule_month || null,
    mode: rule.mode || null,
    commission_rate: Number(rule.commission_rate) || 0,
    provider_share_pct: Number(rule.provider_share_pct) || 0,
    team_commission_rate: Number(rule.team_commission_rate) || 0,
    owner_commission_rate: rateOf(rule.owner_commission_rate, DEFAULT_OWNER_RATE),
    lead_commission_rate: rateOf(rule.lead_commission_rate, DEFAULT_LEAD_RATE),
    manager_receipt_rate: rateOf(rule.manager_receipt_rate, DEFAULT_MANAGER_RECEIPT_RATE),
    updated_by: rule.updated_by || null,
    updated_by_name: rule.updated_by_name || null,
    updated_at: rule.updated_at || null,
    snapshot_at: new Date().toISOString(),
  };
}

module.exports = {
  ORDER_KINDS,
  EXCLUDED_ORDER_STATUSES,
  DEFAULT_OWNER_RATE,
  DEFAULT_LEAD_RATE,
  DEFAULT_MANAGER_RECEIPT_RATE,
  round2,
  rateOf,
  orderEffectiveAmount,
  computeProspectSettlement,
  computeManagerCommission,
  buildRuleSnapshot,
};
