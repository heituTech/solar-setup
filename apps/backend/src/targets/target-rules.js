'use strict';

/**
 * 销售指标与绩效改进闭环 —— 纯业务规则（无 DB / 框架依赖，可直接 node --test）。
 *
 * 覆盖 spec sales-target-performance：
 *   - 个人销售金额指标默认 3000 USD；
 *   - 生效指标优先级：本月显式记录 > 最近历史月份记录（沿用）> 系统默认；
 *   - 门店 rollup 求和（include_in_store_total=1）；
 *   - 豁免月份区间判定（end 为空表示长期；YYYY-MM 字符串可直接比较）；
 *   - 绩效奖励资格（分/美元边界，2999.99 不达标、3000.00 达标）；
 *   - 连续未达标阶段映射：1 warning / 2 review / >=3 assistance；连续 >=3 月且帮扶无效才 recovery_ready；
 *   - 按月评估的连续计数与断月重置、同月幂等。
 */

const DEFAULT_SALES_AMOUNT_TARGET = 3000;

const ASSESSMENT_MODES = ['standard', 'newcomer', 'exempt'];

const STAGES = {
  WARNING: 'warning',
  REVIEW: 'review',
  ASSISTANCE: 'assistance',
  RECOVERY_READY: 'recovery_ready',
  CLOSED: 'closed',
};

const CASE_STATUSES = ['active', 'closed'];

function round2(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function toAmount(value, fallback = 0) {
  const num = Number(value);
  return Number.isFinite(num) ? round2(num) : fallback;
}

/** YYYY-MM 月份字符串校验。 */
function isValidMonth(month) {
  return typeof month === 'string' && /^\d{4}-\d{2}$/.test(month);
}

/** 上一自然月（YYYY-MM）。 */
function previousMonth(month) {
  if (!isValidMonth(month)) return null;
  const [year, mon] = month.split('-').map(Number);
  return mon === 1 ? `${year - 1}-12` : `${year}-${String(mon - 1).padStart(2, '0')}`;
}

/** candidate 是否为 month 的紧邻上一月。 */
function isImmediatelyPreviousMonth(candidate, month) {
  return Boolean(candidate) && previousMonth(month) === candidate;
}

/**
 * 个人生效销售金额指标解析（优先级：本月行 > 最近历史行 > 默认 3000）。
 *
 * @param {object|null|undefined} currentRow 本月 staff_monthly_targets 行（可能为空）
 * @param {object|null|undefined} latestRow  本月之前最近月份的历史行（可能为空）
 * @returns {{amount:number, sales_amount_target:number, target_source:string, carried_from_month:string|null}}
 *   target_source: manual（本月显式/行内来源）| carried_forward（沿用历史）| default（系统默认）
 */
function resolveStaffAmountTarget(currentRow, latestRow) {
  if (currentRow && currentRow.sales_amount_target !== null && currentRow.sales_amount_target !== undefined) {
    const amount = toAmount(currentRow.sales_amount_target, DEFAULT_SALES_AMOUNT_TARGET);
    return {
      amount,
      sales_amount_target: amount,
      target_source: currentRow.target_source || 'manual',
      carried_from_month: currentRow.carried_from_month || null,
    };
  }
  if (latestRow && latestRow.sales_amount_target !== null && latestRow.sales_amount_target !== undefined) {
    const amount = toAmount(latestRow.sales_amount_target, DEFAULT_SALES_AMOUNT_TARGET);
    return {
      amount,
      sales_amount_target: amount,
      target_source: 'carried_forward',
      carried_from_month: latestRow.target_month || null,
    };
  }
  return {
    amount: DEFAULT_SALES_AMOUNT_TARGET,
    sales_amount_target: DEFAULT_SALES_AMOUNT_TARGET,
    target_source: 'default',
    carried_from_month: null,
  };
}

/**
 * 完整生效考核配置：金额指标 + 可延续的考核模式/新人/豁免/标记。
 * 本月行存在时以本月行为准；否则沿用最近历史行的考核配置；再否则系统默认。
 */
function resolveEffectiveStaff(currentRow, latestRow) {
  const amount = resolveStaffAmountTarget(currentRow, latestRow);
  const src = currentRow || latestRow || null;
  return {
    ...amount,
    assessment_mode: src && ASSESSMENT_MODES.includes(src.assessment_mode) ? src.assessment_mode : 'standard',
    newcomer_since: src?.newcomer_since || null,
    exemption_reason: src?.exemption_reason || null,
    exemption_start_month: src?.exemption_start_month || null,
    exemption_end_month: src?.exemption_end_month || null,
    exempt_from_reward: src ? Number(src.exempt_from_reward ?? 1) : 1,
    include_in_store_total: src ? Number(src.include_in_store_total ?? 1) : 1,
  };
}

/**
 * 门店 rollup：对纳入汇总（include_in_store_total != 0）的成员生效金额求和。
 * 入参行可含 sales_amount_target 或 amount 字段。
 * @param {Array<object>} rows
 * @returns {number}
 */
function sumIncludedTargets(rows) {
  if (!Array.isArray(rows)) return 0;
  const total = rows.reduce((sum, row) => {
    if (!row) return sum;
    if (Number(row.include_in_store_total ?? 1) === 0) return sum;
    const value = row.amount !== undefined ? row.amount : row.sales_amount_target;
    return sum + (Number(value) || 0);
  }, 0);
  return round2(total);
}

/**
 * 豁免月份是否生效：区间 [start, end]，end 为空表示长期有效；YYYY-MM 可按字符串比较。
 * 若行内无任何豁免区间字段，返回 false。
 */
function isExemptMonth(row, month) {
  if (!row || !isValidMonth(month)) return false;
  const start = row.exemption_start_month || row.start_month || null;
  const end = row.exemption_end_month || row.end_month || null;
  if (!start && !end) return false;
  if (start && month < start) return false;
  if (end && month > end) return false;
  return true;
}

/**
 * 绩效奖励资格（金额门槛；单位与 actual/target 一致，按分四舍五入比较）。
 *
 * @param {object} input
 * @param {number} input.actual                 当月实际成交额
 * @param {number} input.target                 生效个人/门店金额指标
 * @param {string} [input.mode='standard']      standard/newcomer/exempt
 * @param {number|boolean} [input.exemptFromReward=1] 豁免配置：1=豁免绩效奖励与未达标惩罚
 * @param {boolean} [input.exempt]              豁免区间是否命中（缺省时 mode==='exempt' 视为命中）
 * @returns {{eligible:boolean, status:string, reason:string|null, target:number, actual:number}}
 */
function performanceEligibility({
  actual, target, mode = 'standard', exemptFromReward = 1, exempt,
} = {}) {
  const actualValue = round2(actual);
  const targetValue = round2(target);
  const isExempt = exempt === undefined ? mode === 'exempt' : Boolean(exempt);

  if (isExempt) {
    if (Number(exemptFromReward ?? 1) === 1) {
      return {
        eligible: false, status: 'exempt', reason: 'exempt_from_reward',
        target: targetValue, actual: actualValue,
      };
    }
    const met = targetValue > 0 ? actualValue >= targetValue : true;
    return {
      eligible: met,
      status: 'exempt',
      reason: met ? 'target_achieved' : 'exempt_below_target',
      target: targetValue,
      actual: actualValue,
    };
  }

  const met = targetValue > 0 ? actualValue >= targetValue : actualValue >= 0;
  return {
    eligible: met,
    status: met ? 'achieved' : 'miss',
    reason: met ? 'target_achieved' : 'below_target',
    target: targetValue,
    actual: actualValue,
  };
}

/**
 * 连续未达标月数 → 案例阶段。
 * @param {number} count 连续未达标月数
 * @param {string} [currentStage] 当前阶段（count<=0 时保留）
 * @param {boolean} [assistanceFailed] 是否已明确记录「帮扶无效」
 * @returns {string} warning/review/assistance/recovery_ready
 */
function stageForStreak(count, currentStage = null, assistanceFailed = false) {
  const n = Number(count) || 0;
  if (assistanceFailed && n >= 3) return STAGES.RECOVERY_READY;
  if (n >= 3) return STAGES.ASSISTANCE;
  if (n === 2) return STAGES.REVIEW;
  if (n === 1) return STAGES.WARNING;
  return currentStage || STAGES.WARNING;
}

/**
 * 新月度评估的连续计数（幂等 + 断月重置）。
 * @param {number} currentCount       案例当前 consecutive_miss_count
 * @param {string|null} lastEvaluated 案例 last_evaluated_month
 * @param {string} month              本次评估月份
 * @returns {number} 本次未达标后的连续月数
 */
function nextMissCount(currentCount, lastEvaluated, month) {
  if (!lastEvaluated) return 1;
  if (lastEvaluated === month) return Number(currentCount) || 1;
  if (isImmediatelyPreviousMonth(lastEvaluated, month)) return (Number(currentCount) || 0) + 1;
  // 中间有断月（含案例多月未评估），连续计数重新开始
  return 1;
}

module.exports = {
  DEFAULT_SALES_AMOUNT_TARGET,
  ASSESSMENT_MODES,
  STAGES,
  CASE_STATUSES,
  round2,
  isValidMonth,
  previousMonth,
  isImmediatelyPreviousMonth,
  resolveStaffAmountTarget,
  resolveEffectiveStaff,
  sumIncludedTargets,
  isExemptMonth,
  performanceEligibility,
  stageForStreak,
  nextMissCount,
};
