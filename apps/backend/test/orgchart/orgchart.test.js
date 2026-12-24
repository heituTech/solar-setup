'use strict';

/**
 * 员工信息管理（org-chart）E2E 测试：
 * - 组织架构图：门店簇、跨门店角色、关联连线
 * - 销售数据概览：lead/prospect/order 簇聚合、状态筛选
 * - 权限控制：店长/管理员拖拽调整 owner、越权拦截
 * - 跨门店关联：管理员可更新 user_stores
 */

const test = require('node:test');
const assert = require('node:assert/strict');
process.env.PROCUREMENT_TEST_DB = 'solar_erp_orgchart_test';
const {
  ensureTestDatabase, createTestPool, seedFixtures, truncateProcurementTables,
} = require('../procurement/helpers');

const service = require('../../src/orgchart/service');

let db;
let fx;
let storeManager;
let storeClerk;
let salesPerson1;
let salesPerson2;
let elecUserId;

test.before(async () => {
  await ensureTestDatabase();
  db = createTestPool();
  // 清表避免残留数据干扰
  await db.query('SET FOREIGN_KEY_CHECKS = 0');
  await db.query('TRUNCATE TABLE leads');
  await db.query('TRUNCATE TABLE prospects');
  await db.query('TRUNCATE TABLE user_stores');
  await db.query('TRUNCATE TABLE users');
  await db.query('TRUNCATE TABLE stores');
  await db.query('SET FOREIGN_KEY_CHECKS = 1');
  fx = await seedFixtures(db);

  // 门店
  await db.query("INSERT IGNORE INTO stores (id, code, name, region, status) VALUES (1,'ST001','测试门店A','CN','active')");
  await db.query("INSERT IGNORE INTO stores (id, code, name, region, status) VALUES (2,'ST002','测试门店B','CN','active')");

  // 用户
  const [mgr1] = await db.query("INSERT INTO users (username, password_hash, name, role, status, store_id) VALUES ('mgr1','x','店长A','store_manager','active',1)");
  const [clerk1] = await db.query("INSERT INTO users (username, password_hash, name, role, status, store_id) VALUES ('clerk1','x','销售员甲','store_clerk','active',1)");
  const [clerk2] = await db.query("INSERT INTO users (username, password_hash, name, role, status, store_id) VALUES ('clerk2','x','销售员乙','store_clerk','active',1)");
  const [elec] = await db.query("INSERT INTO users (username, password_hash, name, role, status) VALUES ('elec1','x','电气工程师','electrical_engineer','active')");
  const [captain] = await db.query("INSERT INTO users (username, password_hash, name, role, status) VALUES ('cap1','x','结构Captain','construction_captain','active')");
  elecUserId = elec.insertId;

  storeManager = { id: mgr1.insertId, name: '店长A', role: 'store_manager', store_id: 1 };
  storeClerk = { id: clerk1.insertId, name: '销售员甲', role: 'store_clerk', store_id: 1 };
  salesPerson1 = { id: clerk1.insertId, name: '销售员甲', role: 'store_clerk', store_id: 1 };
  salesPerson2 = { id: clerk2.insertId, name: '销售员乙', role: 'store_clerk', store_id: 1 };

  // 工程师关联门店
  await db.query("INSERT IGNORE INTO user_stores (user_id, store_id) VALUES (?,1)", [elec.insertId]);
  await db.query("INSERT IGNORE INTO user_stores (user_id, store_id) VALUES (?,2)", [elec.insertId]);
  await db.query("INSERT IGNORE INTO user_stores (user_id, store_id) VALUES (?,1)", [captain.insertId]);

  // 线索
  await db.query("INSERT INTO leads (lead_no, contact_name, status, owner_user_id, owner_user_name, store_id) VALUES ('L001','客户甲','new',?, '销售员甲', 1)", [salesPerson1.id]);
  await db.query("INSERT INTO leads (lead_no, contact_name, status, owner_user_id, owner_user_name, store_id) VALUES ('L002','客户乙','claimed',?, '销售员甲', 1)", [salesPerson1.id]);
  await db.query("INSERT INTO leads (lead_no, contact_name, status, owner_user_id, owner_user_name, store_id) VALUES ('L003','客户丙','new',?, '销售员乙', 1)", [salesPerson2.id]);
});

test.after(async () => {
  await db.end();
});

function expectError(promise, code) {
  return assert.rejects(promise, (error) => {
    assert.equal(error.message, code);
    return true;
  });
}

// ---------------- 组织架构图 ----------------

test('orgChart：管理员可见所有门店簇和跨门店角色', async () => {
  const result = await service.orgChart(db, fx.admin);
  assert.ok(result.stores.length >= 2, '应返回至少2个门店');
  const storeA = result.stores.find((s) => s.id === 1);
  assert.ok(storeA, '应包含门店A');
  assert.ok(storeA.members.length >= 2, '门店A应有店长和销售员');
  assert.ok(result.cross_roles.length >= 2, '应包含跨门店角色');
  const elec = result.cross_roles.find((u) => u.role === 'electrical_engineer');
  assert.ok(elec, '应包含电气工程师');
  assert.equal(elec.store_links.length, 2, '电气工程师应关联2个门店');
});

test('orgChart：店长仅见本店簇，跨门店角色只读可见', async () => {
  const result = await service.orgChart(db, storeManager);
  assert.equal(result.stores.length, 1, '店长仅见本店');
  assert.equal(result.stores[0].id, 1);
  assert.ok(result.cross_roles.length >= 1, '跨门店角色只读可见');
});

test('orgChart：销售员仅见本店簇，不见跨门店角色', async () => {
  const result = await service.orgChart(db, storeClerk);
  assert.equal(result.stores.length, 1, '销售员仅见本店');
  assert.equal(result.cross_roles.length, 0, '销售员不见跨门店角色');
});

test('orgChart：销售员标注直属上级为店长（上下级从属）', async () => {
  const result = await service.orgChart(db, fx.admin);
  const storeA = result.stores.find((s) => s.id === 1);
  const clerk = storeA.members.find((m) => m.role === 'store_clerk');
  const manager = storeA.members.find((m) => m.role === 'store_manager');
  assert.equal(clerk.manager_id, Number(manager.id), '销售员上级应为店长');
  assert.equal(manager.manager_id, null, '店长无门店内上级');
});

// ---------------- 销售数据概览 ----------------

test('salesOverview：管理员可见所有销售员及其数据簇', async () => {
  const result = await service.salesOverview(db, fx.admin);
  assert.ok(result.clusters.length >= 2, '应有2个销售员簇');
  const cluster1 = result.clusters.find((c) => c.sales_person.id === salesPerson1.id);
  assert.ok(cluster1, '应包含销售员甲的簇');
  assert.equal(cluster1.leads.length, 2, '销售员甲应有2条线索');
  const cluster2 = result.clusters.find((c) => c.sales_person.id === salesPerson2.id);
  assert.equal(cluster2.leads.length, 1, '销售员乙应有1条线索');
});

test('salesOverview：按 lead_status 筛选生效', async () => {
  const result = await service.salesOverview(db, fx.admin, { lead_status: 'new' });
  const cluster1 = result.clusters.find((c) => c.sales_person.id === salesPerson1.id);
  assert.equal(cluster1.leads.length, 1, '筛选 new 后销售员甲仅1条线索');
  assert.equal(cluster1.leads[0].status, 'new');
});

test('salesOverview：店长仅见本门店销售员', async () => {
  const result = await service.salesOverview(db, storeManager);
  for (const cluster of result.clusters) {
    assert.equal(cluster.sales_person.store_id, 1, '店长仅见本店销售员');
  }
});

// ---------------- 拖拽调整 owner ----------------

test('reassignOwner：店长可调整本店 lead 的归属', async () => {
  const leadId = 1; // L001 原属销售员甲
  const result = await service.reassignOwner(db, storeManager, {
    entity_type: 'lead', entity_id: leadId, new_owner_id: salesPerson2.id,
  });
  assert.equal(result.ok, true);
  assert.equal(result.new_owner_name, '销售员乙');
  // 验证数据库已更新
  const [rows] = await db.query('SELECT owner_user_id, owner_user_name FROM leads WHERE id = ?', [leadId]);
  assert.equal(rows[0].owner_user_id, salesPerson2.id);
});

test('reassignOwner：销售员无权调整归属', async () => {
  await expectError(
    service.reassignOwner(db, storeClerk, {
      entity_type: 'lead', entity_id: 1, new_owner_id: salesPerson1.id,
    }),
    'forbidden'
  );
});

test('reassignOwner：非法 entity_type 被拒绝', async () => {
  await expectError(
    service.reassignOwner(db, storeManager, {
      entity_type: 'order', entity_id: 1, new_owner_id: salesPerson1.id,
    }),
    'invalid_entity_type'
  );
});

test('reassignOwner：新 owner 非销售员被拒绝', async () => {
  await expectError(
    service.reassignOwner(db, storeManager, {
      entity_type: 'lead', entity_id: 1, new_owner_id: storeManager.id,
    }),
    'invalid_owner'
  );
});

// ---------------- 跨门店关联 ----------------

test('updateCrossStoreLinks：管理员可更新工程师门店关联', async () => {
  const result = await service.updateCrossStoreLinks(db, fx.admin, {
    user_id: elecUserId, store_ids: [1],
  });
  assert.equal(result.ok, true);
  assert.deepEqual(result.store_ids, [1]);
  // 验证关联已更新
  const [links] = await db.query('SELECT store_id FROM user_stores WHERE user_id = ?', [elecUserId]);
  assert.equal(links.length, 1);
  assert.equal(links[0].store_id, 1);
});

test('updateCrossStoreLinks：非管理员被拒绝', async () => {
  await expectError(
    service.updateCrossStoreLinks(db, storeManager, {
      user_id: elecUserId, store_ids: [1, 2],
    }),
    'forbidden'
  );
});

// ---------------- 员工门店归属调整（组织从属） ----------------

test('setMemberStore：管理员可将销售员调整到其他门店并留痕', async () => {
  const result = await service.setMemberStore(db, fx.admin, {
    user_id: salesPerson2.id, store_id: 2,
  });
  assert.equal(result.ok, true);
  assert.equal(result.changed, true);
  const [rows] = await db.query('SELECT store_id FROM users WHERE id = ?', [salesPerson2.id]);
  assert.equal(Number(rows[0].store_id), 2);
  const [audits] = await db.query(
    "SELECT action FROM audit_logs WHERE module='org-chart' AND entity='member_store' AND entity_id = ?",
    [salesPerson2.id]
  );
  assert.ok(audits.length >= 1, '调整归属必须留痕');
  // 还原，避免影响后续用例
  await db.query('UPDATE users SET store_id = 1 WHERE id = ?', [salesPerson2.id]);
});

test('setMemberStore：目标门店已有店长时拒绝（每店仅一名店长）', async () => {
  const [mgr2] = await db.query(
    "INSERT INTO users (username, password_hash, name, role, status, store_id) VALUES ('mgr2','x','店长B','store_manager','active',2)"
  );
  await expectError(
    service.setMemberStore(db, fx.admin, { user_id: storeManager.id, store_id: 2 }),
    'store_manager_exists'
  );
  await db.query('DELETE FROM users WHERE id = ?', [mgr2.insertId]);
});

test('setMemberStore：非管理员被拒绝，且不能调整工程师', async () => {
  await expectError(
    service.setMemberStore(db, storeManager, { user_id: salesPerson2.id, store_id: 2 }),
    'forbidden'
  );
  await expectError(
    service.setMemberStore(db, fx.admin, { user_id: elecUserId, store_id: 1 }),
    'invalid_member'
  );
});

// ---------------- 解除工程师门店覆盖 ----------------

test('unlinkCrossStore：管理员可解除单个门店覆盖并留痕', async () => {
  // 先确保工程师覆盖门店1与门店2
  await service.updateCrossStoreLinks(db, fx.admin, { user_id: elecUserId, store_ids: [1, 2] });
  const result = await service.unlinkCrossStore(db, fx.admin, { user_id: elecUserId, store_id: 2 });
  assert.equal(result.ok, true);
  const [links] = await db.query('SELECT store_id FROM user_stores WHERE user_id = ?', [elecUserId]);
  assert.deepEqual(links.map((l) => Number(l.store_id)), [1]);
  const [audits] = await db.query(
    "SELECT action FROM audit_logs WHERE module='org-chart' AND action='unlink' AND entity_id = ?",
    [elecUserId]
  );
  assert.ok(audits.length >= 1, '解除覆盖必须留痕');
});

test('unlinkCrossStore：非管理员被拒绝，且不能解除普通员工', async () => {
  await expectError(
    service.unlinkCrossStore(db, storeManager, { user_id: elecUserId, store_id: 1 }),
    'forbidden'
  );
  await expectError(
    service.unlinkCrossStore(db, fx.admin, { user_id: salesPerson1.id, store_id: 1 }),
    'invalid_cross_role_user'
  );
});
