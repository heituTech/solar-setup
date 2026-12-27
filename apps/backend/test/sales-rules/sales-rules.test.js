'use strict';

/**
 * 2026-12 销售规则全场景测试（纯判定 + 路由注册，无需数据库）。
 * 运行：node --test apps/backend/test/sales-rules/sales-rules.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const rules = require(path.join(__dirname, '..', '..', 'src', 'project', 'sales-rules'));

const manager = { id: 10, name: '王店长', role: 'store_manager', store_id: 1 };
const clerk = { id: 20, name: '李销售', role: 'store_clerk', store_id: 1 };
const clerk2 = { id: 21, name: '赵销售', role: 'store_clerk', store_id: 1 };
const admin = { id: 1, name: '管理员', role: 'admin', store_id: null };

// ---------------------------------------------------------------------------
// 1. 移交：店长自移交审批触发矩阵
// ---------------------------------------------------------------------------
test('移交审批：店长把店员名下对象移交给自己 → 必须 admin 审批', () => {
  assert.equal(rules.isManagerSelfTakeover({
    actor: manager, targetUserId: manager.id, currentOwnerId: clerk.id, currentOwnerRole: 'store_clerk',
  }), true);
});

test('移交审批：店长移交给其他销售 → 普通直移，不触发审批', () => {
  assert.equal(rules.isManagerSelfTakeover({
    actor: manager, targetUserId: clerk2.id, currentOwnerId: clerk.id, currentOwnerRole: 'store_clerk',
  }), false);
});

test('移交审批：操作人是店员/admin → 不触发自移交审批（店员默认无移交权，由路由/授权控制）', () => {
  assert.equal(rules.isManagerSelfTakeover({
    actor: clerk, targetUserId: clerk.id, currentOwnerId: clerk2.id,
  }), false);
  assert.equal(rules.isManagerSelfTakeover({
    actor: admin, targetUserId: manager.id, currentOwnerId: clerk.id,
  }), false);
});

test('移交审批：对象无原归属或已属于目标人 → 不按自移交审批处理', () => {
  assert.equal(rules.isManagerSelfTakeover({
    actor: manager, targetUserId: manager.id, currentOwnerId: null,
  }), false);
  assert.equal(rules.isManagerSelfTakeover({
    actor: manager, targetUserId: manager.id, currentOwnerId: manager.id,
  }), false);
});

test('移交审批：未知原归属角色时保守按强管控触发审批', () => {
  assert.equal(rules.isManagerSelfTakeover({
    actor: manager, targetUserId: manager.id, currentOwnerId: 99, currentOwnerRole: undefined,
  }), true);
});

test('移交目标合法性：仅同门店在职店长/店员', () => {
  assert.equal(rules.isLegalTransferTarget({ id: 2, role: 'store_clerk', store_id: 1, status: 'active' }, 1), true);
  assert.equal(rules.isLegalTransferTarget({ id: 2, role: 'store_manager', store_id: 1, status: 'active' }, 1), true);
  assert.equal(rules.isLegalTransferTarget({ id: 2, role: 'finance', store_id: 1, status: 'active' }, 1), false);
  assert.equal(rules.isLegalTransferTarget({ id: 2, role: 'store_clerk', store_id: 2, status: 'active' }, 1), false);
  assert.equal(rules.isLegalTransferTarget({ id: 2, role: 'store_clerk', store_id: 1, status: 'disabled' }, 1), false);
});

// ---------------------------------------------------------------------------
// 2. 创建项目工单时的商机绑定权限
// ---------------------------------------------------------------------------
const prospectOf = (over = {}) => ({ id: 100, store_id: 1, owner_user_id: clerk.id, ...over });

test('绑定权限：admin 可绑定任意商机', () => {
  assert.deepEqual(rules.canBindProspectOnProjectCreate(admin, prospectOf({ store_id: 9 })), { allowed: true });
});

test('绑定权限：本店店长可绑定本店任意商机，跨店拒绝', () => {
  assert.equal(rules.canBindProspectOnProjectCreate(manager, prospectOf()).allowed, true);
  const cross = rules.canBindProspectOnProjectCreate(manager, prospectOf({ store_id: 2 }));
  assert.equal(cross.allowed, false);
  assert.equal(cross.code, 'store_forbidden');
});

test('绑定权限：店员仅可绑定本人为 owner 的商机', () => {
  assert.equal(rules.canBindProspectOnProjectCreate(clerk, prospectOf({ owner_user_id: clerk.id })).allowed, true);
  const denied = rules.canBindProspectOnProjectCreate(clerk2, prospectOf({ owner_user_id: clerk.id }));
  assert.equal(denied.allowed, false);
  assert.equal(denied.code, 'prospect_bind_forbidden');
});

test('绑定权限：工程师等其他角色无绑定入口', () => {
  const engineer = { id: 30, role: 'electrical_engineer', store_id: 1 };
  assert.equal(rules.canBindProspectOnProjectCreate(engineer, prospectOf()).allowed, false);
});

// ---------------------------------------------------------------------------
// 3. 零售订单禁止绑定商机 + 一商机一项目订单冲突判定
// ---------------------------------------------------------------------------
test('零售订单：携带 prospect_id 即违规，空值合法', () => {
  assert.equal(rules.retailProspectViolation(123).code, 'retail_order_prospect_forbidden');
  assert.equal(rules.retailProspectViolation('123').code, 'retail_order_prospect_forbidden');
  assert.equal(rules.retailProspectViolation(null), null);
  assert.equal(rules.retailProspectViolation(undefined), null);
  assert.equal(rules.retailProspectViolation(''), null);
});

test('商机订单唯一性：仅有效订单冲突，作废单与自身排除', () => {
  const orders = [{ id: 1, status: 'confirmed' }, { id: 2, status: 'cancelled' }];
  assert.equal(rules.findProspectOrderConflict(orders, null).id, 1);
  assert.equal(rules.findProspectOrderConflict(orders, 1), null);
  assert.equal(rules.findProspectOrderConflict([{ id: 2, status: 'cancelled' }], null), null);
});

// ---------------------------------------------------------------------------
// 4. 成交 + 全款闸口
// ---------------------------------------------------------------------------
test('全款闸口：未确认订单不得触发提成', () => {
  const r = rules.isOrderFullyPaid({ status: 'draft', totalAmount: 1000, paidAmount: 1000 });
  assert.equal(r.complete, false);
  assert.equal(r.reason, 'order_not_confirmed');
});

test('全款闸口：已确认但回款不足 → 递延；足额/容差 → 通过', () => {
  const partial = rules.isOrderFullyPaid({ status: 'confirmed', totalAmount: 1000, paidAmount: 600 });
  assert.equal(partial.complete, false);
  assert.equal(partial.reason, 'payment_incomplete');
  const full = rules.isOrderFullyPaid({ status: 'confirmed', totalAmount: 1000, paidAmount: 1000 });
  assert.equal(full.complete, true);
  const tolerance = rules.isOrderFullyPaid({ status: 'confirmed', totalAmount: 1000, paidAmount: 1000.005 });
  assert.equal(tolerance.complete, true);
});

// ---------------------------------------------------------------------------
// 5. 提成资格判定全场景
// ---------------------------------------------------------------------------
const users = new Map([
  [manager.id, manager], [clerk.id, clerk], [clerk2.id, clerk2], [admin.id, admin],
]);

test('提成场景①：零售订单完全不进入个人提成', () => {
  const d = rules.resolveCommissionParties({
    kind: 'retail',
    order: { id: 1, created_by: clerk.id, total_amount: 500 },
    project: null, prospect: null, lead: null, users, paidAmount: 500,
  });
  assert.equal(d.personal, false);
  assert.equal(d.skip_reason, 'retail_team_performance_only');
  assert.equal(d.basis, 500);
});

test('提成场景②：未绑商机的项目工单 → 创建人拿全部个人提成、无线索部分', () => {
  const d = rules.resolveCommissionParties({
    kind: 'project',
    order: { id: 2, created_by: clerk2.id, total_amount: 8000 },
    project: { id: 50, created_by: clerk.id, sales_user_id: clerk2.id },
    prospect: null, lead: null, users, paidAmount: 8000,
  });
  assert.equal(d.mode, 'unbound_project_creator_full');
  assert.deepEqual(d.owner, { id: clerk.id, name: '李销售' });
  assert.equal(d.lead, null);
  assert.equal(d.flags.unbound_project, true);
});

test('提成场景③：绑商机常规单 → 商机归属人=prospect.owner，线索提成归线索归属人 lead.owner（转化操作人仅审计）', () => {
  const d = rules.resolveCommissionParties({
    kind: 'project',
    order: { id: 3, created_by: clerk.id, total_amount: 10000 },
    project: { id: 51, created_by: clerk.id, sales_user_id: clerk.id },
    prospect: {
      id: 100, owner_user_id: clerk2.id, owner_user_name: '赵销售',
      converter_user_id: clerk.id, converter_user_name: '李销售', lead_id: 9,
    },
    lead: { id: 9, owner_user_id: clerk.id, owner_user_name: '李销售' },
    users, paidAmount: 10000,
  });
  assert.equal(d.mode, 'prospect_split');
  assert.deepEqual(d.owner, { id: clerk2.id, name: '赵销售' });
  assert.deepEqual(d.lead, { id: clerk.id, name: '李销售' });
  assert.equal(d.flags.lead_owner_present, true);
  assert.equal(d.flags.converter_recorded, true);
});

test('提成场景④：历史商机无转化人记录 → 线索提成仍归线索负责人', () => {
  const d = rules.resolveCommissionParties({
    kind: 'project',
    order: { id: 4, created_by: clerk.id, total_amount: 1000 },
    project: { id: 52, created_by: clerk.id },
    prospect: { id: 101, owner_user_id: clerk2.id, owner_user_name: '赵销售', lead_id: 10 },
    lead: { id: 10, owner_user_id: clerk.id, owner_user_name: '李销售' },
    users, paidAmount: 1000,
  });
  assert.deepEqual(d.lead, { id: clerk.id, name: '李销售' });
  assert.equal(d.flags.lead_owner_present, true);
  assert.equal(d.flags.converter_recorded, false);
});

test('提成场景⑤：线索归属人与商机归属人为同一人 → 不重复计发线索部分', () => {
  const d = rules.resolveCommissionParties({
    kind: 'project',
    order: { id: 5, created_by: clerk.id, total_amount: 2000 },
    project: { id: 53, created_by: clerk.id },
    prospect: {
      id: 102, owner_user_id: clerk.id, owner_user_name: '李销售',
      converter_user_id: clerk.id, converter_user_name: '李销售', lead_id: 11,
    },
    lead: { id: 11, owner_user_id: clerk.id, owner_user_name: '李销售' },
    users, paidAmount: 2000,
  });
  assert.equal(d.lead, null);
  assert.equal(d.flags.lead_owner_same_person, true);
  assert.deepEqual(d.owner, { id: clerk.id, name: '李销售' });
});

test('提成场景⑥：店长全程独立转化+下单 → 个人提成豁免，仅团队到账提成', () => {
  const d = rules.resolveCommissionParties({
    kind: 'project',
    order: { id: 6, created_by: manager.id, total_amount: 30000 },
    project: { id: 54, created_by: manager.id, sales_user_id: manager.id },
    prospect: {
      id: 103, owner_user_id: manager.id, owner_user_name: '王店长',
      converter_user_id: manager.id, converter_user_name: '王店长', lead_id: 12,
    },
    lead: { id: 12, provider_user_id: manager.id },
    users, paidAmount: 30000,
  });
  assert.equal(d.suppress_personal, true);
  assert.equal(d.skip_reason, 'manager_self_full_flow_team_receipt_only');
  assert.equal(d.flags.manager_self_full_flow, true);
});

test('提成场景⑦：店长转化但订单由店员下单（非全程独立）→ 不豁免', () => {
  const d = rules.resolveCommissionParties({
    kind: 'project',
    order: { id: 7, created_by: clerk.id, total_amount: 30000 },
    project: { id: 55, created_by: clerk.id, sales_user_id: clerk.id },
    prospect: {
      id: 104, owner_user_id: manager.id, owner_user_name: '王店长',
      converter_user_id: manager.id, converter_user_name: '王店长', lead_id: 13,
    },
    lead: { id: 13, provider_user_id: manager.id },
    users, paidAmount: 30000,
  });
  assert.equal(d.suppress_personal, undefined);
  assert.equal(d.flags.manager_self_full_flow, false);
});

test('提成场景⑧：核算基数唯一取实际回款金额（可小于订单总额，如尾款当月回款）', () => {
  const d = rules.resolveCommissionParties({
    kind: 'project',
    order: { id: 8, created_by: clerk.id, total_amount: 10000 },
    project: { id: 56, created_by: clerk.id },
    prospect: { id: 105, owner_user_id: clerk2.id, converter_user_id: clerk.id, lead_id: 14 },
    lead: { id: 14 },
    users, paidAmount: 4500,
  });
  assert.equal(d.basis, 4500);
});

test('提成场景⑨：店长转化无 owner 线索（商机 owner 为空）且店长本人下单 → 仍判定全程独立并豁免', () => {
  const d = rules.resolveCommissionParties({
    kind: 'project',
    order: { id: 9, created_by: manager.id, total_amount: 20000 },
    project: { id: 57, created_by: manager.id, sales_user_id: manager.id },
    prospect: {
      id: 106, owner_user_id: null, owner_user_name: null,
      converter_user_id: manager.id, converter_user_name: '王店长', lead_id: 15,
    },
    lead: { id: 15, provider_user_id: manager.id },
    users, paidAmount: 20000,
  });
  assert.equal(d.suppress_personal, true);
  assert.equal(d.flags.manager_self_full_flow, true);
});

test('提成场景⑩：店长代转化、线索与商机均归属同一销售店员 → 店长不取得线索提成，不豁免', () => {
  const d = rules.resolveCommissionParties({
    kind: 'project',
    order: { id: 10, created_by: manager.id, total_amount: 20000 },
    project: { id: 58, created_by: clerk.id, sales_user_id: manager.id },
    prospect: {
      id: 107, owner_user_id: clerk.id, owner_user_name: '李销售',
      converter_user_id: manager.id, converter_user_name: '王店长', lead_id: 16,
    },
    lead: { id: 16, owner_user_id: clerk.id, owner_user_name: '李销售' },
    users, paidAmount: 20000,
  });
  assert.equal(d.suppress_personal, undefined);
  assert.equal(d.flags.manager_self_full_flow, false);
  assert.deepEqual(d.owner, { id: clerk.id, name: '李销售' });
  // 线索归属人与商机归属人同为李销售 → 线索部分并入其全额，不单独计发
  assert.equal(d.lead, null);
});

test('提成场景⑪：管理员/店长代转化但线索归属人与商机归属人不一致 → 线索提成归 lead.owner，而非转化操作人', () => {
  const d = rules.resolveCommissionParties({
    kind: 'project',
    order: { id: 11, created_by: clerk2.id, total_amount: 20000 },
    project: { id: 59, created_by: clerk2.id, sales_user_id: clerk2.id },
    prospect: {
      id: 108, owner_user_id: clerk2.id, owner_user_name: '赵销售',
      converter_user_id: manager.id, converter_user_name: '王店长', lead_id: 17,
    },
    lead: { id: 17, owner_user_id: clerk.id, owner_user_name: '李销售' },
    users, paidAmount: 20000,
  });
  assert.equal(d.suppress_personal, undefined);
  assert.equal(d.flags.manager_self_full_flow, false);
  assert.deepEqual(d.owner, { id: clerk2.id, name: '赵销售' });
  assert.deepEqual(d.lead, { id: clerk.id, name: '李销售' });
});

// ---------------------------------------------------------------------------
// 6. 路由注册：新接口必须挂载且带默认角色守卫
// ---------------------------------------------------------------------------
test('路由：移交与无商机工单申请接口已注册', () => {
  const registered = [];
  const capture = (method) => (p, ...mw) => registered.push([method, p, mw]);
  const fakeRouter = {
    get: capture('GET'), post: capture('POST'), put: capture('PUT'),
    patch: capture('PATCH'), delete: capture('DELETE'), options: capture('OPTIONS'), head: capture('HEAD'),
  };
  const fakeApp = { auth: async (ctx, next) => next() };
  // 清掉 require 缓存以拿到干净 mount（重复 require 无副作用，这里直接取已加载模块）
  const projectRoutes = require(path.join(__dirname, '..', '..', 'src', 'project', 'routes'));
  projectRoutes.mount(fakeRouter, fakeApp);
  const paths = registered.map(([, p]) => p);
  assert.ok(paths.includes('/pv/api/erp/project/leads/:id/transfer'));
  assert.ok(paths.includes('/pv/api/erp/project/prospects/:id/transfer'));
  assert.ok(paths.includes('/pv/api/erp/project/project-create-requests'));
});
