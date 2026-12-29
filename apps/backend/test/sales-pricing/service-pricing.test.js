'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const pricing = require('../../src/sales-pricing/service');

test('normalizePricingTarget defaults to product and recognizes service', () => {
  assert.equal(pricing.normalizePricingTarget(undefined), 'product');
  assert.equal(pricing.normalizePricingTarget('product'), 'product');
  assert.equal(pricing.normalizePricingTarget('service'), 'service');
  assert.equal(pricing.normalizePricingTarget('other'), 'product');
});

test('service price fields have one canonical list and PDM input sanitizer strips them', () => {
  assert.deepEqual([...pricing.SERVICE_PRICE_FIELDS], [
    'sale_price',
    'service_pricing_mode',
    'service_ratio_module',
    'service_ratio_inverter',
    'service_ratio_battery',
    'min_service_price',
  ]);
  const cleaned = pricing.omitServicePriceFields({
    name: 'Installation Service',
    service_description: 'Install',
    sale_price: 999,
    service_pricing_mode: 'ratio',
    service_ratio_module: 12,
    service_ratio_inverter: 3,
    service_ratio_battery: 4,
    min_service_price: 50,
    service_retail_enabled: true,
  });
  assert.deepEqual(cleaned, {
    name: 'Installation Service',
    service_description: 'Install',
    service_retail_enabled: true,
  });
});

test('parseServicePricingBody parses fixed price and falls back to existing ratios', () => {
  const result = pricing.parseServicePricingBody(
    { service_pricing_mode: 'fixed', sale_price: '12.345' },
    {
      service_ratio_module: 10,
      service_ratio_inverter: '20.5',
      service_ratio_battery: 30,
      min_service_price: '5.2',
    }
  );
  assert.deepEqual(result, {
    service_pricing_mode: 'fixed',
    service_ratio_module: 10,
    service_ratio_inverter: 20.5,
    service_ratio_battery: 30,
    min_service_price: 5.2,
    sale_price: 12.35,
  });
});

test('parseServicePricingBody forces ratio service sale price to zero and normalizes min price', () => {
  const result = pricing.parseServicePricingBody({
    service_pricing_mode: 'ratio',
    service_ratio_module: '12.345',
    service_ratio_inverter: 8,
    service_ratio_battery: 0,
    min_service_price: '',
    sale_price: 999,
  });
  assert.equal(result.service_pricing_mode, 'ratio');
  assert.equal(result.sale_price, 0);
  assert.equal(result.service_ratio_module, 12.35);
  assert.equal(result.min_service_price, null);
});

test('parseServicePricingBody rejects invalid ratio and negative fixed price', () => {
  assert.throws(
    () => pricing.parseServicePricingBody({ service_pricing_mode: 'ratio', service_ratio_module: 101 }),
    /invalid_service_ratio/
  );
  assert.throws(
    () => pricing.parseServicePricingBody({ service_pricing_mode: 'fixed', sale_price: -1 }),
    /invalid_sale_price/
  );
  assert.throws(
    () => pricing.parseServicePricingBody({ service_pricing_mode: 'fixed', sale_price: '' }),
    /invalid_sale_price/
  );
});

test('mapPricingRow exposes manual service pricing fields', () => {
  const row = pricing.mapPricingRow({
    product_id: 100,
    code: 'PRD0176',
    name: 'Warranty',
    product_type: 'service',
    margin_mode: 'manual',
    service_pricing_mode: 'ratio',
    service_ratio_module: 12.3,
    service_ratio_inverter: 4,
    service_ratio_battery: 6,
    min_service_price: 100,
    service_retail_enabled: 0,
    service_package_enabled: 1,
    cost_price: 0,
    sale_price: 0,
  });
  assert.equal(row.product_type, 'service');
  assert.equal(row.margin_mode, 'manual');
  assert.equal(row.service_pricing_mode, 'ratio');
  assert.equal(row.min_service_price, 100);
  assert.equal(row.service_package_enabled, 1);
  assert.equal(row.service_retail_enabled, 0);
});

test('mapPricingRow keeps project and retail margin fields independent', () => {
  const rateRow = pricing.mapPricingRow({
    product_id: 101,
    margin_mode: 'rate',
    margin_rate: 34,
    project_margin_rate: 30,
    margin_amount: 0,
    cost_price: 66,
    sale_price: 100,
  });
  assert.equal(rateRow.retail_margin_rate, 34);
  assert.equal(rateRow.project_margin_rate, 30);

  const amountRow = pricing.mapPricingRow({
    product_id: 102,
    margin_mode: 'amount',
    margin_rate: 30,
    project_margin_rate: 30,
    margin_amount: 20,
    cost_price: 80,
    sale_price: 100,
  });
  assert.equal(amountRow.retail_margin_rate, 20);
  assert.equal(amountRow.project_margin_rate, 30);
});

test('project margin default constant remains 30 percent', () => {
  assert.equal(pricing.PROJECT_MARGIN_DEFAULT_RATE, 30);
  assert.deepEqual(pricing.PROJECT_MARGIN_RULE, { channel: 'project', material_tag: 'default' });
});
