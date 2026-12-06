'use strict';

const { withTransaction } = require('../common/db');
const { nextCode } = require('../common/codes');
const { record } = require('../common/audit');
const {
  fail, badRequest, notFound, str, money, pageParams, paged, sortClause,
} = require('../common/http');

const PRODUCT_TYPES = ['material', 'package', 'service', 'combination'];
const STATUS_ENUM = ['active', 'inactive'];
const CATEGORIES = ['module', 'inverter', 'battery', 'bracket', 'cable', 'distribution_box', 'package', 'combination', 'other'];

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
  else if (query.types) {
    const types = String(query.types).split(',').map((item) => item.trim()).filter(Boolean);
    if (!types.length) badRequest('invalid_product_type');
    for (const type of types) if (!PRODUCT_TYPES.includes(type)) badRequest('invalid_product_type');
    where.push(`p.product_type IN (${types.map(() => '?').join(',')})`);
    params.push(...types);
  }
  else if (query.exclude_package === '1') where.push("p.product_type NOT IN ('package','combination')");
  if (query.category) { where.push('p.category = ?'); params.push(query.category); }
  if (query.status) { where.push('p.status = ?'); params.push(query.status); }
  if (query.keyword) {
    where.push('(p.code LIKE ? OR p.name LIKE ? OR p.name_en LIKE ? OR p.brand LIKE ? OR p.model LIKE ?)');
    const like = `%${query.keyword}%`;
    params.push(like, like, like, like, like);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const order = sortClause(query, {
    id: 'p.id',
    code: 'p.code',
    name: 'p.name',
    category: 'p.category',
    product_type: 'p.product_type',
    brand: 'p.brand',
    model: 'p.model',
    unit: 'p.unit',
    sale_price: 'p.sale_price',
    cost_price: 'p.cost_price',
    status: 'p.status',
    created_at: 'p.created_at',
  }, 'p.id DESC');
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM products p ${clause}`, params);
  const [rows] = await db.query(
    `SELECT p.* FROM products p ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  for (const row of rows) row.spec_json = parseJson(row.spec_json, null);
  return paged(rows, total, page, pageSize);
}

async function getProduct(db, id) {
  const product = await rawProduct(db, id);
  product.spec_json = parseJson(product.spec_json, null);
  const bomType = product.product_type === 'combination' ? 'combination' : 'sales';
  const [components] = await db.query(
    `SELECT b.*, c.code AS component_code, c.name AS component_name, c.unit AS component_unit,
            c.category AS component_category, c.product_type AS component_product_type,
            c.cost_price AS component_cost_price, c.sale_price AS component_sale_price
     FROM product_bom_items b
     JOIN products c ON c.id = b.component_product_id
     WHERE b.bom_type = ? AND b.parent_product_id = ?
     ORDER BY b.sort_order, b.id`,
    [bomType, id]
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

/** 产品查重：同一供应商 + 品牌 + Model 视为重复（Model 为空不校验）。 */
async function assertProductUnique(db, { supplier_id: supplierId, brand, model }) {
  const brandKey = String(brand || '').trim().toLowerCase();
  const modelKey = String(model || '').trim().toLowerCase();
  if (!modelKey) return;
  const params = [brandKey, modelKey];
  let sql = `SELECT id, code FROM products
             WHERE LOWER(TRIM(COALESCE(brand, ''))) = ?
               AND LOWER(TRIM(COALESCE(model, ''))) = ?`;
  if (supplierId === null || supplierId === undefined) sql += ' AND supplier_id IS NULL';
  else { sql += ' AND supplier_id = ?'; params.push(Number(supplierId)); }
  const [rows] = await db.query(`${sql} LIMIT 1`, params);
  if (rows.length) fail('product_duplicate', 409, { code: rows[0].code });
}

async function createProduct(db, body, actor) {
  const payload = buildPayload(body, { partial: false });
  const id = await withTransaction(db, async (conn) => {
    await assertProductUnique(conn, payload);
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

/** 套餐/组合组件维护：整单替换。套餐必须包含至少一个产品组合。 */
async function saveBomLines(db, parentId, items, actor, { parentType, bomType, requireCombination = false }) {
  const parent = await rawProduct(db, parentId);
  if (parent.product_type !== parentType) {
    badRequest(parentType === 'combination' ? 'combination_parent_required' : 'bom_parent_must_be_package');
  }
  const list = Array.isArray(items) ? items : [];
  if (!list.length) badRequest(parentType === 'combination' ? 'combination_items_required' : 'bom_items_required');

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
    if (!Number.isInteger(qty)) badRequest('quantity_must_be_integer');
    normalized.push({
      componentId,
      qty,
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
    if (parentType === 'combination' && component.product_type === 'combination') badRequest('component_cannot_be_combination');
  }
  if (requireCombination) {
    const hasCombination = normalized.some((item) => componentMap.get(item.componentId)?.product_type === 'combination');
    if (!hasCombination) badRequest('combination_required');
  }

  await withTransaction(db, async (conn) => {
    await conn.query('DELETE FROM product_bom_items WHERE parent_product_id = ? AND bom_type = ?', [parentId, bomType]);
    for (const item of normalized) {
      await conn.query(
        `INSERT INTO product_bom_items
         (parent_product_id, component_product_id, qty, unit, bom_type, sort_order, remark)
         VALUES (?,?,?,?,?,?,?)`,
        [parentId, item.componentId, item.qty, item.unit, bomType, item.sortOrder, item.remark]
      );
    }
    const [[costRow]] = await conn.query(
      `SELECT COALESCE(SUM(b.qty * c.cost_price), 0) AS cost
       FROM product_bom_items b JOIN products c ON c.id = b.component_product_id
       WHERE b.parent_product_id = ? AND b.bom_type = ?`,
      [parentId, bomType]
    );
    const bomCost = Math.round(Number(costRow.cost) * 100) / 100;
    await conn.query('UPDATE products SET cost_price = ? WHERE id = ?', [bomCost, parentId]);
    await record(conn, {
      module: 'pdm', entity: `product_${bomType}`, entityId: parentId, action: 'save',
      actor, before: { parent_product_id: Number(parentId) },
      after: { components: normalized.map((item) => ({ product_id: item.componentId, qty: item.qty })), bom_cost: bomCost },
    });
  });
  return getProduct(db, parentId);
}

async function saveBom(db, parentId, items, actor) {
  return saveBomLines(db, parentId, items, actor, {
    parentType: 'package', bomType: 'sales', requireCombination: true,
  });
}

async function saveCombination(db, parentId, items, actor) {
  return saveBomLines(db, parentId, items, actor, { parentType: 'combination', bomType: 'combination' });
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
  const order = sortClause(query, {
    id: 'p.id',
    code: 'p.code',
    name: 'p.name',
    spec: 'p.spec',
    sale_price: 'p.sale_price',
    status: 'p.status',
    created_at: 'p.created_at',
  }, 'p.id DESC');
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM products p ${clause}`, params);
  const [rows] = await db.query(
    `SELECT p.* FROM products p ${clause} ${order} LIMIT ? OFFSET ?`,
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

async function listCombinations(db, query = {}) {
  const { page, pageSize, offset } = pageParams(query);
  const where = ["p.product_type = 'combination'"];
  const params = [];
  if (query.status) { where.push('p.status = ?'); params.push(query.status); }
  if (query.keyword) {
    where.push('(p.code LIKE ? OR p.name LIKE ? OR p.name_en LIKE ?)');
    const like = `%${query.keyword}%`;
    params.push(like, like, like);
  }
  const clause = `WHERE ${where.join(' AND ')}`;
  const order = sortClause(query, {
    id: 'p.id',
    code: 'p.code',
    name: 'p.name',
    spec: 'p.spec',
    status: 'p.status',
    created_at: 'p.created_at',
  }, 'p.id DESC');
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM products p ${clause}`, params);
  const [rows] = await db.query(
    `SELECT p.* FROM products p ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  if (rows.length) {
    const ids = rows.map((row) => row.id);
    const [lines] = await db.query(
      `SELECT b.*, c.code AS component_code, c.name AS component_name, c.unit AS component_unit,
              c.cost_price AS component_cost_price, c.sale_price AS component_sale_price
       FROM product_bom_items b JOIN products c ON c.id = b.component_product_id
       WHERE b.bom_type = 'combination' AND b.parent_product_id IN (${ids.map(() => '?').join(',')})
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
    }
  }
  return paged(rows, total, page, pageSize);
}

/** 展开产品组合为叶子物料（组合不可再嵌套组合）。 */
async function expandComboLines(db, lines) {
  const comboIds = [...new Set(lines
    .filter((line) => line.product_type === 'combination')
    .map((line) => Number(line.product_id)))];
  if (!comboIds.length) return lines;
  const [members] = await db.query(
    `SELECT b.parent_product_id, b.qty AS member_qty, c.id, c.code, c.name, c.unit, c.sale_price, c.cost_price, c.product_type
     FROM product_bom_items b JOIN products c ON c.id = b.component_product_id
     WHERE b.bom_type = 'combination' AND b.parent_product_id IN (${comboIds.map(() => '?').join(',')})
     ORDER BY b.sort_order, b.id`,
    comboIds
  );
  const memberMap = new Map();
  for (const member of members) {
    const key = Number(member.parent_product_id);
    if (!memberMap.has(key)) memberMap.set(key, []);
    memberMap.get(key).push(member);
  }
  const leaves = [];
  for (const line of lines) {
    if (line.product_type !== 'combination') { leaves.push(line); continue; }
    for (const member of memberMap.get(Number(line.product_id)) || []) {
      const qty = Number(line.qty) * Number(member.member_qty);
      leaves.push({
        product_id: Number(member.id),
        code: member.code,
        name: member.name,
        unit: member.unit,
        product_type: member.product_type,
        qty: Math.round(qty * 1000) / 1000,
        sale_price: Number(member.sale_price),
        cost_price: Number(member.cost_price),
      });
    }
  }
  return leaves;
}

/** 按套餐 BOM 展开为可售明细：供销售开单、报价拉取。 */
async function expandPackage(db, id, qtyValue) {
  const qtyNumber = Number(qtyValue);
  const qty = Number.isFinite(qtyNumber) && qtyNumber > 0 ? Math.min(1000, qtyNumber) : 1;
  const product = await getProduct(db, id);
  if (product.product_type !== 'package') badRequest('not_a_package');
  if (!product.components.length) badRequest('package_has_no_bom');

  const leaves = await expandComboLines(db, product.components.map((line) => ({
    product_id: Number(line.component_product_id),
    product_type: line.component_product_type,
    code: line.component_code,
    name: line.component_name,
    unit: line.component_unit,
    qty: Number(line.qty),
    sale_price: Number(line.component_sale_price),
    cost_price: Number(line.component_cost_price),
  })));
  if (!leaves.length) badRequest('package_has_no_bom');

  const unitPrice = Number(product.sale_price) || 0;
  const referenceTotal = leaves.reduce((sum, line) => sum + line.sale_price * line.qty, 0);
  const components = leaves.map((line) => {
    const reference = line.sale_price * line.qty;
    const allocated = referenceTotal > 0
      ? Math.round(unitPrice * (reference / referenceTotal) * 100) / 100
      : Math.round((unitPrice / leaves.length) * 100) / 100;
    return {
      product_id: line.product_id,
      product_code: line.code,
      product_name: line.name,
      unit: line.unit,
      qty: Math.round(line.qty * qty * 1000) / 1000,
      unit_price: allocated,
      cost_price: line.cost_price,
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
    cost: Math.round(components.reduce((sum, line) => sum + Number(line.cost_price) * Number(line.qty), 0) * 100) / 100,
    components,
  };
}

/** 读取套餐/组合组件快照（销售开单、报价、库存预检共用），组合自动展开为物料。 */
async function packageSnapshot(db, productIds) {
  if (!productIds.length) return new Map();
  const [parents] = await db.query(
    `SELECT id, product_type FROM products WHERE id IN (${productIds.map(() => '?').join(',')})`,
    productIds
  );
  const packageIds = parents.filter((row) => row.product_type === 'package').map((row) => Number(row.id));
  const combinationIds = parents.filter((row) => row.product_type === 'combination').map((row) => Number(row.id));
  const map = new Map();

  if (packageIds.length) {
    const [lines] = await db.query(
      `SELECT b.parent_product_id, b.qty, c.id AS product_id, c.code, c.name, c.unit, c.product_type,
              c.sale_price, c.cost_price
       FROM product_bom_items b JOIN products c ON c.id = b.component_product_id
       WHERE b.bom_type = 'sales' AND b.parent_product_id IN (${packageIds.map(() => '?').join(',')})
       ORDER BY b.sort_order, b.id`,
      packageIds
    );
    for (const line of lines) {
      const key = Number(line.parent_product_id);
      if (!map.has(key)) map.set(key, []);
      const leaves = await expandComboLines(db, [{
        product_id: Number(line.product_id), product_type: line.product_type,
        code: line.code, name: line.name, unit: line.unit,
        qty: Number(line.qty), sale_price: Number(line.sale_price), cost_price: Number(line.cost_price),
      }]);
      for (const leaf of leaves) {
        map.get(key).push({
          product_id: leaf.product_id,
          product_code: leaf.code,
          product_name: leaf.name,
          unit: leaf.unit,
          product_type: leaf.product_type,
          qty: leaf.qty,
        });
      }
    }
  }

  // 组合不能嵌套组合，直接读取其 BOM 即可
  if (combinationIds.length) {
    const [lines] = await db.query(
      `SELECT b.parent_product_id, b.qty, c.id AS product_id, c.code, c.name, c.unit, c.product_type
       FROM product_bom_items b JOIN products c ON c.id = b.component_product_id
       WHERE b.bom_type = 'combination' AND b.parent_product_id IN (${combinationIds.map(() => '?').join(',')})
       ORDER BY b.sort_order, b.id`,
      combinationIds
    );
    for (const line of lines) {
      const key = Number(line.parent_product_id);
      if (!map.has(key)) map.set(key, []);
      map.get(key).push({
        product_id: Number(line.product_id),
        product_code: line.code,
        product_name: line.name,
        unit: line.unit,
        product_type: line.product_type,
        qty: Math.round(Number(line.qty) * 1000) / 1000,
      });
    }
  }
  return map;
}

module.exports = {
  listProducts, getProduct, createProduct, updateProduct,
  saveBom, saveCombination, setStatus, listPackages, listCombinations, expandPackage, packageSnapshot,
};
