'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const quote = require('../../src/sales-pricing/quote-service');
const pdm = require('../../src/pdm/service');

test('quote normalizes and merges cart item references', () => {
  assert.deepEqual(
    quote.normalizeQuoteItems([
      { product_id: 100, qty: 1 },
      { component_product_id: 100, qty: 2 },
      { productId: 101, quantity: 3 },
    ]),
    [
      { product_id: 100, qty: 3 },
      { product_id: 101, qty: 3 },
    ]
  );
  assert.throws(() => quote.normalizeQuoteItems([]), /order_items_required/);
  assert.throws(() => quote.normalizeQuoteItems([{ product_id: 1, qty: 0 }]), /invalid_quantity/);
  assert.throws(() => quote.normalizeQuoteItems([{ product_id: 1, qty: 1.5 }]), /quantity_must_be_integer/);
  assert.throws(() => quote.normalizeQuoteItems([{ product_id: 0 }]), /product_not_found/);
});

test('quote validates context and produces stable fingerprints', () => {
  assert.equal(quote.normalizeContext(undefined), 'retail');
  assert.equal(quote.normalizeContext('simulation'), 'simulation');
  assert.throws(() => quote.normalizeContext('unknown'), /invalid_quote_context/);

  const payload = { context: 'retail', store_id: 3, items: [{ product_id: 100, qty: 1 }] };
  const items = quote.normalizeQuoteItems(payload.items);
  const h1 = quote.requestFingerprint(payload, 'retail', items);
  const h2 = quote.requestFingerprint(payload, 'retail', items);
  const h3 = quote.requestFingerprint({ ...payload, store_id: 4 }, 'retail', items);
  assert.equal(h1, h2);
  assert.notEqual(h1, h3);
  assert.match(h1, /^[a-f0-9]{64}$/);
});

test('quoteCart uses canonical PDM pricing and strips cost for non-admin', async () => {
  const originalBuild = pdm.buildInputLines;
  const originalPrice = pdm.priceLines;
  pdm.buildInputLines = async (_db, items) => items;
  pdm.priceLines = async () => ({
    lines: [{
      component_product_id: 100,
      component_product_type: 'service',
      component_code: 'PRD0176',
      component_name: '1 Year Warranty',
      component_unit: 'set',
      qty: 1,
      unit_price: 1,
      amount: 1,
      cost_price: 0,
      cost_amount: 0,
      component_service_pricing_mode: 'ratio',
    }],
    total_sale_price: 1,
    total_cost_price: 0,
    gross_margin: 100,
    bases: { module: 1, inverter: 0, battery: 0 },
  });

  const db = {
    async query() {
      return [[{
        id: 100,
        product_type: 'service',
        status: 'active',
        sale_status: 'on_sale',
        service_pricing_mode: 'ratio',
        min_service_price: null,
      }]];
    },
  };

  try {
    const adminResult = await quote.quoteCart(db, {
      context: 'package_preview',
      apply_promotions: false,
      items: [{ product_id: 100, qty: 1 }],
    }, { role: 'admin' });
    assert.equal(adminResult.engine_version, quote.ENGINE_VERSION);
    assert.equal(adminResult.lines[0].unit_price, 1);
    assert.equal(adminResult.totals.total_after, 1);
    assert.equal(adminResult.totals.gross_margin, 100);
    assert.equal(adminResult.lines[0].cost_amount, 0);
    assert.match(adminResult.result_fingerprint, /^[a-f0-9]{64}$/);

    const clerkResult = await quote.quoteCart(db, {
      context: 'package_preview',
      apply_promotions: false,
      items: [{ product_id: 100, qty: 1 }],
    }, { role: 'store_clerk', store_id: 3 });
    assert.equal(clerkResult.totals.total_after, 1);
    assert.equal('gross_margin' in clerkResult.totals, false);
    assert.equal('cost_amount' in clerkResult.lines[0], false);
  } finally {
    pdm.buildInputLines = originalBuild;
    pdm.priceLines = originalPrice;
  }
});
