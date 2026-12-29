'use strict';

/**
 * 订单模拟器：读取产品主数据价格，结合生效促销政策计算生成订单模拟结果。
 * 说明：模拟仅做试算与快照保存，不写入销售订单、不扣减库存、不消耗促销额度与日志。
 */

const { withTransaction, parseJson } = require('../common/db');
const { nextCode, dayPeriod } = require('../common/codes');
const { record } = require('../common/audit');
const { badRequest, notFound, paged, sortClause, str } = require('../common/http');
const { isAdmin } = require('../common/scope');
const promotionService = require('../promotions/service');
const pricingService = require('../sales-pricing/service');
const policy = require('./policy');

const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;
const round3 = (value) => Math.round((Number(value) || 0) * 1000) / 1000;
const PROJECT_PRICE_CONTEXT = Object.freeze({
  pricing_context: 'project_order',
  margin_basis: 'project_margin_rate',
});

function resolveProjectMarginRate(product, fallbackRate = pricingService.PROJECT_MARGIN_DEFAULT_RATE) {
  const rate = Number(product?.project_margin_rate);
  if (Number.isFinite(rate) && rate > 0 && rate < 100) return pricingService.roundMoney(rate);
  const fallback = Number(fallbackRate);
  if (Number.isFinite(fallback) && fallback > 0 && fallback < 100) {
    return pricingService.roundMoney(fallback);
  }
  return pricingService.PROJECT_MARGIN_DEFAULT_RATE;
}

/**
 * 项目订单试算单价：物料按成本与项目订单毛利率反算；
 * 服务/套餐/组合等非物料价格沿用各自主数据或比例计价规则。
 */
function projectScopedUnitPrice(product, fallbackRate = pricingService.PROJECT_MARGIN_DEFAULT_RATE) {
  if (!product) return 0;
  if (product.product_type !== 'material') return round2(product.sale_price || 0);
  const cost = round2(product.cost_price);
  if (cost <= 0) return round2(product.sale_price || 0);
  const rate = resolveProjectMarginRate(product, fallbackRate);
  return pricingService.calculateSalePrice(cost, { margin_mode: 'rate', margin_rate: rate });
}

/** 订单模拟记录列表默认每页 20 条，允许 10/20/50/100，服务端硬上限 100。 */
function simulationPageParams(query = {}) {
  const page = Math.max(1, Number(query.page) || 1);
  const requestedPageSize = Number(query.page_size) || 20;
  const pageSize = Math.min(100, Math.max(1, requestedPageSize));
  return { page, pageSize, offset: (page - 1) * pageSize };
}

function simulationScopeFilter(user, alias = 's') {
  if (isAdmin(user)) return { sql: '', params: [] };
  if (!user?.store_id) return { sql: '1 = 0', params: [] };
  return { sql: `${alias}.store_id = ?`, params: [Number(user.store_id)] };
}

async function options(db) {
  const base = await promotionService.options(db);
  const projectRule = await pricingService.getProjectMarginDefaultRule(db);
  const [products] = await db.query(
    `SELECT p.id, p.code, p.name, p.product_type, p.category, p.unit, p.sale_price, p.cost_price,
            p.min_sale_price, p.min_service_price, p.status, p.sale_status, p.package_status,
            p.service_pricing_mode, p.service_ratio_module, p.service_ratio_inverter, p.service_ratio_battery,
            sp.project_margin_rate
     FROM products p
     LEFT JOIN sales_product_pricing sp ON sp.product_id = p.id
     WHERE p.status = 'active' AND p.sale_status = 'on_sale'
        OR (p.product_type = 'package' AND p.package_status = 'on_sale')
     ORDER BY p.product_type, p.category, p.id`
  );
  return {
    ...base,
    ...PROJECT_PRICE_CONTEXT,
    // 项目订单模拟器向前端提供按项目毛利率换算后的试算单价；零售主数据价保留在 retail_sale_price。
    products: products.map((product) => ({
      ...product,
      retail_sale_price: Number(product.sale_price || 0),
      project_unit_price: projectScopedUnitPrice(product, projectRule.margin_rate),
      project_margin_rate: resolveProjectMarginRate(product, projectRule.margin_rate),
      sale_price: projectScopedUnitPrice(product, projectRule.margin_rate),
      min_sale_price: product.min_sale_price === null || product.min_sale_price === undefined
        ? null : Number(product.min_sale_price),
      min_service_price: product.min_service_price === null || product.min_service_price === undefined
        ? null : Number(product.min_service_price),
      service_pricing_mode: product.service_pricing_mode === 'ratio' ? 'ratio' : 'fixed',
      service_ratio_module: Number(product.service_ratio_module || 0),
      service_ratio_inverter: Number(product.service_ratio_inverter || 0),
      service_ratio_battery: Number(product.service_ratio_battery || 0),
    })),
  };
}

function normalizeItems(rawItems) {
  const items = (Array.isArray(rawItems) ? rawItems : []).map((item) => ({
    product_id: Number(item.product_id),
    qty: Number(item.qty),
  }));
  if (!items.length) badRequest('order_items_required');
  for (const item of items) {
    if (!Number.isInteger(item.product_id) || item.product_id <= 0) badRequest('product_not_found');
    if (!Number.isFinite(item.qty) || item.qty <= 0) badRequest('invalid_quantity');
  }
  return items;
}

const RATIO_BASE_CATEGORIES = ['module', 'inverter', 'battery'];

/** 汇总当前模拟单内光伏板/逆变器/电池金额，作为比例服务计价基数（项目订单价格口径）。 */
async function computeRatioBases(db, items, productMap, fallbackRate) {
  const bases = { module: 0, inverter: 0, battery: 0 };
  const add = (category, amount) => {
    if (RATIO_BASE_CATEGORIES.includes(category)) bases[category] += Number(amount) || 0;
  };
  const comboIds = [...new Set(items
    .map((item) => productMap.get(item.product_id))
    .filter((product) => product && product.product_type === 'combination')
    .map((product) => Number(product.id)))];
  const comboMembers = new Map();
  if (comboIds.length) {
    const [members] = await db.query(
      `SELECT b.parent_product_id, b.qty AS member_qty, c.category, c.product_type,
              c.sale_price, c.cost_price, sp.project_margin_rate
       FROM product_bom_items b
       JOIN products c ON c.id = b.component_product_id
       LEFT JOIN sales_product_pricing sp ON sp.product_id = c.id
       WHERE b.bom_type = 'combination' AND b.parent_product_id IN (${comboIds.map(() => '?').join(',')})`,
      comboIds
    );
    for (const member of members) {
      const key = Number(member.parent_product_id);
      if (!comboMembers.has(key)) comboMembers.set(key, []);
      comboMembers.get(key).push(member);
    }
  }
  const combinationPrices = new Map();
  for (const [parentId, members] of comboMembers) {
    const total = members.reduce((sum, member) => (
      sum + projectScopedUnitPrice(member, fallbackRate) * Number(member.member_qty || 1)
    ), 0);
    combinationPrices.set(Number(parentId), round2(total));
  }
  for (const item of items) {
    const product = productMap.get(item.product_id);
    if (!product) continue;
    const qty = Number(item.qty) || 0;
    if (product.product_type === 'material') {
      add(product.category, projectScopedUnitPrice(product, fallbackRate) * qty);
    } else if (product.product_type === 'combination') {
      for (const member of comboMembers.get(Number(product.id)) || []) {
        add(member.category, projectScopedUnitPrice(member, fallbackRate) * qty * Number(member.member_qty || 1));
      }
    }
  }
  return { ...bases, combinationPrices };
}

/** 计算产品实际单价：物料用项目毛利率反算，组合按项目口径 BOM 汇总，比例服务按基数计算。 */
function effectiveUnitPrice(product, bases, fallbackRate) {
  if (product.product_type === 'service' && product.service_pricing_mode === 'ratio') {
    return round2(
      bases.module * Number(product.service_ratio_module || 0) / 100
      + bases.inverter * Number(product.service_ratio_inverter || 0) / 100
      + bases.battery * Number(product.service_ratio_battery || 0) / 100
    );
  }
  if (product.product_type === 'combination' && bases?.combinationPrices?.has(Number(product.id))) {
    return round2(bases.combinationPrices.get(Number(product.id)));
  }
  if (product.product_type === 'material') return projectScopedUnitPrice(product, fallbackRate);
  return round2(product.sale_price || 0);
}

/**
 * 试算项目订单：物料单价按项目订单毛利率反算，促销匹配走促销引擎，只读不落库。
 */
async function calculate(db, payload, user) {
  policy.assertCreateSimulation(user, 'calculate');
  const storeId = isAdmin(user) ? Number(payload.store_id) : Number(user.store_id || payload.store_id);
  if (!storeId) badRequest('store_required');
  const items = normalizeItems(payload.items);
  const projectRule = await pricingService.getProjectMarginDefaultRule(db);

  // 先确认产品存在且取主数据名称/成本/项目毛利率，防止前端覆盖单价
  const productIds = [...new Set(items.map((item) => item.product_id))];
  const [products] = await db.query(
    `SELECT p.id, p.code, p.name, p.product_type, p.category, p.unit, p.sale_price, p.cost_price,
            p.service_pricing_mode, p.service_ratio_module, p.service_ratio_inverter, p.service_ratio_battery,
            sp.project_margin_rate
     FROM products p
     LEFT JOIN sales_product_pricing sp ON sp.product_id = p.id
     WHERE p.id IN (${productIds.map(() => '?').join(',')})`,
    productIds
  );
  if (products.length !== productIds.length) badRequest('product_not_found');
  const productMap = new Map(products.map((product) => [Number(product.id), product]));
  const ratioBases = await computeRatioBases(db, items, productMap, projectRule.margin_rate);

  const previewPayload = {
    store_id: storeId,
    customer_id: payload.customer_id ? Number(payload.customer_id) : null,
    at: payload.at || null,
    items: items.map((item) => {
      const product = productMap.get(item.product_id);
      return {
        product_id: item.product_id,
        item_type: product.product_type,
        qty: item.qty,
        unit_price: effectiveUnitPrice(product, ratioBases, projectRule.margin_rate),
      };
    }),
  };

  const preview = await promotionService.preview(db, previewPayload, user);
  let customerPhone = null;
  let customerName = preview.customer ? preview.customer.name : null;
  let customerType = preview.customer ? preview.customer.customer_type : null;
  let customerTier = preview.customer ? preview.customer.tier : null;
  if (payload.customer_id) {
    const [customers] = await db.query(
      'SELECT id, name, phone, customer_type, tier FROM customers WHERE id = ? LIMIT 1',
      [Number(payload.customer_id)]
    );
    if (customers.length) {
      customerName = customers[0].name || customerName;
      customerPhone = customers[0].phone || null;
      customerType = customers[0].customer_type || customerType;
      customerTier = customers[0].tier || customerTier;
    }
  } else {
    customerName = str(payload.customer_name, { max: 120 }) || customerName || null;
    customerPhone = str(payload.customer_phone, { max: 40 }) || null;
  }

  const lines = (preview.lines || []).map((line, index) => ({
    product_id: Number(line.product_id) || 0,
    product_type: line.item_type || null,
    product_code: line.product_code || null,
    product_name: line.product_name || '',
    unit: line.unit || null,
    qty: round3(line.qty),
    unit_price: round2(line.unit_price),
    original_amount: round2(line.original_amount !== undefined ? line.original_amount : line.amount),
    discount_amount: round2(line.discount_amount),
    final_amount: round2(line.amount),
    cost_amount: round2(line.cost_amount),
    promotion_names: line.promotion_names || null,
    sort_order: index,
  }));
  const totalCost = round2(lines.reduce((sum, line) => sum + Number(line.cost_amount || 0), 0));
  const totalAfter = round2(preview.total_after);
  const grossProfit = round2(totalAfter - totalCost);
  return {
    ...PROJECT_PRICE_CONTEXT,
    store_id: storeId,
    simulated_at: payload.at || null,
    customer: {
      id: payload.customer_id ? Number(payload.customer_id) : null,
      name: customerName,
      phone: customerPhone,
      customer_type: customerType,
      tier: customerTier,
    },
    items: lines,
    promotions: preview.applications || [],
    total_before: round2(preview.total_before),
    total_discount: round2(preview.total_discount),
    total_after: totalAfter,
    total_cost: totalCost,
    gross_profit: grossProfit,
    gross_margin_rate: totalAfter > 0 ? round2(grossProfit / totalAfter * 100) : 0,
  };
}

function presentRow(row, user) {
  if (!row) return row;
  const output = {
    ...row,
    total_before: Number(row.total_before || 0),
    total_discount: Number(row.total_discount || 0),
    total_after: Number(row.total_after || 0),
    promotion_count: Number(row.promotion_count || 0),
  };
  if (isAdmin(user)) {
    output.total_cost = Number(row.total_cost || 0);
    output.gross_profit = Number(row.gross_profit || 0);
    output.gross_margin_rate = Number(row.gross_margin_rate || 0);
  } else {
    delete output.total_cost;
    delete output.gross_profit;
    delete output.gross_margin_rate;
  }
  return output;
}

async function fetchSimulation(conn, id, user) {
  const [rows] = await conn.query(
    `SELECT s.*, st.name AS store_name
     FROM order_simulations s
     LEFT JOIN stores st ON st.id = s.store_id
     WHERE s.id = ? LIMIT 1`,
    [id]
  );
  if (!rows.length) notFound('order_simulation_not_found');
  policy.assertReadSimulation(user, rows[0], 'view');
  const [items] = await conn.query(
    'SELECT * FROM order_simulation_items WHERE simulation_id = ? ORDER BY sort_order, id',
    [id]
  );
  const simulation = presentRow(rows[0], user);
  simulation.promotions = parseJson(rows[0].promotions_json, []) || [];
  delete simulation.promotions_json;
  simulation.items = items.map((item) => {
    const line = {
      ...item,
      qty: Number(item.qty || 0),
      unit_price: Number(item.unit_price || 0),
      original_amount: Number(item.original_amount || 0),
      discount_amount: Number(item.discount_amount || 0),
      final_amount: Number(item.final_amount || 0),
    };
    if (isAdmin(user)) line.cost_amount = Number(item.cost_amount || 0);
    else delete line.cost_amount;
    return line;
  });
  return simulation;
}

async function getSimulation(db, id, user) {
  return fetchSimulation(db, id, user);
}

async function createSimulation(db, payload, user, meta = {}) {
  policy.assertCreateSimulation(user, 'create');
  const calc = await calculate(db, payload, user);
  const defaultName = `Project Order Simulation-${new Date().toISOString().slice(0, 10)}`;
  const name = str(payload.name, { max: 160 }) || defaultName;
  const remark = str(payload.remark, { max: 500 }) || null;
  const simulatedAt = calc.simulated_at
    ? String(calc.simulated_at).replace('T', ' ').slice(0, 19)
    : new Date();
  return withTransaction(db, async (conn) => {
    const simNo = await nextCode(conn, 'order_simulation', 'OS', {
      period: dayPeriod(), separator: '-', width: 4,
    });
    const [inserted] = await conn.query(
      `INSERT INTO order_simulations
       (sim_no, name, store_id, customer_id, customer_name, customer_phone, customer_type, customer_tier,
        simulated_at, remind_at, expires_at, total_before, total_discount, total_after, total_cost,
        gross_profit, gross_margin_rate, promotion_count, promotions_json, remark, created_by, created_by_name)
       VALUES (?,?,?,?,?,?,?,?, ?, DATE_ADD(NOW(), INTERVAL 5 DAY), DATE_ADD(NOW(), INTERVAL 7 DAY),
               ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [simNo, name, calc.store_id, calc.customer.id, calc.customer.name, calc.customer.phone,
        calc.customer.customer_type, calc.customer.tier, simulatedAt,
        calc.total_before, calc.total_discount, calc.total_after, calc.total_cost,
        calc.gross_profit, calc.gross_margin_rate, calc.promotions.length,
        JSON.stringify(calc.promotions), remark, user.id, user.name || null]
    );
    for (const item of calc.items) {
      await conn.query(
        `INSERT INTO order_simulation_items
         (simulation_id, product_id, product_type, product_code, product_name, unit, qty, unit_price,
          original_amount, discount_amount, final_amount, cost_amount, promotion_names, sort_order)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [inserted.insertId, item.product_id, item.product_type, item.product_code, item.product_name,
          item.unit, item.qty, item.unit_price, item.original_amount, item.discount_amount,
          item.final_amount, item.cost_amount, item.promotion_names, item.sort_order]
      );
    }
    await record(conn, {
      module: 'order_simulator', entity: 'order_simulation', entityId: inserted.insertId,
      action: 'create', actor: { id: user.id, name: user.name },
      after: {
        sim_no: simNo, name, store_id: calc.store_id, total_before: calc.total_before,
        total_discount: calc.total_discount, total_after: calc.total_after,
      },
    });
    return fetchSimulation(conn, inserted.insertId, user);
  });
}

const LIFECYCLE_FILTERS = Object.freeze(['active', 'pending_deletion', 'user_deleted', 'deleted', 'all']);

function applyLifecycleFilter(where, params, query, user) {
  const lifecycle = String(query.lifecycle_status || query.status || 'active').trim();
  if (!LIFECYCLE_FILTERS.includes(lifecycle)) badRequest('invalid_lifecycle_status');
  // 回收站/全量生命周期视图仅对 admin 开放；其他角色即使传参也回落 active。
  if (!isAdmin(user) && lifecycle !== 'active') {
    where.push("s.status = 'active'");
    return;
  }
  if (lifecycle === 'active') where.push("s.status = 'active'");
  else if (lifecycle === 'pending_deletion') where.push("s.status = 'pending_deletion'");
  else if (lifecycle === 'user_deleted') {
    where.push("s.status = 'deleted' AND s.delete_source = 'user'");
  } else if (lifecycle === 'deleted') {
    where.push("s.status IN ('pending_deletion', 'deleted')");
  }
}

async function listSimulations(db, query = {}, user) {
  const { page, pageSize, offset } = simulationPageParams(query);
  const where = [];
  const params = [];
  const scope = simulationScopeFilter(user, 's');
  if (scope.sql) { where.push(scope.sql); params.push(...scope.params); }
  if (query.store_id && isAdmin(user)) { where.push('s.store_id = ?'); params.push(Number(query.store_id)); }
  if (query.created_by) { where.push('s.created_by = ?'); params.push(Number(query.created_by)); }
  if (query.keyword) {
    const like = `%${String(query.keyword).trim()}%`;
    where.push('(s.name LIKE ? OR s.sim_no LIKE ? OR s.customer_name LIKE ? OR s.customer_phone LIKE ?)');
    params.push(like, like, like, like);
  }
  if (query.start_date) {
    where.push('s.created_at >= ?');
    params.push(`${String(query.start_date).slice(0, 10)} 00:00:00`);
  }
  if (query.end_date) {
    where.push('s.created_at <= ?');
    params.push(`${String(query.end_date).slice(0, 10)} 23:59:59`);
  }
  applyLifecycleFilter(where, params, query, user);
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const order = sortClause(query, {
    id: 's.id', sim_no: 's.sim_no', name: 's.name', store_id: 's.store_id',
    customer_name: 's.customer_name', total_before: 's.total_before',
    total_discount: 's.total_discount', total_after: 's.total_after',
    promotion_count: 's.promotion_count', created_at: 's.created_at',
    created_by: 's.created_by', created_by_name: 's.created_by_name',
    expires_at: 's.expires_at', status: 's.status', deleted_at: 's.deleted_at',
  }, 's.id DESC');
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM order_simulations s ${clause}`, params);
  const [rows] = await db.query(
    `SELECT s.*, st.name AS store_name
     FROM order_simulations s
     LEFT JOIN stores st ON st.id = s.store_id
     ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  const items = rows.map((row) => {
    const output = presentRow(row, user);
    delete output.promotions_json;
    return output;
  });
  return paged(items, total, page, pageSize);
}

async function creatorOptions(db, user) {
  const where = ['s.created_by IS NOT NULL'];
  const params = [];
  const scope = simulationScopeFilter(user, 's');
  if (scope.sql) { where.push(scope.sql); params.push(...scope.params); }
  const [rows] = await db.query(
    `SELECT s.created_by AS id, MAX(s.created_by_name) AS name
     FROM order_simulations s
     WHERE ${where.join(' AND ')}
     GROUP BY s.created_by
     ORDER BY name ASC
     LIMIT 200`,
    params
  );
  return rows.map((row) => ({ id: Number(row.id), name: row.name || `#${row.id}` }));
}

async function replaceSimulationItems(conn, simulationId, items) {
  await conn.query('DELETE FROM order_simulation_items WHERE simulation_id = ?', [simulationId]);
  for (const item of items) {
    await conn.query(
      `INSERT INTO order_simulation_items
       (simulation_id, product_id, product_type, product_code, product_name, unit, qty, unit_price,
        original_amount, discount_amount, final_amount, cost_amount, promotion_names, sort_order)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [simulationId, item.product_id, item.product_type, item.product_code, item.product_name,
        item.unit, item.qty, item.unit_price, item.original_amount, item.discount_amount,
        item.final_amount, item.cost_amount, item.promotion_names, item.sort_order]
    );
  }
}

async function updateSimulation(db, id, payload, user, meta = {}) {
  const existing = await getSimulation(db, id, user);
  policy.assertUpdateSimulation(user, existing, 'update');
  const calcPayload = {
    ...payload,
    store_id: isAdmin(user) ? (payload.store_id ?? existing.store_id) : user.store_id,
  };
  const calc = await calculate(db, calcPayload, user);
  const name = str(payload.name, { max: 160 }) || existing.name;
  const remark = str(payload.remark, { max: 500 }) || null;
  const simulatedAt = calc.simulated_at
    ? String(calc.simulated_at).replace('T', ' ').slice(0, 19)
    : (existing.simulated_at || new Date());
  return withTransaction(db, async (conn) => {
    await conn.query(
      `UPDATE order_simulations SET
         name = ?, store_id = ?, customer_id = ?, customer_name = ?, customer_phone = ?,
         customer_type = ?, customer_tier = ?, simulated_at = ?,
         total_before = ?, total_discount = ?, total_after = ?, total_cost = ?,
         gross_profit = ?, gross_margin_rate = ?, promotion_count = ?, promotions_json = ?,
         remark = ?, updated_at = NOW()
       WHERE id = ?`,
      [name, calc.store_id, calc.customer.id, calc.customer.name, calc.customer.phone,
        calc.customer.customer_type, calc.customer.tier, simulatedAt,
        calc.total_before, calc.total_discount, calc.total_after, calc.total_cost,
        calc.gross_profit, calc.gross_margin_rate, calc.promotions.length,
        JSON.stringify(calc.promotions), remark, id]
    );
    await replaceSimulationItems(conn, id, calc.items);
    await record(conn, {
      module: 'order_simulator', entity: 'order_simulation', entityId: Number(id),
      action: 'update', actor: { id: user.id, name: user.name },
      before: { name: existing.name, total_after: existing.total_after, store_id: existing.store_id },
      after: { name, total_after: calc.total_after, store_id: calc.store_id, item_count: calc.items.length },
      remark: meta.ip ? `ip=${meta.ip}` : null,
    });
    return fetchSimulation(conn, id, user);
  });
}

async function deleteSimulation(db, id, user, meta = {}) {
  const existing = await getSimulation(db, id, user);
  policy.assertDeleteSimulation(user, existing, 'delete');
  return withTransaction(db, async (conn) => {
    await conn.query(
      `UPDATE order_simulations
       SET status = 'deleted', delete_source = 'user', deleted_at = NOW(),
           deleted_by = ?, deleted_by_name = ?, delete_reason = 'user_deleted',
           restore_deadline = DATE_ADD(NOW(), INTERVAL 7 DAY)
       WHERE id = ?`,
      [user.id || null, user.name || null, id]
    );
    await record(conn, {
      module: 'order_simulator', entity: 'order_simulation', entityId: Number(id),
      action: 'soft_delete', actor: { id: user.id, name: user.name },
      before: { sim_no: existing.sim_no, name: existing.name, status: existing.status },
      after: { status: 'deleted', restore_window_days: 7 },
      remark: meta.ip ? `ip=${meta.ip}` : null,
    });
    return { ok: true, id: Number(id), status: 'deleted', restore_deadline_days: 7 };
  });
}

async function extendSimulation(db, id, user, body = {}, meta = {}) {
  const existing = await getSimulation(db, id, user);
  policy.assertExtendSimulation(user, existing, 'extend');
  if (existing.status === 'deleted' && existing.delete_source === 'user') {
    badRequest('simulation_restore_required');
  }
  if (existing.status !== 'active') {
    const withinRestoreWindow = existing.status === 'pending_deletion'
      && !existing.recovery_closed_at
      && existing.restore_deadline
      && new Date(existing.restore_deadline).getTime() >= Date.now();
    if (!withinRestoreWindow) {
      const error = new Error('restore_window_expired');
      error.status = 409;
      throw error;
    }
  }
  return withTransaction(db, async (conn) => {
    await conn.query(
      `UPDATE order_simulations
       SET expires_at = DATE_ADD(GREATEST(COALESCE(expires_at, NOW()), NOW()), INTERVAL 7 DAY),
           remind_at = DATE_ADD(NOW(), INTERVAL 5 DAY),
           reminder_sent_at = NULL,
           reminder_notification_id = NULL,
           extension_count = extension_count + 1,
           last_extended_at = NOW(),
           status = 'active',
           delete_source = NULL,
           deleted_at = NULL,
           deleted_by = NULL,
           deleted_by_name = NULL,
           delete_reason = NULL,
           restore_deadline = NULL,
           recovery_closed_at = NULL
       WHERE id = ?`,
      [id]
    );
    const notificationId = Number(body.notification_id || 0);
    if (notificationId) {
      await conn.query(
        `UPDATE notifications SET is_read = 1
         WHERE id = ? AND user_id = ? AND biz_type = 'order_simulation_extension' AND biz_id = ?`,
        [notificationId, user.id, id]
      );
    }
    await record(conn, {
      module: 'order_simulator', entity: 'order_simulation', entityId: Number(id),
      action: 'extend', actor: { id: user.id, name: user.name },
      before: { expires_at: existing.expires_at, extension_count: existing.extension_count || 0, status: existing.status },
      after: { extended_days: 7, notification_id: notificationId || null },
      remark: meta.ip ? `ip=${meta.ip}` : null,
    });
    const updated = await fetchSimulation(conn, id, user);
    return { ...updated, extended_days: 7 };
  });
}

async function restoreSimulation(db, id, user, meta = {}) {
  const existing = await getSimulation(db, id, user);
  policy.assertRestoreSimulation(user, existing, 'restore');
  if (existing.status === 'active') badRequest('simulation_not_deleted');
  if (existing.restore_deadline && new Date(existing.restore_deadline).getTime() < Date.now()) {
    const error = new Error('restore_window_expired');
    error.status = 409;
    throw error;
  }
  return withTransaction(db, async (conn) => {
    await conn.query(
      `UPDATE order_simulations
       SET status = 'active', delete_source = NULL, deleted_at = NULL,
           deleted_by = NULL, deleted_by_name = NULL, delete_reason = NULL,
           restore_deadline = NULL, recovery_closed_at = NULL, restored_at = NOW(),
           restored_by = ?, restored_by_name = ?,
           expires_at = DATE_ADD(NOW(), INTERVAL 7 DAY),
           remind_at = DATE_ADD(NOW(), INTERVAL 5 DAY),
           reminder_sent_at = NULL, reminder_notification_id = NULL
       WHERE id = ?`,
      [user.id || null, user.name || null, id]
    );
    await record(conn, {
      module: 'order_simulator', entity: 'order_simulation', entityId: Number(id),
      action: 'restore', actor: { id: user.id, name: user.name },
      before: { status: existing.status, deleted_at: existing.deleted_at, restore_deadline: existing.restore_deadline },
      after: { status: 'active', new_valid_days: 7 },
      remark: meta.ip ? `ip=${meta.ip}` : null,
    });
    return fetchSimulation(conn, id, user);
  });
}

module.exports = {
  options,
  calculate,
  projectScopedUnitPrice,
  resolveProjectMarginRate,
  effectiveUnitPrice,
  createSimulation,
  updateSimulation,
  listSimulations,
  creatorOptions,
  getSimulation,
  deleteSimulation,
  extendSimulation,
  restoreSimulation,
  simulationPageParams,
  simulationScopeFilter,
  LIFECYCLE_FILTERS,
};
