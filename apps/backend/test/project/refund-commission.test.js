'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const { computeRefundReversalState } = require('../../src/project/commission-service');

// 构造一条活跃订单提成记录（金额单位与 commission_records 一致：2 位金额 / 3 位当量）
function record(over = {}) {
  return {
    id: 1,
    order_id: 1001,
    status: 'active',
    rule_month: '2026-12',
    store_id: 3,
    provider_user_id: 68,
    provider_user_name: '销售A',
    owner_user_id: 69,
    owner_user_name: '店长B',
    provider_amount: 4,
    owner_amount: 21,
    provider_credit: 0.16,
    owner_credit: 0.84,
    ...over,
  };
}

test('退款冲正：全额退款 → reversed 且 delta 为剩余提成/当量的全额负数', () => {
  const r = computeRefundReversalState(record(), {
    refundAmount: 1000, refundedTotal: 1000, orderTotal: 1000,
  });
  assert.equal(r.full, true);
  assert.equal(r.next.status, 'reversed');
  assert.equal(r.delta.provider_amount, -4);
  assert.equal(r.delta.owner_amount, -21);
  assert.equal(r.delta.provider_credit, -0.16);
  assert.equal(r.delta.owner_credit, -0.84);
});

test('退款冲正：单次部分退款 50% → 金额与成交当量同步减半，delta 为负向增量', () => {
  const r = computeRefundReversalState(record(), {
    refundAmount: 500, refundedTotal: 500, orderTotal: 1000,
  });
  assert.equal(r.full, false);
  assert.equal(r.next.status, 'active');
  assert.equal(r.next.provider_amount, 2);
  assert.equal(r.next.owner_amount, 10.5);
  assert.equal(r.next.provider_credit, 0.08);
  assert.equal(r.next.owner_credit, 0.42);
  assert.equal(r.delta.provider_amount, -2);
  assert.equal(r.delta.owner_amount, -10.5);
  assert.equal(r.delta.provider_credit, -0.08);
  assert.equal(r.delta.owner_credit, -0.42);
});

test('退款冲正：多次部分退款累计 50% → 最终剩余与累计 delta 之和等于一次性减半', () => {
  // 第一次退 300（累计 300）：ratio = 300/1000
  const first = computeRefundReversalState(record(), {
    refundAmount: 300, refundedTotal: 300, orderTotal: 1000,
  });
  assert.equal(first.next.provider_amount, 2.8);
  assert.equal(first.next.owner_amount, 14.7);

  // 模拟未锁账路径把 next 落库为新的记录状态
  const afterFirst = record({ ...first.next });

  // 第二次退 200（累计 500）：ratio = 200/(1000-300)
  const second = computeRefundReversalState(afterFirst, {
    refundAmount: 200, refundedTotal: 500, orderTotal: 1000,
  });
  assert.equal(second.next.provider_amount, 2);
  assert.equal(second.next.owner_amount, 10.5);
  assert.equal(second.next.provider_credit, 0.08);
  assert.equal(second.next.owner_credit, 0.42);

  // 两次 delta 累计 = 初始 - 最终（即合计冲减 50%）
  const sumProviderDelta = Math.round((first.delta.provider_amount + second.delta.provider_amount) * 100) / 100;
  const sumOwnerDelta = Math.round((first.delta.owner_amount + second.delta.owner_amount) * 100) / 100;
  assert.equal(sumProviderDelta, -2);
  assert.equal(sumOwnerDelta, -10.5);
});

test('退款冲正：非 active 记录或退款金额为 0 → 不产生冲正', () => {
  assert.equal(
    computeRefundReversalState(record({ status: 'reversed' }), { refundAmount: 100, refundedTotal: 100, orderTotal: 1000 }),
    null
  );
  assert.equal(
    computeRefundReversalState(record(), { refundAmount: 0, refundedTotal: 0, orderTotal: 1000 }),
    null
  );
});
