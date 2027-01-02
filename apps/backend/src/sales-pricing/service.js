'use strict';

const { withTransaction } = require('../common/db');
const { badRequest, notFound, pageParams, paged, sortClause, str } = require('../common/http');
const { record } = require('../common/audit');

const DEFAULT_MARGIN_RATE = 30;
// 项目订单默认毛利率：全局唯一口径，可在 sales_margin_default_rules(channel='project') 维护。
const PROJECT_MARGIN_DEFAULT_RATE = 30;
const PROJECT_MARGIN_RULE = Object.freeze({ channel: 'project', material_tag: 'default' });
// 门店零售分物料标签的默认毛利率（可在 sales_margin_default_rules 表维护；
// 该常量仅作为规则行缺失时的代码兜底）。
const RETAIL_MARGIN_TAG_DEFAULTS = Object.freeze({
  main_material: 34,
  electrical_auxiliary: 40,
  structural_material: 40,
});
const MARGIN_MODES = ['rate', 'amount'];
const PRICING_TARGETS = ['product', 'service'];
const SERVICE_PRICING_MODES = ['fixed', 'ratio'];
// 服务价格字段的唯一写入入口为销售定价；PDM 更新已有服务目录时必须剥离这些字段。
const SERVICE_PRICE_FIELDS = Object.freeze([
  'sale_price',
  'service_pricing_mode',
  'service_ratio_module',
  'service_ratio_inverter',
  'service_ratio_battery',
  'min_service_price',
]);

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

function normalizePricingTarget(value) {
  return value === 'service' ? 'service' : 'product';
}

function normalizeServiceMode(value, fallback = 'fixed') {
  return SERVICE_PRICING_MODES.includes(value) ? value : fallback;
}

function normalizeRatio(value, fallback = 0) {
  const num = Number(value);
  if (value === null || value === undefined || value === '' || !Number.isFinite(num)) return fallback;
  if (num < 0 || num > 100) badRequest('invalid_service_ratio');
  return roundMoney(num);
}

function normalizeOptionalMoney(value) {
  if (value === null || value === undefined || value === '') return null;
  const num = Number(value);
  if (!Number.isFinite(num) || num < 0) badRequest('invalid_service_price');
  return roundMoney(num);
}

function omitServicePriceFields(input = {}) {
  const cleaned = { ...input };
  for (const field of SERVICE_PRICE_FIELDS) delete cleaned[field];
  return cleaned;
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
  const marginMode = row.margin_mode === 'manual' ? 'manual' : normalizeMarginMode(row.margin_mode);
  const retailMarginRate = marginMode === 'amount'
    ? deriveGrossMargin(cost, sale, { margin_mode: 'amount' })
    : roundMoney(row.margin_rate);
  return {
    id: row.id === undefined ? undefined : Number(row.id),
    product_id: Number(row.product_id),
    code: row.code || undefined,
    name: row.name || undefined,
    category: row.category || undefined,
    brand: row.brand || undefined,
    model: row.model || undefined,
    unit: row.unit || undefined,
    product_type: row.product_type || 'material',
    status: row.status || undefined,
    sale_status: row.sale_status || undefined,
    off_sale_reason: row.off_sale_reason || null,
    material_tag: row.material_tag || undefined,
    service_description: row.service_description || null,
    service_pricing_mode: row.service_pricing_mode || null,
    service_ratio_module: row.service_ratio_module === undefined ? undefined : roundMoney(row.service_ratio_module),
    service_ratio_inverter: row.service_ratio_inverter === undefined ? undefined : roundMoney(row.service_ratio_inverter),
    service_ratio_battery: row.service_ratio_battery === undefined ? undefined : roundMoney(row.service_ratio_battery),
    min_service_price: row.min_service_price === undefined ? undefined : (
      row.min_service_price === null ? null : roundMoney(row.min_service_price)
    ),
    service_retail_enabled: row.service_retail_enabled === undefined ? undefined : Number(row.service_retail_enabled) ? 1 : 0,
    service_package_enabled: row.service_package_enabled === undefined ? undefined : Number(row.service_package_enabled) ? 1 : 0,
    supplier_name: row.supplier_name || null,
    margin_mode: marginMode,
    margin_rate: roundMoney(row.margin_rate),
    retail_margin_rate: retailMarginRate,
    project_margin_rate: row.project_margin_rate === undefined || row.project_margin_rate === null
      ? null
      : roundMoney(row.project_margin_rate),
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

/** 解析服务定价：固定价直接维护售价；比例价维护三项比例与最低服务价，售价在套餐测算时动态计算。 */
function parseServicePricingBody(body = {}, existing = {}) {
  const mode = body.service_pricing_mode !== undefined
    ? normalizeServiceMode(String(body.service_pricing_mode || '').trim(), existing.service_pricing_mode || 'fixed')
    : normalizeServiceMode(existing.service_pricing_mode || 'fixed');

  const ratios = {
    service_ratio_module: normalizeRatio(
      body.service_ratio_module !== undefined ? body.service_ratio_module : existing.service_ratio_module,
      roundMoney(existing.service_ratio_module || 0)
    ),
    service_ratio_inverter: normalizeRatio(
      body.service_ratio_inverter !== undefined ? body.service_ratio_inverter : existing.service_ratio_inverter,
      roundMoney(existing.service_ratio_inverter || 0)
    ),
    service_ratio_battery: normalizeRatio(
      body.service_ratio_battery !== undefined ? body.service_ratio_battery : existing.service_ratio_battery,
      roundMoney(existing.service_ratio_battery || 0)
    ),
  };
  const minServicePrice = body.min_service_price !== undefined
    ? normalizeOptionalMoney(body.min_service_price)
    : normalizeOptionalMoney(existing.min_service_price);

  let salePrice = 0;
  if (mode === 'fixed') {
    const rawSale = body.sale_price !== undefined ? body.sale_price : existing.sale_price;
    salePrice = Number(rawSale);
    if (rawSale === null || rawSale === undefined || rawSale === '' || !Number.isFinite(salePrice) || salePrice < 0) {
      badRequest('invalid_sale_price');
    }
    salePrice = roundMoney(salePrice);
  }

  return {
    service_pricing_mode: mode,
    ...ratios,
    min_service_price: minServicePrice,
    sale_price: salePrice,
  };
}

/** 读取门店零售分标签默认毛利率（DB 规则覆盖代码兜底）。 */
async function getMarginDefaultRules(db) {
  const rules = { ...RETAIL_MARGIN_TAG_DEFAULTS };
  try {
    const [rows] = await db.query(
      `SELECT material_tag, margin_rate, remark, updated_at
       FROM sales_margin_default_rules WHERE channel = 'retail'`
    );
    for (const row of rows) {
      const rate = Number(row.margin_rate);
      if (RETAIL_MARGIN_TAG_DEFAULTS[row.material_tag] !== undefined
        && Number.isFinite(rate) && rate > 0 && rate < 100) {
        rules[row.material_tag] = roundMoney(rate);
      }
    }
  } catch (error) {
    // 迁移未执行等极端情况下使用代码兜底，不阻断定价主流程
  }
  return { channel: 'retail', rules };
}

/** 事务内读取单个物料标签的零售默认毛利率；无规则返回 null（调用方回退产品/全局口径）。 */
async function getRetailRate(conn, materialTag) {
  if (!materialTag || RETAIL_MARGIN_TAG_DEFAULTS[materialTag] === undefined) return null;
  const [rows] = await conn.query(
    `SELECT margin_rate FROM sales_margin_default_rules
     WHERE channel = 'retail' AND material_tag = ? LIMIT 1`,
    [materialTag]
  );
  if (!rows.length) return RETAIL_MARGIN_TAG_DEFAULTS[materialTag];
  const rate = Number(rows[0].margin_rate);
  return Number.isFinite(rate) && rate > 0 && rate < 100 ? roundMoney(rate) : null;
}

/** 读取项目订单全局默认毛利率（DB 规则覆盖代码兜底）。 */
async function getProjectMarginDefaultRule(db) {
  const rule = {
    channel: PROJECT_MARGIN_RULE.channel,
    material_tag: PROJECT_MARGIN_RULE.material_tag,
    margin_rate: PROJECT_MARGIN_DEFAULT_RATE,
  };
  try {
    const [rows] = await db.query(
      `SELECT margin_rate, remark, updated_at
       FROM sales_margin_default_rules
       WHERE channel = ? AND material_tag = ? LIMIT 1`,
      [PROJECT_MARGIN_RULE.channel, PROJECT_MARGIN_RULE.material_tag]
    );
    if (rows.length) {
      const rate = Number(rows[0].margin_rate);
      if (Number.isFinite(rate) && rate > 0 && rate < 100) rule.margin_rate = roundMoney(rate);
      rule.remark = rows[0].remark || null;
      rule.updated_at = rows[0].updated_at || null;
    }
  } catch (error) {
    // 迁移未执行等极端情况下使用代码兜底，不阻断定价主流程
  }
  return rule;
}

/** 事务内读取项目订单默认毛利率；无合法规则时回退代码常量。 */
async function getProjectRate(conn) {
  const [rows] = await conn.query(
    `SELECT margin_rate FROM sales_margin_default_rules
     WHERE channel = ? AND material_tag = ? LIMIT 1`,
    [PROJECT_MARGIN_RULE.channel, PROJECT_MARGIN_RULE.material_tag]
  );
  if (!rows.length) return PROJECT_MARGIN_DEFAULT_RATE;
  const rate = Number(rows[0].margin_rate);
  return Number.isFinite(rate) && rate > 0 && rate < 100
    ? roundMoney(rate)
    : PROJECT_MARGIN_DEFAULT_RATE;
}

/**
 * 维护项目订单全局默认毛利率（仅 admin 路由可达）。
 * 同步更新仍沿用上一版全局默认值的销售定价项目毛利率快照；项目报价仍按实际报价/审批金额核算。
 */
async function updateProjectMarginDefaultRule(db, body = {}, user = {}) {
  const raw = body.margin_rate ?? body.project_margin_rate ?? body.rules?.project;
  const rate = Number(raw);
  if (raw === undefined || raw === null || raw === '' || !Number.isFinite(rate) || rate <= 0 || rate >= 100) {
    badRequest('invalid_project_margin_rate');
  }
  const nextRate = roundMoney(rate);
  const previous = await getProjectMarginDefaultRule(db);
  let affected = 0;
  await withTransaction(db, async (conn) => {
    await conn.query(
      `INSERT INTO sales_margin_default_rules
         (channel, material_tag, margin_rate, remark, updated_by, updated_by_name)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         margin_rate = VALUES(margin_rate),
         remark = VALUES(remark),
         updated_by = VALUES(updated_by),
         updated_by_name = VALUES(updated_by_name)`,
      [
        PROJECT_MARGIN_RULE.channel,
        PROJECT_MARGIN_RULE.material_tag,
        nextRate,
        '项目订单统一默认毛利率',
        user.id || null,
        user.name || null,
      ]
    );

    if (roundMoney(previous.margin_rate) !== nextRate) {
      const [result] = await conn.query(
        `UPDATE sales_product_pricing sp
         JOIN products p ON p.id = sp.product_id
         SET sp.project_margin_rate = ?
         WHERE p.product_type = 'material'
           AND sp.project_margin_rate = ?`,
        [nextRate, roundMoney(previous.margin_rate)]
      );
      affected = Number(result.affectedRows || 0);
    }

    await record(conn, {
      module: 'sales-pricing',
      entity: 'project_margin_default_rule',
      entityId: null,
      action: 'update',
      actor: { id: user.id || null, name: user.name || null },
      before: { rule: previous, affected: 0 },
      after: {
        channel: PROJECT_MARGIN_RULE.channel,
        material_tag: PROJECT_MARGIN_RULE.material_tag,
        margin_rate: nextRate,
        affected,
      },
    });
  });
  return { ...(await getProjectMarginDefaultRule(db)), affected };
}

/**
 * 维护门店零售默认毛利率（仅 admin 路由可达），逐标签 upsert 并写审计。
 * 保存新规则时，仍沿用上一版标签默认毛利率的 rate 模式物料同步重算售价；
 * 已手动改成其他毛利率或使用固定毛利额的产品视为单独配置，保持不变。
 */
async function updateMarginDefaultRules(db, body = {}, user = {}) {
  const incoming = (body && body.rules && typeof body.rules === 'object') ? body.rules : body;
  const tags = Object.keys(RETAIL_MARGIN_TAG_DEFAULTS);
  const normalized = {};
  for (const tag of tags) {
    const raw = incoming[tag];
    const rate = Number(raw);
    if (raw === undefined || raw === null || raw === '' || !Number.isFinite(rate) || rate <= 0 || rate >= 100) {
      badRequest('invalid_margin_rate');
    }
    normalized[tag] = roundMoney(rate);
  }
  const previous = await getMarginDefaultRules(db);
  const recalculated = {};
  let affected = 0;
  await withTransaction(db, async (conn) => {
    for (const tag of tags) {
      await conn.query(
        `INSERT INTO sales_margin_default_rules
           (channel, material_tag, margin_rate, updated_by, updated_by_name)
         VALUES ('retail', ?, ?, ?, ?)
         ON DUPLICATE KEY UPDATE
           margin_rate = VALUES(margin_rate),
           updated_by = VALUES(updated_by),
           updated_by_name = VALUES(updated_by_name)`,
        [tag, normalized[tag], user.id || null, user.name || null]
      );

      const oldRate = roundMoney(previous.rules[tag]);
      const newRate = normalized[tag];
      if (oldRate === newRate) {
        recalculated[tag] = 0;
        continue;
      }

      const [priceResult] = await conn.query(
        `UPDATE sales_product_pricing sp
         JOIN products p ON p.id = sp.product_id
         SET sp.margin_rate = ?,
             sp.margin_amount = 0,
             sp.cost_price = ROUND(COALESCE(p.cost_price, 0), 2),
             sp.sale_price = ROUND(COALESCE(p.cost_price, 0) / (1 - ? / 100), 2),
             sp.calculated_at = NOW(),
             sp.updated_by = ?,
             sp.updated_by_name = ?
         WHERE p.product_type = 'material'
           AND p.material_tag = ?
           AND sp.margin_mode = 'rate'
           AND sp.margin_rate = ?`,
        [newRate, newRate, user.id || null, user.name || null, tag, oldRate]
      );
      const tagAffected = Number(priceResult.affectedRows || 0);
      recalculated[tag] = tagAffected;
      affected += tagAffected;

      if (tagAffected > 0) {
        await conn.query(
          `UPDATE products p
           JOIN sales_product_pricing sp ON sp.product_id = p.id
           SET p.gross_margin = ?,
               p.sale_price = sp.sale_price
           WHERE p.product_type = 'material'
             AND p.material_tag = ?
             AND sp.margin_mode = 'rate'
             AND sp.margin_rate = ?`,
          [newRate, tag, newRate]
        );
      }
    }
    await record(conn, {
      module: 'sales-pricing', entity: 'margin_default_rules', entityId: null, action: 'update',
      actor: { id: user.id || null, name: user.name || null },
      before: { channel: 'retail', rules: previous.rules },
      after: { channel: 'retail', rules: normalized, affected, recalculated },
    });
  });
  return { ...(await getMarginDefaultRules(db)), affected, recalculated };
}

/** 为物料/固定服务初始化销售定价记录，不覆盖已有配置。 */
async function initializePricing(conn, productId, productRow = null) {
  let product = productRow;
  if (!product) {
    const [rows] = await conn.query(
      'SELECT id, product_type, material_tag, cost_price, gross_margin, sale_price FROM products WHERE id = ? LIMIT 1',
      [productId]
    );
    if (!rows.length) return null;
    product = rows[0];
  }
  if (product.product_type === 'service') {
    const sale = roundMoney(product.sale_price);
    await conn.query(
      `INSERT IGNORE INTO sales_product_pricing
        (product_id, margin_mode, margin_rate, margin_amount, cost_price, sale_price, cost_synced_at, calculated_at)
       VALUES (?, 'manual', 0, 0, 0, ?, NOW(), NOW())`,
      [productId, sale]
    );
    return { product_id: Number(productId), margin_mode: 'manual', margin_rate: 0, margin_amount: 0, cost_price: 0, sale_price: sale };
  }
  if (product.product_type !== 'material') return null;
  // 新初始化的物料定价：零售毛利率优先按物料标签套用默认规则（34/40/40 可维护），
  // 无标签规则时回退产品 gross_margin / 全局 30 口径；项目毛利率单独取全局可维护默认值（默认 30）。
  const tagRate = await getRetailRate(conn, product.material_tag);
  const rate = tagRate ?? normalizeRate(product.gross_margin, DEFAULT_MARGIN_RATE);
  const projectRate = await getProjectRate(conn);
  const cost = roundMoney(product.cost_price);
  const sale = calculateSalePrice(cost, { margin_mode: 'rate', margin_rate: rate });
  const [result] = await conn.query(
    `INSERT IGNORE INTO sales_product_pricing
      (product_id, margin_mode, margin_rate, project_margin_rate, margin_amount, cost_price, sale_price, cost_synced_at, calculated_at)
     VALUES (?, 'rate', ?, ?, 0, ?, ?, NOW(), NOW())`,
    [productId, rate, projectRate, cost, sale]
  );
  if (result.affectedRows > 0) {
    await conn.query('UPDATE products SET sale_price = ?, gross_margin = ? WHERE id = ?', [sale, rate, productId]);
  }
  return {
    product_id: Number(productId),
    margin_mode: 'rate',
    margin_rate: rate,
    project_margin_rate: projectRate,
    margin_amount: 0,
    cost_price: cost,
    sale_price: sale,
  };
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
    if (!['material', 'service'].includes(products[0].product_type)) badRequest('pricing_not_supported');
    await ensurePricingRow(conn, id, products[0]);
    const [rows] = await conn.query(
      `SELECT ${products[0].product_type === 'service' ? SERVICE_SELECT_COLUMNS : `
        sp.*, p.code, p.name, p.category, p.brand, p.model, p.unit, p.status,
        p.sale_status, p.material_tag, s.name AS supplier_name`}
       FROM sales_product_pricing sp
       JOIN products p ON p.id = sp.product_id
       LEFT JOIN suppliers s ON s.id = p.supplier_id
       WHERE sp.product_id = ? LIMIT 1`, [id]
    );
    return mapPricingRow(rows[0]);
  });
}

const SERVICE_SELECT_COLUMNS = `
  sp.*, p.code, p.name, p.category, p.brand, p.model, p.unit, p.status, p.sale_status,
  p.product_type, p.service_description, p.service_pricing_mode,
  p.service_ratio_module, p.service_ratio_inverter, p.service_ratio_battery,
  p.min_service_price, p.service_retail_enabled, p.service_package_enabled,
  s.name AS supplier_name`;

async function listServicePricing(db, query = {}) {
  const { page, pageSize, offset } = pageParams(query);
  await db.query(
    `INSERT IGNORE INTO sales_product_pricing
      (product_id, margin_mode, margin_rate, margin_amount, cost_price, sale_price, cost_synced_at, calculated_at)
     SELECT p.id, 'manual', 0, 0, 0, COALESCE(p.sale_price, 0), NOW(), NOW()
     FROM products p
     WHERE p.product_type = 'service'
       AND p.status = 'active'
       AND NOT EXISTS (SELECT 1 FROM sales_product_pricing sp WHERE sp.product_id = p.id)`
  );

  const where = ["p.product_type = 'service'", "p.status = 'active'"];
  const params = [];
  if (query.keyword) {
    where.push('(p.code LIKE ? OR p.name LIKE ? OR p.brand LIKE ? OR p.model LIKE ? OR p.service_description LIKE ?)');
    const like = `%${query.keyword}%`;
    params.push(like, like, like, like, like);
  }
  if (query.category) { where.push('p.category = ?'); params.push(query.category); }
  if (query.service_pricing_mode) {
    const mode = String(query.service_pricing_mode);
    if (!SERVICE_PRICING_MODES.includes(mode)) badRequest('invalid_service_pricing_mode');
    where.push('p.service_pricing_mode = ?');
    params.push(mode);
  }
  if (query.service_usage === 'retail') where.push('p.service_retail_enabled = 1');
  if (query.service_usage === 'package') where.push('p.service_package_enabled = 1');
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
    sale_price: 'p.sale_price',
    service_pricing_mode: 'p.service_pricing_mode',
    updated_at: 'sp.updated_at',
  }, 'p.id DESC');
  const [[{ total }]] = await db.query(
    `SELECT COUNT(*) AS total
     FROM products p JOIN sales_product_pricing sp ON sp.product_id = p.id
     ${clause}`, params
  );
  const [rows] = await db.query(
    `SELECT ${SERVICE_SELECT_COLUMNS}
     FROM products p
     JOIN sales_product_pricing sp ON sp.product_id = p.id
     LEFT JOIN suppliers s ON s.id = p.supplier_id
     ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(rows.map(mapPricingRow), total, page, pageSize);
}

async function listPricing(db, query = {}) {
  if (normalizePricingTarget(query.target || query.pricing_target) === 'service') {
    return listServicePricing(db, query);
  }
  const { page, pageSize, offset } = pageParams(query);
  // 兜底补齐未初始化定价的存量物料产品，避免产品维护与销售定价建立关联后缺行。
  // 毛利率优先取门店零售分标签默认规则（sales_margin_default_rules），缺失时回退产品 gross_margin/30。
  await db.query(
    `INSERT IGNORE INTO sales_product_pricing
      (product_id, margin_mode, margin_rate, project_margin_rate, margin_amount, cost_price, sale_price, cost_synced_at, calculated_at)
     SELECT p.id, 'rate',
            ROUND(COALESCE(r.margin_rate,
              CASE WHEN p.gross_margin IS NULL OR p.gross_margin <= 0 OR p.gross_margin >= 100 THEN 30 ELSE p.gross_margin END), 2),
            (SELECT ROUND(COALESCE(MAX(pr.margin_rate), 30), 2)
               FROM sales_margin_default_rules pr
              WHERE pr.channel = 'project' AND pr.material_tag = 'default'),
            0, COALESCE(p.cost_price, 0),
            ROUND(COALESCE(p.cost_price, 0) / (1 - ROUND(COALESCE(r.margin_rate,
              CASE WHEN p.gross_margin IS NULL OR p.gross_margin <= 0 OR p.gross_margin >= 100 THEN 30 ELSE p.gross_margin END), 2) / 100), 2),
            NOW(), NOW()
     FROM products p
     LEFT JOIN sales_margin_default_rules r
       ON r.channel = 'retail' AND r.material_tag = p.material_tag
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
    margin_rate: 'sp.margin_rate',
    retail_margin_rate: 'sp.margin_rate',
    project_margin_rate: 'sp.project_margin_rate',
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
            p.sale_status, p.off_sale_reason, p.material_tag, s.name AS supplier_name
     FROM products p
     JOIN sales_product_pricing sp ON sp.product_id = p.id
     LEFT JOIN suppliers s ON s.id = p.supplier_id
     ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  return paged(rows.map(mapPricingRow), total, page, pageSize);
}

async function updateServicePricingWithConn(conn, product, body = {}, user = {}) {
  const id = Number(product.id);
  const config = parseServicePricingBody(body, product);
  const previousSalePrice = roundMoney(product.sale_price);
  const before = {
    service_pricing_mode: normalizeServiceMode(product.service_pricing_mode),
    service_ratio_module: roundMoney(product.service_ratio_module || 0),
    service_ratio_inverter: roundMoney(product.service_ratio_inverter || 0),
    service_ratio_battery: roundMoney(product.service_ratio_battery || 0),
    min_service_price: product.min_service_price === null || product.min_service_price === undefined
      ? null : roundMoney(product.min_service_price),
    sale_price: previousSalePrice,
  };

  await conn.query(
    `UPDATE products
     SET service_pricing_mode = ?, service_ratio_module = ?, service_ratio_inverter = ?,
         service_ratio_battery = ?, min_service_price = ?, sale_price = ?,
         cost_price = 0, gross_margin = 0
     WHERE id = ?`,
    [
      config.service_pricing_mode,
      config.service_ratio_module,
      config.service_ratio_inverter,
      config.service_ratio_battery,
      config.min_service_price,
      config.sale_price,
      id,
    ]
  );
  await ensurePricingRow(conn, id, product);
  await conn.query(
    `UPDATE sales_product_pricing
     SET margin_mode = 'manual', margin_rate = 0, margin_amount = 0, cost_price = 0,
         sale_price = ?, calculated_at = NOW(), cost_synced_at = NOW(),
         updated_by = ?, updated_by_name = ?
     WHERE product_id = ?`,
    [config.sale_price, user.id || null, user.name || null, id]
  );
  // 复用 PDM 已有的父级组合/服务包/套餐重算，保证从销售定价改比例或固定价后上层汇总同步。
  // 运行时懒引用可避免 pdm/service ↔ sales-pricing/service 在模块加载期形成循环依赖。
  const pdm = require('../pdm/service');
  if (typeof pdm.recalcParentsForComponent === 'function') {
    await pdm.recalcParentsForComponent(conn, id);
  }
  await record(conn, {
    module: 'sales-pricing',
    entity: 'service_pricing',
    entityId: id,
    action: 'configure',
    actor: { id: user.id || null, name: user.name || null },
    before,
    after: config,
    remark: body.remark ? str(body.remark, { max: 255, field: 'remark' }) : null,
  });

  const [rows] = await conn.query(
    `SELECT ${SERVICE_SELECT_COLUMNS}
     FROM sales_product_pricing sp
     JOIN products p ON p.id = sp.product_id
     LEFT JOIN suppliers s ON s.id = p.supplier_id
     WHERE sp.product_id = ? LIMIT 1`,
    [id]
  );
  const result = mapPricingRow(rows[0]);
  return {
    ...result,
    previous_sale_price: previousSalePrice,
    // 比例服务的售价在套餐测算时动态生成，products.sale_price=0 不代表对外固定售价变为 0，不触发改价通知。
    price_changed: config.service_pricing_mode === 'fixed'
      && Math.abs(roundMoney(result.sale_price) - previousSalePrice) >= 0.01,
    remark: body.remark ? str(body.remark, { max: 255, field: 'remark' }) : null,
  };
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
    if (product.product_type === 'service') {
      return updateServicePricingWithConn(conn, product, body, user);
    }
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
  PROJECT_MARGIN_DEFAULT_RATE,
  PROJECT_MARGIN_RULE,
  RETAIL_MARGIN_TAG_DEFAULTS,
  MARGIN_MODES,
  PRICING_TARGETS,
  SERVICE_PRICING_MODES,
  SERVICE_PRICE_FIELDS,
  roundMoney,
  normalizeRate,
  normalizePricingTarget,
  normalizeServiceMode,
  omitServicePriceFields,
  calculateSalePrice,
  deriveGrossMargin,
  mapPricingRow,
  parsePricingBody,
  parseServicePricingBody,
  initializePricing,
  ensurePricingRow,
  recalcWithConn,
  syncCostPrice,
  getPricing,
  listPricing,
  updatePricing,
  getMarginDefaultRules,
  updateMarginDefaultRules,
  getProjectMarginDefaultRule,
  updateProjectMarginDefaultRule,
  getProjectRate,
  getRetailRate,
};
