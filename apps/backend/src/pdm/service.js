'use strict';

const { withTransaction } = require('../common/db');
const { nextCode } = require('../common/codes');
const { record } = require('../common/audit');
const {
  badRequest, notFound, str, money, pageParams, paged,
} = require('../common/http');

const PRODUCT_TYPES = ['material', 'package', 'service'];
const STATUS_ENUM = ['active', 'inactive'];
const CATEGORIES = ['module', 'inverter', 'battery', 'bracket', 'cable', 'distribution_box', 'package', 'other'];

function parseJson(value, fallback = null) {
  if (value === null || value === undefined) return fallback;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return fallback; }
}

function normalizeSpec(value) {
  const spec = parseJson(value, null);
  if (spec === null) return null;
  if (typeof spec !== 'object' || Array.isArray(spec)) badRequest('invalid_spec_json');
  return JSON.stringify(spec);
}

/** 组装产品写入 payload：新增与更新共用，partial 时只处理传入字段。 */
function buildPayload(body, { partial }) {
  const payload = {};
  const has = (field) => Object.prototype.hasOwnProperty.call(body, field);

  const text = (field, { required = false, max = 255 } = {}) => {
    if (!has(field)) {
      if (!partial && required) badRequest(`${field}_required`);
      return;
    }
    payload[field] = str(body[field], { required, max, field });
  };

  text('name', { required: true, max: 160 });
  text('name_en', { max: 160 });
  text('name_km', { max: 160 });
  text('brand', { max: 80 });
  text('model', { max: 120 });
  text('spec', { max: 255 });
  text('unit', { max: 20 });

  if (has('product_type')) {
    const type = str(body.product_type, { max: 20 }) || 'material';
    if (!PRODUCT_TYPES.includes(type)) badRequest('invalid_product_type');
    payload.product_type = type;
  } else if (!partial) {
    payload.product_type = 'material';
  }

  if (has('category')) {
    const category = str(body.category, { max: 40 }) || 'other';
    if (!CATEGORIES.includes(category)) badRequest('invalid_category');
    payload.category = category;
  } else if (!partial) {
    payload.category = payload.product_type === 'package' ? 'package' : 'other';
  }

  if (has('spec_json')) payload.spec_json = normalizeSpec(body.spec_json);
  if (has('sale_price')) payload.sale_price = money(body.sale_price, 0);
  if (has('cost_price')) payload.cost_price = money(body.cost_price, 0);
  if (has('supplier_id')) {
    payload.supplier_id = body.supplier_id === null || body.supplier_id === '' ? null : Number(body.supplier_id) || null;
  }
  if (has('status')) {
    const status = str(body.status, { max: 20 }) || 'active';
    if (!STATUS_ENUM.includes(status)) badRequest('invalid_status');
    payload.status = status;
  } else if (!partial) {
    payload.status = 'active';
  }

  if (!partial) {
    if (!payload.unit) payload.unit = payload.product_type === 'package' ? 'set' : 'pcs';
  }
  return payload;
}

async function rawProduct(db, id) {
  const [rows] = await db.query('SELECT * FROM products WHERE id = ? LIMIT 1', [id]);
  if (!rows.length) notFound('product_not_found');
  return rows[0];
}

async function listProducts(db, query = {}) {
  const { page, pageSize, offset } = pageParams(query);
  const where = [];
  const params = [];
  if (query.product_type) { where.push('p.product_type = ?'); params.push(query.product_type); }
  else if (query.exclude_package === '1') where.push("p.product_type <> 'package'");
  if (query.category) { where.push('p.category = ?'); params.push(query.category); }
  if (query.status) { where.push('p.status = ?'); params.push(query.status); }
  if (query.keyword) {
    where.push('(p.code LIKE ? OR p.name LIKE ? OR p.name_en LIKE ? OR p.brand LIKE ? OR p.model LIKE ?)');
    const like = `%${query.keyword}%`;
    params.push(like, like, like, like, like);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM products p ${clause}`, params);
  const [rows] = await db.query(
    `SELECT p.* FROM products p ${clause} ORDER BY p.id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  for (const row of rows) row.spec_json = parseJson(row.spec_json, null);
  return paged(rows, total, page, pageSize);
}

async function getProduct(db, id) {
  const product = await rawProduct(db, id);
  product.spec_json = parseJson(product.spec_json, null);
  const [components] = await db.query(
    `SELECT b.*, c.code AS component_code, c.name AS component_name, c.unit AS component_unit,
            c.category AS component_category, c.cost_price AS component_cost_price,
            c.sale_price AS component_sale_price
     FROM product_bom_items b
     JOIN products c ON c.id = b.component_product_id
     WHERE b.bom_type = 'sales' AND b.parent_product_id = ?
     ORDER BY b.sort_order, b.id`,
    [id]
  );
  const [documents] = await db.query(
    "SELECT * FROM files WHERE biz_type = 'product' AND biz_id = ? ORDER BY id DESC", [id]
  );
  const bomCost = Math.round(components.reduce(
    (sum, line) => sum + Number(line.component_cost_price) * Number(line.qty), 0
  ) * 100) / 100;
  return {
    ...product,
    components,
    component_count: components.length,
    bom_cost: bomCost,
    margin: Number(product.sale_price) > 0
      ? Math.round((Number(product.sale_price) - bomCost) / Number(product.sale_price) * 10000) / 100
      : 0,
    documents,
  };
}

async function createProduct(db, body, actor) {
  const payload = buildPayload(body, { partial: false });
  const id = await withTransaction(db, async (conn) => {
    payload.code = await nextCode(conn, 'product', 'PRD', { width: 4 });
    const columns = Object.keys(payload);
    const [inserted] = await conn.query(
      `INSERT INTO products (${columns.map((c) => `\`${c}\``).join(',')})
       VALUES (${columns.map(() => '?').join(',')})`,
      columns.map((c) => payload[c])
    );
    const [rows] = await conn.query('SELECT * FROM products WHERE id = ?', [inserted.insertId]);
    await record(conn, {
      module: 'pdm', entity: 'product', entityId: inserted.insertId,
      action: 'create', actor, after: rows[0],
    });
    return inserted.insertId;
  });
  return getProduct(db, id);
}

async function updateProduct(db, id, body, actor) {
  const before = await rawProduct(db, id);
  const payload = buildPayload(body, { partial: true });
  const columns = Object.keys(payload);
  if (!columns.length) badRequest('nothing_to_update');
  await withTransaction(db, async (conn) => {
    await conn.query(
      `UPDATE products SET ${columns.map((c) => `\`${c}\` = ?`).join(', ')} WHERE id = ?`,
      [...columns.map((c) => payload[c]), id]
    );
    const [rows] = await conn.query('SELECT * FROM products WHERE id = ?', [id]);
    await record(conn, {
      module: 'pdm', entity: 'product', entityId: id,
      action: 'update', actor, before, after: rows[0],
    });
  });
  return getProduct(db, id);
}

/** 套餐组件维护：整单替换，禁止套餐套套餐。 */
async function saveBom(db, parentId, items, actor) {
  const parent = await rawProduct(db, parentId);
  if (parent.product_type !== 'package') badRequest('bom_parent_must_be_package');
  const list = Array.isArray(items) ? items : [];
  if (!list.length) badRequest('bom_items_required');

  const normalized = [];
  const seen = new Set();
  for (const item of list) {
    const componentId = Number(item.component_product_id);
    if (!componentId) badRequest('component_required');
    if (componentId === Number(parentId)) badRequest('bom_self_reference');
    if (seen.has(componentId)) continue;
    seen.add(componentId);
    const qty = Number(item.qty);
    if (!Number.isFinite(qty) || qty <= 0) badRequest('invalid_quantity');
    normalized.push({
      componentId,
      qty: Math.round(qty * 1000) / 1000,
      unit: str(item.unit, { max: 20 }),
      remark: str(item.remark, { max: 255 }),
      sortOrder: Number.isFinite(Number(item.sort_order)) ? Number(item.sort_order) : normalized.length,
    });
  }

  const ids = normalized.map((item) => item.componentId);
  const [components] = await db.query(
    `SELECT id, product_type FROM products WHERE id IN (${ids.map(() => '?').join(',')})`, ids
  );
  const componentMap = new Map(components.map((row) => [Number(row.id), row]));
  for (const item of normalized) {
    const component = componentMap.get(item.componentId);
    if (!component) badRequest('component_not_found');
    if (component.product_type === 'package') badRequest('component_cannot_be_package');
  }

  await withTransaction(db, async (conn) => {
    await conn.query("DELETE FROM product_bom_items WHERE parent_product_id = ? AND bom_type = 'sales'", [parentId]);
    for (const item of normalized) {
      await conn.query(
        `INSERT INTO product_bom_items
         (parent_product_id, component_product_id, qty, unit, bom_type, sort_order, remark)
         VALUES (?,?,?,?,'sales',?,?)`,
        [parentId, item.componentId, item.qty, item.unit, item.sortOrder, item.remark]
      );
    }
    const [[costRow]] = await conn.query(
      `SELECT COALESCE(SUM(b.qty * c.cost_price), 0) AS cost
       FROM product_bom_items b JOIN products c ON c.id = b.component_product_id
       WHERE b.parent_product_id = ? AND b.bom_type = 'sales'`,
      [parentId]
    );
    const bomCost = Math.round(Number(costRow.cost) * 100) / 100;
    await conn.query('UPDATE products SET cost_price = ? WHERE id = ?', [bomCost, parentId]);
    await record(conn, {
      module: 'pdm', entity: 'product_bom', entityId: parentId, action: 'save',
      actor, before: { parent_product_id: Number(parentId) },
      after: { components: normalized.map((item) => ({ product_id: item.componentId, qty: item.qty })), bom_cost: bomCost },
    });
  });
  return getProduct(db, parentId);
}

async function setStatus(db, id, status, actor) {
  const before = await rawProduct(db, id);
  const next = str(status, { max: 20 }) || '';
  if (!STATUS_ENUM.includes(next)) badRequest('invalid_status');
  await withTransaction(db, async (conn) => {
    await conn.query('UPDATE products SET status = ? WHERE id = ?', [next, id]);
    await record(conn, {
      module: 'pdm', entity: 'product', entityId: id,
      action: next === 'active' ? 'enable' : 'disable', actor,
      before: { status: before.status }, after: { status: next },
    });
  });
  return { id: Number(id), status: next };
}

async function listPackages(db, query = {}) {
  const { page, pageSize, offset } = pageParams(query);
  const where = ["p.product_type = 'package'"];
  const params = [];
  if (query.status) { where.push('p.status = ?'); params.push(query.status); }
  if (query.keyword) {
    where.push('(p.code LIKE ? OR p.name LIKE ? OR p.name_en LIKE ?)');
    const like = `%${query.keyword}%`;
    params.push(like, like, like);
  }
  const clause = `WHERE ${where.join(' AND ')}`;
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM products p ${clause}`, params);
  const [rows] = await db.query(
    `SELECT p.* FROM products p ${clause} ORDER BY p.id DESC LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );

  if (rows.length) {
    const ids = rows.map((row) => row.id);
    const [lines] = await db.query(
      `SELECT b.*, c.code AS component_code, c.name AS component_name, c.unit AS component_unit,
              c.category AS component_category, c.cost_price AS component_cost_price,
              c.sale_price AS component_sale_price
       FROM product_bom_items b JOIN products c ON c.id = b.component_product_id
       WHERE b.bom_type = 'sales' AND b.parent_product_id IN (${ids.map(() => '?').join(',')})
       ORDER BY b.sort_order, b.id`,
      ids
    );
    for (const row of rows) {
      row.spec_json = parseJson(row.spec_json, null);
      row.components = lines.filter((line) => Number(line.parent_product_id) === Number(row.id));
      row.component_count = row.components.length;
      row.bom_cost = Math.round(row.components.reduce(
        (sum, line) => sum + Number(line.component_cost_price) * Number(line.qty), 0
      ) * 100) / 100;
      row.margin = Number(row.sale_price) > 0
        ? Math.round((Number(row.sale_price) - row.bom_cost) / Number(row.sale_price) * 10000) / 100
        : 0;
    }
  }
  return paged(rows, total, page, pageSize);
}

/** 按套餐 BOM 展开为可售明细：供销售开单、报价拉取。 */
async function expandPackage(db, id, qtyValue) {
  const qtyNumber = Number(qtyValue);
  const qty = Number.isFinite(qtyNumber) && qtyNumber > 0 ? Math.min(1000, qtyNumber) : 1;
  const product = await getProduct(db, id);
  if (product.product_type !== 'package') badRequest('not_a_package');
  if (!product.components.length) badRequest('package_has_no_bom');

  const unitPrice = Number(product.sale_price) || 0;
  const referenceTotal = product.components.reduce(
    (sum, line) => sum + Number(line.component_sale_price) * Number(line.qty), 0
  );
  const components = product.components.map((line) => {
    const reference = Number(line.component_sale_price) * Number(line.qty);
    const allocated = referenceTotal > 0
      ? Math.round(unitPrice * (reference / referenceTotal) * 100) / 100
      : Math.round((unitPrice / product.components.length) * 100) / 100;
    return {
      product_id: line.component_product_id,
      product_code: line.component_code,
      product_name: line.component_name,
      unit: line.component_unit,
      qty: Math.round(Number(line.qty) * qty * 1000) / 1000,
      unit_price: allocated,
      cost_price: Number(line.component_cost_price),
    };
  });

  return {
    id: product.id,
    code: product.code,
    name: product.name,
    unit: product.unit,
    qty,
    unit_price: unitPrice,
    amount: Math.round(unitPrice * qty * 100) / 100,
    cost: Math.round(product.bom_cost * qty * 100) / 100,
    components,
  };
}

/** 读取套餐组件快照（销售开单时由 sales 域调用）。 */
async function packageSnapshot(db, productIds) {
  if (!productIds.length) return new Map();
  const [lines] = await db.query(
    `SELECT b.parent_product_id, b.qty, c.id AS product_id, c.code, c.name, c.unit
     FROM product_bom_items b JOIN products c ON c.id = b.component_product_id
     WHERE b.bom_type = 'sales' AND b.parent_product_id IN (${productIds.map(() => '?').join(',')})
     ORDER BY b.sort_order, b.id`,
    productIds
  );
  const map = new Map();
  for (const line of lines) {
    const key = Number(line.parent_product_id);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push({
      product_id: Number(line.product_id),
      product_code: line.code,
      product_name: line.name,
      unit: line.unit,
      qty: Number(line.qty),
    });
  }
  return map;
}

module.exports = {
  listProducts, getProduct, createProduct, updateProduct,
  saveBom, setStatus, listPackages, expandPackage, packageSnapshot,
};
