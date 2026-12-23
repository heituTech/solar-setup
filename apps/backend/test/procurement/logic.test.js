'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const logic = require('../../src/procurement/logic');

test('rounding and date helpers', () => {
  assert.equal(logic.roundMoney(133.333), 133.33);
  assert.equal(logic.roundMoney('12.5'), 12.5);
  assert.equal(logic.roundMoney('bad'), 0);
  assert.equal(logic.roundRate(25.555), 25.56);
  assert.equal(logic.roundRate('bad'), 0);
  assert.equal(logic.dateOnly('2026-12-23 10:20:30'), '2026-12-23');
  assert.equal(logic.dateOnly(new Date(2026, 0, 5)), '2026-01-05');
  assert.equal(logic.dateOnly('invalid'), null);
  assert.equal(logic.dateOnly(null), null);
  assert.equal(logic.todayString(new Date(2026, 11, 23)), '2026-12-23');
});

test('resolveMarginRate prioritises product gross margin, then quote margin, then default', () => {
  assert.deepEqual(logic.resolveMarginRate({ productGrossMargin: 25, quoteMarginRate: 40 }), { rate: 25, source: 'product_margin' });
  assert.deepEqual(logic.resolveMarginRate({ productGrossMargin: 0, quoteMarginRate: 40 }), { rate: 40, source: 'quote_margin' });
  assert.deepEqual(logic.resolveMarginRate({ productGrossMargin: 100, quoteMarginRate: null }), { rate: 30, source: 'default_margin' });
  assert.deepEqual(logic.resolveMarginRate({}), { rate: 30, source: 'default_margin' });
  assert.deepEqual(logic.resolveMarginRate(), { rate: 30, source: 'default_margin' });
});

test('calculateSalePrice and applySalePrice', () => {
  assert.equal(logic.calculateSalePrice(100, 25), 133.33);
  assert.equal(logic.calculateSalePrice(100, 0), 100);
  assert.equal(logic.calculateSalePrice(0, 25), 0);
  assert.equal(logic.calculateSalePrice(100, 100), 0);
  assert.equal(logic.calculateSalePrice(100, -1), 0);
  assert.equal(logic.calculateSalePrice(100, 'bad'), 0);
  const result = logic.applySalePrice('100', { productGrossMargin: 20 });
  assert.deepEqual(result, { sale_price: 125, gross_margin_rate: 20, margin_source: 'product_margin' });
  const fallback = logic.applySalePrice(100, { productGrossMargin: 0, quoteMarginRate: 0 });
  assert.equal(fallback.margin_source, 'default_margin');
  assert.equal(fallback.sale_price, 142.86);
});

test('evaluateQuoteValidity covers every invalid rule', () => {
  const today = '2026-12-23';
  const base = {
    quoted_price: 100, status: 'approved', supplier_id: 1, supplier_status: 'active',
    product_id: 2, product_status: 'active', valid_from: '2026-12-01', valid_until: '2026-12-31',
  };
  assert.deepEqual(logic.evaluateQuoteValidity(base, { today }), { valid: true, reasons: [] });
  assert.deepEqual(logic.evaluateQuoteValidity(null).reasons, ['quote_missing']);
  assert.ok(logic.evaluateQuoteValidity({ ...base, status: 'rejected' }, { today }).reasons.includes('status_inactive'));
  assert.ok(logic.evaluateQuoteValidity({ ...base, status: 'withdrawn' }, { today }).reasons.includes('status_inactive'));
  assert.ok(logic.evaluateQuoteValidity({ ...base, status: 'invalid' }, { today }).reasons.includes('status_inactive'));
  assert.ok(logic.evaluateQuoteValidity({ ...base, quoted_price: 0 }, { today }).reasons.includes('invalid_price'));
  assert.ok(logic.evaluateQuoteValidity({ ...base, supplier_id: null }, { today }).reasons.includes('supplier_missing'));
  assert.ok(logic.evaluateQuoteValidity({ ...base, supplier_status: 'inactive' }, { today }).reasons.includes('supplier_inactive'));
  assert.ok(logic.evaluateQuoteValidity({ ...base, product_id: null }, { today }).reasons.includes('product_missing'));
  assert.ok(logic.evaluateQuoteValidity({ ...base, product_status: 'disabled' }, { today }).reasons.includes('product_inactive'));
  assert.ok(logic.evaluateQuoteValidity({ ...base, valid_from: '2026-12-24' }, { today }).reasons.includes('not_effective'));
  assert.ok(logic.evaluateQuoteValidity({ ...base, valid_until: '2026-12-22' }, { today }).reasons.includes('quote_expired'));
  assert.equal(logic.evaluateQuoteValidity({ ...base, valid_from: null, valid_until: null }, { today }).valid, true);
});

test('filterValidQuotes splits valid and invalid rows with annotation', () => {
  const today = '2026-12-23';
  const rows = [
    { id: 1, quoted_price: 100, status: 'approved', supplier_id: 1, supplier_status: 'active', product_id: 1, product_status: 'active', valid_until: '2026-12-31' },
    { id: 2, quoted_price: 0, status: 'approved', supplier_id: 1, supplier_status: 'active', product_id: 1, product_status: 'active', valid_until: '2026-12-31' },
    { id: 3, quoted_price: 50, status: 'approved', supplier_id: 1, supplier_status: 'active', product_id: 1, product_status: 'active', valid_until: '2026-01-01' },
  ];
  const { valid, invalid } = logic.filterValidQuotes(rows, { today });
  assert.deepEqual(valid.map((row) => row.id), [1]);
  assert.equal(valid[0].is_valid, true);
  assert.deepEqual(invalid.map((row) => row.id), [2, 3]);
  assert.deepEqual(invalid[0].invalid_reasons, ['invalid_price']);
  assert.deepEqual(invalid[1].invalid_reasons, ['quote_expired']);
  assert.deepEqual(logic.filterValidQuotes([]), { valid: [], invalid: [] });
});

test('validitySql produces consistent clause and params', () => {
  const { sql, params } = logic.validitySql({ today: '2026-12-23' });
  assert.match(sql, /q\.quoted_price > 0/);
  assert.match(sql, /s\.status = 'active'/);
  assert.equal(params.length, 5);
  assert.equal(params[3], '2026-12-23');
  const custom = logic.validitySql({ quoteAlias: 'x', supplierAlias: 'y', productAlias: 'z', today: '2026-01-01' });
  assert.match(custom.sql, /x\.status NOT IN/);
  assert.equal(custom.params[4], '2026-01-01');
});

test('diffSnapshots reports changed fields', () => {
  assert.deepEqual(logic.diffSnapshots(null, null), { changed_fields: [], changes: {} });
  const diff = logic.diffSnapshots({ a: 1, b: 'x' }, { a: 2, b: 'x', c: 3 });
  assert.deepEqual(diff.changed_fields.sort(), ['a', 'c']);
  assert.deepEqual(diff.changes.a, { before: 1, after: 2 });
  assert.deepEqual(diff.changes.c, { before: null, after: 3 });
  assert.deepEqual(logic.diffSnapshots({ a: 1 }, { a: 1 }).changed_fields, []);
});

test('computeQuoteDiff highlights differences and best metrics', () => {
  const rows = [
    { id: 1, quote_no: 'DQ1', supplier_name: 'A', quoted_price: 100, sale_price: 133.33, gross_margin_rate: 25, lead_time_days: 10 },
    { id: 2, quote_no: 'DQ2', supplier_name: 'A', quoted_price: 90, sale_price: 120, gross_margin_rate: 25, lead_time_days: 15 },
  ];
  const diff = logic.computeQuoteDiff(rows);
  assert.ok(diff.diff_fields.includes('quoted_price'));
  assert.ok(diff.diff_fields.includes('lead_time_days'));
  assert.ok(!diff.diff_fields.includes('supplier_name'));
  assert.ok(!diff.diff_fields.includes('gross_margin_rate'));
  assert.deepEqual(diff.highlights['1'], diff.diff_fields);
  assert.equal(diff.summary.lowest_quoted_price, 90);
  assert.equal(diff.summary.lowest_quoted_quote_id, 2);
  assert.equal(diff.summary.lowest_sale_price, 120);
  assert.equal(diff.summary.highest_margin_rate, 25);
  assert.equal(diff.summary.fastest_lead_time_days, 10);
  const single = logic.computeQuoteDiff([rows[0]]);
  assert.deepEqual(single.diff_fields, []);
  assert.equal(single.summary.count, 1);
  const empty = logic.computeQuoteDiff();
  assert.equal(empty.summary.count, 0);
  assert.equal(empty.summary.lowest_quoted_price, null);
});

test('cursor encode/decode', () => {
  const token = logic.encodeCursor({ id: 42, created_at: '2026-12-23 10:00:00' });
  assert.deepEqual(logic.decodeCursor(token), { created_at: '2026-12-23 10:00:00', id: 42 });
  assert.equal(logic.encodeCursor(null), null);
  assert.equal(logic.decodeCursor(''), null);
  assert.equal(logic.decodeCursor('not-a-token'), null);
  const badJson = Buffer.from(JSON.stringify({ created_at: '2026-12-23', id: 'bad' })).toString('base64url');
  assert.equal(logic.decodeCursor(badJson), null);
  const missing = Buffer.from(JSON.stringify(null)).toString('base64url');
  assert.equal(logic.decodeCursor(missing), null);
});

test('CSV escaping, formula injection guard and BOM export', () => {
  assert.equal(logic.sanitizeCsvText('=SUM(A1)'), "'=SUM(A1)");
  assert.equal(logic.sanitizeCsvText('+1'), "'+1");
  assert.equal(logic.sanitizeCsvText('@cmd'), "'@cmd");
  assert.equal(logic.sanitizeCsvText('正常文本'), '正常文本');
  assert.equal(logic.escapeCsvValue('a,b'), '"a,b"');
  assert.equal(logic.escapeCsvValue('a"b'), '"a""b"');
  assert.equal(logic.escapeCsvValue(null), '');
  const csv = logic.buildCompareCsv([
    { quote_no: 'DQ1', supplier_name: '=危险', quoted_price: '100' },
    { quote_no: 'DQ2', supplier_name: 'A,B', quoted_price: '90' },
  ], [
    { key: 'quote_no', label: '报价单号' },
    { key: 'supplier_name', label: '供应商' },
    { key: 'quoted_price', label: '经销商报价' },
  ]);
  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes('报价单号,供应商,经销商报价'));
  assert.ok(csv.includes('DQ1,\'=危险,100'));
  assert.ok(csv.includes('"A,B"'));
  const defaultCsv = logic.buildCompareCsv([]);
  assert.ok(defaultCsv.includes('报价单号'));
});
