'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const orgchart = require('../../src/orgchart/service');

function scopeOnlyDb() {
  return {
    async query(sql) {
      if (sql.includes('FROM stores')) return [[{ id: 3, code: 'S3', name: 'Store 3' }]];
      if (sql.includes('FROM user_stores')) return [[{ store_id: 3 }]];
      throw new Error('scope-passed-stop');
    },
  };
}

test('门店销售 Kanban 向电气/结构工程师、施工队长和店员开放', () => {
  for (const role of [
    'admin', 'store_manager', 'store_clerk',
    'electrical_engineer', 'structural_engineer', 'construction_captain',
  ]) {
    assert.equal(orgchart.KANBAN_ROLES.includes(role), true);
  }
});

test('电气工程师通过 Kanban 角色与门店范围校验', async () => {
  await assert.rejects(
    orgchart.kanbanOverview(scopeOnlyDb(), { id: 21, role: 'electrical_engineer', store_id: 3 }, {}),
    /scope-passed-stop/
  );
});

test('结构工程师通过 Kanban 角色与门店范围校验', async () => {
  await assert.rejects(
    orgchart.kanbanOverview(scopeOnlyDb(), { id: 22, role: 'structural_engineer', store_id: 3 }, {}),
    /scope-passed-stop/
  );
});

test('无关角色仍被 Kanban 入口拒绝', async () => {
  await assert.rejects(
    orgchart.kanbanOverview(null, { id: 99, role: 'supplier', store_id: 3 }, {}),
    (error) => error.status === 403 && error.message === 'forbidden'
  );
});
