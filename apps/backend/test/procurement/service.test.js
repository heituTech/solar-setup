'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
  ensureTestDatabase, createTestPool, seedFixtures, truncateProcurementTables,
} = require('./helpers');
const service = require('../../src/procurement/service');

// 报价默认有效期以“当天”为基准，避免用例随日期漂移失效
function formatDate(date) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
const NOW = new Date();
const TODAY = formatDate(NOW);
const DEFAULT_VALID_UNTIL = formatDate(new Date(NOW.getFullYear(), NOW.getMonth(), NOW.getDate() + 30));
let db;
let fx;
let app;

async function expectError(promise, code, status) {
  await assert.rejects(promise, (error) => {
    assert.equal(error.message, code);
    if (status) assert.equal(error.status, status);
    return true;
  });
}

function baseQuote(overrides = {}) {
  return {
    supplier_id: fx.suppliers.PSUP001,
    product_id: fx.products.PPRD001,
    quoted_price: 100,
    currency: 'USD',
    moq: 10,
    lead_time_days: 15,
    warranty_months: 12,
    payment_terms: 'T/T 30%',
    delivery_place: '金边',
    valid_from: '2026-01-01',
    valid_until: '2026-12-31',
    ...overrides,
  };
}

async function createValid(overrides = {}, actor = fx.buyer, options = {}) {
  return service.createQuote(db, baseQuote(overrides), actor, { today: TODAY, app, ...options });
}

async function insertRawQuote(overrides = {}) {
  const row = {
    quote_no: `RAW-${Math.random().toString(36).slice(2, 10)}`,
    supplier_id: fx.suppliers.PSUP001,
    product_id: fx.products.PPRD001,
    currency: 'USD',
    quoted_price: 100,
    sale_price: 133.33,
    gross_margin_rate: 25,
    margin_source: 'product_margin',
    moq: 1,
    lead_time_days: 10,
    warranty_months: 12,
    valid_from: '2026-01-01',
    valid_until: '2026-12-31',
    status: 'approved',
    version: 1,
    created_by: fx.buyer.id,
    created_by_name: fx.buyer.name,
    ...overrides,
  };
  const keys = Object.keys(row);
  const [res] = await db.query(
    `INSERT INTO dealer_quotes (${keys.map((key) => `\`${key}\``).join(',')})
     VALUES (${keys.map(() => '?').join(',')})`,
    keys.map((key) => row[key])
  );
  return res.insertId;
}

test.before(async () => {
  await ensureTestDatabase();
  db = createTestPool();
  fx = await seedFixtures(db);
  app = { db, config: { erp: { notify: {} } }, logger: null };
});

test.after(async () => {
  if (db) await db.end();
});

test.beforeEach(async () => {
  await truncateProcurementTables(db);
});

test('quotes without optional dates use null validity boundaries', async () => {
  const q = await createValid({ valid_from: '2026-01-01', valid_until: null });
  assert.equal(q.valid_from, '2026-01-01');
  assert.equal(q.valid_until, null);
  const q2 = await createValid({ valid_from: null, valid_until: '2026-12-31' });
  assert.equal(q2.valid_from, null);
  assert.equal(q2.valid_until, '2026-12-31');
});

test('createQuote validates input, computes sale price and supports idempotency', async () => {
  await expectError(service.createQuote(db, baseQuote({ supplier_id: null }), fx.buyer), 'supplier_id_required', 400);
  await expectError(service.createQuote(db, baseQuote({ supplier_id: 999999 }), fx.buyer), 'supplier_not_found', 400);
  await expectError(service.createQuote(db, baseQuote({ supplier_id: fx.suppliers.PSUP004 }), fx.buyer), 'supplier_inactive', 400);
  await expectError(service.createQuote(db, baseQuote({ product_id: 999999 }), fx.buyer), 'product_not_found', 400);
  await expectError(service.createQuote(db, baseQuote({ product_id: fx.products.PPRD004 }), fx.buyer), 'product_inactive', 400);
  await expectError(service.createQuote(db, baseQuote({ quoted_price: 0 }), fx.buyer), 'invalid_quoted_price', 400);
  await expectError(service.createQuote(db, baseQuote({ quoted_price: 'abc' }), fx.buyer), 'invalid_quoted_price', 400);
  await expectError(service.createQuote(db, baseQuote({ quoted_price: null }), fx.buyer), 'quoted_price_required', 400);
  await expectError(service.createQuote(db, baseQuote({ valid_from: '2026/01/01' }), fx.buyer), 'invalid_valid_from', 400);
  await expectError(service.createQuote(db, baseQuote({ valid_until: '2025-01-01' }), fx.buyer), 'invalid_validity_period', 400);
  await expectError(service.createQuote(db, baseQuote({ moq: 0 }), fx.buyer), 'invalid_moq', 400);
  await expectError(service.createQuote(db, baseQuote({ moq: 1.5 }), fx.buyer), 'invalid_moq', 400);
  await expectError(service.createQuote(db, baseQuote({ lead_time_days: -1 }), fx.buyer), 'invalid_lead_time_days', 400);
  await expectError(service.createQuote(db, baseQuote({ warranty_months: -1 }), fx.buyer), 'invalid_warranty_months', 400);
  await expectError(service.createQuote(db, baseQuote({ gross_margin_rate: 120 }), fx.buyer), 'invalid_gross_margin_rate', 400);
  await expectError(service.createQuote(db, baseQuote({ title: 'x'.repeat(161) }), fx.buyer), 'title_too_long', 400);
  await expectError(service.createQuote(db, baseQuote({ currency: 'x'.repeat(11) }), fx.buyer), 'currency_too_long', 400);
  await expectError(service.createQuote(db, baseQuote({ payment_terms: 'x'.repeat(161) }), fx.buyer), 'payment_terms_too_long', 400);
  await expectError(service.createQuote(db, baseQuote({ remark: 'x'.repeat(501) }), fx.buyer), 'remark_too_long', 400);
  await expectError(service.createQuote(db, baseQuote(), fx.buyer, { idempotencyKey: 'k'.repeat(81) }), 'idempotency_key_too_long', 400);
  await expectError(service.createQuote(db, baseQuote({ title: 'x' }), fx.buyer, { idempotencyKey: 'k'.repeat(81) }), 'idempotency_key_too_long', 400);

  const created = await createValid({ title: '  首单  ', currency: 'usd', quoted_price: 100 });
  assert.equal(created.quote_no, 'DQ00001');
  assert.equal(created.title, '首单');
  assert.equal(created.currency, 'USD');
  assert.equal(created.status, 'draft');
  assert.equal(created.version, 1);
  assert.equal(created.sale_price, 133.33);
  assert.equal(created.gross_margin_rate, 25);
  assert.equal(created.margin_source, 'product_margin');
  assert.equal(created.is_valid, true);
  assert.deepEqual(created.invalid_reasons, []);
  assert.deepEqual(created.approvals, []);
  assert.equal(created.change_logs.length, 1);
  assert.equal(created.change_logs[0].action, 'create');

  const quoteMargin = await createValid({
    product_id: fx.products.PPRD002, quoted_price: 100, gross_margin_rate: 20,
  });
  assert.equal(quoteMargin.margin_source, 'quote_margin');
  assert.equal(quoteMargin.gross_margin_rate, 20);
  assert.equal(quoteMargin.sale_price, 125);

  const defaultMargin = await createValid({ product_id: fx.products.PPRD002, quoted_price: 100 });
  assert.equal(defaultMargin.margin_source, 'default_margin');
  assert.equal(defaultMargin.gross_margin_rate, 30);
  assert.equal(defaultMargin.sale_price, 142.86);

  const defaults = await createValid({ valid_from: undefined, valid_until: undefined, title: '', payment_terms: '', delivery_place: null, remark: '' });
  assert.equal(defaults.valid_from, TODAY);
  assert.equal(defaults.valid_until, DEFAULT_VALID_UNTIL);
  assert.equal(defaults.title, null);
  assert.equal(defaults.payment_terms, null);
  assert.equal(defaults.delivery_place, null);
  assert.equal(defaults.remark, null);

  const payload = baseQuote({ quote_no: 'IGNORED', title: '幂等单' });
  const first = await service.createQuote(db, payload, fx.buyer, { today: TODAY, idempotencyKey: 'idem-create-1' });
  const replay = await service.createQuote(db, payload, fx.buyer, { today: TODAY, idempotencyKey: 'idem-create-1' });
  assert.equal(replay.id, first.id);
  assert.equal(replay.quote_no, first.quote_no);
  const [[{ total }]] = await db.query("SELECT COUNT(*) AS total FROM dealer_quotes WHERE title = '幂等单'");
  assert.equal(Number(total), 1);
  await expectError(
    service.createQuote(db, { ...payload, quoted_price: 101 }, fx.buyer, { today: TODAY, idempotencyKey: 'idem-create-1' }),
    'idempotency_key_conflict', 409
  );
});

test('updateQuote uses optimistic lock, recalculates price and enforces editable status', async () => {
  const created = await createValid({ quoted_price: 100 });
  const updated = await service.updateQuote(db, created.id, {
    version: 1, quoted_price: 120, title: '调价', supplier_id: fx.suppliers.PSUP002,
    product_id: fx.products.PPRD002, gross_margin_rate: 20,
  }, fx.buyer, { today: TODAY, idempotencyKey: 'idem-update-1' });
  assert.equal(updated.version, 2);
  assert.equal(updated.quoted_price, 120);
  assert.equal(updated.sale_price, 150);
  assert.equal(updated.margin_source, 'quote_margin');
  assert.equal(updated.gross_margin_rate, 20);
  assert.equal(updated.title, '调价');
  assert.notEqual(updated.supplier_id, created.supplier_id != null ? created.supplier_id : null);
  const replay = await service.updateQuote(db, created.id, {
    version: 1, quoted_price: 120, title: '调价', supplier_id: fx.suppliers.PSUP002,
    product_id: fx.products.PPRD002, gross_margin_rate: 20,
  }, fx.buyer, { today: TODAY, idempotencyKey: 'idem-update-1' });
  assert.equal(replay.version, 2);

  await expectError(service.updateQuote(db, created.id, { version: 1, quoted_price: 110 }, fx.buyer, { today: TODAY }), 'version_conflict', 409);
  await expectError(service.updateQuote(db, created.id, { quoted_price: 110 }, fx.buyer, { today: TODAY }), 'version_required', 400);
  await expectError(service.updateQuote(db, 0, {}, fx.buyer), 'invalid_quote_id', 400);
  await expectError(service.updateQuote(db, 999999, { version: 1 }, fx.buyer), 'quote_not_found', 404);

  // 同品类更新且未传 gross_margin_rate 时保留原 quote_margin 基准
  const keepMargin = await service.updateQuote(db, created.id, { version: 2, quoted_price: 80 }, fx.buyer, { today: TODAY });
  assert.equal(keepMargin.margin_source, 'quote_margin');
  assert.equal(keepMargin.sale_price, 100);
  assert.equal(keepMargin.version, 3);

  const logs = await service.listChangeLogs(db, { quote_id: created.id, action: 'update' });
  assert.ok(logs.total >= 1);
  const diff = logs.items[logs.items.length - 1].diff_snapshot;
  assert.ok(diff.changed_fields.includes('sale_price'));

  // 切换到仅含 graded 产品的产品；先提交为 pending，再验证不可编辑
  const submitted = await service.submitQuote(db, created.id, { version: 3 }, fx.buyer, { today: TODAY, app });
  await expectError(service.updateQuote(db, created.id, { version: submitted.version, title: 'x' }, fx.buyer, { today: TODAY }), 'quote_not_editable', 409);

  const draft = await createValid({ title: '待删除' });
  await expectError(service.deleteQuote(db, draft.id, { version: 99 }, fx.buyer, { today: TODAY }), 'version_conflict', 409);
  const removed = await service.deleteQuote(db, draft.id, { version: 1 }, fx.buyer, { today: TODAY, idempotencyKey: 'idem-delete-1' });
  assert.deepEqual(removed, { id: draft.id, deleted: true });
  const deletedReplay = await service.deleteQuote(db, draft.id, { version: 1 }, fx.buyer, { today: TODAY, idempotencyKey: 'idem-delete-1' });
  assert.deepEqual(deletedReplay, { id: draft.id, deleted: true });
  assert.equal(await service.getQuoteDetail(db, draft.id, { today: TODAY }), null);
  await expectError(service.deleteQuote(db, 0, {}, fx.buyer), 'invalid_quote_id', 400);
  await expectError(service.deleteQuote(db, 999999, { version: 1 }, fx.buyer), 'quote_not_found', 404);
  await expectError(service.deleteQuote(db, created.id, { version: submitted.version }, fx.buyer, { today: TODAY }), 'quote_not_deletable', 409);
});

test('listQuotes supports aggregate filters, invalid filtering and dual pagination', async () => {
  const q1 = await createValid({ quoted_price: 100, supplier_id: fx.suppliers.PSUP001, title: '逆变器报价A' });
  const q2 = await createValid({ quoted_price: 90, supplier_id: fx.suppliers.PSUP002, title: '逆变器报价B' });
  const q3 = await createValid({ quoted_price: 50, supplier_id: fx.suppliers.PSUP002, product_id: fx.products.PPRD002, title: '组件报价' });
  const q4 = await createValid({ quoted_price: 200, supplier_id: fx.suppliers.PSUP003, product_id: fx.products.PPRD003, title: '电池报价', currency: 'EUR' });
  const expiredId = await insertRawQuote({ quoted_price: 70, valid_until: '2020-01-01' });
  const rejectedId = await insertRawQuote({ quoted_price: 75, status: 'rejected' });
  const inactiveSupplierId = await insertRawQuote({ quoted_price: 76, supplier_id: fx.suppliers.PSUP004 });
  const inactiveProductId = await insertRawQuote({ quoted_price: 77, product_id: fx.products.PPRD004 });
  const zeroPriceId = await insertRawQuote({ quoted_price: 0 });

  const all = await service.listQuotes(db, { page: 1, page_size: 10 }, { today: TODAY });
  assert.equal(all.total, 4);
  assert.ok(all.items.every((item) => item.is_valid));
  assert.ok(all.summary.by_supplier.length >= 2);
  assert.ok(all.summary.by_category.length >= 2);
  assert.ok(all.summary.by_status.length >= 1);
  assert.equal(all.summary.total, 4);
  assert.equal(all.summary.min_quoted_price, 50);
  assert.equal(all.summary.max_quoted_price, 200);
  assert.equal(all.summary.generated_for_date, TODAY);

  const bySupplier = await service.listQuotes(db, { supplier_id: fx.suppliers.PSUP002 }, { today: TODAY });
  assert.equal(bySupplier.total, 2);
  const byCategory = await service.listQuotes(db, { category: 'module' }, { today: TODAY });
  assert.deepEqual(byCategory.items.map((row) => row.id), [q3.id]);
  const byBrand = await service.listQuotes(db, { brand: '测牌' }, { today: TODAY });
  assert.equal(byBrand.total, 4);
  const byModel = await service.listQuotes(db, { model: 'M550' }, { today: TODAY });
  assert.deepEqual(byModel.items.map((row) => row.id), [q3.id]);
  const byKeyword = await service.listQuotes(db, { keyword: '供应商B' }, { today: TODAY });
  assert.equal(byKeyword.total, 2);
  const byStatus = await service.listQuotes(db, { status: 'draft' }, { today: TODAY });
  assert.equal(byStatus.total, 4);
  const byCurrency = await service.listQuotes(db, { currency: 'eur' }, { today: TODAY });
  assert.deepEqual(byCurrency.items.map((row) => row.id), [q4.id]);
  const byPrice = await service.listQuotes(db, { min_price: 80, max_price: 100 }, { today: TODAY });
  assert.equal(byPrice.total, 2);
  const byMargin = await service.listQuotes(db, { min_margin: 25, max_margin: 30 }, { today: TODAY });
  assert.equal(byMargin.total, 3);
  const byCreated = await service.listQuotes(db, { created_from: '2000-01-01', created_to: '2999-01-01' }, { today: TODAY });
  assert.equal(byCreated.total, 4);
  const byEffective = await service.listQuotes(db, { effective_date: TODAY }, { today: TODAY });
  assert.equal(byEffective.total, 4);
  const byCreator = await service.listQuotes(db, { created_by: fx.buyer.id }, { today: TODAY });
  assert.equal(byCreator.total, 4);
  await expectError(service.listQuotes(db, { effective_date: 'bad' }, { today: TODAY }), 'invalid_effective_date', 400);
  await expectError(service.listQuotes(db, { min_price: 'bad' }, { today: TODAY }), 'invalid_min_price', 400);
  await expectError(service.listQuotes(db, { min_margin: 'bad' }, { today: TODAY }), 'invalid_min_margin', 400);

  const withInvalid = await service.listQuotes(db, { include_invalid: '1', page_size: 20 }, { today: TODAY });
  assert.equal(withInvalid.total, 9);
  const reasonMap = new Map(withInvalid.items.map((row) => [row.id, row.invalid_reasons]));
  assert.ok(reasonMap.get(expiredId).includes('quote_expired'));
  assert.ok(reasonMap.get(rejectedId).includes('status_inactive'));
  assert.ok(reasonMap.get(inactiveSupplierId).includes('supplier_inactive'));
  assert.ok(reasonMap.get(inactiveProductId).includes('product_inactive'));
  assert.ok(reasonMap.get(zeroPriceId).includes('invalid_price'));
  assert.equal(withInvalid.items.find((row) => row.id === q1.id).is_valid, true);

  const sorted = await service.listQuotes(db, { page_size: 10, sort_by: 'quoted_price', sort_order: 'asc' }, { today: TODAY });
  assert.deepEqual(sorted.items.map((row) => row.quoted_price), [50, 90, 100, 200]);
  const unknownSort = await service.listQuotes(db, { page_size: 10, sort_by: 'unknown_col' }, { today: TODAY });
  assert.equal(unknownSort.total, 4);

  const page1 = await service.listQuotes(db, { page: 1, page_size: 2 }, { today: TODAY });
  assert.equal(page1.items.length, 2);
  assert.equal(page1.has_more, true);
  assert.ok(page1.next_cursor);
  const page2 = await service.listQuotes(db, { page: 2, page_size: 2 }, { today: TODAY });
  assert.equal(page2.items.length, 2);
  assert.equal(page2.has_more, false);
  assert.equal(page2.next_cursor, null);
  const emptyPage = await service.listQuotes(db, { page: 99, page_size: 2 }, { today: TODAY });
  assert.equal(emptyPage.items.length, 0);

  const cursor1 = await service.listQuotes(db, { pagination_mode: 'cursor', page_size: 2 }, { today: TODAY });
  assert.equal(cursor1.pagination_mode, 'cursor');
  assert.equal(cursor1.page, null);
  assert.equal(cursor1.items.length, 2);
  assert.equal(cursor1.has_more, true);
  assert.ok(cursor1.next_cursor);
  const cursor2 = await service.listQuotes(db, { pagination_mode: 'cursor', page_size: 2, cursor: cursor1.next_cursor }, { today: TODAY });
  assert.equal(cursor2.items.length, 2);
  assert.equal(cursor2.has_more, false);
  assert.equal(cursor2.next_cursor, null);
  const ids1 = new Set(cursor1.items.map((row) => row.id));
  assert.ok(cursor2.items.every((row) => !ids1.has(row.id)));
  await expectError(service.listQuotes(db, { cursor: 'broken' }, { today: TODAY }), 'invalid_cursor', 400);
  assert.equal(q2.id > 0 && q4.id > 0, true);
});

test('compare and export filter invalid quotes and highlight differing fields', async () => {
  const qA = await createValid({ quoted_price: 100, supplier_id: fx.suppliers.PSUP001 });
  const qB = await createValid({ quoted_price: 90, supplier_id: fx.suppliers.PSUP002 });
  const qC = await createValid({ quoted_price: 80, supplier_id: fx.suppliers.PSUP001 });
  const invalidId = await insertRawQuote({ quoted_price: 70, valid_until: '2020-01-01' });

  const compared = await service.compareQuotes(db, { quote_ids: [qA.id, qB.id, qC.id, invalidId] }, { today: TODAY });
  assert.equal(compared.scope, 'selected');
  assert.equal(compared.rows.length, 3);
  assert.equal(compared.excluded.length, 1);
  assert.equal(compared.excluded[0].id, invalidId);
  assert.ok(compared.excluded[0].invalid_reasons.includes('quote_expired'));
  assert.ok(compared.diff_fields.includes('quoted_price'));
  assert.ok(compared.diff_fields.includes('sale_price'));
  assert.ok(compared.diff_fields.includes('supplier_name'));
  for (const row of compared.rows) {
    assert.deepEqual(compared.highlights[String(row.id)], compared.diff_fields);
  }
  assert.equal(compared.summary.count, 3);
  assert.equal(compared.summary.lowest_quoted_price, 80);
  assert.equal(compared.summary.lowest_quoted_quote_id, qC.id);
  assert.ok(Array.isArray(compared.columns));
  assert.ok(compared.columns.length > 10);

  const all = await service.compareQuotes(db, { filters: { category: 'inverter' } }, { today: TODAY });
  assert.equal(all.scope, 'all');
  assert.equal(all.rows.length, 3);
  assert.ok(all.rows.every((row) => row.is_valid));

  const single = await service.compareQuotes(db, { quote_ids: [qA.id] }, { today: TODAY });
  assert.deepEqual(single.diff_fields, []);

  await expectError(service.compareQuotes(db, { scope: 'selected', quote_ids: [] }, { today: TODAY }), 'quote_ids_required', 400);

  const exportSelected = await service.exportCompareCsv(db, { scope: 'selected', quote_ids: [qA.id, qB.id] }, { today: TODAY });
  assert.match(exportSelected.filename, /^quote-compare-selected-\d{8}\.csv$/);
  assert.equal(exportSelected.row_count, 2);
  assert.equal(exportSelected.excluded_count, 0);
  assert.equal(exportSelected.scope, 'selected');
  assert.ok(exportSelected.content.startsWith('\uFEFF'));
  assert.ok(exportSelected.content.includes('报价单号,供应商'));
  assert.ok(exportSelected.content.includes(qA.quote_no));
  assert.ok(exportSelected.content.includes(qB.quote_no));
  assert.ok(!exportSelected.content.includes(qC.quote_no));

  const exportAll = await service.exportCompareCsv(db, { filters: { category: 'inverter' } }, { today: TODAY });
  assert.match(exportAll.filename, /^quote-compare-all-\d{8}\.csv$/);
  assert.equal(exportAll.row_count, 3);
  assert.ok(exportAll.diff_fields.includes('quoted_price'));

  const exportWithInvalid = await service.exportCompareCsv(db, { quote_ids: [qA.id, invalidId] }, { today: TODAY });
  assert.equal(exportWithInvalid.row_count, 1);
  assert.equal(exportWithInvalid.excluded_count, 1);
});

test('multi-level approval flow supports submit, approve and idempotent replay', async () => {
  const quote = await createValid({ quoted_price: 100 });
  await expectError(service.submitQuote(db, quote.id, { version: 99 }, fx.buyer, { today: TODAY, app }), 'version_conflict', 409);
  await expectError(service.submitQuote(db, 0, {}, fx.buyer, { today: TODAY, app }), 'invalid_quote_id', 400);
  await expectError(service.submitQuote(db, 999999, { version: 1 }, fx.buyer, { today: TODAY, app }), 'quote_not_found', 404);

  const submitted = await service.submitQuote(db, quote.id, { version: 1, comment: '请审批' }, fx.buyer, { today: TODAY, app, idempotencyKey: 'idem-submit-1' });
  assert.equal(submitted.status, 'pending');
  assert.equal(submitted.version, 2);
  assert.equal(submitted.approvals.length, 2);
  const step1 = submitted.approvals.find((row) => row.step_no === 1);
  const step2 = submitted.approvals.find((row) => row.step_no === 2);
  assert.equal(step1.status, 'pending');
  assert.equal(step1.approver_role, 'procurement_specialist');
  assert.equal(step2.status, 'waiting');
  assert.equal(step2.approver_role, 'admin');
  assert.ok(submitted.change_logs.some((log) => log.action === 'submit'));
  const submitLog = submitted.change_logs.find((log) => log.action === 'submit');
  assert.ok(submitLog.notify_channels.includes('internal'));
  assert.ok(submitLog.notify_channels.includes('email'));
  const [[{ total: notifyCount }]] = await db.query("SELECT COUNT(*) AS total FROM notifications WHERE type = 'procurement'");
  assert.ok(Number(notifyCount) >= 4);

  const replay = await service.submitQuote(db, quote.id, { version: 1, comment: '请审批' }, fx.buyer, { today: TODAY, app, idempotencyKey: 'idem-submit-1' });
  assert.equal(replay.version, 2);
  const [[{ total: notifyCountAfterReplay }]] = await db.query("SELECT COUNT(*) AS total FROM notifications WHERE type = 'procurement'");
  assert.equal(Number(notifyCountAfterReplay), Number(notifyCount));

  const buyerList = await service.listApprovals(db, { status: 'pending', quote_id: quote.id, mine: '1', keyword: quote.quote_no }, fx.buyer);
  assert.equal(buyerList.total, 1);
  assert.equal(buyerList.items[0].quote_no, quote.quote_no);
  assert.equal(buyerList.items[0].can_act, true);
  assert.ok(buyerList.items[0].supplier_name);
  assert.ok(buyerList.items[0].product_name);
  assert.equal(buyerList.items[0].quote_created_by, fx.buyer.id);
  const adminList = await service.listApprovals(db, { status: 'pending' }, fx.admin);
  assert.equal(adminList.items[0].can_act, true);
  const managerList = await service.listApprovals(db, { status: 'pending' }, fx.manager);
  assert.equal(managerList.items[0].can_act, false);
  const roleFiltered = await service.listApprovals(db, { approver_role: 'procurement_specialist', assignee_id: 999999 }, fx.buyer);
  assert.equal(roleFiltered.total, 0);

  await expectError(service.approveQuote(db, quote.id, { version: 2, approval_id: step1.id }, fx.manager, { today: TODAY, app }), 'approval_forbidden', 403);
  await expectError(service.approveQuote(db, quote.id, { version: 1, approval_id: step1.id }, fx.buyer, { today: TODAY, app }), 'version_conflict', 409);
  await expectError(service.approveQuote(db, 0, {}, fx.buyer, { today: TODAY, app }), 'invalid_quote_id', 400);
  await expectError(service.approveQuote(db, 999999, { version: 1 }, fx.buyer, { today: TODAY, app }), 'quote_not_found', 404);
  await expectError(service.approveQuote(db, quote.id, { version: 2, approval_id: step2.id }, fx.buyer, { today: TODAY, app }), 'approval_forbidden', 403);

  const afterStep1 = await service.approveQuote(db, quote.id, { version: 2, approval_id: step1.id, comment: '复核通过' }, fx.buyer, { today: TODAY, app, idempotencyKey: 'idem-approve-1' });
  assert.equal(afterStep1.status, 'pending');
  assert.equal(afterStep1.version, 3);
  assert.equal(afterStep1.approvals.find((row) => row.step_no === 1).status, 'approved');
  assert.equal(afterStep1.approvals.find((row) => row.step_no === 1).comment, '复核通过');
  assert.equal(afterStep1.approvals.find((row) => row.step_no === 2).status, 'pending');
  await expectError(service.approveQuote(db, quote.id, { version: 3 }, fx.buyer, { today: TODAY, app }), 'approval_forbidden', 403);

  const approved = await service.approveQuote(db, quote.id, { version: 3, comment: '终审通过' }, fx.admin, { today: TODAY, app });
  assert.equal(approved.status, 'approved');
  assert.equal(approved.version, 4);
  assert.ok(approved.approved_at);
  assert.ok(approved.change_logs.some((log) => log.action === 'approve'));
  await expectError(service.approveQuote(db, quote.id, { version: 4 }, fx.admin, { today: TODAY, app }), 'quote_not_pending', 409);
  await expectError(service.approveQuote(db, quote.id, { version: 1, approval_id: 999999 }, fx.admin, { today: TODAY, app }), 'quote_not_pending', 409);

  // 无待审批记录时的兜底分支
  const orphan = await createValid({ title: '孤儿审批' });
  const orphanSubmitted = await service.submitQuote(db, orphan.id, { version: 1 }, fx.buyer, { today: TODAY, app });
  await db.query("UPDATE quote_approvals SET status = 'skipped' WHERE quote_id = ?", [orphan.id]);
  await expectError(service.approveQuote(db, orphan.id, { version: orphanSubmitted.version }, fx.admin, { today: TODAY, app }), 'no_pending_approval', 409);
});

test('transfer approval reassigns same-role approver and validates target', async () => {
  const quote = await createValid();
  const submitted = await service.submitQuote(db, quote.id, { version: 1 }, fx.buyer, { today: TODAY, app });
  const step1 = submitted.approvals.find((row) => row.step_no === 1);
  await expectError(service.transferApproval(db, quote.id, { version: submitted.version, approval_id: step1.id }, fx.buyer, { today: TODAY, app }), 'to_user_id_required', 400);
  await expectError(service.transferApproval(db, quote.id, { version: submitted.version, to_user_id: fx.manager.id }, fx.buyer, { today: TODAY, app }), 'invalid_transfer_target', 400);
  await expectError(service.transferApproval(db, quote.id, { version: submitted.version, to_user_id: 999999 }, fx.buyer, { today: TODAY, app }), 'invalid_transfer_target', 400);
  await expectError(service.transferApproval(db, quote.id, { version: submitted.version, to_user_id: fx.admin.id }, fx.buyer, { today: TODAY, app }), 'transfer_role_mismatch', 400);
  await expectError(service.transferApproval(db, quote.id, { version: submitted.version, to_user_id: fx.buyer.id }, fx.buyer, { today: TODAY, app }), 'transfer_to_self', 400);
  await expectError(service.transferApproval(db, quote.id, { version: 1, to_user_id: fx.buyer2.id }, fx.buyer, { today: TODAY, app }), 'version_conflict', 409);
  await expectError(service.transferApproval(db, 0, {}, fx.buyer, { today: TODAY, app }), 'invalid_quote_id', 400);
  await expectError(service.transferApproval(db, 999999, { version: 1 }, fx.buyer, { today: TODAY, app }), 'quote_not_found', 404);

  const transferred = await service.transferApproval(db, quote.id, {
    version: submitted.version, approval_id: step1.id, to_user_id: fx.buyer2.id, comment: '请乙处理',
  }, fx.buyer, { today: TODAY, app });
  assert.equal(transferred.version, 3);
  const step1Rows = transferred.approvals.filter((row) => row.step_no === 1);
  assert.equal(step1Rows.length, 2);
  assert.equal(step1Rows[0].status, 'transferred');
  assert.equal(step1Rows[1].status, 'pending');
  assert.equal(step1Rows[1].assignee_id, fx.buyer2.id);
  assert.equal(step1Rows[1].assignee_name, fx.buyer2.name);
  assert.ok(transferred.change_logs.some((log) => log.action === 'transfer'));
  const [[{ total: buyer2Notify }]] = await db.query(
    "SELECT COUNT(*) AS total FROM notifications WHERE type = 'procurement' AND user_id = ?",
    [fx.buyer2.id]
  );
  assert.ok(Number(buyer2Notify) >= 1);
  const buyer2Tasks = await service.listApprovals(db, { status: 'pending', mine: '1' }, fx.buyer2);
  assert.equal(buyer2Tasks.total, 1);
  assert.equal(buyer2Tasks.items[0].can_act, true);
  const buyerTasks = await service.listApprovals(db, { status: 'pending', mine: '1' }, fx.buyer);
  assert.equal(buyerTasks.total, 0);
  assert.equal(service.canActOnApproval(fx.buyer, step1Rows[1]), false);

  const afterStep1 = await service.approveQuote(db, quote.id, { version: 3, approval_id: step1Rows[1].id }, fx.buyer2, { today: TODAY, app });
  assert.equal(afterStep1.version, 4);
  const step2 = afterStep1.approvals.find((row) => row.step_no === 2 && row.status === 'pending');

  // 管理员终审步骤转办给另一位管理员
  const transferredAdmin = await service.transferApproval(db, quote.id, {
    version: 4, approval_id: step2.id, to_user_id: fx.admin2.id,
  }, fx.admin, { today: TODAY, app });
  assert.equal(transferredAdmin.version, 5);
  const final = await service.approveQuote(db, quote.id, { version: 5 }, fx.admin2, { today: TODAY, app });
  assert.equal(final.status, 'approved');
  assert.equal(final.version, 6);
});

test('reject, resubmit and withdraw flows', async () => {
  const quote = await createValid();
  const submitted = await service.submitQuote(db, quote.id, { version: 1 }, fx.buyer, { today: TODAY, app });
  const step1 = submitted.approvals.find((row) => row.step_no === 1);
  const afterStep1 = await service.approveQuote(db, quote.id, { version: 2, approval_id: step1.id }, fx.buyer, { today: TODAY, app });
  await expectError(service.rejectQuote(db, 0, {}, fx.admin, { today: TODAY, app }), 'invalid_quote_id', 400);
  await expectError(service.rejectQuote(db, 999999, { version: 1 }, fx.admin, { today: TODAY, app }), 'quote_not_found', 404);
  await expectError(service.rejectQuote(db, quote.id, { version: 3 }, fx.buyer, { today: TODAY, app }), 'approval_forbidden', 403);
  await expectError(service.rejectQuote(db, quote.id, { version: 2 }, fx.admin, { today: TODAY, app }), 'version_conflict', 409);

  const rejected = await service.rejectQuote(db, quote.id, { version: afterStep1.version, comment: '价格偏高' }, fx.admin, { today: TODAY, app });
  assert.equal(rejected.status, 'rejected');
  assert.ok(rejected.rejected_at);
  assert.ok(rejected.change_logs.some((log) => log.action === 'reject'));
  const sellerNotify = await db.query(
    "SELECT COUNT(*) AS total FROM notifications WHERE type = 'procurement' AND user_id = ? AND title LIKE '%驳回%'",
    [fx.buyer.id]
  );
  assert.ok(Number(sellerNotify[0][0].total) >= 1);
  await expectError(service.rejectQuote(db, quote.id, { version: rejected.version }, fx.admin, { today: TODAY, app }), 'quote_not_pending', 409);

  // 驳回后可重新提交，进入新一轮审批
  const resubmitted = await service.submitQuote(db, quote.id, { version: rejected.version }, fx.buyer, { today: TODAY, app });
  assert.equal(resubmitted.status, 'pending');
  assert.equal(resubmitted.approvals.length, 4);
  assert.ok(resubmitted.approvals.some((row) => row.round === 2 && row.status === 'pending'));

  const withdrawnQuote = await createValid();
  const submitted2 = await service.submitQuote(db, withdrawnQuote.id, { version: 1 }, fx.buyer, { today: TODAY, app });
  await expectError(service.withdrawQuote(db, 0, {}, fx.buyer, { today: TODAY, app }), 'invalid_quote_id', 400);
  await expectError(service.withdrawQuote(db, 999999, { version: 1 }, fx.admin, { today: TODAY, app }), 'quote_not_found', 404);
  await expectError(service.withdrawQuote(db, withdrawnQuote.id, { version: submitted2.version }, fx.buyer2, { today: TODAY, app }), 'withdraw_forbidden', 403);
  await expectError(service.withdrawQuote(db, withdrawnQuote.id, { version: 1 }, fx.buyer, { today: TODAY, app }), 'version_conflict', 409);
  const withdrawn = await service.withdrawQuote(db, withdrawnQuote.id, { version: submitted2.version, comment: '暂缓采购' }, fx.buyer, { today: TODAY, app });
  assert.equal(withdrawn.status, 'withdrawn');
  assert.ok(withdrawn.withdrawn_at);
  assert.ok(withdrawn.approvals.filter((row) => row.round === 1).every((row) => row.status === 'withdrawn'));
  assert.ok(withdrawn.change_logs.some((log) => log.action === 'withdraw'));
  await expectError(service.withdrawQuote(db, withdrawnQuote.id, { version: withdrawn.version }, fx.buyer, { today: TODAY, app }), 'quote_not_withdrawable', 409);

  const adminWithdrawQuote = await createValid();
  const submitted3 = await service.submitQuote(db, adminWithdrawQuote.id, { version: 1 }, fx.buyer, { today: TODAY, app });
  const adminWithdrawn = await service.withdrawQuote(db, adminWithdrawQuote.id, { version: submitted3.version }, fx.admin, { today: TODAY, app });
  assert.equal(adminWithdrawn.status, 'withdrawn');
});

test('change logs, options and helper edge cases', async () => {
  const quote = await createValid({ title: '日志单' });
  await service.updateQuote(db, quote.id, { version: 1, title: '日志单-改' }, fx.buyer, { today: TODAY });
  const logs = await service.listChangeLogs(db, { quote_id: quote.id, page_size: 1 });
  assert.equal(logs.total, 2);
  assert.equal(logs.items.length, 1);
  assert.equal(logs.items[0].action, 'update');
  const entityLogs = await service.listChangeLogs(db, { entity_type: 'dealer_quote', entity_id: quote.id, action: 'update', operator_id: fx.buyer.id });
  assert.equal(entityLogs.total, 1);
  assert.ok(entityLogs.items[0].diff_snapshot.changed_fields.includes('title'));
  assert.deepEqual(entityLogs.items[0].notify_channels, []);

  const options = await service.listOptions(db, fx.buyer);
  assert.ok(options.suppliers.some((row) => row.code === 'PSUP004' && row.status === 'inactive'));
  assert.ok(options.products.some((row) => row.code === 'PPRD001' && row.gross_margin === 25));
  assert.ok(options.approvers.some((row) => row.role === 'procurement_specialist'));
  assert.ok(!options.approvers.some((row) => row.role === 'store_manager'));
  assert.ok(options.statuses.includes('draft'));
  assert.ok(options.approval_statuses.includes('waiting'));
  assert.equal(options.current_user.id, fx.buyer.id);

  assert.equal(service.mapQuoteRow(null), null);
  assert.equal(service.mapApprovalRow(null), null);
  assert.equal(service.mapChangeLogRow(null), null);
  assert.equal(await service.loadQuoteRow(db, 999999, TODAY), null);
  assert.equal(await service.getQuoteDetail(db, 999999, { today: TODAY }), null);
  assert.equal(service.canActOnApproval(null, {}), false);
  assert.equal(service.canActOnApproval(fx.admin, null), false);
  assert.equal(service.canActOnApproval(fx.admin, { status: 'approved' }), false);
  assert.equal(service.canActOnApproval(fx.admin, { status: 'pending', quote_status: 'rejected' }), false);
  assert.equal(service.canActOnApproval(fx.admin, { status: 'pending', quote_status: 'pending', approver_role: 'admin' }), true);
  assert.equal(service.canActOnApproval(fx.buyer, { status: 'pending', quote_status: 'pending', approver_role: 'admin' }), false);
  assert.equal(service.canActOnApproval(fx.buyer, { status: 'pending', quote_status: 'pending', approver_role: 'procurement_specialist', assignee_id: fx.buyer2.id }), false);
  assert.equal(service.canActOnApproval(fx.buyer, { status: 'pending', quote_status: 'pending', approver_role: 'procurement_specialist', assignee_id: fx.buyer.id }), true);
  assert.equal(service.canActOnApproval(fx.manager, { status: 'pending', quote_status: 'pending', approver_role: 'procurement_specialist' }), false);
});

test('notification failures are isolated from business transaction', async () => {
  const notificationService = require('../../src/notification/service');
  const original = notificationService.dispatch;
  const warnings = [];
  notificationService.dispatch = async () => { throw new Error('notify down'); };
  try {
    const quote = await createValid({ title: '通知异常' });
    const result = await service.submitQuote(db, quote.id, { version: 1 }, fx.buyer, {
      today: TODAY,
      app: { db, config: { erp: { notify: {} } }, logger: { warn: (msg) => warnings.push(msg) } },
    });
    assert.equal(result.status, 'pending');
    assert.ok(warnings.length >= 1);
    assert.match(warnings[0], /procurement notify failed/);
  } finally {
    notificationService.dispatch = original;
  }
});
