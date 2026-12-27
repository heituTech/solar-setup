'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const repoRoot = path.resolve(__dirname, '../../../..');
const backendRoot = path.join(repoRoot, 'apps/backend/src');
const frontendRoot = path.join(repoRoot, 'apps/frontend/src');

function read(relativeRoot, relativePath) {
  const absolute = path.join(relativeRoot, relativePath);
  assert.ok(fs.existsSync(absolute), `missing expected file: ${relativePath}`);
  return fs.readFileSync(absolute, 'utf8');
}

function walkJs(directory) {
  const files = [];
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...walkJs(absolute));
    else if (entry.name.endsWith('.js')) files.push(absolute);
  }
  return files;
}

const backendScenarios = [
  {
    id: 'retail-order',
    label: '门店临售订单',
    file: 'sales/service.js',
    patterns: ['async function createOrder', 'INSERT INTO sales_orders', 'INSERT INTO sales_order_items', 'promotionService.applyPromotions'],
  },
  {
    id: 'quote-to-order',
    label: '报价转销售单',
    file: 'sales/service.js',
    patterns: ['async function createOrderFromQuote', 'SELECT * FROM quotes', 'promotionService.applyPromotions'],
  },
  {
    id: 'project-quote',
    label: '项目工单报价与项目套餐',
    file: 'project/service.js',
    patterns: ['async function createQuote', 'async function saveProjectPackage', 'INSERT INTO quotes', 'resolveProposalLines'],
  },
  {
    id: 'manual-engineering-quote',
    label: '结构/电气人工报价',
    file: 'project/service.js',
    patterns: ['function normalizeStructuralItem', 'INSERT INTO structural_quote_items', 'INSERT INTO electrical_quote_items'],
  },
  {
    id: 'contract-change-refund',
    label: '合同、变更与退款人工金额',
    files: ['project/service.js', 'project/refund-service.js'],
    patternGroups: [
      ['INSERT INTO contracts', 'INSERT INTO project_change_orders', 'UPDATE contracts SET amount = amount + ?'],
      ['async function createRefund', 'INSERT INTO customer_refunds'],
    ],
  },
  {
    id: 'order-simulator',
    label: '订单模拟器',
    file: 'order-simulator/service.js',
    patterns: ['async function calculate', 'function computeRatioBases', 'function effectiveUnitPrice', 'INSERT INTO order_simulations'],
  },
  {
    id: 'promotion-engine',
    label: '促销预览与核销引擎',
    file: 'promotions/service.js',
    patterns: ['async function preview', 'async function applyPromotions', 'async function commitPromotions', 'unit_price'],
  },
  {
    id: 'pdm-pricing-kernel',
    label: 'PDM/BOM/套餐计价内核',
    file: 'pdm/service.js',
    patterns: ['function calcServicePrice', 'async function priceLines', 'async function resolveProposalLines', 'async function previewPackage'],
  },
  {
    id: 'sales-pricing-config',
    label: '销售定价配置与服务价格写入',
    file: 'sales-pricing/service.js',
    patterns: ['async function updatePricing', 'async function updateServicePricingWithConn', 'SERVICE_PRICE_FIELDS', 'omitServicePriceFields'],
  },
  {
    id: 'master-write-bypass',
    label: 'Master 通用产品写入旁路',
    file: 'master/service.js',
    patterns: ['async function create', 'async function update', 'sale_price', 'cost_price'],
  },
  {
    id: 'finance-receipt',
    label: '财务收款/核销',
    file: 'finance/service.js',
    patterns: ['async function receive', 'async function confirmReceipt', 'UPDATE receivables SET received_amount'],
  },
  {
    id: 'aftersales-manual-amount',
    label: '售后报价/索赔人工金额',
    file: 'aftersales/service.js',
    patterns: ['quote_amount', 'claim_amount'],
  },
];

const frontendScenarios = [
  { id: 'pos', label: '门店临售 POS', file: 'views/sales/SalesOrdersView.vue', patterns: ['/sales/orders', 'unit_price'] },
  { id: 'simulator', label: '订单模拟器页面', file: 'views/order-simulator/OrderSimulatorView.vue', patterns: ['/order-simulator/calculate', 'service_ratio_module'] },
  { id: 'project', label: '项目工单报价页面', file: 'views/project/ProjectDetailView.vue', patterns: ['/quotes', '/sales/orders/from-quote', 'discount_amount'] },
  { id: 'engineering-panel', label: '电气报价与变更面板', file: 'views/project/ProjectExecutionPanel.vue', patterns: ['electrical-quote', 'change-orders', 'price_delta'] },
  { id: 'package-simulator', label: '套餐模拟器', file: 'components/PackageSimulator.vue', patterns: ['/pdm/package-preview', 'total_sale_price'] },
  { id: 'promotion-preview', label: '促销试算页面', file: 'views/promotions/PromotionsView.vue', patterns: ['/promotions/preview'] },
  { id: 'pdm-pricing-entry', label: 'PDM 服务定价跳转', file: 'views/pdm/PdmView.vue', patterns: ['goServicePricing', '/sales/product-pricing'] },
  { id: 'pricing-admin', label: '销售定价管理页', file: 'views/sales/ProductPricingView.vue', patterns: ['/sales/product-pricing', "route.query.target === 'service'"] },
];

test('pricing entrypoint inventory covers every known order/quote/money path', () => {
  const backendInventory = backendScenarios.map((scenario) => {
    if (scenario.file) {
      const source = read(backendRoot, scenario.file);
      for (const pattern of scenario.patterns || []) {
        assert.ok(source.includes(pattern), `${scenario.id}: missing backend marker ${pattern} in ${scenario.file}`);
      }
      return { id: scenario.id, label: scenario.label, files: [scenario.file], status: 'classified' };
    }

    const files = scenario.files || [];
    files.forEach((file, index) => {
      const source = read(backendRoot, file);
      for (const pattern of scenario.patternGroups[index] || []) {
        assert.ok(source.includes(pattern), `${scenario.id}: missing backend marker ${pattern} in ${file}`);
      }
    });
    return { id: scenario.id, label: scenario.label, files, status: 'manual-track-or-write-path' };
  });

  const frontendInventory = frontendScenarios.map((scenario) => {
    const source = read(frontendRoot, scenario.file);
    for (const pattern of scenario.patterns) {
      assert.ok(source.includes(pattern), `${scenario.id}: missing frontend marker ${pattern} in ${scenario.file}`);
    }
    return { id: scenario.id, label: scenario.label, file: scenario.file, status: 'classified' };
  });

  const writeTables = new Set();
  const writePattern = /\b(?:INSERT\s+INTO|UPDATE)\s+([`a-zA-Z_][`a-zA-Z0-9_]*)/gi;
  for (const file of walkJs(backendRoot)) {
    const source = fs.readFileSync(file, 'utf8');
    for (const match of source.matchAll(writePattern)) {
      const table = match[1].replaceAll('`', '');
      if (/order|quote|contract|refund|receivable|payment|simulation|service_request|project_package|change_order/i.test(table)) {
        writeTables.add(table);
      }
    }
  }

  for (const table of [
    'sales_orders',
    'sales_order_items',
    'quotes',
    'project_packages',
    'structural_quote_items',
    'electrical_quote_items',
    'contracts',
    'project_change_orders',
    'customer_refunds',
    'order_simulations',
    'order_simulation_items',
    'receivables',
    'payment_plans',
    'service_requests',
  ]) {
    assert.ok(writeTables.has(table), `expected money/order write table to be inventoried: ${table}`);
  }

  const duplicateRiskFiles = ['order-simulator/service.js', 'pdm/service.js', 'sales-pricing/service.js']
    .map((file) => ({ file, source: read(backendRoot, file) }))
    .filter(({ source }) => source.includes('service_ratio_module'))
    .map(({ file }) => file);

  const report = {
    engine_version: 'inventory-baseline-v1',
    backendScenarios: backendInventory,
    frontendScenarios: frontendInventory,
    writeTables: [...writeTables].sort(),
    ratioAwareFiles: duplicateRiskFiles,
    targetArchitecture: 'sales-pricing canonical quote service + promotion engine + separated manual track',
  };

  if (process.env.PRICING_AUDIT_REPORT === '1') {
    console.log(JSON.stringify(report, null, 2));
  }

  assert.equal(backendInventory.length, 12);
  assert.equal(frontendInventory.length, 8);
});
