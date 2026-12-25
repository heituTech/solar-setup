'use strict';

/**
 * 售后工单默认负责人规则测试（2026-12 D3）。
 * 运行：node --test apps/backend/test/aftersales/default-owner.test.js
 */

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const { resolveDefaultTicketOwner } = require(
  path.join(__dirname, '..', '..', 'src', 'aftersales', 'ticket-owner-rules'),
);

const uid14 = { id: 14, name: 'Zhang Mincan' };
const uid69 = { id: 69, name: 'E2E测试店长' };

test('优先级1：显式指定负责人最先生效', () => {
  const owner = resolveDefaultTicketOwner({
    explicitOwner: uid69,
    creator: { id: 68, name: 'test.sales', role: 'store_clerk', storeMatch: true },
    earliestManager: uid14,
  });
  assert.deepEqual(owner, { id: 69, name: 'E2E测试店长', source: 'explicit' });
});

test('优先级2：店长创建且归属本门店 → 默认创建人本人（测试店长自建单不落入 uid14）', () => {
  const owner = resolveDefaultTicketOwner({
    explicitOwner: null,
    creator: { id: 69, name: 'E2E测试店长', role: 'store_manager', storeMatch: true },
    earliestManager: uid14,
  });
  assert.equal(owner.id, 69);
  assert.equal(owner.source, 'creator_manager');
});

test('店员建单：不命中创建店长规则，回退最早在职店长（历史口径）', () => {
  const owner = resolveDefaultTicketOwner({
    explicitOwner: null,
    creator: { id: 68, name: 'test.sales', role: 'store_clerk', storeMatch: true },
    earliestManager: uid14,
  });
  assert.equal(owner.id, 14);
  assert.equal(owner.source, 'earliest_manager_fallback');
});

test('跨店店长（storeMatch=false）不默认归属本人，回退兜底', () => {
  const owner = resolveDefaultTicketOwner({
    explicitOwner: null,
    creator: { id: 77, name: 'Other Manager', role: 'store_manager', storeMatch: false },
    earliestManager: uid14,
  });
  assert.equal(owner.id, 14);
});

test('门店无任何店长且无显式负责人 → null（通知层 admin 兜底）', () => {
  assert.equal(resolveDefaultTicketOwner({
    explicitOwner: null,
    creator: { id: 68, role: 'store_clerk', storeMatch: true },
    earliestManager: null,
  }), null);
});
