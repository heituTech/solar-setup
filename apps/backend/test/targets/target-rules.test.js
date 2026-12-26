'use strict';

/**
 * 销售指标/绩效纯规则测试。
 * 运行：node --test apps/backend/test/targets/target-rules.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const rules = require(path.join(__dirname, '..', '..', 'src', 'targets', 'target-rules'));

test('默认个人销售金额指标为 3000 USD', () => {
  assert.equal(rules.DEFAULT_SALES_AMOUNT_TARGET, 3000);
  const resolved = rules.resolveStaffAmountTarget(null, null);
  assert.equal(resolved.amount, 3000);
  assert.equal(resolved.target_source, 'default');
  assert.equal(resolved.carried_from_month, null);
});

test('本月显式记录优先于历史沿用与默认值', () => {
  const current = { target_month: '2026-12', sales_amount_target: 3600, target_source: 'manual' };
  const latest = { target_month: '2026-11', sales_amount_target: 4200 };
  const resolved = rules.resolveStaffAmountTarget(current, latest);
  assert.equal(resolved.amount, 3600);
  assert.equal(resolved.target_source, 'manual');
  assert.equal(resolved.carried_from_month, null);
});

test('无本月记录时沿用最近历史月份值，并标记 carried_forward 与来源月份', () => {
  const latest = { target_month: '2026-11', sales_amount_target: 4200 };
  const resolved = rules.resolveStaffAmountTarget(null, latest);
  assert.equal(resolved.amount, 4200);
  assert.equal(resolved.target_source, 'carried_forward');
  assert.equal(resolved.carried_from_month, '2026-11');
});

test('历史行金额为字符串（DECIMAL）时正确转数值', () => {
  const resolved = rules.resolveStaffAmountTarget(null, {
    target_month: '2026-10', sales_amount_target: '2500.00',
  });
  assert.equal(resolved.amount, 2500);
});

test('sumIncludedTargets 仅汇总 include_in_store_total=1 的成员并保留两位小数', () => {
  const total = rules.sumIncludedTargets([
    { sales_amount_target: 3000, include_in_store_total: 1 },
    { sales_amount_target: 3500, include_in_store_total: 1 },
    { sales_amount_target: 0, include_in_store_total: 1 },
    { sales_amount_target: 9999, include_in_store_total: 0 },
    { amount: 1234.567, include_in_store_total: 1 },
  ]);
  assert.equal(total, 7734.57);
  assert.equal(rules.sumIncludedTargets([]), 0);
  assert.equal(rules.sumIncludedTargets(null), 0);
});

test('isExemptMonth：区间内生效，开始前/结束后失效，end 为空表示长期', () => {
  const bounded = { exemption_start_month: '2026-12', exemption_end_month: '2027-02' };
  assert.equal(rules.isExemptMonth(bounded, '2026-11'), false);
  assert.equal(rules.isExemptMonth(bounded, '2026-12'), true);
  assert.equal(rules.isExemptMonth(bounded, '2027-01'), true);
  assert.equal(rules.isExemptMonth(bounded, '2027-02'), true);
  assert.equal(rules.isExemptMonth(bounded, '2027-03'), false);

  const longTerm = { exemption_start_month: '2027-01', exemption_end_month: null };
  assert.equal(rules.isExemptMonth(longTerm, '2027-12'), true);
  assert.equal(rules.isExemptMonth(longTerm, '2026-12'), false);

  assert.equal(rules.isExemptMonth(null, '2026-12'), false);
  assert.equal(rules.isExemptMonth({}, '2026-12'), false);
});

test('performanceEligibility 达成边界：2999.99 不达标、3000.00 达标、3000.01 达标', () => {
  const below = rules.performanceEligibility({ actual: 2999.99, target: 3000, mode: 'standard' });
  assert.equal(below.eligible, false);
  assert.equal(below.status, 'miss');
  assert.equal(below.reason, 'below_target');

  const exact = rules.performanceEligibility({ actual: 3000, target: 3000, mode: 'standard' });
  assert.equal(exact.eligible, true);
  assert.equal(exact.status, 'achieved');

  const above = rules.performanceEligibility({ actual: 3000.01, target: 3000, mode: 'standard' });
  assert.equal(above.eligible, true);

  // 小数分位四舍五入：2999.999 视为 3000.00
  const rounded = rules.performanceEligibility({ actual: 2999.999, target: 3000, mode: 'standard' });
  assert.equal(rounded.eligible, true);
});

test('performanceEligibility：新人按新人指标判定', () => {
  const result = rules.performanceEligibility({ actual: 2500, target: 2500, mode: 'newcomer' });
  assert.equal(result.eligible, true);
  assert.equal(result.status, 'achieved');
});

test('performanceEligibility：豁免默认排除绩效奖励；配置参与时按金额判定', () => {
  const excluded = rules.performanceEligibility({
    actual: 99999, target: 3000, mode: 'exempt', exemptFromReward: 1,
  });
  assert.equal(excluded.eligible, false);
  assert.equal(excluded.status, 'exempt');
  assert.equal(excluded.reason, 'exempt_from_reward');

  const includedMiss = rules.performanceEligibility({
    actual: 100, target: 3000, mode: 'exempt', exemptFromReward: 0,
  });
  assert.equal(includedMiss.eligible, false);
  assert.equal(includedMiss.status, 'exempt');

  const includedMet = rules.performanceEligibility({
    actual: 3000, target: 3000, mode: 'exempt', exemptFromReward: 0,
  });
  assert.equal(includedMet.eligible, true);
});

test('stageForStreak：1 预警、2 评估、>=3 帮扶、满 3 月且帮扶无效才进入可回收', () => {
  assert.equal(rules.stageForStreak(1), 'warning');
  assert.equal(rules.stageForStreak(2), 'review');
  assert.equal(rules.stageForStreak(3), 'assistance');
  assert.equal(rules.stageForStreak(5), 'assistance');
  assert.equal(rules.stageForStreak(3, 'assistance', true), 'recovery_ready');
  assert.equal(rules.stageForStreak(2, 'review', true), 'review');
  assert.equal(rules.stageForStreak(1, 'warning', true), 'warning');
});

test('nextMissCount：同月幂等不重复递增、紧邻月 +1、断月重置为 1', () => {
  assert.equal(rules.nextMissCount(0, null, '2026-12'), 1);
  assert.equal(rules.nextMissCount(2, '2026-11', '2026-12'), 3);
  // 同一个月重复评估：保持原计数
  assert.equal(rules.nextMissCount(3, '2026-12', '2026-12'), 3);
  // 断月（上次评估是两个月前或更早）：连续计数重新开始
  assert.equal(rules.nextMissCount(4, '2026-10', '2026-12'), 1);
  // 跨年连续性
  assert.equal(rules.nextMissCount(1, '2026-12', '2027-01'), 2);
});

test('previousMonth 跨年正确', () => {
  assert.equal(rules.previousMonth('2026-01'), '2025-12');
  assert.equal(rules.previousMonth('2026-12'), '2026-11');
});
