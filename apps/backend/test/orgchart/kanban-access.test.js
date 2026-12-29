'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const orgchart = require('../../src/orgchart/service');

test('电气工程师和结构工程师无权访问门店销售 Kanban 聚合接口', async () => {
  for (const role of ['electrical_engineer', 'structural_engineer']) {
    await assert.rejects(
      orgchart.kanbanOverview(null, { id: 1, role, store_id: 3 }, {}),
      (error) => error.status === 403 && error.message === 'forbidden'
    );
  }
});

test('门店销售 Kanban 仍向店员和施工队长角色开放到后续数据范围校验', async () => {
  // 这两个角色不应在 KANBAN_ROLES 入口被拒；db=null 时会在后续查询阶段失败。
  for (const role of ['store_clerk', 'construction_captain']) {
    await assert.rejects(
      orgchart.kanbanOverview(null, { id: 2, role, store_id: 3 }, {}),
      (error) => error.message !== 'forbidden' && error.status !== 403
    );
  }
});
