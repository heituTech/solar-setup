'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const authService = require('../../src/auth/service');

test('工程师与施工队长均属于多门店服务角色', () => {
  assert.deepEqual(authService.ENGINEER_ROLES, [
    'electrical_engineer',
    'structural_engineer',
    'construction_captain',
  ]);
  for (const role of ['electrical_engineer', 'structural_engineer', 'construction_captain']) {
    assert.equal(authService.ENGINEER_ROLES.includes(role), true);
  }
});
