'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');

const simulator = require('../../src/order-simulator/service');

test('项目订单模拟器按项目毛利率从成本反算物料单价', () => {
  const price = simulator.projectScopedUnitPrice({
    product_type: 'material',
    cost_price: 1.8,
    sale_price: 3,
    project_margin_rate: 30,
  });
  assert.equal(price, 2.57);
});

test('项目毛利率缺失或非法时回退全局默认 30%', () => {
  assert.equal(simulator.resolveProjectMarginRate({ project_margin_rate: null }, 30), 30);
  assert.equal(simulator.resolveProjectMarginRate({ project_margin_rate: 120 }, 30), 30);
  assert.equal(simulator.projectScopedUnitPrice({
    product_type: 'material',
    cost_price: 100,
    sale_price: 150,
    project_margin_rate: 120,
  }, 30), 142.86);
});

test('非物料继续使用自身售价，零成本物料不生成零价', () => {
  assert.equal(simulator.projectScopedUnitPrice({
    product_type: 'service',
    sale_price: 88.5,
    cost_price: 0,
    project_margin_rate: 30,
  }), 88.5);
  assert.equal(simulator.projectScopedUnitPrice({
    product_type: 'material',
    sale_price: 12.3,
    cost_price: 0,
    project_margin_rate: 30,
  }), 12.3);
});

test('组合优先使用项目口径 BOM 汇总价，比例服务仍按基数计算', () => {
  const bases = {
    module: 100,
    inverter: 200,
    battery: 0,
    combinationPrices: new Map([[77, 321.456]]),
  };
  assert.equal(simulator.effectiveUnitPrice({
    id: 77,
    product_type: 'combination',
    sale_price: 999,
  }, bases, 30), 321.46);
  assert.equal(simulator.effectiveUnitPrice({
    id: 88,
    product_type: 'service',
    service_pricing_mode: 'ratio',
    service_ratio_module: 10,
    service_ratio_inverter: 5,
    service_ratio_battery: 0,
  }, bases, 30), 20);
});
