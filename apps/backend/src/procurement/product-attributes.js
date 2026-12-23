'use strict';

/**
 * 采购管理专属：产品采购业务属性
 * - 是否可采购（can_purchase）
 * - 是否需要补货（need_replenishment）
 * - 供应商是否还供货（supplier_supplying）
 * 数据独立存储于 procurement_product_attributes，仅允许采购管理模块接口读写，
 * 产品管理（PDM）模块不维护、不展示这些字段。
 */

const { withTransaction } = require('../common/db');
const { record } = require('../common/audit');
const {
  badRequest, notFound, pageParams, paged, sortClause, str,
} = require('../common/http');

const BOOLEAN_FIELDS = ['can_purchase', 'need_replenishment', 'supplier_supplying'];
const DEFAULTS = { can_purchase: 1, need_replenishment: 0, supplier_supplying: 1 };

function parseId(value) {
  const id = Number(value);
  return Number.isInteger(id) && id > 0 ? id : null;
}

function parseFlag(value, field) {
  if (value === undefined) return undefined;
  if (value === null || value === '') badRequest(`invalid_${field}`);
  if (value === true || value === 1 || value === '1' || value === 'true') return 1;
  if (value === false || value === 0 || value === '0' || value === 'false') return 0;
  badRequest(`invalid_${field}`);
}

function normalizeFlags(body = {}) {
  const flags = {};
  for (const field of BOOLEAN_FIELDS) {
    const parsed = parseFlag(body[field], field);
    if (parsed !== undefined) flags[field] = parsed;
  }
  return flags;
}

const SORT_COLUMNS = {
  code: 'p.code',
  name: 'p.name',
  category: 'p.category',
  brand: 'p.brand',
  model: 'p.model',
  supplier_name: 's.name',
  can_purchase: 'COALESCE(a.can_purchase, 1)',
  need_replenishment: 'COALESCE(a.need_replenishment, 0)',
  supplier_supplying: 'COALESCE(a.supplier_supplying, 1)',
  updated_at: 'a.updated_at',
  id: 'p.id',
};

async function listProductAttributes(db, query = {}) {
  const { page, pageSize, offset } = pageParams(query);
  const where = [];
  const params = [];
  if (query.keyword) {
    const like = `%${String(query.keyword).trim()}%`;
    where.push('(p.code LIKE ? OR p.name LIKE ? OR p.name_en LIKE ? OR p.brand LIKE ? OR p.model LIKE ? OR s.name LIKE ?)');
    params.push(like, like, like, like, like, like);
  }
  if (query.category) {
    const category = str(query.category, { max: 40 });
    if (category) { where.push('p.category = ?'); params.push(category); }
  }
  if (query.status) {
    const status = str(query.status, { max: 20 });
    if (status) { where.push('p.status = ?'); params.push(status); }
  }
  for (const field of BOOLEAN_FIELDS) {
    const raw = query[field];
    if (raw === undefined || raw === null || raw === '') continue;
    const parsed = parseFlag(raw, field);
    where.push(`COALESCE(a.${field}, ${DEFAULTS[field]}) = ?`);
    params.push(parsed);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const order = sortClause(query, SORT_COLUMNS, 'p.id DESC');
  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total
     FROM products p
     LEFT JOIN procurement_product_attributes a ON a.product_id = p.id
     LEFT JOIN suppliers s ON s.id = p.supplier_id
     ${clause}`,
    params
  );
  const [items] = await db.query(
    `SELECT p.id AS product_id, p.code, p.name, p.name_en, p.category, p.brand, p.model, p.unit,
       p.product_type, p.status AS product_status,
       p.supplier_id, s.name AS supplier_name,
       COALESCE(a.can_purchase, 1) AS can_purchase,
       COALESCE(a.need_replenishment, 0) AS need_replenishment,
       COALESCE(a.supplier_supplying, 1) AS supplier_supplying,
       a.updated_by AS updated_by, a.updated_by_name, a.updated_at
     FROM products p
     LEFT JOIN procurement_product_attributes a ON a.product_id = p.id
     LEFT JOIN suppliers s ON s.id = p.supplier_id
     ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(items.map((row) => ({
    ...row,
    product_id: Number(row.product_id),
    supplier_id: row.supplier_id === null ? null : Number(row.supplier_id),
    can_purchase: Number(row.can_purchase),
    need_replenishment: Number(row.need_replenishment),
    supplier_supplying: Number(row.supplier_supplying),
  })), total, page, pageSize);
}

async function getProductAttributes(db, productId) {
  const id = parseId(productId);
  if (!id) notFound('product_not_found');
  const [rows] = await db.query(
    `SELECT p.id AS product_id, p.code, p.name, p.name_en, p.category, p.brand, p.model, p.unit,
       p.product_type, p.status AS product_status,
       p.supplier_id, s.name AS supplier_name,
       COALESCE(a.can_purchase, 1) AS can_purchase,
       COALESCE(a.need_replenishment, 0) AS need_replenishment,
       COALESCE(a.supplier_supplying, 1) AS supplier_supplying,
       a.updated_by, a.updated_by_name, a.updated_at
     FROM products p
     LEFT JOIN procurement_product_attributes a ON a.product_id = p.id
     LEFT JOIN suppliers s ON s.id = p.supplier_id
     WHERE p.id = ? LIMIT 1`,
    [id]
  );
  if (!rows.length) notFound('product_not_found');
  const row = rows[0];
  return {
    ...row,
    product_id: Number(row.product_id),
    supplier_id: row.supplier_id === null ? null : Number(row.supplier_id),
    can_purchase: Number(row.can_purchase),
    need_replenishment: Number(row.need_replenishment),
    supplier_supplying: Number(row.supplier_supplying),
  };
}

async function updateProductAttributes(db, productId, body = {}, user = {}) {
  const id = parseId(productId);
  if (!id) notFound('product_not_found');
  const flags = normalizeFlags(body);
  if (!Object.keys(flags).length) badRequest('nothing_to_update');
  const actor = { id: user.id, name: user.name };
  await withTransaction(db, async (conn) => {
    const [products] = await conn.query('SELECT id, code, name FROM products WHERE id = ? FOR UPDATE', [id]);
    if (!products.length) notFound('product_not_found');
    const [existingRows] = await conn.query(
      'SELECT * FROM procurement_product_attributes WHERE product_id = ? FOR UPDATE', [id]
    );
    const existing = existingRows[0];
    const before = {
      can_purchase: existing ? Number(existing.can_purchase) : DEFAULTS.can_purchase,
      need_replenishment: existing ? Number(existing.need_replenishment) : DEFAULTS.need_replenishment,
      supplier_supplying: existing ? Number(existing.supplier_supplying) : DEFAULTS.supplier_supplying,
    };
    const after = { ...before, ...flags };
    if (existing) {
      await conn.query(
        `UPDATE procurement_product_attributes
         SET can_purchase = ?, need_replenishment = ?, supplier_supplying = ?,
             updated_by = ?, updated_by_name = ?
         WHERE product_id = ?`,
        [after.can_purchase, after.need_replenishment, after.supplier_supplying,
          actor.id || null, actor.name || null, id]
      );
    } else {
      await conn.query(
        `INSERT INTO procurement_product_attributes
           (product_id, can_purchase, need_replenishment, supplier_supplying, updated_by, updated_by_name)
         VALUES (?,?,?,?,?,?)`,
        [id, after.can_purchase, after.need_replenishment, after.supplier_supplying,
          actor.id || null, actor.name || null]
      );
    }
    await record(conn, {
      module: 'procurement', entity: 'procurement_product_attributes', entityId: id,
      action: 'update', actor, before, after,
      remark: '采购管理维护采购业务属性',
    });
  });
  return getProductAttributes(db, id);
}

module.exports = {
  BOOLEAN_FIELDS,
  DEFAULTS,
  listProductAttributes,
  getProductAttributes,
  updateProductAttributes,
};
