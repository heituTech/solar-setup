'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const {
  pickEffectivePolicy,
  extractRateOverrides,
  referenceDateForMonth,
} = require('../../src/project/commission-rule-policy-service');

const basePolicy = (over = {}) => ({
  id: 1,
  store_id: 3,
  name: 'p',
  rule_type: 'long_term',
  enabled: 1,
  priority: 100,
  effective_start: null,
  effective_end: null,
  ...over,
});

test('无任何策略时返回 null（回退月度规则/默认）', () => {
  assert.equal(pickEffectivePolicy([], '2026-12-24'), null);
  assert.equal(pickEffectivePolicy(undefined, '2026-12-24'), null);
});

test('长期规则作为兜底：无临时规则命中时选启用的长期规则', () => {
  const long = basePolicy({ id: 10, rule_type: 'long_term', priority: 100 });
  const disabled = basePolicy({ id: 11, rule_type: 'long_term', enabled: 0 });
  const picked = pickEffectivePolicy([long, disabled], '2026-12-24');
  assert.equal(picked.id, 10);
});

test('生效中的临时规则优先于长期规则（即使长期 priority 更高）', () => {
  const long = basePolicy({ id: 10, rule_type: 'long_term', priority: 999 });
  const temp = basePolicy({
    id: 20, rule_type: 'temporary', priority: 1,
    effective_start: '2026-12-01', effective_end: '2026-12-31',
    commission_rate: 3.2,
  });
  const picked = pickEffectivePolicy([long, temp], '2026-12-24');
  assert.equal(picked.id, 20);
});

test('临时规则过期后自动回退长期规则', () => {
  const long = basePolicy({ id: 10, rule_type: 'long_term' });
  const expired = basePolicy({
    id: 20, rule_type: 'temporary',
    effective_start: '2026-11-01', effective_end: '2026-11-30',
  });
  const picked = pickEffectivePolicy([long, expired], '2026-12-24');
  assert.equal(picked.id, 10);
});

test('临时规则未到生效日时不命中，回退长期', () => {
  const long = basePolicy({ id: 10, rule_type: 'long_term' });
  const upcoming = basePolicy({
    id: 21, rule_type: 'temporary',
    effective_start: '2027-01-10', effective_end: '2027-02-10',
  });
  assert.equal(pickEffectivePolicy([long, upcoming], '2026-12-24').id, 10);
});

test('临时规则 end 为空表示长期有效；边界日 start/end 当天均命中', () => {
  const openEnded = basePolicy({
    id: 22, rule_type: 'temporary', priority: 50,
    effective_start: '2026-12-01', effective_end: null,
  });
  assert.equal(pickEffectivePolicy([openEnded], '2026-12-01').id, 22);
  assert.equal(pickEffectivePolicy([openEnded], '2027-06-30').id, 22);
  const bounded = basePolicy({ id: 23, rule_type: 'temporary', effective_start: '2026-12-01', effective_end: '2026-12-31' });
  assert.equal(pickEffectivePolicy([bounded], '2026-12-31').id, 23);
  assert.equal(pickEffectivePolicy([bounded], '2026-11-30'), null);
});

test('同类型同优先级时 id 大者优先；priority 大者优先', () => {
  const a = basePolicy({ id: 30, rule_type: 'long_term', priority: 100 });
  const b = basePolicy({ id: 31, rule_type: 'long_term', priority: 100 });
  assert.equal(pickEffectivePolicy([a, b], '2026-12-24').id, 31);
  const c = basePolicy({ id: 32, rule_type: 'long_term', priority: 200 });
  assert.equal(pickEffectivePolicy([a, b, c], '2026-12-24').id, 32);
});

test('停用的临时规则不参与匹配', () => {
  const temp = basePolicy({
    id: 40, rule_type: 'temporary', enabled: 0,
    effective_start: '2026-12-01', effective_end: '2026-12-31',
  });
  assert.equal(pickEffectivePolicy([temp], '2026-12-24'), null);
});

test('extractRateOverrides 仅输出显式配置字段并做数值转换', () => {
  const overrides = extractRateOverrides(basePolicy({
    id: 50, name: '旺季', rule_type: 'temporary',
    commission_rate: '3.50', owner_commission_rate: 2.8, lead_commission_rate: null,
  }));
  assert.equal(overrides.policy_id, 50);
  assert.equal(overrides.policy_type, 'temporary');
  assert.equal(overrides.commission_rate, 3.5);
  assert.equal(overrides.owner_commission_rate, 2.8);
  assert.equal('lead_commission_rate' in overrides, false);
});

test('固定线索奖励下线：fixed_reward 不再进入政策覆盖字段', () => {
  const overrides = extractRateOverrides(basePolicy({
    id: 60,
    mode: 'split',
    fixed_reward: 5, // 历史政策行可能残留该列值
    commission_rate: 2.5,
    provider_share_pct: 16,
  }));
  assert.equal('fixed_reward' in overrides, false);
  assert.equal(overrides.mode, 'split');
  assert.equal(overrides.commission_rate, 2.5);
  assert.equal(overrides.provider_share_pct, 16);
});

test('固定线索奖励下线：历史政策行 mode=fixed 在覆盖层归一为 split', () => {
  const overrides = extractRateOverrides(basePolicy({ id: 61, mode: 'fixed', fixed_reward: 8 }));
  assert.equal(overrides.mode, 'split');
  assert.equal('fixed_reward' in overrides, false);
});

test('referenceDateForMonth：当月取今天，历史月取月末', () => {
  const ref = new Date(2026, 11, 24, 10, 0, 0); // 2026-12-24 本地
  assert.equal(referenceDateForMonth('2026-12', ref), '2026-12-24');
  assert.equal(referenceDateForMonth('2026-11', ref), '2026-11-30');
  assert.equal(referenceDateForMonth('2026-02', ref), '2026-02-28');
});
