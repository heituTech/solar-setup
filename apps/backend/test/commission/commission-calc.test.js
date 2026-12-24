'use strict';

/**
 * 提成 v2 计算核心全量边界测试（纯函数，无 DB 依赖）。
 * 运行：node --test apps/backend/test/commission/commission-calc.test.js
 *
 * 覆盖需求场景：
 *  - 商机 1 个项目订单 + N 个零售订单组合
 *  - 商机归属人 / 线索归属人 / 店长三类角色独立计算
 *  - 月度门店实际到账金额统计口径
 *  - 边界：零金额、多单叠加舍入、跨月订单、作废/取消/草稿/部分退款/全额退款
 *  - 规则比例修改前后结果独立（历史快照不可变的计算层保证）
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  round2,
  orderEffectiveAmount,
  computeProspectSettlement,
  computeManagerCommission,
  buildRuleSnapshot,
  DEFAULT_OWNER_RATE,
  DEFAULT_LEAD_RATE,
  DEFAULT_MANAGER_RECEIPT_RATE,
} = require('../../src/project/commission-calc');

const RULE = { rule_month: '2026-12', owner_commission_rate: 2.1, lead_commission_rate: 0.4 };
const OWNER = { id: 7, prospect_no: 'PR000007', owner_user_id: 11, owner_user_name: '店长A' };
const LEAD = { id: 70, provider_user_id: 22, provider_user_name: '销售B' };

function order(overrides) {
  return {
    order_id: 1, order_no: 'SO-1', order_kind: 'retail',
    status: 'confirmed', total_amount: 100, refunded_amount: 0,
    ...overrides,
  };
}

function settle(orders, rule = RULE, prospect = OWNER, lead = LEAD) {
  return computeProspectSettlement({ prospect, lead, orders, rule });
}

test('默认比例常量与业务口径一致（商机 2.1% / 线索 0.4% / 店长 2.5%）', () => {
  assert.equal(DEFAULT_OWNER_RATE, 2.1);
  assert.equal(DEFAULT_LEAD_RATE, 0.4);
  assert.equal(DEFAULT_MANAGER_RECEIPT_RATE, 2.5);
});

test('订单有效金额：作废/cancelled 整单排除', () => {
  assert.deepEqual(orderEffectiveAmount(order({ status: 'cancelled', total_amount: 999 })),
    { effective: 0, refunded: 0, excluded: true, reason: 'order_cancelled' });
});

test('订单有效金额：草稿 draft（未确认）不计提', () => {
  const r = orderEffectiveAmount(order({ status: 'draft', total_amount: 999 }));
  assert.equal(r.effective, 0);
  assert.equal(r.excluded, true);
  assert.equal(r.reason, 'order_draft_unconfirmed');
});

test('订单有效金额：已确认无退款全额计入', () => {
  const r = orderEffectiveAmount(order({ total_amount: 1234.56 }));
  assert.equal(r.effective, 1234.56);
  assert.equal(r.excluded, false);
  assert.equal(r.reason, null);
});

test('订单有效金额：部分退款按余额计入', () => {
  const r = orderEffectiveAmount(order({ total_amount: 800, refunded_amount: 200 }));
  assert.equal(r.refunded, 200);
  assert.equal(r.effective, 600);
  assert.equal(r.reason, 'partial_refund');
});

test('订单有效金额：全额退款计 0 并标记 fully_refunded', () => {
  const r = orderEffectiveAmount(order({ total_amount: 500, refunded_amount: 500 }));
  assert.equal(r.effective, 0);
  assert.equal(r.excluded, true);
  assert.equal(r.reason, 'fully_refunded');
});

test('订单有效金额：退款额超过总额时钳制到总额，不产生负数', () => {
  const r = orderEffectiveAmount(order({ total_amount: 300, refunded_amount: 350 }));
  assert.equal(r.refunded, 300);
  assert.equal(r.effective, 0);
});

test('场景1：1 个项目订单 + 2 个零售订单聚合，两类提成独立计算', () => {
  const result = settle([
    order({ order_id: 1, order_no: 'PJ-1', order_kind: 'project', total_amount: 1000 }),
    order({ order_id: 2, order_no: 'RT-2', order_kind: 'retail', total_amount: 500 }),
    order({ order_id: 3, order_no: 'RT-3', order_kind: 'retail', total_amount: 300 }),
  ]);
  assert.equal(result.counts.order_count, 3);
  assert.equal(result.counts.project_order_count, 1);
  assert.equal(result.counts.retail_order_count, 2);
  assert.equal(result.totals.gross_amount, 1800);
  // 1800 × 2.1% = 37.80
  assert.equal(result.owner.amount, 37.8);
  assert.equal(result.owner.user_id, 11);
  // 1800 × 0.4% = 7.20
  assert.equal(result.lead.amount, 7.2);
  assert.equal(result.lead.user_id, 22);
  assert.equal(result.lead.eligible, true);
  // 两笔相互独立，合计 45.00
  assert.equal(round2(result.owner.amount + result.lead.amount), 45);
});

test('场景2：商机归属人与线索归属人完全隔离——线索缺失不影响商机提成', () => {
  const orders = [order({ total_amount: 1000 })];
  const withLead = settle(orders);
  const noLead = settle(orders, RULE, OWNER, null);
  assert.equal(withLead.owner.amount, 21);
  assert.equal(noLead.owner.amount, 21);
  assert.equal(noLead.lead.amount, 0);
  assert.equal(noLead.lead.eligible, false);
  assert.equal(noLead.lead.user_id, null);
});

test('场景3：同一人同时是商机归属人和线索归属人时，两笔独立提成仍分别计算', () => {
  const samePersonOwner = { ...OWNER, owner_user_id: 22, owner_user_name: '销售B' };
  const result = settle([order({ total_amount: 1000 })], RULE, samePersonOwner, LEAD);
  assert.equal(result.owner.user_id, 22);
  assert.equal(result.lead.user_id, 22);
  assert.equal(result.owner.amount, 21);
  assert.equal(result.lead.amount, 4);
  assert.equal(round2(result.owner.amount + result.lead.amount), 25);
});

test('场景4：零金额订单不影响合计与计数', () => {
  const result = settle([
    order({ order_id: 1, total_amount: 0 }),
    order({ order_id: 2, total_amount: 0, refunded_amount: 0 }),
    order({ order_id: 3, total_amount: 1000 }),
  ]);
  assert.equal(result.totals.gross_amount, 1000);
  assert.equal(result.owner.amount, 21);
  assert.equal(result.lead.amount, 4);
});

test('场景5：多订单叠加的分位舍入（99.99 × 2.1% = 2.10）', () => {
  const result = settle([
    order({ order_id: 1, total_amount: 33.33 }),
    order({ order_id: 2, total_amount: 33.33 }),
    order({ order_id: 3, total_amount: 33.33 }),
  ]);
  assert.equal(result.totals.gross_amount, 99.99);
  assert.equal(result.owner.amount, 2.1);
  assert.equal(result.lead.amount, 0.4);
});

test('场景6：跨月订单（不同创建/确认月份）在同一商机结算中全部计入', () => {
  // 计算层按商机聚合，不按订单月份切片；月份归属由结算单 rule_month 决定
  const result = settle([
    order({ order_id: 1, total_amount: 400, created_at: '2026-10-05', confirmed_at: '2026-10-06' }),
    order({ order_id: 2, total_amount: 600, created_at: '2026-11-20', confirmed_at: '2026-11-21' }),
    order({ order_id: 3, total_amount: 800, created_at: '2026-12-02', confirmed_at: '2026-12-03' }),
  ], { ...RULE, rule_month: '2026-12' });
  assert.equal(result.totals.gross_amount, 1800);
  assert.equal(result.owner.amount, 37.8);
  assert.equal(result.calc_log.rule_month, '2026-12');
});

test('场景7：作废 + 部分退款 + 正常订单混合，口径准确', () => {
  const result = settle([
    order({ order_id: 1, order_kind: 'project', total_amount: 2000, status: 'cancelled' }),
    order({ order_id: 2, order_kind: 'retail', total_amount: 800, refunded_amount: 200 }),
    order({ order_id: 3, order_kind: 'retail', total_amount: 400 }),
  ]);
  // 0 + 600 + 400
  assert.equal(result.totals.gross_amount, 1000);
  assert.equal(result.totals.refunded_sum, 200);
  assert.equal(result.totals.excluded_amount, 2200); // 2000 作废 + 200 退款（3200 总额 - 1000 有效）
  assert.equal(result.owner.amount, 21);
  assert.equal(result.lead.amount, 4);
  const cancelledLine = result.order_lines.find((l) => l.order_id === 1);
  assert.equal(cancelledLine.exclude_reason, 'order_cancelled');
  const refundLine = result.order_lines.find((l) => l.order_id === 2);
  assert.equal(refundLine.exclude_reason, 'partial_refund');
});

test('场景8：全部订单作废/退款时提成均为 0，且不产生负金额', () => {
  const result = settle([
    order({ order_id: 1, total_amount: 500, status: 'cancelled' }),
    order({ order_id: 2, total_amount: 300, refunded_amount: 300 }),
  ]);
  assert.equal(result.totals.gross_amount, 0);
  assert.equal(result.owner.amount, 0);
  assert.equal(result.lead.amount, 0);
});

test('场景9：比例为 0 时两类提成为 0（管理员可配置停用）', () => {
  const result = settle([order({ total_amount: 1000 })],
    { rule_month: '2026-12', owner_commission_rate: 0, lead_commission_rate: 0 });
  assert.equal(result.owner.amount, 0);
  assert.equal(result.lead.amount, 0);
  assert.equal(result.owner.rate, 0);
});

test('场景10：规则比例修改前后，同一数据按各自规则得到不同结果且旧结果不变', () => {
  const orders = [order({ total_amount: 10000 })];
  const before = settle(orders, { rule_month: '2026-12', owner_commission_rate: 2.1, lead_commission_rate: 0.4 });
  assert.equal(before.owner.amount, 210);
  assert.equal(before.lead.amount, 40);
  // 管理员次月把比例调整为 3% / 1%
  const after = settle(orders, { rule_month: '2027-01', owner_commission_rate: 3, lead_commission_rate: 1 });
  assert.equal(after.owner.amount, 300);
  assert.equal(after.lead.amount, 100);
  // 历史结算对象保持原结果（快照不可变的计算层保证）
  assert.equal(before.owner.amount, 210);
  assert.equal(before.lead.amount, 40);
  assert.equal(before.calc_log.rule_month, '2026-12');
  assert.equal(after.calc_log.rule_month, '2027-01');
});

test('场景11：计算日志完整记录输入、分步中间值与最终结果（可审计）', () => {
  const result = settle([order({ total_amount: 1000 })]);
  const steps = result.calc_log.steps.map((s) => s.step);
  assert.deepEqual(steps, [
    'load_rule',
    'order_effective_amounts',
    'sum_effective_base',
    'calc_owner_commission',
    'calc_lead_commission',
  ]);
  const ownerStep = result.calc_log.steps.find((s) => s.step === 'calc_owner_commission');
  assert.equal(ownerStep.formula, '1000 × 2.1%');
  assert.equal(ownerStep.result, 21);
  assert.equal(result.calc_log.final.owner_amount, 21);
  assert.ok(result.calc_log.computed_at);
});

test('规则快照包含全部比例与版本字段，供永久留存', () => {
  const snap = buildRuleSnapshot({
    rule_month: '2026-12', commission_rate: 2.5, provider_share_pct: 16,
    team_commission_rate: 1, owner_commission_rate: 2.1, lead_commission_rate: 0.4,
    manager_receipt_rate: 2.5, updated_by: 1, updated_by_name: 'admin',
  });
  assert.equal(snap.owner_commission_rate, 2.1);
  assert.equal(snap.lead_commission_rate, 0.4);
  assert.equal(snap.manager_receipt_rate, 2.5);
  assert.ok(snap.snapshot_at);
});

// ---- 店长到账提成 ----

test('店长提成：当月已确认收款合计 × 2.5%', () => {
  const r = computeManagerCommission({
    rule_month: '2026-12',
    receipts: [{ amount: 1000 }, { amount: 250.5 }, { amount: 49.5 }],
  });
  assert.equal(r.receipt_count, 3);
  assert.equal(r.receipt_total, 1300);
  assert.equal(r.rate, 2.5);
  assert.equal(r.commission_amount, 32.5);
});

test('店长提成：无收款时为 0', () => {
  const r = computeManagerCommission({ rule_month: '2026-12', receipts: [] });
  assert.equal(r.receipt_count, 0);
  assert.equal(r.receipt_total, 0);
  assert.equal(r.commission_amount, 0);
});

test('店长提成：自定义比例即时生效（3%）', () => {
  const r = computeManagerCommission({ rule_month: '2026-12', rate: 3, receipts: [{ amount: 10000 }] });
  assert.equal(r.rate, 3);
  assert.equal(r.commission_amount, 300);
});

test('店长提成：退款总额仅作审计列示，不冲减到账提成基数', () => {
  const r = computeManagerCommission({
    rule_month: '2026-12',
    receipts: [{ amount: 1000 }],
    refund_total: 300,
  });
  assert.equal(r.receipt_total, 1000);
  assert.equal(r.refund_total, 300);
  assert.equal(r.commission_amount, 25);
  const refundStep = r.calc_log.steps.find((s) => s.step === 'refunds_for_audit_only');
  assert.equal(refundStep.refund_total, 300);
});

test('店长提成：浮点分位舍入（0.1+0.2=0.30，×2.5%=0.01）', () => {
  const r = computeManagerCommission({ receipts: [{ amount: 0.1 }, { amount: 0.2 }] });
  assert.equal(r.receipt_total, 0.3);
  assert.equal(r.commission_amount, 0.01);
});

test('店长提成：计算日志包含汇总与公式', () => {
  const r = computeManagerCommission({ rule_month: '2026-12', receipts: [{ amount: 2000 }] });
  const sumStep = r.calc_log.steps.find((s) => s.step === 'sum_confirmed_receipts');
  assert.equal(sumStep.receipt_total, 2000);
  const calcStep = r.calc_log.steps.find((s) => s.step === 'calc_manager_commission');
  assert.equal(calcStep.formula, '2000 × 2.5%');
  assert.equal(calcStep.result, 50);
});

test('round2 工具函数处理非法输入', () => {
  assert.equal(round2('abc'), 0);
  assert.equal(round2(null), 0);
  assert.equal(round2(2.345), 2.35);
});
