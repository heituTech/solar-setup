'use strict';

const { withTransaction } = require('../common/db');
const { nextCode } = require('../common/codes');
const { record } = require('../common/audit');
const { isAdmin } = require('../common/scope');
const {
  fail, badRequest, notFound, conflict, str, money, pageParams, paged, sortClause,
} = require('../common/http');

const PRODUCT_TYPES = ['material', 'package', 'service', 'combination'];
const STATUS_ENUM = ['active', 'inactive'];
const CATEGORIES = ['module', 'inverter', 'battery', 'bracket', 'cable', 'distribution_box', 'package', 'combination', 'other'];
// 套餐生命周期：模拟（仅创建者可见）/ 在售（公司主数据）/ 作废（归档）
const PACKAGE_STATUS = ['draft', 'on_sale', 'void'];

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
  if (has('gross_margin')) {
    const value = Number(body.gross_margin);
    if (body.gross_margin === null || body.gross_margin === '' || !Number.isFinite(value)
      || value < 0 || value >= 100) badRequest('invalid_gross_margin');
    payload.gross_margin = Math.round(value * 100) / 100;
  }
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

// ---------------------------------------------------------------------------
// 套餐权限：可见性由生命周期派生，价格由组件价格自动汇总
// ---------------------------------------------------------------------------
const isPackage = (product) => Boolean(product) && product.product_type === 'package';

/** 套餐可见性：在售对全员可见；模拟/作废仅创建者与系统管理员可见。产品与服务不受影响。 */
function packageScope(user, alias = 'p') {
  if (!user || isAdmin(user)) return { sql: '', params: [] };
  return {
    sql: `(${alias}.product_type <> 'package' OR ${alias}.package_status = 'on_sale' OR ${alias}.created_by = ?)`,
    params: [user.id],
  };
}

function isPackageVisible(product, user) {
  if (!user || isAdmin(user) || !isPackage(product)) return true;
  if (Number(product.created_by) === Number(user.id)) return true;
  return product.package_status === 'on_sale';
}

/** 套餐编辑权限：仅在模拟态可编辑；管理员不限创建者，门店角色仅本人。 */
function canEditPackage(user, product) {
  if (!user || !isPackage(product)) return false;
  if (product.package_status !== 'draft') return false;
  return isAdmin(user) || Number(product.created_by) === Number(user.id);
}

/** 作废权限：模拟态由创建者作废；在售态仅店长（本店）与管理员可下架作废。 */
function canVoidPackage(user, product) {
  if (!user || !isPackage(product)) return false;
  if (isAdmin(user)) return true;
  if (product.package_status === 'draft') return Number(product.created_by) === Number(user.id);
  if (product.package_status === 'on_sale') {
    return user.role === 'store_manager' && Number(product.store_id) === Number(user.store_id);
  }
  return false;
}

function canRestorePackage(user, product) {
  if (!user || !isPackage(product) || product.package_status !== 'void') return false;
  return isAdmin(user) || Number(product.created_by) === Number(user.id);
}

/** 物理删除权限：系统管理员可删除任意产品；套餐创建者可删除本人创建的套餐。 */
function canDeleteProduct(user, product) {
  if (!user) return false;
  if (isAdmin(user)) return true;
  return isPackage(product) && Number(product.created_by) === Number(user.id);
}

async function assertPackageVisible(db, product, user) {
  if (isPackageVisible(product, user)) return;
  // 审批期间店长可只读查看本店待审批套餐明细
  if (user.role === 'store_manager' && Number(product.store_id) === Number(user.store_id)) {
    const [rows] = await db.query(
      "SELECT id FROM package_publish_requests WHERE product_id = ? AND status = 'pending_manager' LIMIT 1",
      [product.id]
    );
    if (rows.length) return;
  }
  notFound('package_not_found');
}

async function assertNoPendingPublish(db, productId) {
  const [rows] = await db.query(
    "SELECT id FROM package_publish_requests WHERE product_id = ? AND status = 'pending_manager' LIMIT 1",
    [productId]
  );
  if (rows.length) conflict('package_publish_pending');
}

const roundMoney = (value) => Math.round(Number(value) * 100) / 100;

/** 售价 = 成本价 ÷（1 - 毛利润率）。 */
function salePriceByMargin(costPrice, grossMargin) {
  const margin = Number(grossMargin);
  if (!Number.isFinite(margin) || margin >= 100) return 0;
  return roundMoney(Number(costPrice || 0) / (1 - margin / 100));
}

function sumBomPrice(lines, field) {
  return roundMoney(lines.reduce(
    (sum, line) => sum + Number(line[field]) * Number(line.qty), 0
  ));
}

/** 套餐价格 = Σ(组件价格 × 数量)；组合按组合自身售价计入，不展开。 */
function applyPackagePricing(row, lines) {
  row.components = lines;
  row.component_count = lines.length;
  row.sale_price = sumBomPrice(lines, 'component_sale_price');
  row.cost_price = sumBomPrice(lines, 'component_cost_price');
  row.bom_cost = row.cost_price;
  row.margin = row.sale_price > 0
    ? Math.round((row.sale_price - row.cost_price) / row.sale_price * 10000) / 100
    : 0;
  row.gross_margin = row.margin;
  return row;
}

async function recalcPackagePricing(conn, packageId) {
  const [[row]] = await conn.query(
    `SELECT COALESCE(SUM(b.qty * c.sale_price), 0) AS sale,
            COALESCE(SUM(b.qty * c.cost_price), 0) AS cost
     FROM product_bom_items b JOIN products c ON c.id = b.component_product_id
     WHERE b.bom_type = 'sales' AND b.parent_product_id = ?`,
    [packageId]
  );
  const pricing = { sale_price: roundMoney(row.sale), cost_price: roundMoney(row.cost) };
  pricing.gross_margin = pricing.sale_price > 0
    ? Math.round((pricing.sale_price - pricing.cost_price) / pricing.sale_price * 10000) / 100
    : 0;
  await conn.query(
    'UPDATE products SET sale_price = ?, cost_price = ?, gross_margin = ? WHERE id = ?',
    [pricing.sale_price, pricing.cost_price, pricing.gross_margin, packageId]
  );
  return pricing;
}

/** 组合售价 = Σ(成员售价)，组合成本 = Σ(成员成本)；组合只允许叶子物料，不再递归。 */
async function recalcCombinationPricing(conn, combinationId) {
  const [[row]] = await conn.query(
    `SELECT COALESCE(SUM(b.qty * c.sale_price), 0) AS sale,
            COALESCE(SUM(b.qty * c.cost_price), 0) AS cost
     FROM product_bom_items b JOIN products c ON c.id = b.component_product_id
     WHERE b.bom_type = 'combination' AND b.parent_product_id = ?`,
    [combinationId]
  );
  const pricing = { sale_price: roundMoney(row.sale), cost_price: roundMoney(row.cost) };
  pricing.gross_margin = pricing.sale_price > 0
    ? Math.round((pricing.sale_price - pricing.cost_price) / pricing.sale_price * 10000) / 100
    : 0;
  await conn.query(
    'UPDATE products SET sale_price = ?, cost_price = ?, gross_margin = ? WHERE id = ?',
    [pricing.sale_price, pricing.cost_price, pricing.gross_margin, combinationId]
  );
  return pricing;
}

/** 成员调价后重算引用它的组合与套餐，保证上层价格始终等于成员价格之和。 */
async function recalcParentsForComponent(conn, componentId) {
  const [parents] = await conn.query(
    `SELECT DISTINCT p.id, p.product_type FROM product_bom_items b
     JOIN products p ON p.id = b.parent_product_id
     WHERE b.bom_type IN ('combination', 'sales') AND b.component_product_id = ?`,
    [componentId]
  );
  for (const parent of parents) {
    if (parent.product_type === 'combination') {
      await recalcCombinationPricing(conn, parent.id);
      // 组合价格变化后，引用该组合的套餐需继续向上重算
      await recalcParentsForComponent(conn, parent.id);
    } else {
      await recalcPackagePricing(conn, parent.id);
    }
  }
}

async function listProducts(db, query = {}, user) {
  const { page, pageSize, offset } = pageParams(query);
  const where = [];
  const params = [];
  const scope = packageScope(user, 'p');
  if (scope.sql) { where.push(scope.sql); params.push(...scope.params); }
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
    gross_margin: 'p.gross_margin',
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

async function getProduct(db, id, user) {
  const product = await rawProduct(db, id);
  await assertPackageVisible(db, product, user);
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
  let bomCost = Math.round(components.reduce(
    (sum, line) => sum + Number(line.component_cost_price) * Number(line.qty), 0
  ) * 100) / 100;
  let salePrice = Number(product.sale_price);
  // 套餐与组合价格不落人工值，读取时按成员价格实时汇总
  if (isPackage(product) || product.product_type === 'combination') {
    salePrice = sumBomPrice(components, 'component_sale_price');
    bomCost = sumBomPrice(components, 'component_cost_price');
  }
  return {
    ...product,
    sale_price: salePrice,
    components,
    component_count: components.length,
    bom_cost: bomCost,
    margin: salePrice > 0
      ? Math.round((salePrice - bomCost) / salePrice * 10000) / 100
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

async function createProduct(db, body, user) {
  const payload = buildPayload(body, { partial: false });
  const actor = { id: user && user.id, name: user && user.name };
  // 产品与服务仅管理员维护；门店角色只能在产品主数据里自建模拟套餐
  if (!isAdmin(user) && payload.product_type !== 'package') fail('product_maintain_forbidden', 403);
  if (payload.product_type === 'package') {
    // 套餐价格由组件自动汇总，忽略人工传值；新建即模拟态，仅创建者可见
    delete payload.sale_price;
    delete payload.cost_price;
    delete payload.gross_margin;
    payload.category = 'package';
    payload.unit = payload.unit || 'set';
    payload.package_status = 'draft';
    payload.created_by = user.id;
    payload.created_by_name = user.name || null;
    payload.store_id = user.store_id || null;
    payload.status = 'inactive';
  } else if (payload.product_type !== 'combination') {
    // 售价 = 成本价 ÷（1 - 毛利润率）；新建产品默认毛利润率 30%
    if (payload.gross_margin === undefined) payload.gross_margin = 30;
    payload.sale_price = salePriceByMargin(payload.cost_price, payload.gross_margin);
  }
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
  return getProduct(db, id, user);
}

async function updateProduct(db, id, body, user) {
  const before = await rawProduct(db, id);
  const actor = { id: user && user.id, name: user && user.name };
  // 套餐仅在模拟态可编辑；在售/作废需先下架或恢复为模拟，避免改动已上架内容
  if (isPackage(before) && before.package_status !== 'draft') conflict('package_not_editable');
  if (!isAdmin(user)) {
    if (!canEditPackage(user, before)) fail('package_edit_forbidden', 403);
    // 上架审批期间锁定套餐，避免审批内容与提交内容不一致
    await assertNoPendingPublish(db, id);
  }
  const payload = buildPayload(body, { partial: true });
  if (isPackage(before)) {
    // 套餐的类型、分类、状态与价格均不允许人工维护
    for (const field of ['product_type', 'category', 'status', 'sale_price', 'cost_price', 'gross_margin']) {
      delete payload[field];
    }
  } else if (before.product_type === 'combination') {
    // 组合价格与毛利率由成员自动汇总，不允许人工维护
    delete payload.gross_margin;
  } else {
    // 售价 = 成本价 ÷（1 - 毛利润率）；成本价或毛利润率变化时同步重算售价
    delete payload.sale_price;
    if (payload.cost_price !== undefined || payload.gross_margin !== undefined) {
      const cost = payload.cost_price !== undefined ? payload.cost_price : Number(before.cost_price);
      const margin = payload.gross_margin !== undefined
        ? payload.gross_margin
        : Number(before.gross_margin === null || before.gross_margin === undefined ? 30 : before.gross_margin);
      payload.sale_price = salePriceByMargin(cost, margin);
    }
  }
  const columns = Object.keys(payload);
  if (!columns.length) badRequest('nothing_to_update');
  await withTransaction(db, async (conn) => {
    await conn.query(
      `UPDATE products SET ${columns.map((c) => `\`${c}\` = ?`).join(', ')} WHERE id = ?`,
      [...columns.map((c) => payload[c]), id]
    );
    // 组件价格变更后，同步刷新引用它的组合与套餐价格
    if (!isPackage(before) && (Object.prototype.hasOwnProperty.call(body, 'cost_price')
      || Object.prototype.hasOwnProperty.call(body, 'gross_margin'))) {
      await recalcParentsForComponent(conn, id);
    }
    const [rows] = await conn.query('SELECT * FROM products WHERE id = ?', [id]);
    await record(conn, {
      module: 'pdm', entity: 'product', entityId: id,
      action: 'update', actor, before, after: rows[0],
    });
  });
  return getProduct(db, id, user);
}

/** 套餐/组合组件维护：整单替换。套餐必须包含至少一个产品组合。 */
async function saveBomLines(db, parentId, items, user, { parentType, bomType, requireCombination = false }) {
  const actor = { id: user && user.id, name: user && user.name };
  const parent = await rawProduct(db, parentId);
  if (parentType === 'package') {
    if (parent.package_status !== 'draft') conflict('package_not_editable');
    if (!isAdmin(user)) {
      if (!canEditPackage(user, parent)) fail('package_edit_forbidden', 403);
      await assertNoPendingPublish(db, parentId);
    }
  }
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
    // 套餐售价与成本、组合售价与成本均由成员价格汇总，落库值只作为冗余快照
    const pricing = bomType === 'sales'
      ? await recalcPackagePricing(conn, parentId)
      : await recalcCombinationPricing(conn, parentId);
    // 组合价格变化后，引用该组合的套餐价格需同步重算
    if (bomType === 'combination') await recalcParentsForComponent(conn, parentId);
    await record(conn, {
      module: 'pdm', entity: `product_${bomType}`, entityId: parentId, action: 'save',
      actor, before: { parent_product_id: Number(parentId) },
      after: {
        components: normalized.map((item) => ({ product_id: item.componentId, qty: item.qty })),
        bom_cost: pricing.cost_price, sale_price: pricing.sale_price,
      },
    });
  });
  return getProduct(db, parentId, user);
}

async function saveBom(db, parentId, items, user) {
  return saveBomLines(db, parentId, items, user, {
    parentType: 'package', bomType: 'sales', requireCombination: true,
  });
}

async function saveCombination(db, parentId, items, user) {
  return saveBomLines(db, parentId, items, user, { parentType: 'combination', bomType: 'combination' });
}

async function setStatus(db, id, status, user) {
  const before = await rawProduct(db, id);
  const actor = { id: user && user.id, name: user && user.name };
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

/**
 * 物理删除产品（系统管理员可删任意产品；创建者可删本人套餐）：先扫描库内所有业务表对产品的引用。
 * 已被销售、库存、领料、报价等单据引用的产品禁止删除，避免台账追溯断链；
 * 无引用的产品连同自身 BOM、上架申请记录一并清除。
 */
async function deleteProduct(db, id, user) {
  const product = await rawProduct(db, id);
  if (!canDeleteProduct(user, product)) fail('product_delete_forbidden', 403);
  const actor = { id: user && user.id, name: user && user.name };

  const [columns] = await db.query(
    `SELECT table_name AS tbl, column_name AS col
     FROM information_schema.columns
     WHERE table_schema = DATABASE() AND column_name LIKE '%product_id'`
  );
  const ownBomColumn = 'product_bom_items.parent_product_id';
  const blockers = [];
  for (const { tbl, col } of columns) {
    if (`${tbl}.${col}` === ownBomColumn) continue;
    // 上架申请随套餐一并删除，不作为引用阻断
    if (tbl === 'package_publish_requests') continue;
    const [[{ total }]] = await db.query(
      `SELECT COUNT(*) AS total FROM \`${tbl}\` WHERE \`${col}\` = ?`, [id]
    );
    if (Number(total) > 0) blockers.push(tbl);
  }
  if (blockers.length) fail('product_in_use', 409, { tables: [...new Set(blockers)] });

  await withTransaction(db, async (conn) => {
    await conn.query('DELETE FROM product_bom_items WHERE parent_product_id = ?', [id]);
    await conn.query('DELETE FROM package_publish_requests WHERE product_id = ?', [id]);
    await conn.query('DELETE FROM products WHERE id = ?', [id]);
    await record(conn, {
      module: 'pdm', entity: 'product', entityId: id, action: 'delete',
      actor, before: product,
    });
  });
  return { id: Number(id), deleted: true };
}

// ---------------------------------------------------------------------------
// 套餐上架审批：模拟 → 在售需店长同意；作废与恢复
// ---------------------------------------------------------------------------
async function publishPackageDirect(conn, product, user, action = 'publish_direct') {
  await conn.query(
    "UPDATE products SET package_status = 'on_sale', status = 'active' WHERE id = ?", [product.id]
  );
  await record(conn, {
    module: 'pdm', entity: 'product', entityId: product.id, action,
    actor: { id: user.id, name: user.name },
    before: { package_status: product.package_status }, after: { package_status: 'on_sale', status: 'active' },
  });
}

async function requestPublish(db, id, payload, user) {
  const product = await rawProduct(db, id);
  if (!isPackage(product)) badRequest('not_a_package');
  if (product.package_status !== 'draft') conflict('package_status_invalid');
  if (!isAdmin(user) && Number(product.created_by) !== Number(user.id)) {
    fail('package_publish_forbidden', 403);
  }
  const [[bom]] = await db.query(
    "SELECT COUNT(*) AS total FROM product_bom_items WHERE parent_product_id = ? AND bom_type = 'sales'", [id]
  );
  if (!Number(bom.total)) badRequest('package_has_no_bom');

  // 店长与管理员自建套餐直接上架（自己不需要审批自己），仍记录审计
  if (isAdmin(user) || user.role === 'store_manager') {
    await withTransaction(db, async (conn) => {
      const [rows] = await conn.query('SELECT * FROM products WHERE id = ? FOR UPDATE', [id]);
      if (!rows.length) notFound('product_not_found');
      if (rows[0].package_status !== 'draft') conflict('package_status_invalid');
      await publishPackageDirect(conn, rows[0], user);
    });
    return { id: Number(id), package_status: 'on_sale', auto_approved: true };
  }

  const remark = str(payload && payload.remark, { max: 500 });
  await withTransaction(db, async (conn) => {
    const [rows] = await conn.query('SELECT * FROM products WHERE id = ? FOR UPDATE', [id]);
    if (!rows.length) notFound('product_not_found');
    if (rows[0].package_status !== 'draft') conflict('package_status_invalid');
    await assertNoPendingPublish(conn, id);
    await conn.query(
      `INSERT INTO package_publish_requests
         (product_id, package_code, package_name, requested_by, requested_by_name, store_id, status, review_remark)
       VALUES (?,?,?,?,?,?,'pending_manager',?)`,
      [id, rows[0].code, rows[0].name, user.id, user.name || null, user.store_id || null, remark]
    );
    await record(conn, {
      module: 'pdm', entity: 'product', entityId: id, action: 'publish_request',
      actor: { id: user.id, name: user.name }, after: { package_status: 'draft', remark },
    });
  });
  return { id: Number(id), package_status: 'draft', pending_request: 'pending_manager', auto_approved: false };
}

async function reviewPublishRequest(db, productId, approve, payload, user) {
  const remark = str(payload && payload.remark, { max: 500 });
  return withTransaction(db, async (conn) => {
    const [requests] = await conn.query(
      `SELECT * FROM package_publish_requests
       WHERE product_id = ? AND status = 'pending_manager' ORDER BY id DESC LIMIT 1 FOR UPDATE`,
      [productId]
    );
    if (!requests.length) notFound('package_publish_request_not_found');
    const request = requests[0];
    if (user.role !== 'admin' && Number(request.store_id) !== Number(user.store_id)) {
      fail('store_forbidden', 403);
    }
    const [rows] = await conn.query('SELECT * FROM products WHERE id = ? FOR UPDATE', [productId]);
    if (!rows.length) notFound('product_not_found');
    const product = rows[0];
    const status = approve ? 'approved' : 'rejected';
    if (approve) {
      if (product.package_status !== 'draft') conflict('package_status_invalid');
      await publishPackageDirect(conn, product, user, 'publish_approve');
    }
    await conn.query(
      `UPDATE package_publish_requests
       SET status = ?, reviewed_by = ?, reviewed_by_name = ?, reviewed_at = NOW(), review_remark = ?
       WHERE id = ?`,
      [status, user.id, user.name || null, remark, request.id]
    );
    await record(conn, {
      module: 'pdm', entity: 'product', entityId: productId,
      action: approve ? 'publish_approve' : 'publish_reject',
      actor: { id: user.id, name: user.name },
      after: { request_id: Number(request.id), status, remark },
    });
    return {
      ...request,
      status,
      product_id: Number(productId),
      requested_by: Number(request.requested_by),
      store_id: request.store_id ? Number(request.store_id) : null,
    };
  });
}

async function setPackageStatus(db, id, action, user) {
  const product = await rawProduct(db, id);
  if (!isPackage(product)) badRequest('not_a_package');
  if (!['void', 'restore'].includes(action)) badRequest('invalid_action');
  const actor = { id: user && user.id, name: user && user.name };
  if (action === 'void') {
    if (!canVoidPackage(user, product)) fail('package_void_forbidden', 403);
    await assertNoPendingPublish(db, id);
    const next = { package_status: 'void', status: 'inactive' };
    await withTransaction(db, async (conn) => {
      await conn.query(
        "UPDATE products SET package_status = 'void', status = 'inactive' WHERE id = ?", [id]
      );
      await record(conn, {
        module: 'pdm', entity: 'product', entityId: id, action: 'void', actor,
        before: { package_status: product.package_status }, after: next,
      });
    });
    return { id: Number(id), ...next };
  }
  if (!canRestorePackage(user, product)) fail('package_restore_forbidden', 403);
  const next = { package_status: 'draft', status: 'inactive' };
  await withTransaction(db, async (conn) => {
    await conn.query(
      "UPDATE products SET package_status = 'draft', status = 'inactive' WHERE id = ?", [id]
    );
    await record(conn, {
      module: 'pdm', entity: 'product', entityId: id, action: 'restore', actor,
      before: { package_status: product.package_status }, after: next,
    });
  });
  return { id: Number(id), ...next };
}

async function listPackages(db, query = {}, user) {
  const { page, pageSize, offset } = pageParams(query);
  const where = ["p.product_type = 'package'"];
  const params = [];
  const scope = packageScope(user, 'p');
  if (scope.sql) { where.push(scope.sql); params.push(...scope.params); }
  if (query.package_status) {
    const status = str(query.package_status, { max: 20 });
    if (!PACKAGE_STATUS.includes(status)) badRequest('invalid_package_status');
    where.push('p.package_status = ?');
    params.push(status);
  }
  if (query.status) { where.push('p.status = ?'); params.push(query.status); }
  if (query.mine === '1' && user) { where.push('p.created_by = ?'); params.push(user.id); }
  if (query.keyword) {
    where.push('(p.code LIKE ? OR p.name LIKE ? OR p.name_en LIKE ? OR p.created_by_name LIKE ?)');
    const like = `%${query.keyword}%`;
    params.push(like, like, like, like);
  }
  const clause = `WHERE ${where.join(' AND ')}`;
  const order = sortClause(query, {
    id: 'p.id',
    code: 'p.code',
    name: 'p.name',
    spec: 'p.spec',
    sale_price: 'p.sale_price',
    status: 'p.status',
    package_status: 'p.package_status',
    created_by_name: 'p.created_by_name',
    created_at: 'p.created_at',
  }, 'p.id DESC');
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM products p ${clause}`, params);
  const [rows] = await db.query(
    `SELECT p.*, r.status AS pending_request_status
     FROM products p
     LEFT JOIN package_publish_requests r
       ON r.product_id = p.id AND r.status = 'pending_manager'
     ${clause} ${order} LIMIT ? OFFSET ?`,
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
      const ownLines = lines.filter((line) => Number(line.parent_product_id) === Number(row.id));
      applyPackagePricing(row, ownLines);
      row.pending_request_status = row.pending_request_status || null;
      row.permissions = {
        edit: canEditPackage(user, row) && !row.pending_request_status,
        publish: canEditPackage(user, row) && !row.pending_request_status,
        void: canVoidPackage(user, row) && !row.pending_request_status,
        restore: canRestorePackage(user, row),
        delete: canDeleteProduct(user, row),
      };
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
      row.sale_price = sumBomPrice(row.components, 'component_sale_price');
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
async function expandPackage(db, id, qtyValue, user) {
  const qtyNumber = Number(qtyValue);
  const qty = Number.isFinite(qtyNumber) && qtyNumber > 0 ? Math.min(1000, qtyNumber) : 1;
  const product = await getProduct(db, id, user);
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
async function packageSnapshot(db, productIds, user) {
  if (!productIds.length) return new Map();
  const [parents] = await db.query(
    `SELECT id, product_type, package_status, created_by
     FROM products WHERE id IN (${productIds.map(() => '?').join(',')})`,
    productIds
  );
  // 未上架且非本人的模拟套餐不允许被开单/报价引用
  for (const parent of parents) {
    if (parent.product_type === 'package' && !isPackageVisible(parent, user)) notFound('package_not_found');
  }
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
  saveBom, saveCombination, setStatus, deleteProduct,
  listPackages, listCombinations, expandPackage, packageSnapshot,
  requestPublish, reviewPublishRequest, setPackageStatus,
};
