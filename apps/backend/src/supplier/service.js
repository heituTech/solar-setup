'use strict';

const { record } = require('../common/audit');
const { withTransaction } = require('../common/db');
const {
  badRequest, notFound, forbidden, pageParams, paged, sortClause, str,
} = require('../common/http');

/**
 * 供应商自助：只能看到绑定给自己的产品主数据，且不含销售价（sale_price）。
 * 供货价（成本价）由供应商提交变更申请，管理员审批通过后才落库。
 */
const SUPPLIER_COLUMNS = `p.id, p.code, p.name, p.name_en, p.name_km, p.category,
  p.product_type, p.brand, p.model, p.spec, p.spec_json, p.unit, p.cost_price,
  p.status, p.updated_at`;

// 每个产品最多一条待审批申请，列表只取最新一条
const PENDING_JOIN = `LEFT JOIN (
    SELECT product_id, MAX(id) AS request_id
    FROM supplier_price_requests
    WHERE status = 'pending'
    GROUP BY product_id
  ) pr ON pr.product_id = p.id
  LEFT JOIN supplier_price_requests r ON r.id = pr.request_id`;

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
    `SELECT ${SUPPLIER_COLUMNS},
            r.id AS pending_request_id, r.requested_cost_price AS pending_cost_price,
            r.requested_at AS pending_requested_at
     FROM products p
     ${PENDING_JOIN}
     ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  for (const row of rows) {
    // 双保险：即使列定义被改动，也绝不向供应商返回销售价
    delete row.sale_price;
    row.spec_json = parseJson(row.spec_json, null);
    if (row.pending_request_id) {
      row.pending_request_id = Number(row.pending_request_id);
      row.pending_cost_price = Number(row.pending_cost_price);
    } else {
      row.pending_request_id = null;
      row.pending_cost_price = null;
    }
  }
  return paged(rows, total, page, pageSize);
}

/** 供应商提交供货价变更申请：不直接改成本价，需管理员审批通过后才生效。 */
async function submitPrice(db, user, id, body, actor) {
  const raw = body.cost_price;
  const value = Number(raw);
  if (raw === null || raw === undefined || raw === '' || !Number.isFinite(value) || value < 0) {
    badRequest('invalid_cost_price');
  }
  const cost = Math.round(value * 100) / 100;

  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query('SELECT * FROM products WHERE id = ? LIMIT 1 FOR UPDATE', [id]);
    const product = rows[0];
    if (!product) notFound('product_not_found');
    if (user.role === 'supplier') {
      if (!user.supplier_id) forbidden('supplier_not_bound');
      if (Number(product.supplier_id) !== Number(user.supplier_id)) forbidden('product_forbidden');
    }
    if (INTERNAL_TYPES.includes(product.product_type)) badRequest('product_not_editable');

    const oldCost = Number(product.cost_price);
    const [pending] = await conn.query(
      "SELECT id FROM supplier_price_requests WHERE product_id = ? AND status = 'pending' ORDER BY id DESC LIMIT 1",
      [id]
    );
    let requestId;
    let action;
    if (pending.length) {
      requestId = pending[0].id;
      action = 'resubmit';
      await conn.query(
        `UPDATE supplier_price_requests
         SET old_cost_price = ?, requested_cost_price = ?, requested_by = ?, requested_by_name = ?, requested_at = NOW()
         WHERE id = ?`,
        [oldCost, cost, actor.id || null, actor.name || null, requestId]
      );
    } else {
      action = 'submit';
      const [result] = await conn.query(
        `INSERT INTO supplier_price_requests
         (product_id, supplier_id, old_cost_price, requested_cost_price, status, requested_by, requested_by_name, requested_at)
         VALUES (?,?,?,?,'pending',?,?,NOW())`,
        [id, product.supplier_id, oldCost, cost, actor.id || null, actor.name || null]
      );
      requestId = result.insertId;
    }
    await record(conn, {
      module: 'supplier', entity: 'supplier_price_request', entityId: requestId, action, actor,
      before: { cost_price: oldCost }, after: { requested_cost_price: cost, product_id: Number(id) },
    });
    return {
      id: Number(id), cost_price: oldCost, request_id: requestId,
      status: 'pending', requested_cost_price: cost,
    };
  });
}

const REQUEST_STATUS = ['pending', 'approved', 'rejected'];

/** 管理员：供货价变更申请列表（默认待审批）。 */
async function listRequests(db, query = {}) {
  const { page, pageSize, offset } = pageParams(query);
  const status = String(query.status || 'pending');
  const where = [];
  const params = [];
  if (REQUEST_STATUS.includes(status)) { where.push('r.status = ?'); params.push(status); }
  if (query.supplier_id) { where.push('r.supplier_id = ?'); params.push(Number(query.supplier_id)); }
  if (query.keyword) {
    where.push('(p.code LIKE ? OR p.name LIKE ? OR s.name LIKE ? OR r.requested_by_name LIKE ?)');
    const like = `%${query.keyword}%`;
    params.push(like, like, like, like);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total
     FROM supplier_price_requests r
     JOIN products p ON p.id = r.product_id
     JOIN suppliers s ON s.id = r.supplier_id
     ${clause}`, params
  );
  const [rows] = await db.query(
    `SELECT r.id, r.product_id, p.code, p.name, p.unit, p.cost_price,
            r.supplier_id, s.code AS supplier_code, s.name AS supplier_name,
            r.old_cost_price, r.requested_cost_price, r.status,
            r.requested_by_name, r.requested_at,
            r.reviewed_by_name, r.reviewed_at, r.review_note
     FROM supplier_price_requests r
     JOIN products p ON p.id = r.product_id
     JOIN suppliers s ON s.id = r.supplier_id
     ${clause}
     ORDER BY r.requested_at DESC, r.id DESC
     LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(rows, total, page, pageSize);
}

/** 管理员审批：通过只更新成本价，销售价仍由管理员在 PDM 手动维护。 */
async function reviewRequest(db, id, decision, note, actor) {
  if (!['approve', 'reject'].includes(decision)) badRequest('invalid_decision');
  const remark = note ? str(note, { max: 500, field: 'review_note' }) : null;

  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query('SELECT * FROM supplier_price_requests WHERE id = ? FOR UPDATE', [id]);
    const request = rows[0];
    if (!request) notFound('price_request_not_found');
    if (request.status !== 'pending') badRequest('price_request_not_pending');

    const [products] = await conn.query(
      'SELECT id, cost_price, gross_margin FROM products WHERE id = ? LIMIT 1 FOR UPDATE', [request.product_id]
    );
    const product = products[0];
    if (!product) notFound('product_not_found');

    const status = decision === 'approve' ? 'approved' : 'rejected';
    if (decision === 'approve') {
      // 供货价（成本价）变更后，保持管理员维护的毛利润率，按 售价 = 成本价 ÷(1-毛利润率) 联动重算售价
      const nextCost = Number(request.requested_cost_price);
      const margin = Number(product.gross_margin === null || product.gross_margin === undefined ? 30 : product.gross_margin);
      if (Number.isFinite(margin) && margin < 100) {
        const nextSale = Math.round((nextCost / (1 - margin / 100)) * 100) / 100;
        await conn.query('UPDATE products SET cost_price = ?, sale_price = ? WHERE id = ?',
          [nextCost, nextSale, request.product_id]);
      } else {
        await conn.query('UPDATE products SET cost_price = ? WHERE id = ?', [nextCost, request.product_id]);
      }
    }
    await conn.query(
      `UPDATE supplier_price_requests
       SET status = ?, reviewed_by = ?, reviewed_by_name = ?, reviewed_at = NOW(), review_note = ?
       WHERE id = ?`,
      [status, actor.id || null, actor.name || null, remark, id]
    );
    await record(conn, {
      module: 'supplier', entity: 'supplier_price_request', entityId: id, action: decision, actor,
      before: { cost_price: Number(product.cost_price), status: 'pending' },
      after: {
        cost_price: decision === 'approve' ? Number(request.requested_cost_price) : Number(product.cost_price),
        status,
      },
      remark,
    });
    return {
      id: Number(id), status, product_id: Number(request.product_id),
      cost_price: decision === 'approve'
        ? Number(request.requested_cost_price) : Number(product.cost_price),
    };
  });
}

module.exports = {
  getProfile, listProducts, submitPrice, listRequests, reviewRequest,
};
