'use strict';

const { record } = require('../common/audit');
const {
  badRequest, notFound, forbidden, pageParams, paged, sortClause,
} = require('../common/http');

/**
 * 供应商自助：只能看到绑定给自己的产品主数据，且不含销售价（sale_price）。
 * 成本价（cost_price）即供应商的供货价，由供应商自己维护。
 */
const SUPPLIER_COLUMNS = `p.id, p.code, p.name, p.name_en, p.name_km, p.category,
  p.product_type, p.brand, p.model, p.spec, p.spec_json, p.unit, p.cost_price,
  p.status, p.updated_at`;

// 套餐/产品组合由内部维护，供应商不可见也不可改价
const INTERNAL_TYPES = ['package', 'combination'];

function parseJson(value, fallback = null) {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

/** 供应商账号取绑定的供应商；管理员可通过 supplier_id 查询参数查看指定供应商。 */
function resolveSupplierId(user, query = {}) {
  if (user.role === 'supplier') {
    if (!user.supplier_id) forbidden('supplier_not_bound');
    return Number(user.supplier_id);
  }
  return Number(query.supplier_id) || null;
}

async function getProfile(db, user) {
  const supplierId = resolveSupplierId(user, {});
  if (!supplierId) return null;
  const [rows] = await db.query(
    'SELECT id, code, name, contact, phone, email FROM suppliers WHERE id = ? LIMIT 1', [supplierId]
  );
  return rows[0] || null;
}

async function listProducts(db, user, query = {}) {
  const { page, pageSize, offset } = pageParams(query);
  const supplierId = resolveSupplierId(user, query);
  if (!supplierId) return paged([], 0, page, pageSize);

  const where = [`p.supplier_id = ?`, `p.product_type NOT IN (${INTERNAL_TYPES.map(() => '?').join(',')})`];
  const params = [supplierId, ...INTERNAL_TYPES];
  if (query.keyword) {
    where.push('(p.code LIKE ? OR p.name LIKE ? OR p.name_en LIKE ? OR p.brand LIKE ? OR p.model LIKE ?)');
    const like = `%${query.keyword}%`;
    params.push(like, like, like, like, like);
  }
  if (query.category) { where.push('p.category = ?'); params.push(query.category); }
  if (query.status) { where.push('p.status = ?'); params.push(query.status); }
  const clause = `WHERE ${where.join(' AND ')}`;
  const order = sortClause(query, {
    id: 'p.id',
    code: 'p.code',
    name: 'p.name',
    category: 'p.category',
    brand: 'p.brand',
    model: 'p.model',
    unit: 'p.unit',
    cost_price: 'p.cost_price',
    status: 'p.status',
    updated_at: 'p.updated_at',
  }, 'p.id DESC');
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM products p ${clause}`, params);
  const [rows] = await db.query(
    `SELECT ${SUPPLIER_COLUMNS} FROM products p ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  for (const row of rows) {
    // 双保险：即使列定义被改动，也绝不向供应商返回销售价
    delete row.sale_price;
    row.spec_json = parseJson(row.spec_json, null);
  }
  return paged(rows, total, page, pageSize);
}

/** 维护自己供应产品的成本价（供货价）。 */
async function updatePrice(db, user, id, body, actor) {
  const [rows] = await db.query('SELECT * FROM products WHERE id = ? LIMIT 1', [id]);
  const product = rows[0];
  if (!product) notFound('product_not_found');
  if (user.role === 'supplier') {
    if (!user.supplier_id) forbidden('supplier_not_bound');
    if (Number(product.supplier_id) !== Number(user.supplier_id)) forbidden('product_forbidden');
  }
  if (INTERNAL_TYPES.includes(product.product_type)) badRequest('product_not_editable');

  const raw = body.cost_price;
  const value = Number(raw);
  if (raw === null || raw === undefined || raw === '' || !Number.isFinite(value) || value < 0) {
    badRequest('invalid_cost_price');
  }
  const cost = Math.round(value * 100) / 100;

  await db.query('UPDATE products SET cost_price = ? WHERE id = ?', [cost, id]);
  await record(db, {
    module: 'supplier', entity: 'product_price', entityId: id, action: 'update', actor,
    before: { cost_price: Number(product.cost_price) }, after: { cost_price: cost },
  });
  return { id: Number(id), cost_price: cost };
}

module.exports = { getProfile, listProducts, updatePrice };
