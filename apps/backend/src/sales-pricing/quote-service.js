'use strict';

const crypto = require('node:crypto');
const { badRequest } = require('../common/http');
const productAvailability = require('../common/productAvailability');

const ENGINE_VERSION = 'sales-pricing-quote-v1';
const QUOTE_CONTEXTS = Object.freeze([
  'retail',
  'project_quote',
  'order_from_quote',
  'simulation',
  'package_preview',
  'promotion_preview',
]);
const STORE_REQUIRED_CONTEXTS = new Set([
  'retail',
  'project_quote',
  'order_from_quote',
  'simulation',
  'promotion_preview',
]);

function roundMoney(value) {
  return Math.round((Number(value) || 0) * 100) / 100;
}

function normalizeQuoteItems(rawItems) {
  const list = Array.isArray(rawItems) ? rawItems : [];
  if (!list.length) badRequest('order_items_required');

  const merged = new Map();
  for (const raw of list) {
    const productId = Number(raw.product_id ?? raw.component_product_id ?? raw.productId ?? raw.id);
    if (!Number.isInteger(productId) || productId <= 0) badRequest('product_not_found');
    const qty = Number(raw.qty ?? raw.quantity ?? 1);
    if (!Number.isFinite(qty) || qty <= 0) badRequest('invalid_quantity');
    if (!Number.isInteger(qty)) badRequest('quantity_must_be_integer');
    merged.set(productId, (merged.get(productId) || 0) + qty);
  }
  return [...merged.entries()].map(([product_id, qty]) => ({ product_id, qty }));
}

function normalizeContext(value) {
  const context = value ? String(value) : 'retail';
  if (!QUOTE_CONTEXTS.includes(context)) badRequest('invalid_quote_context');
  return context;
}

function requestFingerprint(payload, context, items) {
  return crypto.createHash('sha256').update(JSON.stringify({
    engine: ENGINE_VERSION,
    context,
    store_id: payload.store_id ?? null,
    customer_id: payload.customer_id ?? null,
    at: payload.at ?? null,
    items,
    apply_promotions: payload.apply_promotions !== false,
  })).digest('hex');
}

function resultFingerprint(requestHash, totals, lines) {
  return crypto.createHash('sha256').update(JSON.stringify({
    requestHash,
    totals,
    lines: lines.map((line) => [
      line.product_id,
      line.qty,
      line.unit_price,
      line.original_amount,
      line.discount_amount,
      line.amount,
    ]),
  })).digest('hex');
}

function baselineLinesFromPriced(priced) {
  return priced.lines.map((line) => ({
    ...line,
    product_id: Number(line.component_product_id),
    item_type: line.component_product_type,
    product_code: line.component_code,
    product_name: line.component_name,
    unit: line.component_unit,
    qty: Number(line.qty),
    unit_price: roundMoney(line.unit_price),
    amount: roundMoney(line.amount),
    package_components: Array.isArray(line.component_members) ? line.component_members : undefined,
  }));
}

function applyPriceFloors(priced, productMap) {
  const warnings = [];
  const lines = priced.lines.map((line) => {
    const product = productMap.get(Number(line.component_product_id));
    const type = line.component_product_type;
    const floor = roundMoney(
      type === 'service' || type === 'service_package'
        ? (product && product.min_service_price) || 0
        : (product && product.min_sale_price) || 0
    );
    const unitPrice = roundMoney(line.unit_price);
    if (floor > 0 && unitPrice < floor) {
      const qty = Number(line.qty);
      warnings.push({
        code: 'minimum_price_applied',
        product_id: Number(line.component_product_id),
        floor_price: floor,
        original_unit_price: unitPrice,
      });
      return {
        ...line,
        unit_price: floor,
        amount: roundMoney(floor * qty),
        floor_price: floor,
        price_adjusted_to_floor: true,
      };
    }
    if (type === 'service' && line.component_pricing_mode === 'ratio' && unitPrice === 0) {
      warnings.push({
        code: 'ratio_service_zero_base',
        product_id: Number(line.component_product_id),
        message: 'Ratio service has no module/inverter/battery base amount in this cart',
      });
    }
    return line;
  });
  const totalSale = roundMoney(lines.reduce((sum, line) => sum + Number(line.amount || 0), 0));
  const totalCost = roundMoney(lines.reduce((sum, line) => sum + Number(line.cost_amount || 0), 0));
  return {
    ...priced,
    lines,
    total_sale_price: totalSale,
    total_cost_price: totalCost,
    gross_margin: totalSale > 0 ? roundMoney((totalSale - totalCost) / totalSale * 100) : 0,
    warnings,
  };
}

function stripCostData(value) {
  if (Array.isArray(value)) return value.map(stripCostData);
  if (!value || typeof value !== 'object') return value;
  const cleaned = {};
  for (const [key, item] of Object.entries(value)) {
    if (['cost_price', 'cost_amount', 'total_cost', 'gross_margin'].includes(key)) continue;
    cleaned[key] = stripCostData(item);
  }
  return cleaned;
}

async function loadCustomer(db, payload) {
  if (payload.customer && typeof payload.customer === 'object') return payload.customer;
  const customerId = Number(payload.customer_id);
  if (!Number.isInteger(customerId) || customerId <= 0) return null;
  const [rows] = await db.query(
    'SELECT id, name, phone, customer_type, tier FROM customers WHERE id = ? LIMIT 1',
    [customerId]
  );
  return rows[0] || null;
}

/**
 * 销售定价域唯一交易报价内核。
 * 写库入口（sales/project/order-simulator）应在自身事务内直接调用本函数，
 * 不要通过 HTTP 自调用，以免破坏事务原子性和回滚边界。
 */
async function quoteCart(db, payload = {}, user = null, options = {}) {
  const context = normalizeContext(payload.context);
  const items = normalizeQuoteItems(payload.items || payload.lines);
  const requestHash = requestFingerprint(payload, context, items);

  const requestedStoreId = Number(payload.store_id);
  const storeId = user && user.role === 'admin'
    ? (Number.isInteger(requestedStoreId) && requestedStoreId > 0 ? requestedStoreId : null)
    : Number(user && user.store_id) || null;
  if (STORE_REQUIRED_CONTEXTS.has(context) && !storeId) badRequest('store_required');

  const ids = items.map((item) => item.product_id);
  const [products] = await db.query(
    `SELECT * FROM products WHERE id IN (${ids.map(() => '?').join(',')})`,
    ids
  );
  const productMap = new Map(products.map((row) => [Number(row.id), row]));
  for (const item of items) {
    if (!productMap.has(item.product_id)) badRequest('product_not_found');
  }

  const availability = productAvailability.inspectBatch(products, user);
  for (const blocked of availability.hardBlocked || []) {
    if (blocked.reason === 'inactive') badRequest('product_inactive');
    badRequest('product_not_found');
  }

  // 运行时懒引用避免 sales-pricing ↔ pdm 在模块加载期形成循环依赖。
  const pdm = require('../pdm/service');
  const inputLines = await pdm.buildInputLines(db, items, { allowPackage: true });
  const pricedBeforeFloor = await pdm.priceLines(db, inputLines);
  const priced = applyPriceFloors(pricedBeforeFloor, productMap);
  const baselineLines = baselineLinesFromPriced(priced);
  const customer = await loadCustomer(db, payload);
  const includePromotions = options.includePromotions !== false && payload.apply_promotions !== false && Boolean(storeId);

  let promotionResult = null;
  let finalLines = baselineLines;
  let promotions = [];
  if (includePromotions) {
    const promotionService = require('../promotions/service');
    promotionResult = await promotionService.applyPromotions(db, {
      storeId,
      customer,
      lines: baselineLines,
      user,
      at: payload.at ? new Date(String(payload.at).replace(' ', 'T')) : new Date(),
      dryRun: true,
      persist: false,
    });
    finalLines = promotionResult.lines;
    promotions = promotionResult.applications;
  }

  const totals = {
    total_before: roundMoney(promotionResult ? promotionResult.total_before : priced.total_sale_price),
    total_discount: roundMoney(promotionResult ? promotionResult.total_discount : 0),
    total_after: roundMoney(promotionResult ? promotionResult.total_after : priced.total_sale_price),
    total_cost: roundMoney(priced.total_cost_price),
    gross_margin: roundMoney(priced.gross_margin),
  };
  const result = {
    engine_version: ENGINE_VERSION,
    fingerprint: requestHash,
    result_fingerprint: resultFingerprint(requestHash, totals, finalLines),
    context,
    store_id: storeId,
    customer: customer ? {
      id: customer.id || null,
      name: customer.name || null,
      phone: customer.phone || null,
      customer_type: customer.customer_type || null,
      tier: customer.tier || null,
    } : null,
    lines: finalLines,
    promotions,
    totals,
    bases: priced.bases,
    warnings: priced.warnings || [],
    availability: {
      hard_blocked: availability.hardBlocked || [],
      bypassable_blocked: availability.bypassableBlocked || [],
    },
    calculated_at: new Date().toISOString(),
  };

  if (!user || user.role !== 'admin') {
    return stripCostData(result);
  }
  return result;
}

module.exports = {
  ENGINE_VERSION,
  QUOTE_CONTEXTS,
  normalizeQuoteItems,
  normalizeContext,
  requestFingerprint,
  resultFingerprint,
  quoteCart,
};
