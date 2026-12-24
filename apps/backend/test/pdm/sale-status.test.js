'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
process.env.PROCUREMENT_TEST_DB = 'solar_erp_pdm_test';
const {
  ensureTestDatabase, createTestPool, seedFixtures, truncateProcurementTables,
} = require('../procurement/helpers');
const pdm = require('../../src/pdm/service');
const pricing = require('../../src/sales-pricing/service');

let db;
let fx;

test.before(async () => {
  await ensureTestDatabase();
  db = createTestPool();
  fx = await seedFixtures(db);
  // 为批量维度测试准备：供应商归属与在售状态
  await db.query("UPDATE products SET supplier_id = ? WHERE code IN ('PPRD001','PPRD002')", [fx.suppliers.PSUP001]);
  await db.query("UPDATE products SET supplier_id = ? WHERE code IN ('PPRD003','PPRD004')", [fx.suppliers.PSUP002]);
  await db.query("UPDATE products SET material_tag = 'main_material' WHERE code IN ('PPRD001','PPRD003')");
  await db.query("UPDATE products SET material_tag = 'electrical_auxiliary' WHERE code IN ('PPRD002','PPRD004')");
});

test.beforeEach(async () => {
  await db.query("UPDATE products SET sale_status = 'on_sale'");
  await truncateProcurementTables(db);
});

test.after(async () => {
  await db.end();
});

async function expectError(promise, code, status) {
  await assert.rejects(promise, (error) => {
    assert.equal(error.message, code);
    if (status) assert.equal(error.status, status);
    return true;
  });
}

test('batchSetSaleStatus 按品牌维度批量下架并在售状态生效', async () => {
  const result = await pdm.batchSetSaleStatus(db, { sale_status: 'off_sale', brand: '测牌' }, fx.admin);
  assert.equal(result.sale_status, 'off_sale');
  assert.equal(result.affected, 4);
  const [rows] = await db.query("SELECT sale_status, COUNT(*) cnt FROM products WHERE brand = '测牌' GROUP BY sale_status");
  assert.deepEqual(rows, [{ sale_status: 'off_sale', cnt: 4 }]);
});

test('batchSetSaleStatus 按供应商维度批量上架且不改动其他供应商', async () => {
  await db.query("UPDATE products SET sale_status = 'off_sale'");
  const result = await pdm.batchSetSaleStatus(db, { sale_status: 'on_sale', supplier_id: fx.suppliers.PSUP001 }, fx.admin);
  assert.equal(result.affected, 2);
  const [onRows] = await db.query("SELECT code FROM products WHERE sale_status = 'on_sale' ORDER BY code");
  assert.deepEqual(onRows.map((r) => r.code), ['PPRD001', 'PPRD002']);
});

test('batchSetSaleStatus 幂等：重复执行影响 0 条并写审计', async () => {
  await pdm.batchSetSaleStatus(db, { sale_status: 'off_sale', brand: '测牌' }, fx.admin);
  const again = await pdm.batchSetSaleStatus(db, { sale_status: 'off_sale', brand: '测牌' }, fx.admin);
  assert.equal(again.affected, 0);
  const [audit] = await db.query("SELECT action FROM audit_logs WHERE module = 'pdm' AND action = 'batch_sale_off'");
  assert.equal(audit.length, 1);
});

test('batchSetSaleStatus 参数校验：非法状态与缺失维度', async () => {
  await expectError(pdm.batchSetSaleStatus(db, { sale_status: 'bad', brand: '测牌' }, fx.admin), 'invalid_sale_status', 400);
  await expectError(pdm.batchSetSaleStatus(db, { sale_status: 'on_sale' }, fx.admin), 'batch_scope_required', 400);
  await expectError(pdm.batchSetSaleStatus(db, { sale_status: 'on_sale', supplier_id: 'x' }, fx.admin), 'invalid_supplier_id', 400);
});

test('listPricing 支持分类标签与在售状态筛选（与产品主数据一致）', async () => {
  await db.query("UPDATE products SET sale_status = 'off_sale' WHERE code = 'PPRD002'");
  const byTag = await pricing.listPricing(db, { keyword: '采购测试', material_tag: 'main_material' });
  assert.deepEqual(byTag.items.map((r) => r.code).sort(), ['PPRD001', 'PPRD003']);
  const byStatus = await pricing.listPricing(db, { keyword: '采购测试', sale_status: 'off_sale' });
  assert.deepEqual(byStatus.items.map((r) => r.code), ['PPRD002']);
  const byCategory = await pricing.listPricing(db, { keyword: '采购测试', category: 'battery' });
  assert.deepEqual(byCategory.items.map((r) => r.code), ['PPRD003']);
  const combined = await pricing.listPricing(db, {
    keyword: '采购测试', category: 'inverter', material_tag: 'main_material', sale_status: 'on_sale',
  });
  assert.deepEqual(combined.items.map((r) => r.code), ['PPRD001']);
  await expectError(pricing.listPricing(db, { sale_status: 'x' }), 'invalid_sale_status', 400);
});
