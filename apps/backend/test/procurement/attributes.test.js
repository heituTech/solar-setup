'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
process.env.PROCUREMENT_TEST_DB = 'solar_erp_procurement_attr_test';
const {
  ensureTestDatabase, createTestPool, seedFixtures, truncateProcurementTables,
} = require('./helpers');
const service = require('../../src/procurement/product-attributes');

let db;
let fx;

test.before(async () => {
  await ensureTestDatabase();
  db = createTestPool();
  fx = await seedFixtures(db);
});

test.beforeEach(async () => {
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

test('listProductAttributes returns default procurement attributes for products', async () => {
  const result = await service.listProductAttributes(db, { keyword: '测牌' });
  assert.equal(result.total, 4);
  assert.equal(result.items.length, 4);
  const p1 = result.items.find((item) => item.product_id === fx.products.PPRD001);
  assert.equal(p1.can_purchase, 1);
  assert.equal(p1.need_replenishment, 0);
  assert.equal(p1.supplier_supplying, 1);
  assert.equal(p1.supplier_name, null);
  assert.equal(p1.category, 'inverter');
  assert.equal(Object.prototype.hasOwnProperty.call(p1, 'sale_status'), false);
});

test('listProductAttributes supports keyword, category, status, flag filters, sorting and paging', async () => {
  const byKeyword = await service.listProductAttributes(db, { keyword: 'M550' });
  assert.deepEqual(byKeyword.items.map((i) => i.product_id), [fx.products.PPRD002]);
  const byBrand = await service.listProductAttributes(db, { keyword: '测牌' });
  assert.equal(byBrand.total, 4);
  const byCategory = await service.listProductAttributes(db, { keyword: '测牌', category: 'battery' });
  assert.deepEqual(byCategory.items.map((i) => i.product_id), [fx.products.PPRD003]);
  const byStatus = await service.listProductAttributes(db, { keyword: '测牌', status: 'inactive' });
  assert.deepEqual(byStatus.items.map((i) => i.product_id), [fx.products.PPRD004]);
  const byFlag = await service.listProductAttributes(db, {
    keyword: '测牌', can_purchase: '1', need_replenishment: false, supplier_supplying: 1,
  });
  assert.equal(byFlag.total, 4);
  const paged = await service.listProductAttributes(db, { keyword: '测牌', page: 1, page_size: 2, sort_by: 'code', sort_order: 'asc' });
  assert.equal(paged.total, 4);
  assert.equal(paged.items.length, 2);
  assert.ok(paged.items[0].code.localeCompare(paged.items[1].code) <= 0);
  await expectError(service.listProductAttributes(db, { can_purchase: 'bad' }), 'invalid_can_purchase', 400);
});

test('updateProductAttributes inserts defaults, updates flags, preserves unspecified flags and writes audit log', async () => {
  const productId = fx.products.PPRD001;
  const inserted = await service.updateProductAttributes(db, productId, {
    can_purchase: '0', need_replenishment: 'true', supplier_supplying: 'false',
  }, fx.buyer);
  assert.equal(inserted.can_purchase, 0);
  assert.equal(inserted.need_replenishment, 1);
  assert.equal(inserted.supplier_supplying, 0);
  assert.equal(inserted.updated_by, fx.buyer.id);
  assert.equal(inserted.updated_by_name, fx.buyer.name);

  const partial = await service.updateProductAttributes(db, productId, { supplier_supplying: 1 }, fx.buyer);
  assert.equal(partial.can_purchase, 0);
  assert.equal(partial.need_replenishment, 1);
  assert.equal(partial.supplier_supplying, 1);

  const filtered = await service.listProductAttributes(db, { can_purchase: 0, need_replenishment: 1, supplier_supplying: 1 });
  assert.deepEqual(filtered.items.map((i) => i.product_id), [productId]);

  const [audit] = await db.query(
    "SELECT action FROM audit_logs WHERE entity = 'procurement_product_attributes' AND entity_id = ?",
    [productId]
  );
  assert.equal(audit.length, 2);
});

test('updateProductAttributes validates payload and product existence', async () => {
  await expectError(service.updateProductAttributes(db, 'abc', { can_purchase: 1 }, fx.buyer), 'product_not_found', 404);
  await expectError(service.updateProductAttributes(db, 999999, { can_purchase: 1 }, fx.buyer), 'product_not_found', 404);
  await expectError(service.updateProductAttributes(db, fx.products.PPRD001, {}, fx.buyer), 'nothing_to_update', 400);
  await expectError(service.updateProductAttributes(db, fx.products.PPRD001, { can_purchase: null }, fx.buyer), 'invalid_can_purchase', 400);
  await expectError(service.updateProductAttributes(db, fx.products.PPRD001, { need_replenishment: 'x' }, fx.buyer), 'invalid_need_replenishment', 400);
  await expectError(service.updateProductAttributes(db, fx.products.PPRD001, { supplier_supplying: 2 }, fx.buyer), 'invalid_supplier_supplying', 400);
  await expectError(service.getProductAttributes(db, 999999), 'product_not_found', 404);
  await expectError(service.getProductAttributes(db, null), 'product_not_found', 404);
});

test('getProductAttributes returns single row with defaults and stored flags', async () => {
  const before = await service.getProductAttributes(db, fx.products.PPRD002);
  assert.equal(before.product_id, fx.products.PPRD002);
  assert.equal(before.can_purchase, 1);
  await service.updateProductAttributes(db, fx.products.PPRD002, { can_purchase: false, supplier_supplying: true }, { id: fx.admin.id, name: fx.admin.name });
  const after = await service.getProductAttributes(db, fx.products.PPRD002);
  assert.equal(after.can_purchase, 0);
  assert.equal(after.supplier_supplying, 1);
  assert.equal(after.updated_by_name, fx.admin.name);
});
