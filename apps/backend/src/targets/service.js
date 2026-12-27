'use strict';

const { withTransaction, parseJson } = require('../common/db');
const { record } = require('../common/audit');
const commissionService = require('../project/commission-service');
const targetRules = require('./target-rules');
const {
  badRequest, notFound, forbidden, conflict, pageParams, paged, sortClause, str,
} = require('../common/http');

const SEASONS = { peak: 1, off: 0.8 };
const TIERS = ['conservative', 'standard', 'challenge'];
const DOMAINS = ['lead', 'customer', 'order'];
const CATEGORIES = ['valid_lead', 'new_customer', 'deal', 'exclude'];
const EQUIVALENT_MODES = ['capacity', 'revenue'];
// 零散小件：支架 / 线缆 / 配电箱 / 其他，营收当量默认不计入，可在开单时勾选纳入
const MINOR_CATEGORIES = ['bracket', 'cable', 'distribution_box', 'other'];
// 新增客户计入时点：项目进入勘测（含）以后，即状态不再是待勘测
const NEW_CUSTOMER_PROJECT_STATUS = "p.status <> 'created'";
// 提成口径（百分比，单位 %，支持管理员在月度规则中维护）：
//   个人提成总额默认 2.5%：线索提供人 0.4% + 跟进成交人 2.1%，同一人时全额领取；
//   门店团队提成默认 1%：门店月度成交金额达成目标后，由在职销售店员平分。
const DEFAULT_PERSONAL_RATE = 2.5;
const DEFAULT_TEAM_RATE = 1;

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

/** 当量折算全局配置：3.6kW 全包基准售价 + 业务类型系数（户用/工商业）。 */
async function equivalentConfig(db) {
  const [rows] = await db.query('SELECT * FROM equivalent_settings WHERE id = 1 LIMIT 1');
  const row = rows[0] || {};
  return {
    base_price_3_6kw: Number(row.base_price_3_6kw || 0),
    residential_coefficient: Number(row.residential_coefficient ?? 1),
    commercial_coefficient: Number(row.commercial_coefficient ?? 1.2),
  };
}

/**
 * 当月实际值：
 *   - 有效线索：当月创建、状态属于 valid_lead 的线索原始数
 *   - 新增客户：当月建档且关联项目已进入勘测（含）以后，固定 1 当量/客户
 *   - 折算成交：已确认订单按门店当月选定模式折算
 *       capacity（装机当量）：装机容量 kW × 业务类型系数（混合业务分行汇总）
 *       revenue（营收当量）：行折后销售额 ÷ 3.6kW 全包基准售价，零散小件默认不计入
 *   - 退单：订单作废后不再满足「已确认」，从原确认月追溯扣减
 *   - 转化率 = 折算成交 ÷ 折算新增客户
 */
async function actualsOf(db, storeId, month, userId = null, mode = 'capacity') {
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

  // 客户档案全局化后不再有客户门店/归属销售：门店与个人口径改以成交项目（单据）自身字段为准
  const customerOwner = userId ? ' AND (p.sales_user_id = ? OR p.created_by = ?)' : '';
  const customerOwnerParams = userId ? [userId, userId] : [];
  const [[customerRow]] = await db.query(
    `SELECT COUNT(DISTINCT c.id) AS total
     FROM customers c
     WHERE c.created_at >= ? AND c.created_at < ?
       AND EXISTS (
         SELECT 1 FROM projects p
         WHERE p.customer_id = c.id AND p.store_id = ? AND ${NEW_CUSTOMER_PROJECT_STATUS}${customerOwner}
       )`,
    [start, end, storeId, ...customerOwnerParams]
  );
  const newCustomerCount = Number(customerRow.total) || 0;
  const newCustomerWeighted = newCustomerCount;

  const dealStatuses = await activeStatuses(db, 'order', 'deal');
  // 个人业绩按「业绩归属人」sales_user_id 过滤（迁移125）；历史/异常 NULL 回退 created_by。
  const dealOwner = userId ? ' AND COALESCE(o.sales_user_id, o.created_by) = ?' : '';
  const dealOwnerParams = userId ? [userId] : [];
  let dealCount = 0;
  let dealWeighted = 0;
  if (dealStatuses.length) {
    const marks = dealStatuses.map(() => '?').join(',');
    const config = await equivalentConfig(db);
    if (mode === 'revenue' && config.base_price_3_6kw > 0) {
      const minorMarks = MINOR_CATEGORIES.map(() => '?').join(',');
      const [[row]] = await db.query(
        `SELECT COUNT(DISTINCT o.id) AS total,
                COALESCE(SUM(CASE
                  WHEN o.include_minor_items = 1
                    OR i.item_type IN ('package','combination','project_package')
                    OR (pr.category IS NOT NULL AND pr.category NOT IN (${minorMarks}))
                  THEN i.amount / ? ELSE 0 END), 0) AS weighted
         FROM sales_orders o
         JOIN sales_order_items i ON i.order_id = o.id
         LEFT JOIN products pr ON pr.id = i.product_id
         WHERE o.store_id = ?
           AND COALESCE(o.confirmed_at, o.created_at) >= ?
           AND COALESCE(o.confirmed_at, o.created_at) < ?${dealOwner}
           AND o.status IN (${marks})
           AND NOT EXISTS (
             SELECT 1 FROM customer_refunds r
             WHERE r.order_id = o.id AND r.status = 'completed' AND r.refund_type = 'full'
           )`,
        [...MINOR_CATEGORIES, config.base_price_3_6kw,
          storeId, start, end, ...dealOwnerParams, ...dealStatuses]
      );
      dealCount = Number(row.total) || 0;
      dealWeighted = round2(row.weighted);
      // 部分退款按营收当量折算扣减
      const [[partialRow]] = await db.query(
        `SELECT COALESCE(SUM(r.amount), 0) AS total
         FROM customer_refunds r
         JOIN sales_orders o ON o.id = r.order_id
         WHERE o.store_id = ?
           AND COALESCE(o.confirmed_at, o.created_at) >= ?
           AND COALESCE(o.confirmed_at, o.created_at) < ?${dealOwner}
           AND o.status IN (${marks})
           AND r.status = 'completed' AND r.refund_type = 'partial'`,
        [storeId, start, end, ...dealOwnerParams, ...dealStatuses]
      );
      const basePrice = Number(config.base_price_3_6kw) || 0;
      if (basePrice > 0) {
        dealWeighted = Math.max(0, round2(dealWeighted - Number(partialRow.total) / basePrice));
      }
    } else if (mode !== 'revenue') {
      const [[row]] = await db.query(
        `SELECT COUNT(DISTINCT o.id) AS total,
                COALESCE(SUM(p.capacity_kw * CASE
                  WHEN COALESCE(c.customer_type, 'residential') = 'commercial' THEN ?
                  ELSE ? END), 0) AS weighted
         FROM sales_orders o
         JOIN projects p ON p.sales_order_id = o.id
         LEFT JOIN customers c ON c.id = o.customer_id
         WHERE o.store_id = ?
           AND COALESCE(o.confirmed_at, o.created_at) >= ?
           AND COALESCE(o.confirmed_at, o.created_at) < ?${dealOwner}
           AND o.status IN (${marks})
           AND NOT EXISTS (
             SELECT 1 FROM customer_refunds r
             WHERE r.order_id = o.id AND r.status = 'completed' AND r.refund_type = 'full'
           )`,
        [config.commercial_coefficient, config.residential_coefficient,
          storeId, start, end, ...dealOwnerParams, ...dealStatuses]
      );
      dealCount = Number(row.total) || 0;
      dealWeighted = round2(row.weighted);
    }
  }

  // 旧字段 conversion_rate 曾是「成交当量 / 新增客户数」，量纲是客均当量而非百分比，
  // 已修正为真正的线索→商机率（事件月口径）；客均成交当量保留在 avg_deal_equivalent_per_customer。
  const avgDealEquivalentPerCustomer = newCustomerWeighted
    ? round2(dealWeighted / newCustomerWeighted)
    : 0;

  // 销售漏斗指标：新增线索 / 线索转商机 / 商机成交 / 成交金额（扣除已完成退款）。
  // 个人口径按线索/商机当前归属人过滤；门店口径（userId 为空）为全店。
  const funnelOwnerParams = userId ? [userId] : [];
  const newLeadOwner = userId ? ' AND l.owner_user_id = ?' : '';
  const prospectOwner = userId ? ' AND pr.owner_user_id = ?' : '';
  const [[newLeadRow]] = await db.query(
    `SELECT COUNT(*) AS total FROM leads l
     WHERE l.store_id = ? AND l.created_at >= ? AND l.created_at < ?${newLeadOwner}`,
    [storeId, start, end, ...funnelOwnerParams]
  );
  const [[prospectRow]] = await db.query(
    `SELECT COUNT(*) AS total FROM prospects pr
     WHERE pr.store_id = ? AND pr.qualified_at >= ? AND pr.qualified_at < ?${prospectOwner}`,
    [storeId, start, end, ...funnelOwnerParams]
  );
  const [[prospectDealRow]] = await db.query(
    `SELECT COUNT(*) AS total FROM prospects pr
     WHERE pr.store_id = ? AND pr.won_at >= ? AND pr.won_at < ?${prospectOwner}
       AND NOT EXISTS (
         SELECT 1 FROM customer_refunds r
         WHERE r.prospect_id = pr.id AND r.status = 'completed' AND r.refund_type = 'full'
       )`,
    [storeId, start, end, ...funnelOwnerParams]
  );
  const [[prospectLostRow]] = await db.query(
    `SELECT COUNT(*) AS total FROM prospects pr
     WHERE pr.store_id = ? AND pr.lost_at >= ? AND pr.lost_at < ?${prospectOwner}`,
    [storeId, start, end, ...funnelOwnerParams]
  );
  // 同期群线索转化率：本月创建的线索中截至统计时已生成商机的比例，不受跨月转化错位影响；
  // 最近月份会随后续转化成熟而上升，属于正常现象。
  const [[leadCohortRow]] = await db.query(
    `SELECT COUNT(*) AS total,
            COALESCE(SUM(CASE WHEN EXISTS (
              SELECT 1 FROM prospects pr WHERE pr.lead_id = l.id
            ) THEN 1 ELSE 0 END), 0) AS converted
     FROM leads l
     WHERE l.store_id = ? AND l.created_at >= ? AND l.created_at < ?${newLeadOwner}`,
    [storeId, start, end, ...funnelOwnerParams]
  );

  const newLeadCount = Number(newLeadRow.total) || 0;
  const leadToProspectCount = Number(prospectRow.total) || 0;
  const prospectDealCount = Number(prospectDealRow.total) || 0;
  const prospectLostCount = Number(prospectLostRow.total) || 0;
  const leadCohortTotal = Number(leadCohortRow.total) || 0;
  const leadCohortConverted = Number(leadCohortRow.converted) || 0;
  // 事件月口径：当月转商机数 / 当月新增线索数（跨月转化会使该比率偏低或波动）
  const leadToProspectRate = newLeadCount ? round2((leadToProspectCount / newLeadCount) * 100) : 0;
  // 商机赢单率：当月赢单 /（当月赢单 + 当月流失），只统计当月关闭的商机
  const prospectCloseCount = prospectDealCount + prospectLostCount;
  const prospectWinRate = prospectCloseCount ? round2((prospectDealCount / prospectCloseCount) * 100) : 0;
  const leadCohortConversionRate = leadCohortTotal ? round2((leadCohortConverted / leadCohortTotal) * 100) : 0;

  let dealAmount = 0;
  if (dealStatuses.length) {
    const marks = dealStatuses.map(() => '?').join(',');
    // 个人口径：成交额与退款子查询都按业绩归属人过滤（sales_user_id，回退 created_by），
    // 避免店长代转单时业绩与退款串到操作人；门店口径（userId 为空）仍为全店。
    const amountOwner = userId ? ' AND COALESCE(o.sales_user_id, o.created_by) = ?' : '';
    const refundOwner = userId ? ' AND COALESCE(o2.sales_user_id, o2.created_by) = ?' : '';
    const ownerParams = userId ? [userId] : [];
    const [[amountRow]] = await db.query(
      `SELECT
         COALESCE(SUM(o.total_amount), 0) AS gross,
         COALESCE((
           SELECT SUM(r.amount) FROM customer_refunds r
           JOIN sales_orders o2 ON o2.id = r.order_id
           WHERE o2.store_id = ? AND COALESCE(o2.confirmed_at, o2.created_at) >= ?
             AND COALESCE(o2.confirmed_at, o2.created_at) < ?
             AND o2.status IN (${marks}) AND r.status = 'completed'${refundOwner}
         ), 0) AS refunded
       FROM sales_orders o
       WHERE o.store_id = ? AND COALESCE(o.confirmed_at, o.created_at) >= ?
         AND COALESCE(o.confirmed_at, o.created_at) < ? AND o.status IN (${marks})${amountOwner}`,
      // SQL 文本中退款子查询的占位符在前，参数顺序必须与占位符出现顺序一致
      [storeId, start, end, ...dealStatuses, ...ownerParams,
        storeId, start, end, ...dealStatuses, ...ownerParams]
    );
    dealAmount = round2(Number(amountRow.gross) - Number(amountRow.refunded));
  }

  return {
    valid_lead_count: validLeadCount,
    new_lead_count: newLeadCount,
    lead_to_prospect_count: leadToProspectCount,
    prospect_deal_count: prospectDealCount,
    prospect_lost_count: prospectLostCount,
    lead_cohort_total: leadCohortTotal,
    lead_cohort_converted: leadCohortConverted,
    deal_amount: dealAmount,
    new_customer_count: newCustomerCount,
    new_customer_weighted: newCustomerWeighted,
    deal_count: dealCount,
    deal_weighted: dealWeighted,
    // conversion_rate 语义已修正为「线索→商机率（事件月）」，保留旧字段名以兼容现有前端/导出
    conversion_rate: leadToProspectRate,
    lead_to_prospect_rate: leadToProspectRate,
    prospect_win_rate: prospectWinRate,
    lead_cohort_conversion_rate: leadCohortConversionRate,
    avg_deal_equivalent_per_customer: avgDealEquivalentPerCustomer,
  };
}

function rate(actual, target) {
  const value = Number(target) || 0;
  if (!value) return 0;
  return round2((Number(actual) || 0) / value * 100);
}

/**
 * 参与团队提成平分的销售店员人数（在职 store_clerk；店长不参与团队平分）。
 */
async function teamMemberCountOf(db, storeId) {
  const [[row]] = await db.query(
    "SELECT COUNT(*) AS total FROM users WHERE store_id = ? AND role = 'store_clerk' AND status = 'active'",
    [storeId]
  );
  return Number(row.total) || 0;
}

/**
 * 批量解析店员「生效指标」：本月行 > 最近历史月份行（沿用）> 系统默认 3000。
 * 仅两条 SQL（本月 + 本月之前全部历史，JS 内按人选最近月），避免逐人 N+1。
 * 返回 Map<userId, effective>，effective = 解析字段 + { row: 本月原始行|null, has_current }。
 */
async function effectiveStaffTargetMap(db, storeId, month, users) {
  const ids = (users || []).map((u) => Number(u.id)).filter(Boolean);
  const map = new Map();
  if (!ids.length) return map;
  const marks = ids.map(() => '?').join(',');
  const [currentRows] = await db.query(
    `SELECT * FROM staff_monthly_targets
     WHERE store_id = ? AND target_month = ? AND user_id IN (${marks})`,
    [storeId, month, ...ids]
  );
  const [historyRows] = await db.query(
    `SELECT * FROM staff_monthly_targets
     WHERE store_id = ? AND target_month < ? AND user_id IN (${marks})
     ORDER BY target_month DESC, id DESC`,
    [storeId, month, ...ids]
  );
  const currentMap = new Map();
  for (const row of currentRows) currentMap.set(Number(row.user_id), row);
  const latestMap = new Map();
  for (const row of historyRows) {
    const uid = Number(row.user_id);
    if (!latestMap.has(uid)) latestMap.set(uid, row); // 已按 target_month DESC 排序
  }
  for (const id of ids) {
    const row = currentMap.get(id) || null;
    const latest = latestMap.get(id) || null;
    const resolved = targetRules.resolveEffectiveStaff(row, latest);
    map.set(id, { ...resolved, row, has_current: Boolean(row) });
  }
  return map;
}

/** 单人生效指标（性能评估等单主体场景）。 */
async function effectiveStaffTarget(db, storeId, month, userId) {
  const map = await effectiveStaffTargetMap(db, storeId, month, [{ id: userId }]);
  return map.get(Number(userId))
    || { ...targetRules.resolveEffectiveStaff(null, null), row: null, has_current: false };
}

/**
 * 门店 rollup 销售金额目标：本店 active store_clerk 且 include_in_store_total=1
 * 的生效 sales_amount_target 之和（无本月记录者同样按历史沿用/默认 3000 回退）。
 * rollup 不再乘季节系数。
 */
async function rollupAmountOf(db, storeId, month) {
  const [users] = await db.query(
    "SELECT id FROM users WHERE store_id = ? AND role = 'store_clerk' AND status = 'active'",
    [storeId]
  );
  const map = await effectiveStaffTargetMap(db, storeId, month, users);
  return targetRules.sumIncludedTargets(Array.from(map.values()));
}

/**
 * 门店金额目标口径解析：
 *   rollup        —— 个人生效指标汇总（不乘季节系数），即使无门店目标行也有值；
 *   legacy_manual —— 旧手工 deal_amount_target × season_coefficient（保持历史行为）。
 */
async function resolveStoreAmountTarget(db, storeId, month, target) {
  const mode = target?.amount_target_mode === 'legacy_manual' ? 'legacy_manual' : 'rollup';
  if (mode === 'legacy_manual' && target) {
    const coefficient = Number(target.season_coefficient) || 0;
    return {
      amount_target_mode: 'legacy_manual',
      rollup_amount: null,
      amount_target_source: 'legacy_manual',
      effective_deal_amount: round2(Number(target.deal_amount_target) * coefficient),
    };
  }
  const rollup = await rollupAmountOf(db, storeId, month);
  return {
    amount_target_mode: 'rollup',
    rollup_amount: rollup,
    amount_target_source: 'rollup',
    effective_deal_amount: rollup,
  };
}

/** 个人当月成交金额实际值（本人已确认订单总额 - 本人订单完成退款）。 */
async function personalDealAmount(db, storeId, month, userId) {
  const actuals = await actualsOf(db, storeId, month, userId, 'capacity');
  return actuals.deal_amount;
}

/** 读取门店当月提成规则，缺失时使用系统默认比例。 */
async function commissionRatesOf(db, storeId, month) {
  const rule = await commissionService.ruleFor(db, storeId, month);
  const personalRate = Number(rule.commission_rate);
  const teamRate = Number(rule.team_commission_rate ?? DEFAULT_TEAM_RATE);
  return {
    personal_rate: Number.isFinite(personalRate) ? personalRate : DEFAULT_PERSONAL_RATE,
    team_rate: Number.isFinite(teamRate) ? teamRate : DEFAULT_TEAM_RATE,
    provider_share_pct: Number(rule.provider_share_pct) || 0,
  };
}

/** 门店团队提成池与人均金额：整店订单营收 × 团队比例 ÷ 在职销售店员人数，月度达标才发放。 */
async function teamBonusOf(db, storeId, month, { teamRate, dealAmount, achieved }) {
  const memberCount = await teamMemberCountOf(db, storeId);
  const base = round2(dealAmount);
  const pool = round2(base * Number(teamRate || 0) / 100);
  return {
    store_deal_amount: base,
    team_pool: pool,
    team_payable: achieved ? pool : 0,
    team_achieved: Boolean(achieved),
    team_member_count: memberCount,
    team_bonus_each: achieved && memberCount ? round2(pool / memberCount) : 0,
  };
}

/** 个人提成取订单级明细汇总（含线索提供人分润），团队提成达标后按在职店员平分。 */
function commissionOf(personal, teamBonusEach, rates) {
  const amount = personal ? Number(personal.amount) : 0;
  const team = round2(teamBonusEach || 0);
  return {
    personal_rate: rates.personal_rate,
    team_rate: rates.team_rate,
    provider_share_pct: rates.provider_share_pct,
    deal_amount: personal ? Number(personal.basis) : 0,
    deal_count: personal ? Number(personal.deal_count) : 0,
    personal_commission: round2(amount),
    credit: personal ? Number(personal.credit) : 0,
    team_bonus: team,
    total: round2(amount + team),
  };
}

async function buildSummary(db, store, month, target) {
  const mode = target ? (target.equivalent_mode || 'capacity') : 'capacity';
  const actuals = await actualsOf(db, store.id, month, null, mode);
  const rates = await commissionRatesOf(db, store.id, month);
  const coefficient = target ? Number(target.season_coefficient) : 0;
  // 金额目标口径：rollup（默认，个人生效指标汇总、不乘系数）或 legacy_manual（旧手工×季节系数）
  const amountTarget = await resolveStoreAmountTarget(db, store.id, month, target);
  const effective = target ? {
    converted_deal: round2(Number(target.converted_deal_target) * coefficient),
    new_customer: round2(Number(target.new_customer_target) * coefficient),
    valid_lead: Math.round(Number(target.valid_lead_target) * coefficient),
    new_lead: Math.round(Number(target.new_lead_target) * coefficient),
    lead_to_prospect: Math.round(Number(target.lead_to_prospect_target) * coefficient),
    prospect_deal: Math.round(Number(target.prospect_deal_target) * coefficient),
    // rollup 模式以后端汇总为准；legacy_manual 保持旧口径
    deal_amount: amountTarget.effective_deal_amount,
  } : {
    converted_deal: 0, new_customer: 0, valid_lead: 0,
    new_lead: 0, lead_to_prospect: 0, prospect_deal: 0,
    deal_amount: amountTarget.effective_deal_amount,
  };
  // 团队提成发放门槛：门店当月成交金额达成生效金额目标（rollup 无门店行也可判定）
  const teamAchieved = effective.deal_amount > 0
    && actuals.deal_amount >= effective.deal_amount;
  const teamBonus = await teamBonusOf(db, store.id, month, {
    teamRate: rates.team_rate, dealAmount: actuals.deal_amount, achieved: teamAchieved,
  });
  const performanceReward = targetRules.performanceEligibility({
    actual: actuals.deal_amount,
    target: effective.deal_amount,
    mode: 'standard',
  });

  return {
    store_id: Number(store.id),
    store_name: store.name,
    year_month: month,
    equivalent_mode: mode,
    has_target: Boolean(target),
    amount_target_mode: amountTarget.amount_target_mode,
    rollup_amount: amountTarget.rollup_amount,
    amount_target_source: amountTarget.amount_target_source,
    performance_reward: performanceReward,
    target: target ? {
      id: Number(target.id),
      equivalent_mode: mode,
      season_type: target.season_type,
      season_coefficient: Number(target.season_coefficient),
      target_tier: target.target_tier,
      amount_target_mode: target.amount_target_mode || 'rollup',
      converted_deal: Number(target.converted_deal_target),
      new_customer: Number(target.new_customer_target),
      valid_lead: Number(target.valid_lead_target),
      new_lead: Number(target.new_lead_target),
      lead_to_prospect: Number(target.lead_to_prospect_target),
      prospect_deal: Number(target.prospect_deal_target),
      deal_amount: Number(target.deal_amount_target),
      baseline_conversion_rate: Number(target.baseline_conversion_rate),
      adjust_remark: target.adjust_remark || '',
      updated_by_name: target.updated_by_name || '',
      updated_at: target.updated_at,
    } : null,
    effective_target: effective,
    actual: {
      // 透传 actualsOf 原始计数字段（*_count / lead_cohort_*），供前端漏斗卡片与导出直接绑定
      ...actuals,
      converted_deal: actuals.deal_weighted,
      deal_count: actuals.deal_count,
      new_customer: actuals.new_customer_weighted,
      new_customer_count: actuals.new_customer_count,
      valid_lead: actuals.valid_lead_count,
      new_lead: actuals.new_lead_count,
      lead_to_prospect: actuals.lead_to_prospect_count,
      prospect_deal: actuals.prospect_deal_count,
      prospect_lost: actuals.prospect_lost_count,
      deal_amount: actuals.deal_amount,
      conversion_rate: actuals.conversion_rate,
      lead_to_prospect_rate: actuals.lead_to_prospect_rate,
      prospect_win_rate: actuals.prospect_win_rate,
      lead_cohort_conversion_rate: actuals.lead_cohort_conversion_rate,
      avg_deal_equivalent_per_customer: actuals.avg_deal_equivalent_per_customer,
    },
    commission: {
      personal_rate: rates.personal_rate,
      team_rate: rates.team_rate,
      provider_share_pct: rates.provider_share_pct,
      ...teamBonus,
    },
    achievement: {
      converted_deal: rate(actuals.deal_weighted, effective.converted_deal),
      new_customer: rate(actuals.new_customer_weighted, effective.new_customer),
      valid_lead: rate(actuals.valid_lead_count, effective.valid_lead),
      new_lead: rate(actuals.new_lead_count, effective.new_lead),
      lead_to_prospect: rate(actuals.lead_to_prospect_count, effective.lead_to_prospect),
      prospect_deal: rate(actuals.prospect_deal_count, effective.prospect_deal),
      deal_amount: rate(actuals.deal_amount, effective.deal_amount),
    },
  };
}

/**
 * 店员月度汇总。
 * @param {object} target 生效指标对象（effectiveStaffTarget(Map) 的值）：
 *   金额/考核字段为「本月 > 历史沿用 > 默认」解析结果，row 为本月原始行（可能为 null）。
 */
function buildStaffSummary(user, month, target, actuals, mode = 'capacity', commission = null) {
  const row = target?.row || null;
  const funnel = row ? {
    converted_deal: Number(row.converted_deal_target),
    new_customer: Number(row.new_customer_target),
    valid_lead: Number(row.valid_lead_target),
  } : { converted_deal: 0, new_customer: 0, valid_lead: 0 };

  const salesAmountTarget = Number(target?.sales_amount_target ?? targetRules.DEFAULT_SALES_AMOUNT_TARGET);
  const assessmentMode = target?.assessment_mode || 'standard';
  const isExemptMonth = targetRules.isExemptMonth(target || {}, month);
  const reward = targetRules.performanceEligibility({
    actual: actuals.deal_amount,
    target: salesAmountTarget,
    mode: assessmentMode,
    exemptFromReward: target?.exempt_from_reward ?? 1,
    exempt: isExemptMonth,
  });

  return {
    user_id: Number(user.id),
    user_name: user.name,
    year_month: month,
    equivalent_mode: mode,
    has_target: Boolean(row),
    // 生效个人金额指标与来源（无本月行时也返回：default / carried_forward）
    sales_amount_target: salesAmountTarget,
    target_source: target?.target_source || 'default',
    carried_from_month: target?.carried_from_month || null,
    assessment_mode: assessmentMode,
    newcomer_since: target?.newcomer_since || null,
    exemption_reason: target?.exemption_reason || null,
    exemption_start_month: target?.exemption_start_month || null,
    exemption_end_month: target?.exemption_end_month || null,
    exempt_from_reward: Number(target?.exempt_from_reward ?? 1),
    include_in_store_total: Number(target?.include_in_store_total ?? 1),
    is_exempt_month: isExemptMonth,
    performance_reward: reward,
    target: row ? {
      id: Number(row.id),
      converted_deal: Number(row.converted_deal_target),
      new_customer: Number(row.new_customer_target),
      valid_lead: Number(row.valid_lead_target),
      sales_amount_target: salesAmountTarget,
      assessment_mode: assessmentMode,
      newcomer_since: target?.newcomer_since || null,
      exemption_reason: target?.exemption_reason || null,
      exemption_start_month: target?.exemption_start_month || null,
      exemption_end_month: target?.exemption_end_month || null,
      exempt_from_reward: Number(target?.exempt_from_reward ?? 1),
      include_in_store_total: Number(target?.include_in_store_total ?? 1),
      target_source: target?.target_source || 'manual',
      carried_from_month: target?.carried_from_month || null,
      updated_by_name: row.updated_by_name || '',
      updated_at: row.updated_at,
    } : null,
    effective_target: funnel,
    actual: {
      // 透传 actualsOf 原始计数字段（*_count / lead_cohort_*），供前端漏斗卡片与导出直接绑定
      ...actuals,
      converted_deal: actuals.deal_weighted,
      deal_count: actuals.deal_count,
      new_customer: actuals.new_customer_weighted,
      new_customer_count: actuals.new_customer_count,
      valid_lead: actuals.valid_lead_count,
      new_lead: actuals.new_lead_count,
      lead_to_prospect: actuals.lead_to_prospect_count,
      prospect_deal: actuals.prospect_deal_count,
      prospect_lost: actuals.prospect_lost_count,
      deal_amount: actuals.deal_amount,
      conversion_rate: actuals.conversion_rate,
      lead_to_prospect_rate: actuals.lead_to_prospect_rate,
      prospect_win_rate: actuals.prospect_win_rate,
      lead_cohort_conversion_rate: actuals.lead_cohort_conversion_rate,
      avg_deal_equivalent_per_customer: actuals.avg_deal_equivalent_per_customer,
    },
    commission: commission || {
      personal_rate: DEFAULT_PERSONAL_RATE,
      team_rate: DEFAULT_TEAM_RATE,
      provider_share_pct: 16,
      deal_amount: 0,
      deal_count: 0,
      personal_commission: 0,
      credit: 0,
      team_bonus: 0,
      total: 0,
    },
    achievement: {
      converted_deal: rate(actuals.deal_weighted, funnel.converted_deal),
      new_customer: rate(actuals.new_customer_weighted, funnel.new_customer),
      valid_lead: rate(actuals.valid_lead_count, funnel.valid_lead),
      deal_amount: rate(actuals.deal_amount, salesAmountTarget),
    },
  };
}

async function staffSummaries(db, storeId, month) {
  const [users] = await db.query(
    "SELECT id, name FROM users WHERE store_id = ? AND role = 'store_clerk' AND status = 'active' ORDER BY name ASC, id ASC",
    [storeId]
  );
  if (!users.length) return [];
  const [storeTargets] = await db.query(
    'SELECT * FROM store_monthly_targets WHERE store_id = ? AND target_month = ? LIMIT 1',
    [storeId, month]
  );
  const storeTarget = storeTargets[0] || null;
  const mode = storeTarget?.equivalent_mode || 'capacity';
  const rates = await commissionRatesOf(db, storeId, month);
  const storeActuals = await actualsOf(db, storeId, month, null, mode);
  const amountTarget = await resolveStoreAmountTarget(db, storeId, month, storeTarget);
  const teamAchieved = amountTarget.effective_deal_amount > 0
    && storeActuals.deal_amount >= amountTarget.effective_deal_amount;
  const teamBonus = await teamBonusOf(db, storeId, month, {
    teamRate: rates.team_rate, dealAmount: storeActuals.deal_amount, achieved: teamAchieved,
  });
  const personalMap = await commissionService.personalCommissionsOf(db, storeId, month);
  // 批量解析本/历史生效指标，避免逐人查询
  const effectiveMap = await effectiveStaffTargetMap(db, storeId, month, users);
  const [pendingRows] = await db.query(
    `SELECT id, user_id, target_month, change_type, status
     FROM staff_target_change_requests
     WHERE store_id = ? AND target_month = ? AND status = 'pending_admin'`,
    [storeId, month]
  );
  const pendingMap = new Map(pendingRows.map((row) => [Number(row.user_id), row]));
  const members = [];
  for (const staff of users) {
    const actuals = await actualsOf(db, storeId, month, staff.id, mode);
    const summary = buildStaffSummary(
      staff, month, effectiveMap.get(Number(staff.id)) || null, actuals, mode,
      commissionOf(personalMap.get(String(staff.id)) || null, teamBonus.team_bonus_each, rates)
    );
    summary.pending_change = pendingMap.get(Number(staff.id)) || null;
    members.push(summary);
  }
  return members;
}

async function selfTargetSummary(db, user, month) {
  const storeId = Number(user.store_id || 0);
  if (!storeId) {
    return {
      scope: 'self', user_id: Number(user.id), user_name: user.name, ...emptySummary(month),
      store_summary: null,
    };
  }
  const store = await storeOf(db, storeId);
  const [storeTargets] = await db.query(
    'SELECT * FROM store_monthly_targets WHERE store_id = ? AND target_month = ? LIMIT 1',
    [storeId, month]
  );
  const storeTarget = storeTargets[0] || null;
  // 门店只读汇总（buildSummary 本身不含 members；members 仅在 targetSummary 管理员/店长路径追加）
  const storeSummary = await buildSummary(db, store, month, storeTarget);
  const mode = storeSummary.equivalent_mode;
  const effectiveMap = await effectiveStaffTargetMap(db, storeId, month, [{ id: user.id }]);
  const effective = effectiveMap.get(Number(user.id)) || null;
  const actuals = await actualsOf(db, storeId, month, user.id, mode);
  const rates = {
    personal_rate: storeSummary.commission.personal_rate,
    team_rate: storeSummary.commission.team_rate,
    provider_share_pct: storeSummary.commission.provider_share_pct,
  };
  const personalMap = await commissionService.personalCommissionsOf(db, storeId, month);
  const staffSummary = buildStaffSummary(
    { id: user.id, name: user.name }, month, effective, actuals, mode,
    commissionOf(
      personalMap.get(String(user.id)) || null,
      storeSummary.commission.team_bonus_each,
      rates
    )
  );
  return {
    scope: 'self',
    store_id: Number(store.id),
    store_name: store.name,
    ...staffSummary,
    // 店员只能看到门店整体只读汇总，不能获得其他成员明细
    store_summary: storeSummary,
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
      new_lead_target: Number(row.new_lead_target),
      lead_to_prospect_target: Number(row.lead_to_prospect_target),
      prospect_deal_target: Number(row.prospect_deal_target),
      deal_amount_target: Number(row.deal_amount_target),
      baseline_conversion_rate: Number(row.baseline_conversion_rate),
      effective_converted_deal_target: summary.effective_target.converted_deal,
      effective_new_customer_target: summary.effective_target.new_customer,
      effective_valid_lead_target: summary.effective_target.valid_lead,
      effective_new_lead_target: summary.effective_target.new_lead,
      effective_lead_to_prospect_target: summary.effective_target.lead_to_prospect,
      effective_prospect_deal_target: summary.effective_target.prospect_deal,
      effective_deal_amount_target: summary.effective_target.deal_amount,
      actual_deal_weighted: summary.actual.converted_deal,
      actual_deal_count: summary.actual.deal_count,
      actual_new_customer_weighted: summary.actual.new_customer,
      actual_new_customer_count: summary.actual.new_customer_count,
      actual_valid_lead_count: summary.actual.valid_lead,
      actual_new_lead_count: summary.actual.new_lead,
      actual_lead_to_prospect_count: summary.actual.lead_to_prospect,
      actual_prospect_deal_count: summary.actual.prospect_deal,
      actual_deal_amount: summary.actual.deal_amount,
      actual_conversion_rate: summary.actual.conversion_rate,
      actual_prospect_lost_count: summary.actual.prospect_lost,
      actual_prospect_win_rate: summary.actual.prospect_win_rate,
      actual_lead_cohort_total: summary.actual.lead_cohort_total,
      actual_lead_cohort_converted: summary.actual.lead_cohort_converted,
      actual_lead_cohort_conversion_rate: summary.actual.lead_cohort_conversion_rate,
      actual_avg_deal_equivalent: summary.actual.avg_deal_equivalent_per_customer,
      achievement_deal: summary.achievement.converted_deal,
      achievement_new_customer: summary.achievement.new_customer,
      achievement_valid_lead: summary.achievement.valid_lead,
      achievement_new_lead: summary.achievement.new_lead,
      achievement_lead_to_prospect: summary.achievement.lead_to_prospect,
      achievement_prospect_deal: summary.achievement.prospect_deal,
      achievement_deal_amount: summary.achievement.deal_amount,
    });
  }
  return paged(items, total, page, pageSize);
}

function emptySummary(month) {
  return {
    store_id: null,
    store_name: '',
    year_month: month,
    equivalent_mode: 'capacity',
    has_target: false,
    amount_target_mode: 'rollup',
    rollup_amount: 0,
    amount_target_source: 'default',
    performance_reward: null,
    target: null,
    effective_target: {
      converted_deal: 0, new_customer: 0, valid_lead: 0,
      new_lead: 0, lead_to_prospect: 0, prospect_deal: 0, deal_amount: 0,
    },
    actual: {
      converted_deal: 0, deal_count: 0, new_customer: 0,
      new_customer_count: 0, valid_lead: 0, new_lead: 0,
      lead_to_prospect: 0, prospect_deal: 0, prospect_lost: 0,
      valid_lead_count: 0, new_lead_count: 0,
      lead_to_prospect_count: 0, prospect_deal_count: 0, prospect_lost_count: 0,
      lead_cohort_total: 0, lead_cohort_converted: 0,
      deal_amount: 0, conversion_rate: 0,
      lead_to_prospect_rate: 0, prospect_win_rate: 0,
      lead_cohort_conversion_rate: 0, avg_deal_equivalent_per_customer: 0,
    },
    commission: {
      personal_rate: DEFAULT_PERSONAL_RATE,
      team_rate: DEFAULT_TEAM_RATE,
      provider_share_pct: 16,
      deal_amount: 0, deal_count: 0,
      store_deal_amount: 0, team_pool: 0, team_payable: 0,
      team_achieved: false, team_member_count: 0,
      team_bonus_each: 0, personal_commission: 0, credit: 0, team_bonus: 0, total: 0,
    },
    achievement: {
      converted_deal: 0, new_customer: 0, valid_lead: 0,
      new_lead: 0, lead_to_prospect: 0, prospect_deal: 0, deal_amount: 0,
    },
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
  const mode = str(body.equivalent_mode, { max: 10 }) || before?.equivalent_mode || 'capacity';
  if (!EQUIVALENT_MODES.includes(mode)) badRequest('invalid_equivalent_mode');
  // 金额目标口径：显式传入优先；否则沿用存量行口径（迁移后存量均为 legacy_manual）；新行默认 rollup
  const amountTargetMode = str(body.amount_target_mode, { max: 20 })
    || before?.amount_target_mode || 'rollup';
  if (!['rollup', 'legacy_manual'].includes(amountTargetMode)) badRequest('invalid_amount_target_mode');
  return {
    season_type: seasonType,
    season_coefficient: SEASONS[seasonType],
    target_tier: tier,
    equivalent_mode: mode,
    amount_target_mode: amountTargetMode,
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
    new_lead_target: Math.round(numberField(
      body.new_lead_target !== undefined ? body.new_lead_target : before?.new_lead_target,
      { field: 'new_lead_target', max: 1000000 }
    )),
    lead_to_prospect_target: Math.round(numberField(
      body.lead_to_prospect_target !== undefined ? body.lead_to_prospect_target : before?.lead_to_prospect_target,
      { field: 'lead_to_prospect_target', max: 1000000 }
    )),
    prospect_deal_target: Math.round(numberField(
      body.prospect_deal_target !== undefined ? body.prospect_deal_target : before?.prospect_deal_target,
      { field: 'prospect_deal_target', max: 1000000 }
    )),
    deal_amount_target: numberField(
      body.deal_amount_target !== undefined ? body.deal_amount_target : before?.deal_amount_target,
      { field: 'deal_amount_target', max: 999999999 }
    ),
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
    // rollup 模式：忽略客户端 deal_amount_target，由后端按店员生效指标汇总并落库
    if (data.amount_target_mode === 'rollup') {
      data.deal_amount_target = await rollupAmountOf(conn, storeId, month);
    }
    const [inserted] = await conn.query(
      `INSERT INTO store_monthly_targets
       (store_id, target_month, season_type, season_coefficient, target_tier, equivalent_mode,
        amount_target_mode,
        converted_deal_target, new_customer_target, valid_lead_target,
        new_lead_target, lead_to_prospect_target, prospect_deal_target, deal_amount_target,
        baseline_conversion_rate, adjust_remark, status,
        created_by, created_by_name, updated_by, updated_by_name)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [storeId, month, data.season_type, data.season_coefficient, data.target_tier, data.equivalent_mode,
        data.amount_target_mode,
        data.converted_deal_target, data.new_customer_target, data.valid_lead_target,
        data.new_lead_target, data.lead_to_prospect_target, data.prospect_deal_target,
        data.deal_amount_target, data.baseline_conversion_rate, data.adjust_remark, data.status,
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
    // 切到/处于 rollup 模式时，金额目标由后端按个人生效指标重算，忽略客户端 deal_amount_target
    if (data.amount_target_mode === 'rollup') {
      data.deal_amount_target = await rollupAmountOf(conn, before.store_id, before.target_month);
    }
    await conn.query(
      `UPDATE store_monthly_targets SET
        season_type = ?, season_coefficient = ?, target_tier = ?, equivalent_mode = ?,
        amount_target_mode = ?,
        converted_deal_target = ?, new_customer_target = ?, valid_lead_target = ?,
        new_lead_target = ?, lead_to_prospect_target = ?, prospect_deal_target = ?,
        deal_amount_target = ?, baseline_conversion_rate = ?, adjust_remark = ?, status = ?,
        updated_by = ?, updated_by_name = ?
       WHERE id = ?`,
      [data.season_type, data.season_coefficient, data.target_tier, data.equivalent_mode,
        data.amount_target_mode,
        data.converted_deal_target, data.new_customer_target, data.valid_lead_target,
        data.new_lead_target, data.lead_to_prospect_target, data.prospect_deal_target,
        data.deal_amount_target, data.baseline_conversion_rate, data.adjust_remark, data.status,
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

function optionalDate(value) {
  if (value === undefined || value === null || value === '') return null;
  const text = String(value).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) badRequest('invalid_date');
  return text;
}

function optionalMonth(value) {
  if (value === undefined || value === null || value === '') return null;
  const text = String(value).slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(text)) badRequest('invalid_year_month');
  return text;
}

function boolFlag(value, fallback = 1) {
  if (value === undefined || value === null || value === '') return fallback ? 1 : 0;
  if (typeof value === 'boolean') return value ? 1 : 0;
  return Number(value) ? 1 : 0;
}

/**
 * 解析/校验店员指标与考核配置入参（新增字段全部在此收口）。
 * body 缺省字段以 before（正式行）为回退；显式传 null/'' 表示清空可选字段。
 */
function parseStaffTargetInput(body = {}, before = {}) {
  const orBefore = (value, oldValue) => (value === undefined ? oldValue : value);
  const converted = numberField(orBefore(body.converted_deal_target, before.converted_deal_target),
    { field: 'converted_deal_target' });
  const newCustomer = numberField(orBefore(body.new_customer_target, before.new_customer_target),
    { field: 'new_customer_target' });
  const validLead = Math.round(numberField(orBefore(body.valid_lead_target, before.valid_lead_target),
    { field: 'valid_lead_target', max: 1000000 }));
  const salesAmount = numberField(
    orBefore(body.sales_amount_target, before.sales_amount_target)
      ?? targetRules.DEFAULT_SALES_AMOUNT_TARGET,
    { field: 'sales_amount_target', max: 999999999 }
  );
  const mode = str(body.assessment_mode, { max: 20 }) || before.assessment_mode || 'standard';
  if (!targetRules.ASSESSMENT_MODES.includes(mode)) badRequest('invalid_assessment_mode');
  const newcomerSinceRaw = orBefore(body.newcomer_since, before.newcomer_since);
  const newcomerSinceNormalized = typeof newcomerSinceRaw === 'string'
    && /^\d{4}-\d{2}$/.test(newcomerSinceRaw.trim())
    ? `${newcomerSinceRaw.trim()}-01`
    : newcomerSinceRaw;
  const newcomerSince = optionalDate(newcomerSinceNormalized);
  const exemptionReason = str(orBefore(body.exemption_reason, before.exemption_reason), { max: 255 }) || null;
  const startMonth = optionalMonth(orBefore(body.exemption_start_month, before.exemption_start_month));
  const endMonth = optionalMonth(orBefore(body.exemption_end_month, before.exemption_end_month));
  if (mode === 'exempt' && !startMonth) badRequest('exemption_start_month_required');
  if (startMonth && endMonth && endMonth < startMonth) badRequest('exemption_end_before_start');
  const exemptFromReward = boolFlag(
    orBefore(body.exempt_from_reward, before.exempt_from_reward ?? 1), 1);
  const includeInStoreTotal = boolFlag(
    orBefore(body.include_in_store_total, before.include_in_store_total ?? 1), 1);
  return {
    converted, newCustomer, validLead, salesAmount, mode, newcomerSince,
    exemptionReason, startMonth, endMonth, exemptFromReward, includeInStoreTotal,
  };
}

/**
 * 写入/更新 staff_monthly_targets 全字段（admin 直改与审批通过应用共用，避免重复 SQL）。
 * 必须在事务连接 conn 上执行。
 */
async function applyStaffTargetUpsert(conn, {
  storeId, userId, month, fields, user, source = 'manual', carriedFromMonth = null,
}) {
  await conn.query(
    `INSERT INTO staff_monthly_targets
       (store_id, user_id, target_month, converted_deal_target, new_customer_target,
        valid_lead_target, sales_amount_target, assessment_mode, newcomer_since,
        exemption_reason, exemption_start_month, exemption_end_month,
        exempt_from_reward, include_in_store_total, target_source, carried_from_month,
        created_by, created_by_name, updated_by, updated_by_name)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)
     ON DUPLICATE KEY UPDATE
       converted_deal_target = VALUES(converted_deal_target),
       new_customer_target = VALUES(new_customer_target),
       valid_lead_target = VALUES(valid_lead_target),
       sales_amount_target = VALUES(sales_amount_target),
       assessment_mode = VALUES(assessment_mode),
       newcomer_since = VALUES(newcomer_since),
       exemption_reason = VALUES(exemption_reason),
       exemption_start_month = VALUES(exemption_start_month),
       exemption_end_month = VALUES(exemption_end_month),
       exempt_from_reward = VALUES(exempt_from_reward),
       include_in_store_total = VALUES(include_in_store_total),
       target_source = VALUES(target_source),
       carried_from_month = VALUES(carried_from_month),
       updated_by = VALUES(updated_by),
       updated_by_name = VALUES(updated_by_name)`,
    [storeId, userId, month, fields.converted, fields.newCustomer, fields.validLead,
      fields.salesAmount, fields.mode, fields.newcomerSince, fields.exemptionReason,
      fields.startMonth, fields.endMonth, fields.exemptFromReward, fields.includeInStoreTotal,
      source, carriedFromMonth,
      user?.id || null, user?.name || null, user?.id || null, user?.name || null]
  );
  const [rows] = await conn.query(
    'SELECT * FROM staff_monthly_targets WHERE store_id = ? AND user_id = ? AND target_month = ? LIMIT 1',
    [storeId, userId, month]
  );
  return rows[0];
}

function serializeChangeRequest(row) {
  if (!row) return null;
  return {
    ...row,
    proposed: parseJson(row.proposed_json) || null,
    before: parseJson(row.before_json) || null,
    proposed_json: undefined,
    before_json: undefined,
  };
}

function deriveChangeType(payload, before) {
  if (!before) return 'create';
  if (payload.assessment_mode || payload.exemption_start_month || payload.exemption_end_month
    || payload.exemption_reason || payload.newcomer_since !== undefined) {
    return 'assessment';
  }
  return 'update';
}

async function saveStaffTarget(db, payload, user) {
  // 店员无权维护指标（路由层同样限制，服务层兜底）
  if (user.role === 'store_clerk') forbidden('staff_target_forbidden');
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
  const [existingRows] = await db.query(
    'SELECT * FROM staff_monthly_targets WHERE store_id = ? AND user_id = ? AND target_month = ? LIMIT 1',
    [storeId, userId, month]
  );
  const before = existingRows[0] || null;
  const fields = parseStaffTargetInput(payload, before || {});

  // 店长：不直接改正式表，创建 admin 审批申请（同 user/month 仅允许一个 pending_admin）
  if (user.role === 'store_manager') {
    const [pending] = await db.query(
      `SELECT id FROM staff_target_change_requests
       WHERE store_id = ? AND user_id = ? AND target_month = ? AND status = 'pending_admin'
       LIMIT 1`,
      [storeId, userId, month]
    );
    if (pending.length) conflict('staff_target_change_pending');
    const changeType = str(payload.change_type, { max: 40 }) || deriveChangeType(payload, before);
    const reason = str(payload.reason ?? payload.change_reason, { max: 500 }) || null;
    return withTransaction(db, async (conn) => {
      const [inserted] = await conn.query(
        `INSERT INTO staff_target_change_requests
           (store_id, user_id, target_month, change_type, proposed_json, before_json, reason,
            status, requested_by, requested_by_name)
         VALUES (?,?,?,?,?,?,?,'pending_admin',?,?)`,
        [storeId, userId, month, changeType,
          // 审批通过时 reviewStaffTargetChange 会按请求体字段（蛇形）重新校验解析，
          // 因此 proposed_json 必须存规范化后的原始入参，而非 parseStaffTargetInput 的驼峰结果。
          JSON.stringify({ ...payload, store_id: storeId, user_id: userId, year_month: month }),
          before ? JSON.stringify(before) : null,
          reason, user.id || null, user.name || null]
      );
      await record(conn, {
        module: 'targets', entity: 'staff_target_change_request', entityId: inserted.insertId,
        action: 'request', actor: { id: user.id, name: user.name },
        before, after: { id: inserted.insertId, change_type: changeType, ...fields, reason },
      });
      const [rows] = await conn.query(
        'SELECT * FROM staff_target_change_requests WHERE id = ? LIMIT 1',
        [inserted.insertId]
      );
      return { pending_approval: true, status_code: 202, request: serializeChangeRequest(rows[0]) };
    });
  }

  // admin：直接 upsert 正式指标并审计
  return withTransaction(db, async (conn) => {
    const row = await applyStaffTargetUpsert(conn, {
      storeId, userId, month, fields, user, source: 'manual',
    });
    await record(conn, {
      module: 'targets', entity: 'staff_monthly_target', entityId: row.id,
      action: 'upsert', actor: { id: user.id, name: user.name },
      before, after: { ...row, staff_name: staff.name },
    });
    return row;
  });
}

/** 店长/管理员查询指标变更申请列表（店员不可见）。 */
async function listStaffTargetChanges(db, query, user) {
  if (user.role === 'store_clerk') forbidden('staff_target_forbidden');
  const { page, pageSize, offset } = pageParams(query);
  const where = [];
  const params = [];
  if (user.role !== 'admin') {
    where.push('r.store_id = ?');
    params.push(Number(user.store_id || 0));
  } else if (query.store_id) {
    where.push('r.store_id = ?');
    params.push(Number(query.store_id));
  }
  if (query.user_id) { where.push('r.user_id = ?'); params.push(Number(query.user_id)); }
  if (query.target_month || query.year_month) {
    where.push('r.target_month = ?');
    params.push(monthOf(query.target_month || query.year_month));
  }
  if (query.status) { where.push('r.status = ?'); params.push(String(query.status)); }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total FROM staff_target_change_requests r ${clause}`, params
  );
  const [rows] = await db.query(
    `SELECT r.*, s.name AS store_name, u.name AS user_name
     FROM staff_target_change_requests r
     LEFT JOIN stores s ON s.id = r.store_id
     LEFT JOIN users u ON u.id = r.user_id
     ${clause}
     ORDER BY r.id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(rows.map(serializeChangeRequest), total, page, pageSize);
}

async function getStaffTargetChange(db, id, user) {
  const requestId = Number(id);
  if (!requestId) notFound('staff_target_change_not_found');
  const [rows] = await db.query(
    `SELECT r.*, s.name AS store_name, u.name AS user_name
     FROM staff_target_change_requests r
     LEFT JOIN stores s ON s.id = r.store_id
     LEFT JOIN users u ON u.id = r.user_id
     WHERE r.id = ? LIMIT 1`,
    [requestId]
  );
  if (!rows.length) notFound('staff_target_change_not_found');
  const row = rows[0];
  if (user.role !== 'admin' && Number(row.store_id) !== Number(user.store_id || 0)) {
    forbidden('store_forbidden');
  }
  return serializeChangeRequest(row);
}

/**
 * 审批中心决定 staff_target_change 时调用：事务内应用 proposed_json 到正式指标，
 * 更新申请单状态并审计。返回审批路由通知所需字段。仅 admin 可决定（approvals 层亦强制）。
 */
async function reviewStaffTargetChange(db, id, approve, payload = {}, user) {
  if (user.role !== 'admin') forbidden('approval_admin_only');
  const requestId = Number(id);
  if (!requestId) notFound('approval_not_found');
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      'SELECT * FROM staff_target_change_requests WHERE id = ? FOR UPDATE',
      [requestId]
    );
    if (!rows.length) notFound('approval_not_found');
    const req = rows[0];
    if (req.status !== 'pending_admin') conflict('approval_processed');
    const remark = str(payload.remark ?? payload.review_remark, { max: 255 }) || null;

    if (!approve) {
      await conn.query(
        `UPDATE staff_target_change_requests
         SET status = 'rejected', reviewed_by = ?, reviewed_by_name = ?,
             reviewed_at = NOW(), review_remark = ?
         WHERE id = ?`,
        [user.id || null, user.name || null, remark, requestId]
      );
      await record(conn, {
        module: 'targets', entity: 'staff_target_change_request', entityId: requestId,
        action: 'reject', actor: { id: user.id, name: user.name }, before: req,
        after: { status: 'rejected', review_remark: remark },
      });
      return {
        id: requestId, biz_type: 'staff_target_change', status: 'rejected',
        requested_by: Number(req.requested_by), store_id: Number(req.store_id),
        biz_no: `${req.target_month}#${req.user_id}`, remark,
      };
    }

    const proposed = parseJson(req.proposed_json) || {};
    const [existing] = await conn.query(
      'SELECT * FROM staff_monthly_targets WHERE store_id = ? AND user_id = ? AND target_month = ? LIMIT 1',
      [req.store_id, req.user_id, req.target_month]
    );
    const before = existing[0] || null;
    const fields = parseStaffTargetInput(proposed, before || {});
    const applied = await applyStaffTargetUpsert(conn, {
      storeId: Number(req.store_id), userId: Number(req.user_id),
      month: req.target_month, fields, user, source: 'manual',
    });
    await conn.query(
      `UPDATE staff_target_change_requests
       SET status = 'approved', reviewed_by = ?, reviewed_by_name = ?,
           reviewed_at = NOW(), review_remark = ?
       WHERE id = ?`,
      [user.id || null, user.name || null, remark, requestId]
    );
    await record(conn, {
      module: 'targets', entity: 'staff_target_change_request', entityId: requestId,
      action: 'approve', actor: { id: user.id, name: user.name }, before: req,
      after: { status: 'approved', review_remark: remark, staff_target_id: applied.id },
    });
    await record(conn, {
      module: 'targets', entity: 'staff_monthly_target', entityId: applied.id,
      action: 'approval_apply', actor: { id: user.id, name: user.name },
      before, after: applied,
    });
    return {
      id: requestId, biz_type: 'staff_target_change', status: 'approved',
      requested_by: Number(req.requested_by), store_id: Number(req.store_id),
      biz_no: `${req.target_month}#${req.user_id}`, remark, staff_target_id: applied.id,
    };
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
  const header = ['门店', '年月', '折算模式', '季节', '目标档位', '成交当量目标', '成交当量实际', '成交达成率%',
    '新增客户目标', '新增客户实际', '新增客户达成率%', '有效线索目标', '有效线索实际', '有效线索达成率%',
    '新增线索目标', '新增线索实际', '新增线索达成率%',
    '线索转商机目标', '线索转商机实际', '线索转商机达成率%',
    '商机成交目标', '商机成交实际', '商机成交达成率%',
    '成交金额目标', '成交金额实际', '成交金额达成率%',
    '基准线索转商机率%', '实际线索转商机率%',
    '当月商机流失数', '商机赢单率%', '同期群新增线索数', '同期群已转商机数', '同期群线索转化率%', '客均成交当量',
    '调整说明'];
  const lines = [header];
  for (const row of rows) {
    lines.push([
      row.store_name || '', row.year_month,
      row.equivalent_mode === 'revenue' ? '营收当量' : '装机当量',
      row.season_type === 'off' ? '淡季' : '旺季', row.target_tier,
      row.effective_converted_deal_target, row.actual_deal_weighted, row.achievement_deal,
      row.effective_new_customer_target, row.actual_new_customer_weighted, row.achievement_new_customer,
      row.effective_valid_lead_target, row.actual_valid_lead_count, row.achievement_valid_lead,
      row.effective_new_lead_target, row.actual_new_lead_count, row.achievement_new_lead,
      row.effective_lead_to_prospect_target, row.actual_lead_to_prospect_count, row.achievement_lead_to_prospect,
      row.effective_prospect_deal_target, row.actual_prospect_deal_count, row.achievement_prospect_deal,
      row.effective_deal_amount_target, row.actual_deal_amount, row.achievement_deal_amount,
      row.baseline_conversion_rate, row.actual_conversion_rate,
      row.actual_prospect_lost_count, row.actual_prospect_win_rate,
      row.actual_lead_cohort_total, row.actual_lead_cohort_converted,
      row.actual_lead_cohort_conversion_rate, row.actual_avg_deal_equivalent,
      row.adjust_remark || '',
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
     LEFT JOIN prospect_levels l ON l.id = cr.level_id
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
     LEFT JOIN prospect_levels l ON l.id = cr.level_id
     ORDER BY l.sort ASC, cr.level_id ASC, cr.customer_type ASC`
  );
  const [statusRules] = await db.query('SELECT * FROM business_status_rules ORDER BY domain, id');
  return {
    conversion_rules: conversionRules,
    status_rules: statusRules,
    equivalent: await equivalentConfig(db),
    equivalent_modes: EQUIVALENT_MODES,
    tiers: TIERS,
    seasons: [
      { value: 'peak', label: '旺季', coefficient: 1 },
      { value: 'off', label: '淡季', coefficient: 0.8 },
    ],
  };
}

/** 当量折算配置读取（供设置页展示）。 */
async function equivalentSettings(db) {
  const config = await equivalentConfig(db);
  const [rows] = await db.query('SELECT updated_by_name, updated_at FROM equivalent_settings WHERE id = 1 LIMIT 1');
  return { ...config, updated_by_name: rows[0]?.updated_by_name || '', updated_at: rows[0]?.updated_at || null };
}

/** 更新当量折算配置：基准售价与业务类型系数。 */
async function updateEquivalentSettings(db, payload, user) {
  const basePrice = numberField(payload.base_price_3_6kw, {
    field: 'base_price_3_6kw', min: 0.01, max: 10000000, required: true,
  });
  const residential = numberField(payload.residential_coefficient, {
    field: 'residential_coefficient', min: 0.01, max: 100, required: true,
  });
  const commercial = numberField(payload.commercial_coefficient, {
    field: 'commercial_coefficient', min: 0.01, max: 100, required: true,
  });
  return withTransaction(db, async (conn) => {
    const [beforeRows] = await conn.query('SELECT * FROM equivalent_settings WHERE id = 1 LIMIT 1');
    await conn.query(
      `INSERT INTO equivalent_settings
         (id, base_price_3_6kw, residential_coefficient, commercial_coefficient, updated_by, updated_by_name)
       VALUES (1,?,?,?,?,?)
       ON DUPLICATE KEY UPDATE
         base_price_3_6kw = VALUES(base_price_3_6kw),
         residential_coefficient = VALUES(residential_coefficient),
         commercial_coefficient = VALUES(commercial_coefficient),
         updated_by = VALUES(updated_by),
         updated_by_name = VALUES(updated_by_name)`,
      [basePrice, residential, commercial, user.id || null, user.name || null]
    );
    await record(conn, {
      module: 'targets', entity: 'equivalent_settings', entityId: 1,
      action: 'update', actor: { id: user.id, name: user.name },
      before: beforeRows[0] || null,
      after: {
        base_price_3_6kw: basePrice,
        residential_coefficient: residential,
        commercial_coefficient: commercial,
      },
    });
    return equivalentSettings(conn);
  });
}

module.exports = {
  listTargets, targetSummary, createTarget, updateTarget, removeTarget, exportTargets, saveStaffTarget,
  listConversionRules, updateConversionRule,
  listStatusRules, createStatusRule, updateStatusRule, removeStatusRule,
  settings, equivalentSettings, updateEquivalentSettings,
  // 销售指标与绩效闭环新增导出（performance-service / approvals 复用）
  effectiveStaffTargetMap, effectiveStaffTarget, rollupAmountOf, resolveStoreAmountTarget,
  personalDealAmount, storeDealAmount: async (db, storeId, month, mode = 'capacity') =>
    (await actualsOf(db, storeId, month, null, mode)).deal_amount,
  applyStaffTargetUpsert, parseStaffTargetInput,
  listStaffTargetChanges, getStaffTargetChange, reviewStaffTargetChange,
};
