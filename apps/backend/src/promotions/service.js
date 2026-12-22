'use strict';

/**
 * 促销管理：活动配置、规则引擎、订单结算应用与日志、额度回滚、活动消耗/毛利报表。
 * 规则说明：
 *   - 促销只影响订单结算金额，不修改产品/服务主数据（成本价、原价、服务基准价保持不变）。
 *   - 支持单品特价、单品折扣、订单满减、订单满折、买赠；可限定范围/指定商品/黑名单。
 *   - 优先级数字越大越先匹配；非叠加促销一旦生效，其他促销不再生效。
 *   - 促销后金额不得低于产品最低售价 / 服务最低服务价。
 */

const { withTransaction, parseJson } = require('../common/db');
const { nextCode } = require('../common/codes');
const { record } = require('../common/audit');
const {
  badRequest, notFound, fail, str, money, pageParams, paged, sortClause,
} = require('../common/http');

const PROMOTION_TYPES = ['item_special', 'item_discount', 'order_reduce', 'order_discount', 'bogo'];
const PROMOTION_STATUS = ['draft', 'active', 'paused', 'ended'];
const SCOPE_TYPES = ['product', 'service', 'product_combination', 'service_combination', 'package'];
const ITEM_PROMO_TYPES = ['item_special', 'item_discount', 'bogo'];
const ORDER_PROMO_TYPES = ['order_reduce', 'order_discount'];

const SCOPE_OF_ITEM_TYPE = {
  material: 'product',
  service: 'service',
  combination: 'product_combination',
  service_package: 'service_combination',
  package: 'package',
  project_package: 'package',
};

const CUSTOMER_TAG_FIELDS = ['tier', 'customer_type', 'partner_type', 'grid_type', 'risk_level'];
const CUSTOMER_TAG_OPTIONS = [
  { field: 'tier', label: '客户分层', values: [
    { value: 'strategic', label: '战略客户' },
    { value: 'key', label: '重点客户' },
    { value: 'normal', label: '普通客户' },
    { value: 'dormant', label: '沉睡客户' },
  ] },
  { field: 'customer_type', label: '客户类型', values: [
    { value: 'residential', label: '民用' },
    { value: 'commercial', label: '商用' },
  ] },
  { field: 'partner_type', label: '合作伙伴类型', values: [
    { value: 'none', label: '非合作' },
    { value: 'installer', label: '安装商' },
    { value: 'dealer', label: '经销商' },
  ] },
  { field: 'grid_type', label: '并网类型', values: [
    { value: 'on_grid', label: '并网' },
    { value: 'off_grid', label: '离网' },
    { value: 'hybrid', label: '混合' },
  ] },
  { field: 'risk_level', label: '风险等级', values: [
    { value: 'low', label: '低风险' },
    { value: 'medium', label: '中风险' },
    { value: 'high', label: '高风险' },
  ] },
];

const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;
const round3 = (value) => Math.round((Number(value) || 0) * 1000) / 1000;

function asArray(value) {
  if (Array.isArray(value)) return value;
  if (typeof value === 'string') {
    try {
      const parsed = JSON.parse(value);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function normalizeIdList(value) {
  const list = asArray(value).map((item) => Number(item)).filter((item) => Number.isInteger(item) && item > 0);
  return [...new Set(list)];
}

function normalizeCustomerTags(value) {
  const tags = [];
  if (Array.isArray(value)) {
    for (const item of value) {
      const text = String(item || '').trim();
      if (text) tags.push(text);
    }
  } else if (value && typeof value === 'object') {
    for (const [field, values] of Object.entries(value)) {
      for (const item of asArray(values)) {
        const text = String(item || '').trim();
        if (text) tags.push(`${field}:${text}`);
      }
    }
  }
  return [...new Set(tags)].slice(0, 50);
}

function normalizeRule(type, raw) {
  const parsed = typeof raw === 'string' ? parseJson(raw, {}) : raw;
  const input = parsed && typeof parsed === 'object' ? parsed : {};
  const rule = {};
  if (type === 'item_special') {
    rule.special_price = money(input.special_price, 0);
    if (rule.special_price <= 0) badRequest('invalid_special_price');
  } else if (type === 'item_discount') {
    rule.discount_percent = Number(input.discount_percent);
    if (!Number.isFinite(rule.discount_percent) || rule.discount_percent <= 0 || rule.discount_percent > 100) {
      badRequest('invalid_discount_percent');
    }
    rule.discount_percent = round2(rule.discount_percent);
  } else if (type === 'order_reduce') {
    rule.threshold_amount = money(input.threshold_amount, 0);
    rule.reduction_amount = money(input.reduction_amount, 0);
    if (rule.threshold_amount <= 0) badRequest('invalid_threshold_amount');
    if (rule.reduction_amount <= 0) badRequest('invalid_reduction_amount');
  } else if (type === 'order_discount') {
    rule.threshold_amount = money(input.threshold_amount, 0);
    if (rule.threshold_amount < 0) badRequest('invalid_threshold_amount');
    rule.discount_percent = Number(input.discount_percent);
    if (!Number.isFinite(rule.discount_percent) || rule.discount_percent <= 0 || rule.discount_percent > 100) {
      badRequest('invalid_discount_percent');
    }
    rule.discount_percent = round2(rule.discount_percent);
  } else if (type === 'bogo') {
    rule.buy_qty = Number(input.buy_qty);
    rule.gift_qty = Number(input.gift_qty);
    if (!Number.isInteger(rule.buy_qty) || rule.buy_qty < 1) badRequest('invalid_buy_qty');
    if (!Number.isInteger(rule.gift_qty) || rule.gift_qty < 1) badRequest('invalid_gift_qty');
  }
  return rule;
}

function normalizeDateTime(value) {
  if (value === null || value === undefined || value === '') return null;
  const date = new Date(String(value).replace(' ', 'T'));
  if (Number.isNaN(date.getTime())) badRequest('invalid_datetime');
  const text = String(value).trim().replace('T', ' ');
  return text.length === 16 ? `${text}:00` : text;
}

function parsePromotion(row) {
  if (!row) return row;
  return {
    ...row,
    scope_types: asArray(row.scope_types),
    target_product_ids: asArray(row.target_product_ids),
    blacklist_product_ids: asArray(row.blacklist_product_ids),
    rule_json: parseJson(row.rule_json, {}) || {},
    store_ids: asArray(row.store_ids),
    customer_tags: asArray(row.customer_tags),
  };
}

function buildPayload(body, before = null) {
  const has = (field) => Object.prototype.hasOwnProperty.call(body, field);
  const payload = {};
  if (has('name') || !before) {
    payload.name = str(body.name, { required: true, max: 160, field: 'name' });
  }
  if (has('description') || !before) {
    payload.description = str(body.description, { max: 500, field: 'description' });
  }
  if (has('promotion_type') || !before) {
    const type = String(body.promotion_type || '').trim();
    if (!PROMOTION_TYPES.includes(type)) badRequest('invalid_promotion_type');
    payload.promotion_type = type;
  }
  const type = payload.promotion_type || (before && before.promotion_type);
  if (has('scope_types') || !before) {
    const scopes = [...new Set(asArray(body.scope_types).map((item) => String(item || '').trim()).filter(Boolean))];
    if (!scopes.length) badRequest('scope_types_required');
    for (const scope of scopes) {
      if (!SCOPE_TYPES.includes(scope)) badRequest('invalid_scope_type');
    }
    payload.scope_types = JSON.stringify(scopes);
  }
  if (has('target_product_ids')) payload.target_product_ids = JSON.stringify(normalizeIdList(body.target_product_ids));
  else if (!before) payload.target_product_ids = JSON.stringify([]);
  if (has('blacklist_product_ids')) {
    payload.blacklist_product_ids = JSON.stringify(normalizeIdList(body.blacklist_product_ids));
  } else if (!before) payload.blacklist_product_ids = JSON.stringify([]);
  if (has('rule_json') || has('rule') || !before) {
    const rawRule = has('rule_json') ? body.rule_json : body.rule;
    const merged = before ? { ...(before.rule_json || {}), ...(rawRule || {}) } : rawRule;
    // 切换促销类型时丢弃旧类型规则，避免旧字段干扰校验
    const source = before && type !== before.promotion_type ? rawRule : merged;
    payload.rule_json = JSON.stringify(normalizeRule(type, source));
  }
  if (has('store_ids')) payload.store_ids = JSON.stringify(normalizeIdList(body.store_ids));
  else if (!before) payload.store_ids = JSON.stringify([]);
  if (has('customer_tags')) payload.customer_tags = JSON.stringify(normalizeCustomerTags(body.customer_tags));
  else if (!before) payload.customer_tags = JSON.stringify([]);
  if (has('start_at') || !before) payload.start_at = normalizeDateTime(body.start_at);
  if (has('end_at') || !before) payload.end_at = normalizeDateTime(body.end_at);
  const startAt = has('start_at') || !before ? payload.start_at : before.start_at;
  const endAt = has('end_at') || !before ? payload.end_at : before.end_at;
  if (startAt && endAt && new Date(endAt).getTime() <= new Date(startAt).getTime()) {
    badRequest('invalid_promotion_window');
  }
  if (has('priority') || !before) {
    const priority = Number(body.priority === undefined || body.priority === null || body.priority === '' ? 100 : body.priority);
    if (!Number.isFinite(priority) || priority < 0 || priority > 99999) badRequest('invalid_priority');
    payload.priority = Math.floor(priority);
  }
  if (has('stackable') || !before) payload.stackable = body.stackable ? 1 : 0;
  if (has('max_discount_amount') || !before) {
    const raw = body.max_discount_amount;
    if (raw === null || raw === undefined || raw === '') {
      payload.max_discount_amount = null;
    } else {
      const limit = Number(raw);
      if (!Number.isFinite(limit) || limit < 0) badRequest('invalid_max_discount_amount');
      payload.max_discount_amount = round2(limit);
    }
  }
  if (has('status') || !before) {
    const status = String(body.status || 'draft').trim();
    if (!PROMOTION_STATUS.includes(status)) badRequest('invalid_promotion_status');
    payload.status = status;
  }
  return payload;
}

async function assertRefs(conn, payload) {
  const storeIds = normalizeIdList(parseJson(payload.store_ids, []));
  const productIds = [...new Set([
    ...normalizeIdList(parseJson(payload.target_product_ids, [])),
    ...normalizeIdList(parseJson(payload.blacklist_product_ids, [])),
  ])];
  if (storeIds.length) {
    const [rows] = await conn.query(
      `SELECT id FROM stores WHERE id IN (${storeIds.map(() => '?').join(',')})`, storeIds
    );
    if (rows.length !== storeIds.length) badRequest('store_not_found');
  }
  if (productIds.length) {
    const [rows] = await conn.query(
      `SELECT id FROM products WHERE id IN (${productIds.map(() => '?').join(',')})`, productIds
    );
    if (rows.length !== productIds.length) badRequest('product_not_found');
  }
}

async function listPromotions(db, query = {}, user) {
  const { page, pageSize, offset } = pageParams(query);
  const where = [];
  const params = [];
  if (query.status) { where.push('p.status = ?'); params.push(String(query.status)); }
  if (query.promotion_type) { where.push('p.promotion_type = ?'); params.push(String(query.promotion_type)); }
  if (query.keyword) {
    where.push('(p.code LIKE ? OR p.name LIKE ? OR p.description LIKE ?)');
    const like = `%${query.keyword}%`;
    params.push(like, like, like);
  }
  const clause = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const order = sortClause(query, {
    id: 'p.id', code: 'p.code', name: 'p.name', promotion_type: 'p.promotion_type',
    priority: 'p.priority', stackable: 'p.stackable', status: 'p.status',
    start_at: 'p.start_at', end_at: 'p.end_at',
    used_discount_amount: 'p.used_discount_amount', used_order_count: 'p.used_order_count',
    max_discount_amount: 'p.max_discount_amount', created_at: 'p.created_at',
  }, 'p.priority DESC, p.id DESC');
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM promotions p ${clause}`, params);
  const [rows] = await db.query(
    `SELECT p.* FROM promotions p ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(rows.map(parsePromotion), total, page, pageSize);
}

async function getPromotion(db, id) {
  const [rows] = await db.query('SELECT * FROM promotions WHERE id = ? LIMIT 1', [id]);
  if (!rows.length) notFound('promotion_not_found');
  return parsePromotion(rows[0]);
}

async function createPromotion(db, body, user) {
  const payload = buildPayload(body);
  return withTransaction(db, async (conn) => {
    await assertRefs(conn, payload);
    payload.code = await nextCode(conn, 'promotion', 'PM', { width: 4 });
    payload.created_by = user.id;
    payload.created_by_name = user.name || null;
    const columns = Object.keys(payload);
    const [inserted] = await conn.query(
      `INSERT INTO promotions (${columns.map((c) => `\`${c}\``).join(',')})
       VALUES (${columns.map(() => '?').join(',')})`,
      columns.map((c) => payload[c])
    );
    const [rows] = await conn.query('SELECT * FROM promotions WHERE id = ?', [inserted.insertId]);
    await record(conn, {
      module: 'promotion', entity: 'promotion', entityId: inserted.insertId, action: 'create',
      actor: { id: user.id, name: user.name }, after: parsePromotion(rows[0]),
    });
    return parsePromotion(rows[0]);
  });
}

async function updatePromotion(db, id, body, user) {
  const before = await getPromotion(db, id);
  const payload = buildPayload(body, before);
  const columns = Object.keys(payload);
  if (!columns.length) badRequest('nothing_to_update');
  return withTransaction(db, async (conn) => {
    await assertRefs(conn, {
      store_ids: payload.store_ids !== undefined ? payload.store_ids : before.store_ids,
      target_product_ids: payload.target_product_ids !== undefined ? payload.target_product_ids : before.target_product_ids,
      blacklist_product_ids: payload.blacklist_product_ids !== undefined
        ? payload.blacklist_product_ids : before.blacklist_product_ids,
    });
    await conn.query(
      `UPDATE promotions SET ${columns.map((c) => `\`${c}\` = ?`).join(', ')} WHERE id = ?`,
      [...columns.map((c) => payload[c]), id]
    );
    const [rows] = await conn.query('SELECT * FROM promotions WHERE id = ?', [id]);
    await record(conn, {
      module: 'promotion', entity: 'promotion', entityId: Number(id), action: 'update',
      actor: { id: user.id, name: user.name }, before, after: parsePromotion(rows[0]),
    });
    return parsePromotion(rows[0]);
  });
}

async function setPromotionStatus(db, id, action, user) {
  const allowed = ['activate', 'pause', 'end', 'draft'];
  if (!allowed.includes(action)) badRequest('invalid_promotion_action');
  const before = await getPromotion(db, id);
  const nextStatus = { activate: 'active', pause: 'paused', end: 'ended', draft: 'draft' }[action];
  return withTransaction(db, async (conn) => {
    await conn.query('UPDATE promotions SET status = ? WHERE id = ?', [nextStatus, id]);
    const [rows] = await conn.query('SELECT * FROM promotions WHERE id = ?', [id]);
    await record(conn, {
      module: 'promotion', entity: 'promotion', entityId: Number(id), action,
      actor: { id: user.id, name: user.name },
      before: { status: before.status }, after: { status: nextStatus },
    });
    return parsePromotion(rows[0]);
  });
}

async function deletePromotion(db, id, user) {
  const before = await getPromotion(db, id);
  if (before.status === 'active') fail('promotion_active_cannot_delete', 409);
  if (Number(before.used_order_count) > 0) fail('promotion_has_usage', 409);
  return withTransaction(db, async (conn) => {
    await conn.query('DELETE FROM promotions WHERE id = ?', [id]);
    await record(conn, {
      module: 'promotion', entity: 'promotion', entityId: Number(id), action: 'delete',
      actor: { id: user.id, name: user.name }, before,
    });
    return { ok: true, id: Number(id) };
  });
}

async function options(db) {
  const [stores] = await db.query(
    'SELECT id, code, name, region FROM stores WHERE status = \'active\' ORDER BY id'
  );
  const [products] = await db.query(
    `SELECT id, code, name, product_type, category, unit, sale_price, cost_price,
            min_sale_price, min_service_price, status, package_status
     FROM products
     WHERE status = 'active' OR (product_type = 'package' AND package_status = 'on_sale')
     ORDER BY product_type, category, id`
  );
  return {
    stores,
    products,
    promotion_types: [
      { value: 'item_special', label: '单品特价' },
      { value: 'item_discount', label: '单品折扣' },
      { value: 'order_reduce', label: '订单满减' },
      { value: 'order_discount', label: '订单满折' },
      { value: 'bogo', label: '买赠' },
    ],
    scope_types: [
      { value: 'product', label: '产品' },
      { value: 'service', label: '服务' },
      { value: 'product_combination', label: '产品组合' },
      { value: 'service_combination', label: '服务组合' },
      { value: 'package', label: '套餐' },
    ],
    promotion_statuses: [
      { value: 'draft', label: '草稿' },
      { value: 'active', label: '进行中' },
      { value: 'paused', label: '已暂停' },
      { value: 'ended', label: '已结束' },
    ],
    customer_tag_dimensions: CUSTOMER_TAG_OPTIONS,
  };
}

// ---------------------------------------------------------------------------
// 规则引擎
// ---------------------------------------------------------------------------
function customerMatchesTags(customer, tags) {
  const list = asArray(tags);
  if (!list.length) return true;
  if (!customer) return false;
  return list.some((raw) => {
    const text = String(raw || '').trim();
    if (!text) return false;
    const idx = text.indexOf(':');
    if (idx > 0) {
      const field = text.slice(0, idx);
      const value = text.slice(idx + 1);
      return String(customer[field] === null || customer[field] === undefined ? '' : customer[field]) === value;
    }
    return CUSTOMER_TAG_FIELDS.some((field) => String(customer[field] || '') === text);
  });
}

function promoAppliesToStore(promo, storeId) {
  const stores = asArray(promo.store_ids);
  if (!stores.length) return true;
  return stores.map(Number).includes(Number(storeId));
}

function promoAppliesToLine(promo, line) {
  const scopes = asArray(promo.scope_types);
  const scope = SCOPE_OF_ITEM_TYPE[line.item_type] || 'product';
  if (!scopes.includes(scope)) return false;
  const productId = Number(line.product_id || 0);
  const targets = asArray(promo.target_product_ids).map(Number);
  if (targets.length && !targets.includes(productId)) return false;
  const blacklist = asArray(promo.blacklist_product_ids).map(Number);
  if (productId && blacklist.includes(productId)) return false;
  return true;
}

async function loadPromotionsForEngine(conn, at, lock) {
  const [rows] = await conn.query(
    `SELECT * FROM promotions
     WHERE status = 'active'
       AND (start_at IS NULL OR start_at <= ?)
       AND (end_at IS NULL OR end_at >= ?)
     ORDER BY priority DESC, id ASC${lock ? ' FOR UPDATE' : ''}`,
    [at, at]
  );
  return rows.map(parsePromotion);
}

async function loadEngineProducts(conn, lines) {
  const ids = new Set();
  for (const line of lines) {
    const id = Number(line.product_id || 0);
    if (id) ids.add(id);
    const components = asArray(line.package_components);
    for (const component of components) {
      const cid = Number(component.product_id || 0);
      if (cid) ids.add(cid);
    }
  }
  const map = new Map();
  const list = [...ids];
  if (!list.length) return map;
  const [rows] = await conn.query(
    `SELECT id, code, name, product_type, unit, sale_price, cost_price,
            min_sale_price, min_service_price
     FROM products WHERE id IN (${list.map(() => '?').join(',')})`,
    list
  );
  for (const row of rows) map.set(Number(row.id), row);
  return map;
}

function componentCost(line, productMap) {
  const components = asArray(line.package_components);
  if (!components.length) return 0;
  let cost = 0;
  for (const component of components) {
    const row = productMap.get(Number(component.product_id));
    if (!row) continue;
    cost += Number(row.cost_price || 0) * Number(component.qty || 0);
  }
  return round2(cost);
}

function buildLineState(raw, index, productMap) {
  const product = productMap.get(Number(raw.product_id)) || raw.product || null;
  const qty = Number(raw.qty || 0);
  const baseAmount = round2(raw.amount !== undefined ? raw.amount : Number(raw.unit_price || 0) * qty);
  const unitPrice = Number(raw.unit_price !== undefined ? raw.unit_price : (qty > 0 ? baseAmount / qty : 0));
  const itemType = raw.item_type || (product && product.product_type) || 'material';
  const isService = ['service', 'service_package'].includes(itemType);
  const floorUnit = product
    ? Number(isService ? (product.min_service_price || 0) : (product.min_sale_price || 0))
    : 0;
  let costAmount = product ? round2(Number(product.cost_price || 0) * qty) : 0;
  if (!costAmount) costAmount = componentCost(raw, productMap);
  return {
    index,
    raw,
    product_id: Number(raw.product_id || 0),
    item_type: itemType,
    product_code: raw.product_code || (product && product.code) || null,
    product_name: raw.product_name || (product && product.name) || '',
    unit: raw.unit || (product && product.unit) || null,
    qty,
    unit_price: unitPrice,
    base_amount: baseAmount,
    amount: baseAmount,
    floor_total: round2(Math.max(0, floorUnit) * qty),
    cost_amount: costAmount,
    promo_discount: 0,
    promotion_names: [],
    is_gift: Boolean(raw.is_gift),
  };
}

function applyItemPromotion(promo, eligibleStates, budget) {
  const rule = promo.rule_json || {};
  const type = promo.promotion_type;
  let remainingBudget = budget;
  let totalBase = 0;
  let totalDiscount = 0;
  let totalGiftQty = 0;
  const detailLines = [];

  for (const state of eligibleStates) {
    if (remainingBudget <= 0.009) break;
    const capacity = Math.max(0, round2(state.amount - state.floor_total));
    if (capacity <= 0.009 || state.qty <= 0) continue;
    let discount = 0;
    let giftQty = 0;
    const unitNow = state.amount / state.qty;

    if (type === 'item_special') {
      const special = Number(rule.special_price || 0);
      if (unitNow <= special) continue;
      discount = round2((unitNow - special) * state.qty);
    } else if (type === 'item_discount') {
      discount = round2(state.amount * Number(rule.discount_percent || 0) / 100);
    } else if (type === 'bogo') {
      const buyQty = Math.max(1, Math.floor(Number(rule.buy_qty || 1)));
      const giftQ = Math.max(1, Math.floor(Number(rule.gift_qty || 1)));
      // 买 N 赠 M：每 (N+M) 件为一组，其中 M 件免单
      const sets = Math.floor(state.qty / (buyQty + giftQ));
      giftQty = sets * giftQ;
      if (!giftQty) continue;
      discount = round2(unitNow * giftQty);
    }

    discount = round2(Math.min(discount, capacity, remainingBudget));
    if (discount <= 0.009) continue;
    const beforeAmount = state.amount;
    state.amount = round2(state.amount - discount);
    state.promo_discount = round2(state.promo_discount + discount);
    state.promotion_names.push(promo.name);
    remainingBudget = round2(remainingBudget - discount);
    totalBase = round2(totalBase + state.base_amount);
    totalDiscount = round2(totalDiscount + discount);
    totalGiftQty = round3(totalGiftQty + giftQty);
    detailLines.push({
      index: state.index,
      product_id: state.product_id,
      product_code: state.product_code,
      product_name: state.product_name,
      item_type: state.item_type,
      qty: state.qty,
      base_amount: state.base_amount,
      discount_amount: discount,
      final_amount: state.amount,
      cost_amount: state.cost_amount,
      gift_qty: giftQty,
      before_amount: beforeAmount,
    });
  }
  return {
    base_amount: totalBase,
    discount_amount: totalDiscount,
    gift_qty: totalGiftQty,
    lines: detailLines,
  };
}

function applyOrderPromotion(promo, eligibleStates, budget) {
  const rule = promo.rule_json || {};
  const threshold = Number(rule.threshold_amount || 0);
  const eligibleAmount = round2(eligibleStates.reduce((sum, state) => sum + state.amount, 0));
  if (eligibleAmount <= 0.009 || eligibleAmount < threshold) return null;
  let rawDiscount = promo.promotion_type === 'order_reduce'
    ? Number(rule.reduction_amount || 0)
    : eligibleAmount * Number(rule.discount_percent || 0) / 100;
  rawDiscount = round2(Math.max(0, rawDiscount));
  if (rawDiscount <= 0.009) return null;
  const capacityTotal = round2(eligibleStates.reduce(
    (sum, state) => sum + Math.max(0, round2(state.amount - state.floor_total)), 0
  ));
  const discount = round2(Math.min(rawDiscount, eligibleAmount, capacityTotal, budget));
  if (discount <= 0.009) return null;

  const shares = eligibleStates.map((state) => ({
    state,
    share: round2(discount * state.amount / eligibleAmount),
  }));
  const sharesTotal = round2(shares.reduce((sum, item) => sum + item.share, 0));
  let diff = round2(discount - sharesTotal);
  const allocations = shares.map((item, index) => {
    const cap = Math.max(0, round2(item.state.amount - item.state.floor_total));
    const share = round2(item.share + (index === shares.length - 1 ? diff : 0));
    return Math.min(cap, Math.max(0, share));
  });
  let allocated = round2(allocations.reduce((sum, value) => sum + value, 0));
  for (let i = 0; allocated < discount - 0.009 && i < shares.length; i += 1) {
    const cap = Math.max(0, round2(shares[i].state.amount - shares[i].state.floor_total));
    const room = round2(cap - allocations[i]);
    if (room <= 0.009) continue;
    const add = Math.min(room, round2(discount - allocated));
    allocations[i] = round2(allocations[i] + add);
    allocated = round2(allocated + add);
  }

  const detailLines = [];
  let totalDiscount = 0;
  for (let i = 0; i < shares.length; i += 1) {
    const state = shares[i].state;
    const alloc = allocations[i];
    if (!alloc || alloc <= 0.009) continue;
    const beforeAmount = state.amount;
    state.amount = round2(state.amount - alloc);
    state.promo_discount = round2(state.promo_discount + alloc);
    state.promotion_names.push(promo.name);
    totalDiscount = round2(totalDiscount + alloc);
    detailLines.push({
      index: state.index,
      product_id: state.product_id,
      product_code: state.product_code,
      product_name: state.product_name,
      item_type: state.item_type,
      qty: state.qty,
      base_amount: beforeAmount,
      discount_amount: alloc,
      final_amount: state.amount,
      cost_amount: state.cost_amount,
      gift_qty: 0,
      before_amount: beforeAmount,
    });
  }
  if (totalDiscount <= 0.009) return null;
  return {
    base_amount: eligibleAmount,
    discount_amount: totalDiscount,
    gift_qty: 0,
    lines: detailLines,
  };
}

async function persistApplications(conn, applications, meta) {
  const { orderId, orderNo, projectId, storeId, customerId, user } = meta;
  for (const app of applications) {
    const promo = app.promotion;
    await conn.query(
      `UPDATE promotions
       SET used_discount_amount = used_discount_amount + ?, used_order_count = used_order_count + 1
       WHERE id = ?`,
      [app.discount_amount, promo.id]
    );
    await conn.query(
      `INSERT INTO promotion_logs
       (promotion_id, promotion_code, promotion_name, promotion_type, action,
        order_id, order_no, project_id, store_id, customer_id,
        base_amount, discount_amount, rollback_amount, gift_qty, detail_json,
        remark, created_by, created_by_name)
       VALUES (?,?,?,?, 'apply', ?,?,?,?,?, ?,?,0,?,?,?,?,?)`,
      [promo.id, promo.code || null, promo.name || null, promo.promotion_type,
        orderId || null, orderNo || null, projectId || null, storeId || null, customerId || null,
        app.base_amount, app.discount_amount, app.gift_qty,
        JSON.stringify({
          rule: promo.rule_json || {},
          scope_types: promo.scope_types || [],
          lines: app.lines || [],
        }),
        meta.remark || null, user ? user.id : null, user ? user.name || null : null]
    );
  }
}

/**
 * 订单结算核心：传入基线明细，返回应用促销后的明细、促销应用记录与合计金额。
 * lines 每项需包含 product_id / item_type / product_name / unit / qty / unit_price / amount。
 */
async function applyPromotions(conn, params) {
  const {
    storeId, customer = null, lines = [], at = new Date(), dryRun = false,
    orderId = null, orderNo = null, projectId = null, user = null, remark = null,
    persist = !dryRun,
  } = params;
  if (!Array.isArray(lines) || !lines.length) badRequest('order_items_required');
  const productMap = await loadEngineProducts(conn, lines);
  const states = lines.map((line, index) => buildLineState(line, index, productMap));
  const promos = await loadPromotionsForEngine(conn, at, !dryRun);
  const applications = [];
  let stopped = false;

  for (const promo of promos) {
    if (stopped) break;
    if (!promoAppliesToStore(promo, storeId)) continue;
    if (!customerMatchesTags(customer, promo.customer_tags)) continue;
    // 已应用促销后，非叠加促销不可再加入（叠加规则：任一非叠加活动独占）
    if (applications.length && !Number(promo.stackable)) continue;
    const maxBudget = promo.max_discount_amount === null || promo.max_discount_amount === undefined
      ? null : Number(promo.max_discount_amount);
    let remainingBudget = maxBudget === null
      ? Number.MAX_SAFE_INTEGER
      : round2(maxBudget - Number(promo.used_discount_amount || 0));
    if (remainingBudget <= 0.009) continue;

    const eligible = states.filter((state) => promoAppliesToLine(promo, state));
    if (!eligible.length) continue;
    let outcome = null;
    if (ITEM_PROMO_TYPES.includes(promo.promotion_type)) {
      outcome = applyItemPromotion(promo, eligible, remainingBudget);
    } else if (ORDER_PROMO_TYPES.includes(promo.promotion_type)) {
      outcome = applyOrderPromotion(promo, eligible, remainingBudget);
    }
    if (!outcome || outcome.discount_amount <= 0.009) continue;
    applications.push({
      promotion: promo,
      base_amount: outcome.base_amount,
      discount_amount: outcome.discount_amount,
      gift_qty: outcome.gift_qty,
      lines: outcome.lines,
    });
    if (!Number(promo.stackable)) stopped = true;
  }

  const outLines = states.map((state) => ({
    ...state.raw,
    product_id: state.product_id,
    item_type: state.item_type,
    product_code: state.product_code,
    product_name: state.product_name,
    unit: state.unit,
    qty: state.qty,
    unit_price: state.unit_price,
    original_amount: state.base_amount,
    amount: state.amount,
    discount_amount: state.promo_discount,
    promotion_names: state.promotion_names.length ? state.promotion_names.join(',') : null,
    is_gift: state.is_gift ? 1 : 0,
    cost_amount: state.cost_amount,
  }));

  if (!dryRun && persist && applications.length) {
    await persistApplications(conn, applications, {
      orderId, orderNo, projectId, storeId, customerId: customer ? customer.id || null : null, user, remark,
    });
  }

  const totalBefore = round2(states.reduce((sum, state) => sum + state.base_amount, 0));
  const totalAfter = round2(states.reduce((sum, state) => sum + state.amount, 0));
  const result = {
    lines: outLines,
    applications: applications.map((app) => ({
      promotion_id: app.promotion.id,
      promotion_code: app.promotion.code,
      promotion_name: app.promotion.name,
      promotion_type: app.promotion.promotion_type,
      stackable: Number(app.promotion.stackable),
      priority: Number(app.promotion.priority),
      base_amount: app.base_amount,
      discount_amount: app.discount_amount,
      gift_qty: app.gift_qty,
      lines: app.lines,
    })),
    total_before: totalBefore,
    total_discount: round2(totalBefore - totalAfter),
    total_after: totalAfter,
  };
  // 非枚举保存原始活动记录，供订单落库后在同一事务内补写额度与日志
  Object.defineProperty(result, '_rawApplications', { value: applications, enumerable: false });
  return result;
}

async function commitPromotions(conn, result, meta) {
  const applications = result && result._rawApplications;
  if (!applications || !applications.length) return;
  await persistApplications(conn, applications, meta || {});
}

async function preview(db, payload, user) {
  const storeId = Number(payload.store_id) || (user && user.store_id ? Number(user.store_id) : 0);
  if (!storeId) badRequest('store_required');
  const items = Array.isArray(payload.items) ? payload.items : [];
  if (!items.length) badRequest('order_items_required');
  const productIds = [...new Set(items.map((item) => Number(item.product_id)).filter(Boolean))];
  const [products] = productIds.length
    ? await db.query(
      `SELECT id, code, name, product_type, unit, sale_price, cost_price,
              min_sale_price, min_service_price
       FROM products WHERE id IN (${productIds.map(() => '?').join(',')})`,
      productIds
    )
    : [[]];
  const productMap = new Map(products.map((row) => [Number(row.id), row]));
  const lines = items.map((item) => {
    const product = productMap.get(Number(item.product_id));
    if (!product) badRequest('product_not_found');
    const itemQty = Number(item.qty);
    if (!Number.isFinite(itemQty) || itemQty <= 0) badRequest('invalid_quantity');
    const unitPrice = item.unit_price !== undefined && item.unit_price !== null && item.unit_price !== ''
      ? Number(item.unit_price)
      : Number(product.sale_price || 0);
    return {
      product_id: Number(product.id),
      item_type: item.item_type || product.product_type,
      product_code: product.code,
      product_name: product.name,
      unit: product.unit,
      qty: itemQty,
      unit_price: unitPrice,
      amount: round2(unitPrice * itemQty),
    };
  });
  let customer = null;
  if (payload.customer_id) {
    const [rows] = await db.query('SELECT * FROM customers WHERE id = ? LIMIT 1', [Number(payload.customer_id)]);
    if (!rows.length) badRequest('customer_not_found');
    customer = rows[0];
  } else if (payload.customer && typeof payload.customer === 'object') {
    customer = payload.customer;
  }
  let at = new Date();
  if (payload.at) {
    at = new Date(String(payload.at).replace(' ', 'T'));
    if (Number.isNaN(at.getTime())) badRequest('invalid_datetime');
  }
  const result = await applyPromotions(db, {
    storeId, customer, lines, at, dryRun: true, user,
  });
  return {
    store_id: storeId,
    customer: customer ? {
      id: customer.id || null, name: customer.name || null,
      tier: customer.tier || null, customer_type: customer.customer_type || null,
    } : null,
    ...result,
  };
}

// ---------------------------------------------------------------------------
// 额度回滚：退款 / 订单作废
// ---------------------------------------------------------------------------
async function rollbackForOrder(conn, { orderId, refundId = null, ratio = 1, remark = null, user = null }) {
  const [logs] = await conn.query(
    "SELECT * FROM promotion_logs WHERE order_id = ? AND action = 'apply' ORDER BY id", [orderId]
  );
  let totalRollback = 0;
  for (const log of logs) {
    const discount = Number(log.discount_amount || 0);
    const already = Number(log.rollback_amount || 0);
    const target = round2(discount * Math.min(1, Math.max(0, Number(ratio) || 0)));
    const delta = round2(Math.min(discount - already, Math.max(0, target - already)));
    if (delta <= 0.009) continue;
    await conn.query('UPDATE promotion_logs SET rollback_amount = ? WHERE id = ?', [round2(already + delta), log.id]);
    await conn.query(
      `INSERT INTO promotion_logs
       (promotion_id, promotion_code, promotion_name, promotion_type, action,
        order_id, order_no, project_id, store_id, customer_id,
        base_amount, discount_amount, rollback_amount, gift_qty, detail_json,
        original_log_id, refund_id, remark, created_by, created_by_name)
       VALUES (?,?,?,?, 'rollback', ?,?,?,?,?, 0,?,?,0,?,?,?,?,?,?)`,
      [log.promotion_id, log.promotion_code, log.promotion_name, log.promotion_type,
        log.order_id, log.order_no, log.project_id, log.store_id, log.customer_id,
        -delta, delta, JSON.stringify({ rollback_of: log.id, ratio: Number(ratio) || 0 }),
        log.id, refundId || null, remark || null, user ? user.id : null, user ? user.name || null : null]
    );
    await conn.query(
      'UPDATE promotions SET used_discount_amount = GREATEST(0, used_discount_amount - ?) WHERE id = ?',
      [delta, log.promotion_id]
    );
    totalRollback = round2(totalRollback + delta);
  }
  return totalRollback;
}

async function rollbackForRefund(conn, { orderId, refundId, refundedTotal, orderTotal, user = null }) {
  const ratio = Number(orderTotal) > 0 ? Number(refundedTotal) / Number(orderTotal) : 1;
  return rollbackForOrder(conn, {
    orderId, refundId, ratio, remark: 'refund_rollback', user,
  });
}

async function rollbackForCancel(conn, { orderId, orderNo = null, user = null }) {
  return rollbackForOrder(conn, {
    orderId, ratio: 1, remark: `order_cancelled${orderNo ? `:${orderNo}` : ''}`, user,
  });
}

// ---------------------------------------------------------------------------
// 报表
// ---------------------------------------------------------------------------
function reportWhere(query, extra = []) {
  const where = [...extra];
  const params = [];
  if (query.start_date) {
    where.push('l.created_at >= ?');
    params.push(`${String(query.start_date).slice(0, 10)} 00:00:00`);
  }
  if (query.end_date) {
    where.push('l.created_at <= ?');
    params.push(`${String(query.end_date).slice(0, 10)} 23:59:59`);
  }
  if (query.promotion_id) {
    where.push('l.promotion_id = ?');
    params.push(Number(query.promotion_id));
  }
  return { clause: where.length ? `WHERE ${where.join(' AND ')}` : '', params };
}

async function consumptionReport(db, query = {}) {
  const { clause, params } = reportWhere(query);
  const [logs] = await db.query(
    `SELECT l.*, p.status AS promotion_status, p.max_discount_amount,
            p.used_discount_amount AS promotion_used_amount
     FROM promotion_logs l
     LEFT JOIN promotions p ON p.id = l.promotion_id
     ${clause} ORDER BY l.id ASC`,
    params
  );
  const map = new Map();
  const allOrders = new Set();
  for (const log of logs) {
    const key = Number(log.promotion_id);
    if (!map.has(key)) {
      map.set(key, {
        promotion_id: key,
        promotion_code: log.promotion_code,
        promotion_name: log.promotion_name,
        promotion_type: log.promotion_type,
        status: log.promotion_status || null,
        budget_limit: log.max_discount_amount === null || log.max_discount_amount === undefined
          ? null : Number(log.max_discount_amount),
        current_used_amount: Number(log.promotion_used_amount || 0),
        applied_discount: 0,
        rolled_back_discount: 0,
        net_discount: 0,
        order_count: 0,
        gift_qty: 0,
        last_used_at: null,
        order_ids: new Set(),
      });
    }
    const item = map.get(key);
    if (log.action === 'apply') {
      item.applied_discount = round2(item.applied_discount + Number(log.discount_amount || 0));
      item.gift_qty = round3(item.gift_qty + Number(log.gift_qty || 0));
      if (log.order_id) {
        item.order_ids.add(Number(log.order_id));
        allOrders.add(Number(log.order_id));
      }
      const at = log.created_at ? new Date(log.created_at).toISOString() : null;
      if (at && (!item.last_used_at || at > item.last_used_at)) item.last_used_at = at;
    } else if (log.action === 'rollback') {
      item.rolled_back_discount = round2(item.rolled_back_discount + Number(log.rollback_amount || 0));
    }
  }
  const items = [...map.values()].map((item) => {
    const { order_ids: orderIds, ...rest } = item;
    const net = round2(rest.applied_discount - rest.rolled_back_discount);
    return {
      ...rest,
      order_count: orderIds.size,
      net_discount: net,
      budget_remaining: rest.budget_limit === null ? null : round2(rest.budget_limit - rest.current_used_amount),
    };
  });
  const summary = {
    promotion_count: items.length,
    order_count: allOrders.size,
    applied_discount: round2(items.reduce((sum, item) => sum + item.applied_discount, 0)),
    rolled_back_discount: round2(items.reduce((sum, item) => sum + item.rolled_back_discount, 0)),
    net_discount: round2(items.reduce((sum, item) => sum + item.net_discount, 0)),
    gift_qty: round3(items.reduce((sum, item) => sum + item.gift_qty, 0)),
  };
  return { items, summary };
}

async function grossMarginReport(db, query = {}) {
  const { clause, params } = reportWhere(query, ["l.action = 'apply'"]);
  const [logs] = await db.query(
    `SELECT l.*, p.status AS promotion_status
     FROM promotion_logs l
     LEFT JOIN promotions p ON p.id = l.promotion_id
     ${clause} ORDER BY l.id ASC`,
    params
  );
  const map = new Map();
  const allOrders = new Set();
  for (const log of logs) {
    const key = Number(log.promotion_id);
    if (!map.has(key)) {
      map.set(key, {
        promotion_id: key,
        promotion_code: log.promotion_code,
        promotion_name: log.promotion_name,
        promotion_type: log.promotion_type,
        status: log.promotion_status || null,
        order_count: 0, order_ids: new Set(),
        base_revenue: 0, discount_amount: 0, net_revenue: 0, cost_amount: 0,
        gross_profit: 0, gross_margin_rate: 0,
        product_lines: new Map(),
      });
    }
    const item = map.get(key);
    if (log.order_id) {
      item.order_ids.add(Number(log.order_id));
      allOrders.add(Number(log.order_id));
    }
    const detail = parseJson(log.detail_json, {}) || {};
    const lines = Array.isArray(detail.lines) ? detail.lines : [];
    for (const line of lines) {
      const base = Number(line.base_amount || 0);
      const discount = Number(line.discount_amount || 0);
      const revenue = Number(line.final_amount || (base - discount));
      const cost = Number(line.cost_amount || 0);
      item.base_revenue = round2(item.base_revenue + base);
      item.discount_amount = round2(item.discount_amount + discount);
      item.net_revenue = round2(item.net_revenue + revenue);
      item.cost_amount = round2(item.cost_amount + cost);
      const productKey = `${line.product_id || 0}:${line.item_type || ''}`;
      if (!item.product_lines.has(productKey)) {
        item.product_lines.set(productKey, {
          product_id: line.product_id || 0,
          product_code: line.product_code || null,
          product_name: line.product_name || '',
          item_type: line.item_type || null,
          qty: 0, base_revenue: 0, discount_amount: 0, net_revenue: 0, cost_amount: 0,
        });
      }
      const product = item.product_lines.get(productKey);
      product.qty = round3(product.qty + Number(line.qty || 0));
      product.base_revenue = round2(product.base_revenue + base);
      product.discount_amount = round2(product.discount_amount + discount);
      product.net_revenue = round2(product.net_revenue + revenue);
      product.cost_amount = round2(product.cost_amount + cost);
    }
  }
  const items = [...map.values()].map((item) => {
    const { order_ids: orderIds, product_lines: productLines, ...rest } = item;
    const grossProfit = round2(rest.net_revenue - rest.cost_amount);
    return {
      ...rest,
      order_count: orderIds.size,
      gross_profit: grossProfit,
      gross_margin_rate: rest.net_revenue > 0 ? round2(grossProfit / rest.net_revenue * 100) : 0,
      products: [...productLines.values()],
    };
  });
  const summary = {
    promotion_count: items.length,
    order_count: allOrders.size,
    base_revenue: round2(items.reduce((sum, item) => sum + item.base_revenue, 0)),
    discount_amount: round2(items.reduce((sum, item) => sum + item.discount_amount, 0)),
    net_revenue: round2(items.reduce((sum, item) => sum + item.net_revenue, 0)),
    cost_amount: round2(items.reduce((sum, item) => sum + item.cost_amount, 0)),
    gross_profit: round2(items.reduce((sum, item) => sum + item.gross_profit, 0)),
  };
  summary.gross_margin_rate = summary.net_revenue > 0
    ? round2(summary.gross_profit / summary.net_revenue * 100) : 0;
  return { items, summary };
}

module.exports = {
  PROMOTION_TYPES,
  PROMOTION_STATUS,
  SCOPE_TYPES,
  listPromotions,
  getPromotion,
  createPromotion,
  updatePromotion,
  setPromotionStatus,
  deletePromotion,
  options,
  applyPromotions,
  commitPromotions,
  preview,
  rollbackForOrder,
  rollbackForRefund,
  rollbackForCancel,
  consumptionReport,
  grossMarginReport,
};
