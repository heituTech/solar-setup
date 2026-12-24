'use strict';

/**
 * 全局产品状态校验测试：
 * 验证「已下架(sale_status=off_sale)」「已停用(status=inactive)」产品在
 * 门店开单、项目工单报价、产品选择列表中对普通销售角色不可见/不可添加，
 * 仅管理员可绕过（且留痕），历史单据不受影响。
 */

const test = require('node:test');
const assert = require('node:assert/strict');
process.env.PROCUREMENT_TEST_DB = 'solar_erp_sellable_test';
const {
  ensureTestDatabase, createTestPool, seedFixtures, truncateProcurementTables,
} = require('../procurement/helpers');

const pdm = require('../../src/pdm/service');
const sales = require('../../src/sales/service');
const project = require('../../src/project/service');
const master = require('../../src/master/service');
const productAvailability = require('../../src/common/productAvailability');

let db;
let fx;
let storeClerk;
let storeManager;

test.before(async () => {
  await ensureTestDatabase();
  db = createTestPool();
  fx = await seedFixtures(db);
  // 门店店员：仅本店，无管理员权限
  const [clerkRes] = await db.query(
    "INSERT INTO users (username, password_hash, name, role, status, store_id) VALUES ('clerk_s','x','门店店员甲','store_clerk','active',1)"
  );
  const [mgrRes] = await db.query(
    "INSERT INTO users (username, password_hash, name, role, status, store_id) VALUES ('mgr_s','x','店长甲','store_manager','active',1)"
  );
  storeClerk = { id: clerkRes.insertId, name: '门店店员甲', role: 'store_clerk', store_id: 1 };
  storeManager = { id: mgrRes.insertId, name: '店长甲', role: 'store_manager', store_id: 1 };
  // 测试门店
  await db.query("INSERT IGNORE INTO stores (id, code, name, region, status) VALUES (1,'ST001','测试门店','CN','active')");
  // 为测试产品补齐门店价、销售定价等必要字段
  await db.query("UPDATE products SET sale_status='on_sale', status='active', material_tag='main_material' WHERE code LIKE 'PPRD%'");
});

test.beforeEach(async () => {
  await db.query("UPDATE products SET sale_status='on_sale', status='active' WHERE code LIKE 'PPRD%'");
  await truncateProcurementTables(db);
  await db.query('SET FOREIGN_KEY_CHECKS = 0');
  await db.query('TRUNCATE TABLE sales_orders');
  await db.query('TRUNCATE TABLE sales_order_items');
  await db.query('TRUNCATE TABLE customers');
  await db.query('TRUNCATE TABLE receipts');
  await db.query('SET FOREIGN_KEY_CHECKS = 1');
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

// ---------------- 单元：productAvailability 纯函数 ----------------

test('isProductSellable：在售+启用为可售，任一受限即不可售', () => {
  assert.equal(productAvailability.isProductSellable({ sale_status: 'on_sale', status: 'active' }), true);
  assert.equal(productAvailability.isProductSellable({ sale_status: 'off_sale', status: 'active' }), false);
  assert.equal(productAvailability.isProductSellable({ sale_status: 'on_sale', status: 'inactive' }), false);
  assert.equal(productAvailability.isProductSellable({ sale_status: 'off_sale', status: 'inactive' }), false);
});

test('canBypassInactive：仅 admin 可绕过', () => {
  assert.equal(productAvailability.canBypassInactive({ role: 'admin' }), true);
  assert.equal(productAvailability.canBypassInactive({ role: 'store_clerk' }), false);
  assert.equal(productAvailability.canBypassInactive({ role: 'store_manager' }), false);
});

// ---------------- 产品选择列表：listProducts active_only 过滤 ----------------

test('listProducts active_only=1 普通角色默认仅返回在售且启用产品', async () => {
  await db.query("UPDATE products SET sale_status='off_sale', status='active' WHERE code='PPRD002'");
  await db.query("UPDATE products SET sale_status='on_sale', status='inactive' WHERE code='PPRD004'");
  const result = await pdm.listProducts(db, { active_only: '1', keyword: 'PPRD' }, storeClerk);
  const codes = result.items.map((r) => r.code).sort();
  assert.deepEqual(codes, ['PPRD001', 'PPRD003']);
});

test('listProducts active_only=1 管理员 include_inactive=1 可查看全部（含已下架/停用）', async () => {
  await db.query("UPDATE products SET sale_status='off_sale', status='active' WHERE code='PPRD002'");
  await db.query("UPDATE products SET sale_status='on_sale', status='inactive' WHERE code='PPRD004'");
  const result = await pdm.listProducts(db, {
    active_only: '1', include_inactive: '1', keyword: 'PPRD',
  }, fx.admin);
  const codes = result.items.map((r) => r.code).sort();
  assert.deepEqual(codes, ['PPRD001', 'PPRD002', 'PPRD003', 'PPRD004']);
});

test('listProducts active_only=1 管理员未传 include_inactive 仍默认隐藏已下架/停用', async () => {
  await db.query("UPDATE products SET sale_status='off_sale', status='active' WHERE code='PPRD002'");
  await db.query("UPDATE products SET sale_status='on_sale', status='inactive' WHERE code='PPRD004'");
  const result = await pdm.listProducts(db, { active_only: '1', keyword: 'PPRD' }, fx.admin);
  const codes = result.items.map((r) => r.code).sort();
  assert.deepEqual(codes, ['PPRD001', 'PPRD003']);
});

test('listProducts 不传 active_only 时（产品主数据管理页）不过滤，管理员可见全部', async () => {
  await db.query("UPDATE products SET sale_status='off_sale', status='active' WHERE code='PPRD002'");
  await db.query("UPDATE products SET sale_status='on_sale', status='inactive' WHERE code='PPRD004'");
  const result = await pdm.listProducts(db, { keyword: 'PPRD' }, fx.admin);
  const codes = result.items.map((r) => r.code).sort();
  assert.deepEqual(codes, ['PPRD001', 'PPRD002', 'PPRD003', 'PPRD004']);
});

// ---------------- /master/options 产品下拉过滤 ----------------

test('master.options 普通角色不返回已下架产品，管理员例外', async () => {
  await db.query("UPDATE products SET sale_status='off_sale' WHERE code='PPRD002'");
  await db.query("UPDATE products SET status='active', sale_status='on_sale' WHERE code='PPRD004'");
  const clerkOpts = await master.options(db, storeClerk);
  const clerkCodes = clerkOpts.products.map((p) => p.code).filter((c) => c.startsWith('PPRD')).sort();
  assert.ok(!clerkCodes.includes('PPRD002'), '普通角色不应见已下架产品');
  const adminOpts = await master.options(db, fx.admin);
  const adminCodes = adminOpts.products.map((p) => p.code).filter((c) => c.startsWith('PPRD')).sort();
  assert.ok(adminCodes.includes('PPRD002'), '管理员应见已下架产品');
});

// ---------------- 门店开单：createOrder 状态拦截 ----------------

test('createOrder 普通销售添加已下架产品被拒绝 product_off_sale', async () => {
  await db.query("UPDATE products SET sale_status='off_sale' WHERE code='PPRD001'");
  await expectError(
    sales.createOrder(db, {
      store_id: 1, items: [{ product_id: fx.products.PPRD001, qty: 1 }],
      customer_name: '测试客户', customer_phone: '13800000000',
    }, storeClerk),
    'product_off_sale'
  );
});

test('createOrder 普通销售添加已停用产品被拒绝 product_inactive', async () => {
  await db.query("UPDATE products SET status='inactive' WHERE code='PPRD001'");
  await expectError(
    sales.createOrder(db, {
      store_id: 1, items: [{ product_id: fx.products.PPRD001, qty: 1 }],
      customer_name: '测试客户', customer_phone: '13800000000',
    }, storeClerk),
    'product_inactive'
  );
});

test('createOrder 管理员添加已下架产品放行并写审计留痕', async () => {
  await db.query("UPDATE products SET sale_status='off_sale' WHERE code='PPRD001'");
  // 先为门店建档一个客户档案（店长名下），再用该客户开单，贴近真实流程
  const customer = await project.createCustomer(db, {
    store_id: 1, name: '管理员特殊单客户', phone: '13800000001', source: 'store',
    owner_user_id: storeManager.id,
  }, storeManager);
  const result = await sales.createOrder(db, {
    store_id: 1, items: [{ product_id: fx.products.PPRD001, qty: 1 }],
    customer_id: customer.id,
  }, fx.admin);
  assert.ok(result.id);
  const [audits] = await db.query(
    "SELECT action FROM audit_logs WHERE module='product' AND action='bypass_inactive_product'"
  );
  assert.equal(audits.length, 1, '管理员绕过必须留痕');
});

test('createOrder 在售启用产品正常开单不受影响', async () => {
  const result = await sales.createOrder(db, {
    store_id: 1, items: [{ product_id: fx.products.PPRD001, qty: 1 }],
    customer_name: '正常客户', customer_phone: '13800000002',
  }, storeClerk);
  assert.ok(result.id);
  assert.ok(result.total_amount >= 0);
});
