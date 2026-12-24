'use strict';

const { withTransaction } = require('../common/db');
const { badRequest, notFound, pageParams, paged, sortClause, str } = require('../common/http');
const { record } = require('../common/audit');

const DEFAULT_MARGIN_RATE = 30;
const MARGIN_MODES = ['rate', 'amount'];

function roundMoney(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100) / 100;
}

function normalizeRate(value, fallback = DEFAULT_MARGIN_RATE) {
  const num = Number(value);
  if (value === null || value === undefined || value === '' || !Number.isFinite(num) || num <= 0 || num >= 100) {
    return fallback;
  }
  return roundMoney(num);
}

function normalizeMarginMode(value, fallback = 'rate') {
  return MARGIN_MODES.includes(value) ? value : fallback;
}

/** 销售价核算：毛利率模式 cost/(1-rate)；固定毛利额模式 cost+amount。 */
function calculateSalePrice(costPrice, { margin_mode: marginMode = 'rate', margin_rate: rate, margin_amount: amount } = {}) {
  const cost = roundMoney(costPrice);
  if (marginMode === 'amount') return roundMoney(cost + Math.max(0, roundMoney(amount)));
  const normalizedRate = Number(rate);
  if (!Number.isFinite(normalizedRate) || normalizedRate <= 0) return cost;
  if (normalizedRate >= 100) return 0;
  return roundMoney(cost / (1 - normalizedRate / 100));
}

/** 毛利率模式直接取配置值；固定毛利额模式按 (售价-成本)/售价 反推。 */
function deriveGrossMargin(costPrice, salePrice, { margin_mode: marginMode, margin_rate: rate } = {}) {
  if (marginMode === 'rate') return roundMoney(rate);
  const sale = roundMoney(salePrice);
  const cost = roundMoney(costPrice);
  if (sale <= 0) return 0;
  const derived = roundMoney(((sale - cost) / sale) * 100);
  // 固定毛利额模式下反推的毛利率若超出 (0,100) 则回退为 0，由下游按默认口径处理
  return derived > 0 && derived < 100 ? derived : 0;
}

function mapPricingRow(row) {
  if (!row) return null;
  const cost = roundMoney(row.cost_price);
  const sale = roundMoney(row.sale_price);
  const marginMode = normalizeMarginMode(row.margin_mode);
  return {
    id: row.id === undefined ? undefined : Number(row.id),
    product_id: Number(row.product_id),
    code: row.code || undefined,
    name: row.name || undefined,
    category: row.category || undefined,
    brand: row.brand || undefined,
    model: row.model || undefined,
    unit: row.unit || undefined,
    status: row.status || undefined,
    sale_status: row.sale_status || undefined,
    material_tag: row.material_tag || undefined,
    supplier_name: row.supplier_name || null,
    margin_mode: marginMode,
    margin_rate: roundMoney(row.margin_rate),
    margin_amount: roundMoney(row.margin_amount),
    cost_price: cost,
    sale_price: sale,
    gross_profit_amount: roundMoney(sale - cost),
    calculated_at: row.calculated_at || null,
    cost_synced_at: row.cost_synced_at || null,
    updated_by_name: row.updated_by_name || null,
    updated_at: row.updated_at || null,
  };
}

function parsePricingBody(body = {}, existing = {}) {
  const nextMode = body.margin_mode !== undefined
    ? String(body.margin_mode || '').trim()
    : normalizeMarginMode(existing.margin_mode);
  if (!MARGIN_MODES.includes(nextMode)) badRequest('invalid_margin_mode');

  let rate = existing.margin_rate === undefined || existing.margin_rate === null
    ? DEFAULT_MARGIN_RATE : Number(existing.margin_rate);
  if (!Number.isFinite(rate) || rate < 0 || rate >= 100) rate = DEFAULT_MARGIN_RATE;
  let amount = existing.margin_amount === undefined || existing.margin_amount === null
    ? 0 : Number(existing.margin_amount);

  if (nextMode === 'rate') {
    const rawRate = body.margin_rate !== undefined ? body.margin_rate : rate;
    rate = Number(rawRate);
    if (rawRate === null || rawRate === undefined || rawRate === '' || !Number.isFinite(rate) || rate < 0 || rate >= 100) {
      badRequest('invalid_margin_rate');
    }
    rate = roundMoney(rate);
    amount = 0;
  } else {
    const rawAmount = body.margin_amount !== undefined ? body.margin_amount : amount;
    amount = Number(rawAmount);
    if (rawAmount === null || rawAmount === undefined || rawAmount === '' || !Number.isFinite(amount) || amount < 0) {
      badRequest('invalid_margin_amount');
    }
    amount = roundMoney(amount);
  }
  return { margin_mode: nextMode, margin_rate: rate, margin_amount: amount };
}

/** 为物料产品初始化销售定价记录（使用既有毛利润率或默认 30%），不覆盖已有配置。 */
async function initializePricing(conn, productId, productRow = null) {
  let product = productRow;
  if (!product) {
    const [rows] = await conn.query(
      'SELECT id, product_type, cost_price, gross_margin, sale_price FROM products WHERE id = ? LIMIT 1',
      [productId]
    );
    if (!rows.length) return null;
    product = rows[0];
  }
  if (product.product_type !== 'material') return null;
  const rate = normalizeRate(product.gross_margin, DEFAULT_MARGIN_RATE);
  const cost = roundMoney(product.cost_price);
  const sale = calculateSalePrice(cost, { margin_mode: 'rate', margin_rate: rate });
  const [result] = await conn.query(
    `INSERT IGNORE INTO sales_product_pricing
      (product_id, margin_mode, margin_rate, margin_amount, cost_price, sale_price, cost_synced_at, calculated_at)
     VALUES (?, 'rate', ?, 0, ?, ?, NOW(), NOW())`,
    [productId, rate, cost, sale]
  );
  if (result.affectedRows > 0) {
    await conn.query('UPDATE products SET sale_price = ?, gross_margin = ? WHERE id = ?', [sale, rate, productId]);
  }
  return { product_id: Number(productId), margin_mode: 'rate', margin_rate: rate, margin_amount: 0, cost_price: cost, sale_price: sale };
}

async function ensurePricingRow(conn, productId, productRow = null) {
  const [rows] = await conn.query(
    'SELECT * FROM sales_product_pricing WHERE product_id = ? LIMIT 1', [productId]
  );
  if (rows.length) return rows[0];
  await initializePricing(conn, productId, productRow);
  const [created] = await conn.query(
    'SELECT * FROM sales_product_pricing WHERE product_id = ? LIMIT 1', [productId]
  );
  return created[0];
}

/** 使用产品当前采购成本价 + 销售毛利配置重新核算销售价，并同步回产品价格快照。 */
async function recalcWithConn(conn, productId, options = {}) {
  const [productRows] = await conn.query(
    'SELECT * FROM products WHERE id = ? LIMIT 1 FOR UPDATE', [productId]
  );
  if (!productRows.length) notFound('product_not_found');
  const product = productRows[0];
  if (product.product_type !== 'material') badRequest('pricing_not_supported');

  const pricing = await ensurePricingRow(conn, productId, product);
  const cost = roundMoney(product.cost_price);
  const config = {
    margin_mode: normalizeMarginMode(pricing.margin_mode),
    margin_rate: roundMoney(pricing.margin_rate),
    margin_amount: roundMoney(pricing.margin_amount),
  };
  const sale = calculateSalePrice(cost, config);
  const grossMargin = deriveGrossMargin(cost, sale, config);
  const storedRate = config.margin_rate;
  const actor = options.actor || {};
  await conn.query(
    `UPDATE sales_product_pricing
     SET cost_price = ?, sale_price = ?, margin_rate = ?, calculated_at = NOW(), cost_synced_at = NOW(),
         updated_by = ?, updated_by_name = ?
     WHERE product_id = ?`,
    [cost, sale, storedRate, actor.id || null, actor.name || null, productId]
  );
  await conn.query(
    'UPDATE products SET sale_price = ?, gross_margin = ? WHERE id = ?',
    [sale, grossMargin, productId]
  );
  await record(conn, {
    module: 'sales-pricing',
    entity: 'product_pricing',
    entityId: Number(productId),
    action: options.action || 'recalculate',
    actor: { id: actor.id || null, name: actor.name || null },
    before: {
      cost_price: options.beforeCost !== undefined ? roundMoney(options.beforeCost) : cost,
      sale_price: roundMoney(product.sale_price),
      gross_margin: roundMoney(product.gross_margin),
      margin_mode: config.margin_mode,
      margin_rate: config.margin_rate,
      margin_amount: config.margin_amount,
    },
    after: {
      cost_price: cost,
      sale_price: sale,
      gross_margin: grossMargin,
      margin_mode: config.margin_mode,
      margin_rate: config.margin_rate,
      margin_amount: config.margin_amount,
    },
    remark: options.reason || options.reference || null,
  });
  return mapPricingRow({
    ...product,
    ...pricing,
    cost_price: cost,
    sale_price: sale,
    margin_mode: config.margin_mode,
    margin_rate: storedRate,
    margin_amount: config.margin_mode === 'amount' ? config.margin_amount : 0,
    calculated_at: new Date(),
  });
}

/**
 * 采购成本价同步入口：采购模块更新成本价后调用，事务内同步成本并触发销售价重算。
 * 返回结果可直接作为采购模块的成本价输出。
 */
async function syncCostPrice(conn, productId, costPrice, meta = {}) {
  const id = Number(productId);
  if (!Number.isInteger(id) || id < 1) badRequest('invalid_product_id');
  const costValue = Number(costPrice);
  if (costPrice === null || costPrice === undefined || costPrice === '' || !Number.isFinite(costValue) || costValue < 0) {
    badRequest('invalid_cost_price');
  }
  const cost = roundMoney(costValue);
  const [productRows] = await conn.query(
    'SELECT id, code, name, product_type, cost_price, sale_price, gross_margin FROM products WHERE id = ? LIMIT 1 FOR UPDATE',
    [id]
  );
  if (!productRows.length) notFound('product_not_found');
  const product = productRows[0];
  const beforeCost = roundMoney(product.cost_price);
  await conn.query('UPDATE products SET cost_price = ? WHERE id = ?', [cost, id]);
  if (product.product_type !== 'material') {
    return {
      product_id: id,
      code: product.code,
      name: product.name,
      cost_price: cost,
      sale_price: roundMoney(product.sale_price),
      gross_margin: roundMoney(product.gross_margin),
      pricing_supported: false,
    };
  }
  const pricing = await recalcWithConn(conn, id, {
    ...meta,
    beforeCost,
    action: meta.action || 'cost_sync',
  });
  return { ...pricing, pricing_supported: true };
}

async function getPricing(db, productId) {
  const id = Number(productId);
  if (!Number.isInteger(id) || id < 1) badRequest('invalid_product_id');
  return withTransaction(db, async (conn) => {
    const [products] = await conn.query(
      'SELECT * FROM products WHERE id = ? LIMIT 1 FOR UPDATE', [id]
    );
    if (!products.length) notFound('product_not_found');
    if (products[0].product_type !== 'material') badRequest('pricing_not_supported');
    await ensurePricingRow(conn, id, products[0]);
    const [rows] = await conn.query(
      `SELECT sp.*, p.code, p.name, p.category, p.brand, p.model, p.unit, p.status,
              s.name AS supplier_name
       FROM sales_product_pricing sp
       JOIN products p ON p.id = sp.product_id
       LEFT JOIN suppliers s ON s.id = p.supplier_id
       WHERE sp.product_id = ? LIMIT 1`, [id]
    );
    return mapPricingRow(rows[0]);
  });
}

async function listPricing(db, query = {}) {
  const { page, pageSize, offset } = pageParams(query);
  // 兜底补齐未初始化定价的存量物料产品，避免产品维护与销售定价建立关联后缺行
  await db.query(
    `INSERT IGNORE INTO sales_product_pricing
      (product_id, margin_mode, margin_rate, margin_amount, cost_price, sale_price, cost_synced_at, calculated_at)
     SELECT p.id, 'rate',
            CASE WHEN p.gross_margin IS NULL OR p.gross_margin <= 0 OR p.gross_margin >= 100 THEN 30 ELSE p.gross_margin END,
            0, COALESCE(p.cost_price, 0),
            ROUND(COALESCE(p.cost_price, 0) / (1 - (
              CASE WHEN p.gross_margin IS NULL OR p.gross_margin <= 0 OR p.gross_margin >= 100 THEN 30 ELSE p.gross_margin END
            ) / 100), 2),
            NOW(), NOW()
     FROM products p
     WHERE p.product_type = 'material'
       AND NOT EXISTS (SELECT 1 FROM sales_product_pricing sp WHERE sp.product_id = p.id)`
  );
  const where = ["p.product_type = 'material'", "p.status = 'active'"];
  const params = [];
  if (query.keyword) {
    where.push('(p.code LIKE ? OR p.name LIKE ? OR p.brand LIKE ? OR p.model LIKE ?)');
    const like = `%${query.keyword}%`;
    params.push(like, like, like, like);
  }
  if (query.category) { where.push('p.category = ?'); params.push(query.category); }
  if (query.material_tag) { where.push('p.material_tag = ?'); params.push(query.material_tag); }
  if (query.status) { where.push('p.status = ?'); params.push(query.status); }
  if (query.sale_status) {
    const saleStatus = str(query.sale_status, { max: 20 });
    if (!['on_sale', 'off_sale'].includes(saleStatus)) badRequest('invalid_sale_status');
    where.push('p.sale_status = ?');
    params.push(saleStatus);
  }
  const clause = `WHERE ${where.join(' AND ')}`;
  const order = sortClause(query, {
    code: 'p.code',
    name: 'p.name',
    category: 'p.category',
    brand: 'p.brand',
    model: 'p.model',
    cost_price: 'sp.cost_price',
    sale_price: 'sp.sale_price',
    material_tag: 'p.material_tag',
    status: 'p.status',
    sale_status: 'p.sale_status',
    updated_at: 'sp.updated_at',
  }, 'p.id DESC');
  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total
     FROM products p JOIN sales_product_pricing sp ON sp.product_id = p.id
     ${clause}`, params
  );
  const [rows] = await db.query(
    `SELECT sp.*, p.code, p.name, p.category, p.brand, p.model, p.unit, p.status,
            p.sale_status, p.material_tag, s.name AS supplier_name
     FROM products p
     JOIN sales_product_pricing sp ON sp.product_id = p.id
     LEFT JOIN suppliers s ON s.id = p.supplier_id
     ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(rows.map(mapPricingRow), total, page, pageSize);
}

async function updatePricing(db, productId, body = {}, user = {}) {
  const id = Number(productId);
  if (!Number.isInteger(id) || id < 1) badRequest('invalid_product_id');
  return withTransaction(db, async (conn) => {
    const [productRows] = await conn.query(
      'SELECT * FROM products WHERE id = ? LIMIT 1 FOR UPDATE', [id]
    );
    if (!productRows.length) notFound('product_not_found');
    const product = productRows[0];
    if (product.product_type !== 'material') badRequest('pricing_not_supported');
    await ensurePricingRow(conn, id, product);
    const [pricingRows] = await conn.query(
      'SELECT * FROM sales_product_pricing WHERE product_id = ? LIMIT 1 FOR UPDATE', [id]
    );
    const config = parsePricingBody(body, pricingRows[0] || {});
    const previousSalePrice = roundMoney(product.sale_price);
    await conn.query(
      `UPDATE sales_product_pricing
       SET margin_mode = ?, margin_rate = ?, margin_amount = ?, updated_by = ?, updated_by_name = ?
       WHERE product_id = ?`,
      [config.margin_mode, config.margin_rate, config.margin_amount,
        user.id || null, user.name || null, id]
    );
    const result = await recalcWithConn(conn, id, {
      actor: user,
      action: 'configure',
      reason: '销售毛利配置变更，自动核算并确认销售价',
    });
    return {
      ...result,
      previous_sale_price: previousSalePrice,
      price_changed: Math.abs(Number(result.sale_price || 0) - previousSalePrice) >= 0.01,
      remark: body.remark ? str(body.remark, { max: 255, field: 'remark' }) : null,
    };
  });
}

module.exports = {
  DEFAULT_MARGIN_RATE,
  MARGIN_MODES,
  roundMoney,
  normalizeRate,
  calculateSalePrice,
  deriveGrossMargin,
  mapPricingRow,
  parsePricingBody,
  initializePricing,
  ensurePricingRow,
  recalcWithConn,
  syncCostPrice,
  getPricing,
  listPricing,
  updatePricing,
};
