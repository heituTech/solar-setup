'use strict';

/**
 * 收款自动结清门禁与异常结清标记测试（2026-12 P3）。
 * 运行：node --test apps/backend/test/project/settlement-rules.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const rules = require(path.join(__dirname, '..', '..', 'src', 'project', 'settlement-rules'));

test('自动结清：必须有 passed 验收且项目进入 accepted/grid_connected', () => {
  assert.deepEqual(
    rules.canAutoSettleAfterReceipt({ projectStatus: 'grid_connected', acceptancePassed: true }),
    { allowed: true, reason: null },
  );
  assert.equal(
    rules.canAutoSettleAfterReceipt({ projectStatus: 'accepted', acceptancePassed: true }).allowed,
    true,
  );
});

test('自动结清：未验收（含未施工项目 quoted/contracted）被拦截', () => {
  for (const status of ['created', 'surveying', 'surveyed', 'quoted', 'contracted', 'constructing']) {
    const result = rules.canAutoSettleAfterReceipt({ projectStatus: status, acceptancePassed: false });
    assert.equal(result.allowed, false, status);
    assert.equal(result.reason, 'acceptance_required_for_settlement', status);
  }
  // 有验收记录但项目状态尚未进入验收态，同样不放行
  assert.equal(
    rules.canAutoSettleAfterReceipt({ projectStatus: 'contracted', acceptancePassed: true }).allowed,
    false,
  );
});

test('自动结清：已 settled 幂等不重复结清', () => {
  const result = rules.canAutoSettleAfterReceipt({ projectStatus: 'settled', acceptancePassed: true });
  assert.equal(result.allowed, false);
  assert.equal(result.reason, 'already_settled');
});

test('异常结清标记：settled 且无 passed 验收 = 异常；其余正常', () => {
  assert.equal(rules.isSettlementAnomaly({ projectStatus: 'settled', acceptancePassed: false }), true);
  assert.equal(rules.isSettlementAnomaly({ projectStatus: 'settled', acceptancePassed: true }), false);
  assert.equal(rules.isSettlementAnomaly({ projectStatus: 'grid_connected', acceptancePassed: false }), false);
});
