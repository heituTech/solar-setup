'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const policy = require('../../src/order-simulator/policy');
const lifecycle = require('../../src/order-simulator/lifecycle');

const admin = { id: 1, role: 'admin', store_id: null };
const manager = { id: 2, role: 'store_manager', store_id: 3 };
const engineer = { id: 4, role: 'electrical_engineer', store_id: 3 };
const structural = { id: 5, role: 'structural_engineer', store_id: 3 };
const clerk = { id: 6, role: 'store_clerk', store_id: 3 };
const otherManager = { id: 7, role: 'store_manager', store_id: 9 };

const ownRow = { id: 101, store_id: 3, created_by: engineer.id, status: 'active' };
const managerRow = { id: 102, store_id: 3, created_by: manager.id, status: 'active' };
const otherStoreRow = { id: 103, store_id: 9, created_by: otherManager.id, status: 'active' };
const clerkOwnRow = { id: 104, store_id: 3, created_by: clerk.id, status: 'active' };

test('订单模拟新增权限：admin/店长/店员/电气/结构工程师可创建', () => {
  for (const user of [admin, manager, engineer, structural, clerk]) {
    assert.equal(policy.canCreateSimulation(user), true);
    assert.doesNotThrow(() => policy.assertCreateSimulation(user));
  }
  assert.throws(() => policy.assertCreateSimulation(null), /unauthorized/);
});

test('订单模拟读取权限：同门店只读角色可见，跨店被拒', () => {
  for (const user of [admin, manager, engineer, structural, clerk]) {
    assert.equal(policy.canReadSimulation(user, ownRow), true);
  }
  assert.equal(policy.canReadSimulation(otherManager, ownRow), false);
  assert.throws(() => policy.assertReadSimulation(otherManager, ownRow), /order_simulation_permission_denied/);
});

test('订单模拟编辑/删除：店长管本店，工程师/店员仅本人，非本人或跨店被拒', () => {
  assert.equal(policy.canUpdateSimulation(admin, ownRow), true);
  assert.equal(policy.canUpdateSimulation(manager, ownRow), true);
  assert.equal(policy.canUpdateSimulation(engineer, ownRow), true);
  assert.equal(policy.canUpdateSimulation(structural, { ...ownRow, created_by: structural.id }), true);
  assert.equal(policy.canUpdateSimulation(clerk, clerkOwnRow), true);
  // 非本人 / 跨店不可写
  assert.equal(policy.canUpdateSimulation(engineer, managerRow), false);
  assert.equal(policy.canUpdateSimulation(clerk, managerRow), false);
  assert.equal(policy.canUpdateSimulation(clerk, otherStoreRow), false);
  assert.equal(policy.canUpdateSimulation(otherManager, ownRow), false);

  assert.doesNotThrow(() => policy.assertUpdateSimulation(engineer, ownRow, 'update'));
  assert.doesNotThrow(() => policy.assertUpdateSimulation(clerk, clerkOwnRow, 'update'));
  assert.doesNotThrow(() => policy.assertDeleteSimulation(clerk, clerkOwnRow, 'delete'));
  assert.throws(() => policy.assertUpdateSimulation(engineer, managerRow, 'update'), /order_simulation_permission_denied/);
  assert.throws(() => policy.assertUpdateSimulation(clerk, managerRow, 'update'), /order_simulation_permission_denied/);
});

test('订单模拟延期：创建人即使是历史店员也可响应本人提醒，非创建工程师不可', () => {
  assert.equal(policy.canExtendSimulation(clerk, clerkOwnRow), true);
  assert.equal(policy.canExtendSimulation(engineer, ownRow), true);
  assert.equal(policy.canExtendSimulation(engineer, managerRow), false);
  assert.equal(policy.canExtendSimulation(manager, managerRow), true);
  assert.equal(policy.canExtendSimulation(admin, otherStoreRow), true);
  assert.doesNotThrow(() => policy.assertExtendSimulation(clerk, clerkOwnRow));
  assert.throws(() => policy.assertExtendSimulation(engineer, managerRow), /order_simulation_permission_denied/);
});

test('订单模拟恢复：仅 admin', () => {
  assert.equal(policy.canRestoreSimulation(admin), true);
  for (const user of [manager, engineer, structural, clerk]) {
    assert.equal(policy.canRestoreSimulation(user), false);
    assert.throws(() => policy.assertRestoreSimulation(user, ownRow, 'restore'), /order_simulation_permission_denied/);
  }
});

test('生命周期策略：第5天提醒、第7天待删除、延期后重置、恢复窗口关闭', () => {
  const created = new Date('2026-12-01T00:00:00.000Z');
  const day4 = new Date('2026-12-05T00:00:00.000Z');
  const day5 = new Date('2026-12-06T00:00:00.000Z');
  const day7 = new Date('2026-12-08T00:00:00.000Z');

  const base = {
    created_at: created,
    remind_at: lifecycle.addDays(created, 5),
    expires_at: lifecycle.addDays(created, 7),
    reminder_sent_at: null,
    status: 'active',
  };
  assert.equal(lifecycle.lifecycleDecision(base, day4), null);
  assert.equal(lifecycle.lifecycleDecision(base, day5), 'remind');
  assert.equal(
    lifecycle.lifecycleDecision({ ...base, reminder_sent_at: day5 }, day7),
    'pending_deletion'
  );

  const extended = {
    ...base,
    reminder_sent_at: day5,
    expires_at: lifecycle.addDays(day7, 7),
  };
  assert.equal(lifecycle.lifecycleDecision(extended, day7), null);

  const pendingWithinWindow = {
    status: 'pending_deletion',
    restore_deadline: new Date('2026-12-15T00:00:00.000Z'),
    recovery_closed_at: null,
  };
  assert.equal(lifecycle.lifecycleDecision(pendingWithinWindow, new Date('2026-12-10T00:00:00Z')), null);
  assert.equal(
    lifecycle.lifecycleDecision(pendingWithinWindow, new Date('2026-12-16T00:00:00Z')),
    'close_recovery'
  );
});

test('生命周期常量符合 5 天提醒、7 天有效、7 天恢复窗口', () => {
  assert.equal(lifecycle.REMINDER_DAY, 5);
  assert.equal(lifecycle.VALID_DAYS, 7);
  assert.equal(lifecycle.RESTORE_WINDOW_DAYS, 7);
  assert.equal(lifecycle.LOCK_NAME, 'solar_order_simulation_lifecycle');
});
