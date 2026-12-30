'use strict';

const { withTransaction } = require('../common/db');
const { badRequest, notFound, pageParams, paged, sortClause, str } = require('../common/http');
const { record } = require('../common/audit');
const salesPricing = require('../sales-pricing/service');

function roundMoney(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return 0;
  return Math.round(num * 100) / 100;
}

function parseCostPrice(raw) {
  const value = Number(raw);
  if (raw === null || raw === undefined || raw === '' || !Number.isFinite(value) || value < 0) {
    badRequest('invalid_cost_price');
  }
  return roundMoney(value);
}

function mapCostRow(row) {
  return {
    product_id: Number(row.product_id),
    code: row.code,
    name: row.name,
    category: row.category,
    brand: row.brand || null,
    model: row.model || null,
    unit: row.unit || null,
    status: row.status,
    supplier_id: row.supplier_id ? Number(row.supplier_id) : null,
    supplier_code: row.supplier_code || null,
    supplier_name: row.supplier_name || null,
    cost_price: roundMoney(row.cost_price),
    cost_source: 'procurement',
    margin_mode: row.margin_mode || null,
    margin_rate: row.margin_rate === null || row.margin_rate === undefined ? null : roundMoney(row.margin_rate),
    margin_amount: row.margin_amount === null || row.margin_amount === undefined ? null : roundMoney(row.margin_amount),
    sale_price: row.sale_price === null || row.sale_price === undefined ? null : roundMoney(row.sale_price),
    project_margin_rate: row.project_margin_rate === null || row.project_margin_rate === undefined
      ? null
      : roundMoney(row.project_margin_rate),
    calculated_at: row.calculated_at || null,
    updated_at: row.updated_at || null,
  };
}

const COST_SELECT = `SELECT p.id AS product_id, p.code, p.name, p.category, p.brand, p.model, p.unit,
  p.status, p.cost_price, p.supplier_id, p.updated_at,
  s.code AS supplier_code, s.name AS supplier_name,
  sp.margin_mode, sp.margin_rate, sp.margin_amount, sp.sale_price, sp.project_margin_rate, sp.calculated_at
  FROM products p
  LEFT JOIN suppliers s ON s.id = p.supplier_id
  LEFT JOIN sales_product_pricing sp ON sp.product_id = p.id`;

async function listCostPrices(db, query = {}) {
  const { page, pageSize, offset } = pageParams(query);
  const where = ["p.product_type = 'material'"];
  const params = [];
  if (query.keyword) {
    where.push('(p.code LIKE ? OR p.name LIKE ? OR p.brand LIKE ? OR p.model LIKE ?)');
    const like = `%${String(query.keyword).trim()}%`;
    params.push(like, like, like, like);
  }
  // 产品筛选器独立维度：名称/编码各自模糊匹配，可与分类、状态及 keyword 任意组合（AND）
  if (query.name && String(query.name).trim()) {
    where.push('p.name LIKE ?');
    params.push(`%${String(query.name).trim()}%`);
  }
  if (query.code && String(query.code).trim()) {
    where.push('p.code LIKE ?');
    params.push(`%${String(query.code).trim()}%`);
  }
  if (query.category) { where.push('p.category = ?'); params.push(query.category); }
  if (query.status) { where.push('p.status = ?'); params.push(query.status); }
  if (query.supplier_id) { where.push('p.supplier_id = ?'); params.push(Number(query.supplier_id)); }
  const clause = `WHERE ${where.join(' AND ')}`;
  const order = sortClause(query, {
    code: 'p.code',
    name: 'p.name',
    category: 'p.category',
    cost_price: 'p.cost_price',
    supplier_name: 's.name',
    status: 'p.status',
    updated_at: 'p.updated_at',
  }, 'p.id DESC');
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM products p ${clause}`, params);
  const [rows] = await db.query(
    `${COST_SELECT} ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(rows.map(mapCostRow), total, page, pageSize);
}

async function getCostPrice(db, productId) {
  const id = Number(productId);
  if (!Number.isInteger(id) || id < 1) badRequest('invalid_product_id');
  const [rows] = await db.query(
    `${COST_SELECT} WHERE p.id = ? AND p.product_type = 'material' LIMIT 1`, [id]
  );
  if (!rows.length) notFound('product_not_found');
  return mapCostRow(rows[0]);
}

/** 采购成本价维护事务内入口：更新成本价并触发销售管理销售价重算，供供货价审批/报价审批复用。 */
async function applyProcurementCost(conn, productId, costPrice, actor = {}, meta = {}) {
  return salesPricing.syncCostPrice(conn, productId, costPrice, {
    actor,
    source: 'procurement',
    action: meta.action || 'cost_sync',
    reference: meta.reference || null,
    reason: meta.reason || '采购管理更新成本价，自动触发销售价重算',
  });
}

async function updateCostPrice(db, productId, body = {}, user = {}) {
  const id = Number(productId);
  if (!Number.isInteger(id) || id < 1) badRequest('invalid_product_id');
  const cost = parseCostPrice(body.cost_price);
  const remark = body.remark ? str(body.remark, { max: 255, field: 'remark' }) : null;
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      'SELECT id, code, name, product_type, cost_price, sale_price, gross_margin FROM products WHERE id = ? LIMIT 1 FOR UPDATE',
      [id]
    );
    if (!rows.length) notFound('product_not_found');
    const product = rows[0];
    if (product.product_type !== 'material') badRequest('cost_price_not_supported');
    const before = {
      cost_price: roundMoney(product.cost_price),
      sale_price: roundMoney(product.sale_price),
      gross_margin: roundMoney(product.gross_margin),
    };
    const pricing = await applyProcurementCost(conn, id, cost, user, {
      action: 'update_cost_price',
      reference: remark || `product:${id}`,
    });
    const after = {
      cost_price: cost,
      sale_price: pricing.sale_price,
      gross_margin: pricing.gross_margin,
      margin_mode: pricing.margin_mode || null,
      margin_rate: pricing.margin_rate === undefined ? null : pricing.margin_rate,
      margin_amount: pricing.margin_amount === undefined ? null : pricing.margin_amount,
    };
    await record(conn, {
      module: 'procurement',
      entity: 'product_cost',
      entityId: id,
      action: 'update_cost_price',
      actor: { id: user.id || null, name: user.name || null },
      before,
      after,
      remark,
    });
    const [detailRows] = await conn.query(
      `${COST_SELECT} WHERE p.id = ? LIMIT 1`, [id]
    );
    return mapCostRow(detailRows[0]);
  });
}

module.exports = {
  parseCostPrice,
  mapCostRow,
  listCostPrices,
  getCostPrice,
  applyProcurementCost,
  updateCostPrice,
};
