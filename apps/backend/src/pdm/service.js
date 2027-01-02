'use strict';

const { withTransaction } = require('../common/db');
const productParams = require('./parameters');
const salesPricing = require('../sales-pricing/service');
const { nextCode } = require('../common/codes');
const { record } = require('../common/audit');
const { isAdmin } = require('../common/scope');
const {
  fail, badRequest, notFound, conflict, str, money, pageParams, paged, sortClause,
} = require('../common/http');

const PRODUCT_TYPES = ['material', 'package', 'service', 'combination', 'service_package'];
const STATUS_ENUM = ['active', 'inactive'];
// 在售状态（商品上下架状态）：统一归属产品管理模块维护
const SALE_STATUS_ENUM = ['on_sale', 'off_sale'];
const CATEGORIES = ['module', 'inverter', 'battery', 'solar_pump', 'bracket', 'cable', 'distribution_box', 'package', 'combination', 'other'];
// 物料分类标签：主材 / 电气辅材 / 结构材料
const MATERIAL_TAGS = ['main_material', 'electrical_auxiliary', 'structural_material'];
// 产品管理仅维护基础信息：物料产品价格统一由采购（成本）/销售（售价）模块维护
const MATERIAL_PRICE_FIELDS = ['cost_price', 'sale_price', 'gross_margin', 'min_sale_price'];
// 采购业务属性归属采购管理模块，产品管理接口禁止维护，避免跨模块重复配置
const PROCUREMENT_ATTRIBUTE_FIELDS = [
  'can_purchase', 'need_replenish', 'need_replenishment', 'supplier_supplying', 'procurement_attributes',
];
// 套餐生命周期：模拟（仅创建者可见）/ 在售（公司主数据）/ 作废（归档）
const PACKAGE_STATUS = ['draft', 'on_sale', 'void'];
// 服务项定价方式：固定价格 / 按光伏板、逆变器、电池价格比例
const SERVICE_PRICING_MODES = ['fixed', 'ratio'];
// 服务包组件（产品/组合/服务/服务包）统一查询字段
const BOM_COMPONENT_SELECT = `b.*, c.code AS component_code, c.name AS component_name, c.unit AS component_unit,
  c.category AS component_category, c.product_type AS component_product_type,
  c.cost_price AS component_cost_price, c.sale_price AS component_sale_price,
  c.status AS component_status, c.sale_status AS component_sale_status,
  COALESCE((SELECT ppa.can_purchase FROM procurement_product_attributes ppa
    WHERE ppa.product_id = c.id), 1) AS component_can_purchase,
  c.service_description AS component_service_description,
  c.service_pricing_mode AS component_service_pricing_mode,
  c.service_ratio_module AS component_service_ratio_module,
  c.service_ratio_inverter AS component_service_ratio_inverter,
  c.service_ratio_battery AS component_service_ratio_battery,
  c.service_package_pricing_mode AS component_service_package_pricing_mode`;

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
  if (has('service_description')) {
    payload.service_description = str(body.service_description, { max: 500, field: 'service_description' });
  }
  if (has('service_pricing_mode')) {
    const mode = str(body.service_pricing_mode, { max: 20 }) || 'fixed';
    if (!SERVICE_PRICING_MODES.includes(mode)) badRequest('invalid_service_pricing_mode');
    payload.service_pricing_mode = mode;
  } else if (!partial) {
    payload.service_pricing_mode = 'fixed';
  }
  const ratioField = (field) => {
    if (!has(field)) return;
    const value = Number(body[field]);
    if (!Number.isFinite(value) || value < 0 || value > 100) badRequest('invalid_service_ratio');
    payload[field] = Math.round(value * 100) / 100;
  };
  ratioField('service_ratio_module');
  ratioField('service_ratio_inverter');
  ratioField('service_ratio_battery');
  if (has('service_retail_enabled')) payload.service_retail_enabled = body.service_retail_enabled ? 1 : 0;
  if (has('service_package_enabled')) payload.service_package_enabled = body.service_package_enabled ? 1 : 0;
  if (!partial) {
    payload.service_ratio_module = payload.service_ratio_module || 0;
    payload.service_ratio_inverter = payload.service_ratio_inverter || 0;
    payload.service_ratio_battery = payload.service_ratio_battery || 0;
  }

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

  if (has('material_tag')) {
    const materialTag = str(body.material_tag, { max: 40 });
    if (materialTag && !MATERIAL_TAGS.includes(materialTag)) badRequest('invalid_material_tag');
    payload.material_tag = materialTag || null;
  }

  if (has('spec_json')) payload.spec_json = normalizeSpec(body.spec_json);
  if (has('sale_price')) payload.sale_price = money(body.sale_price, 0);
  if (has('cost_price')) payload.cost_price = money(body.cost_price, 0);
  // 最低限价：产品/组合/套餐使用最低售价，服务/服务组合使用最低服务价
  const minPriceField = (field) => {
    if (!has(field)) return;
    const raw = body[field];
    if (raw === null || raw === undefined || raw === '') {
      payload[field] = null;
      return;
    }
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 0) badRequest(`invalid_${field}`);
    payload[field] = Math.round(value * 100) / 100;
  };
  minPriceField('min_sale_price');
  minPriceField('min_service_price');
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
  if (has('sale_status')) {
    const saleStatus = str(body.sale_status, { max: 20 }) || 'on_sale';
    if (!SALE_STATUS_ENUM.includes(saleStatus)) badRequest('invalid_sale_status');
    payload.sale_status = saleStatus;
  } else if (!partial) {
    payload.sale_status = 'on_sale';
  }

  if (!partial) {
    if (!payload.unit) {
      if (['package', 'service_package'].includes(payload.product_type)) payload.unit = 'set';
      else payload.unit = 'pcs';
    }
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

async function loadBomComponentLines(db, bomType, parentIds) {
  const ids = Array.isArray(parentIds) ? parentIds : [parentIds];
  if (!ids.length) return [];
  const [lines] = await db.query(
    `SELECT ${BOM_COMPONENT_SELECT}
     FROM product_bom_items b
     JOIN products c ON c.id = b.component_product_id
     WHERE b.bom_type = ? AND b.parent_product_id IN (${ids.map(() => '?').join(',')})
     ORDER BY b.sort_order, b.id`,
    [bomType, ...ids]
  );
  return lines;
}

async function loadComboMembersMap(db, comboIds) {
  const map = new Map();
  if (!comboIds.length) return map;
  const [rows] = await db.query(
    `SELECT b.parent_product_id, b.qty AS member_qty, c.id, c.code, c.name, c.unit,
            c.category, c.product_type, c.sale_price, c.cost_price
     FROM product_bom_items b JOIN products c ON c.id = b.component_product_id
     WHERE b.bom_type = 'combination' AND b.parent_product_id IN (${comboIds.map(() => '?').join(',')})
     ORDER BY b.sort_order, b.id`,
    comboIds
  );
  for (const row of rows) {
    const key = Number(row.parent_product_id);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(row);
  }
  return map;
}

async function loadServiceMembersMap(db, servicePackageIds) {
  const map = new Map();
  if (!servicePackageIds.length) return map;
  const [rows] = await db.query(
    `SELECT b.parent_product_id, b.qty AS member_qty, c.id, c.code, c.name, c.unit,
            c.category, c.product_type, c.sale_price, c.cost_price,
            c.service_description, c.service_pricing_mode,
            c.service_ratio_module, c.service_ratio_inverter, c.service_ratio_battery
     FROM product_bom_items b JOIN products c ON c.id = b.component_product_id
     WHERE b.bom_type = 'service_package' AND b.parent_product_id IN (${servicePackageIds.map(() => '?').join(',')})
     ORDER BY b.sort_order, b.id`,
    servicePackageIds
  );
  for (const row of rows) {
    const key = Number(row.parent_product_id);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(row);
  }
  return map;
}

/** 服务项按套餐内光伏板/逆变器/电池金额比例计价，或取固定售价。 */
function calcServicePrice(service, bases) {
  const mode = service.service_pricing_mode === 'ratio' ? 'ratio' : 'fixed';
  const ratios = {
    module: Number(service.service_ratio_module || 0),
    inverter: Number(service.service_ratio_inverter || 0),
    battery: Number(service.service_ratio_battery || 0),
  };
  const unitPrice = mode === 'ratio'
    ? roundMoney(
      bases.module * ratios.module / 100
      + bases.inverter * ratios.inverter / 100
      + bases.battery * ratios.battery / 100
    )
    : roundMoney(service.sale_price || 0);
  return {
    unit_price: unitPrice,
    cost_price: roundMoney(service.cost_price || 0),
    pricing_mode: mode,
    ratios,
  };
}

function computeBases(lines, comboMembers) {
  const bases = { module: 0, inverter: 0, battery: 0 };
  const add = (category, amount) => {
    if (category === 'module' || category === 'inverter' || category === 'battery') {
      bases[category] += Number(amount) || 0;
    }
  };
  for (const line of lines) {
    const qty = Number(line.qty) || 0;
    const type = line.component_product_type;
    if (type === 'combination') {
      for (const member of comboMembers.get(Number(line.component_product_id)) || []) {
        add(member.category, Number(member.sale_price || 0) * qty * Number(member.member_qty || 0));
      }
    } else if (type === 'material') {
      add(line.component_category, Number(line.component_sale_price || 0) * qty);
    }
  }
  return bases;
}

/** 按套餐上下文计算每行实际售价/成本：处理比例服务项、服务包与产品组合展开信息。 */
async function priceLines(db, lines, options = {}) {
  const comboIds = [...new Set(lines
    .filter((line) => line.component_product_type === 'combination')
    .map((line) => Number(line.component_product_id)))];
  const servicePackageIds = [...new Set(lines
    .filter((line) => line.component_product_type === 'service_package')
    .map((line) => Number(line.component_product_id)))];
  const comboMembers = options.comboMembers || await loadComboMembersMap(db, comboIds);
  const serviceMembers = options.serviceMembers || await loadServiceMembersMap(db, servicePackageIds);
  const bases = computeBases(lines, comboMembers);
  let totalSale = 0;
  let totalCost = 0;
  const priced = lines.map((line) => {
    const type = line.component_product_type;
    const qty = Number(line.qty) || 0;
    let unitPrice = roundMoney(line.component_sale_price || 0);
    let costPrice = roundMoney(line.component_cost_price || 0);
    let extra = {};
    if (type === 'service') {
      const result = calcServicePrice({
        sale_price: line.component_sale_price,
        cost_price: line.component_cost_price,
        service_pricing_mode: line.component_service_pricing_mode,
        service_ratio_module: line.component_service_ratio_module,
        service_ratio_inverter: line.component_service_ratio_inverter,
        service_ratio_battery: line.component_service_ratio_battery,
      }, bases);
      unitPrice = result.unit_price;
      costPrice = result.cost_price;
      extra = {
        component_pricing_mode: result.pricing_mode,
        service_ratios: result.ratios,
      };
    } else if (type === 'service_package') {
      let spSale = 0;
      let spCost = 0;
      const members = [];
      for (const member of serviceMembers.get(Number(line.component_product_id)) || []) {
        const result = calcServicePrice(member, bases);
        const memberQty = Number(member.member_qty) || 1;
        spSale += result.unit_price * memberQty;
        spCost += result.cost_price * memberQty;
        members.push({
          product_id: Number(member.id),
          product_code: member.code,
          product_name: member.name,
          unit: member.unit,
          product_type: 'service',
          qty: memberQty,
          unit_price: result.unit_price,
          pricing_mode: result.pricing_mode,
          ratios: result.ratios,
          service_description: member.service_description || null,
        });
      }
      const manualMode = line.component_service_package_pricing_mode === 'manual';
      unitPrice = manualMode ? roundMoney(line.component_sale_price || 0) : roundMoney(spSale);
      costPrice = roundMoney(spCost);
      extra = {
        component_pricing_mode: 'service_package',
        service_package_pricing_mode: manualMode ? 'manual' : 'auto',
        service_members: members,
      };
    } else if (type === 'combination') {
      extra = {
        component_members: (comboMembers.get(Number(line.component_product_id)) || []).map((member) => ({
          product_id: Number(member.id),
          product_code: member.code,
          product_name: member.name,
          unit: member.unit,
          product_type: member.product_type || 'material',
          category: member.category,
          qty: Number(member.member_qty) || 1,
          unit_price: roundMoney(member.sale_price || 0),
          cost_price: roundMoney(member.cost_price || 0),
        })),
      };
    }
    const amount = roundMoney(unitPrice * qty);
    const costAmount = roundMoney(costPrice * qty);
    totalSale += amount;
    totalCost += costAmount;
    return {
      ...line,
      qty,
      unit_price: unitPrice,
      amount,
      cost_price: costPrice,
      cost_amount: costAmount,
      component_sale_price: unitPrice,
      component_cost_price: costPrice,
      ...extra,
    };
  });
  return {
    lines: priced,
    total_sale_price: roundMoney(totalSale),
    total_cost_price: roundMoney(totalCost),
    gross_margin: totalSale > 0 ? roundMoney((totalSale - totalCost) / totalSale * 100) : 0,
    bases: {
      module: roundMoney(bases.module),
      inverter: roundMoney(bases.inverter),
      battery: roundMoney(bases.battery),
    },
  };
}

/** 套餐价格 = Σ(组件实际价格 × 数量)；组合按组合自身售价计入，不展开。 */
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
  const lines = await loadBomComponentLines(conn, 'sales', packageId);
  const priced = await priceLines(conn, lines);
  const pricing = {
    sale_price: priced.total_sale_price,
    cost_price: priced.total_cost_price,
    gross_margin: priced.gross_margin,
  };
  await conn.query(
    'UPDATE products SET sale_price = ?, cost_price = ?, gross_margin = ? WHERE id = ?',
    [pricing.sale_price, pricing.cost_price, pricing.gross_margin, packageId]
  );
  return pricing;
}

/** 服务组合定价：auto 按明细累加；manual 保留手动售价，仅按明细重算成本与毛利。 */
async function recalcServicePackagePricing(conn, servicePackageId) {
  const [[owner]] = await conn.query(
    'SELECT service_package_pricing_mode, sale_price FROM products WHERE id = ? LIMIT 1',
    [servicePackageId]
  );
  const lines = await loadBomComponentLines(conn, 'service_package', servicePackageId);
  const priced = await priceLines(conn, lines);
  const manual = owner && owner.service_package_pricing_mode === 'manual';
  const salePrice = manual ? roundMoney(owner.sale_price || 0) : priced.total_sale_price;
  const costPrice = priced.total_cost_price;
  const pricing = {
    sale_price: salePrice,
    cost_price: costPrice,
    gross_margin: salePrice > 0 ? roundMoney((salePrice - costPrice) / salePrice * 100) : 0,
  };
  await conn.query(
    'UPDATE products SET sale_price = ?, cost_price = ?, gross_margin = ? WHERE id = ?',
    [pricing.sale_price, pricing.cost_price, pricing.gross_margin, servicePackageId]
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

/** 成员调价后重算引用它的组合、服务包与套餐，保证上层价格始终基于最新成员价格。 */
async function recalcParentsForComponent(conn, componentId, visited = new Set()) {
  const key = Number(componentId);
  if (visited.has(key)) return;
  visited.add(key);
  const [parents] = await conn.query(
    `SELECT DISTINCT p.id, p.product_type FROM product_bom_items b
     JOIN products p ON p.id = b.parent_product_id
     WHERE b.bom_type IN ('combination', 'service_package', 'sales') AND b.component_product_id = ?`,
    [componentId]
  );
  for (const parent of parents) {
    if (parent.product_type === 'combination') {
      await recalcCombinationPricing(conn, parent.id);
      await recalcParentsForComponent(conn, parent.id, visited);
    } else if (parent.product_type === 'service_package') {
      await recalcServicePackagePricing(conn, parent.id);
      await recalcParentsForComponent(conn, parent.id, visited);
    } else if (parent.product_type === 'package') {
      await recalcPackagePricing(conn, parent.id);
    }
  }
}

const jsonSpecText = (path, alias = 'p') => `NULLIF(JSON_UNQUOTE(JSON_EXTRACT(${alias}.spec_json, '$.${path}')), '')`;
const jsonSpecNumber = (path, alias = 'p') => `CAST(REGEXP_SUBSTR(${jsonSpecText(path, alias)}, '-{0,1}[0-9]+(\\\\.[0-9]+){0,1}') AS DECIMAL(18,4))`;
const batteryAhExpr = `COALESCE(${jsonSpecNumber('capacity_ah')}, ${jsonSpecNumber('capacity_kwh')} * 1000 / NULLIF(${jsonSpecNumber('voltage')}, 0))`;
const batteryCurrentExpr = `COALESCE(${jsonSpecNumber('max_current_a')}, ${jsonSpecNumber('recommended_current_a')})`;
// 产品选择器规格列排序：按前端展示口径取 spec_json 数值/文本
const SPEC_SORT_SQL = {
  type: 'p.product_type',
  key_params: 'p.category',
  inverter_power: `COALESCE(${jsonSpecNumber('rated_power_w')}, ${jsonSpecNumber('rated_kw')} * 1000,
    ${jsonSpecNumber('rated_power_battery_w')}, ${jsonSpecNumber('max_ac_output_w')}, ${jsonSpecNumber('rated_power_va')})`,
  grid_type: `COALESCE(${jsonSpecText('inverter_type')}, ${jsonSpecText('grid_type')}, p.name)`,
  mppt: `COALESCE(${jsonSpecNumber('mppt')}, ${jsonSpecNumber('mppt_trackers')}, ${jsonSpecNumber('mppt_strings')})`,
  battery_voltage: `COALESCE(${jsonSpecText('battery_voltage')}, ${jsonSpecText('battery_voltage_range')}, ${jsonSpecText('nominal_dc_input_voltage')})`,
  pv_max_input_voltage: jsonSpecNumber('pv_max_input_voltage'),
  pv_max_input_current: jsonSpecNumber('pv_max_input_current'),
  battery_capacity: `COALESCE(${jsonSpecNumber('capacity_kwh')}, ${jsonSpecNumber('capacity_ah')} * ${jsonSpecNumber('voltage')} / 1000)`,
  output_voltage: `COALESCE(${jsonSpecNumber('voltage')}, ${jsonSpecNumber('operating_voltage')})`,
  discharge_rate: `COALESCE(${jsonSpecNumber('discharge_rate')}, CASE
    WHEN ${batteryCurrentExpr} IS NOT NULL AND ${batteryAhExpr} IS NOT NULL THEN ${batteryCurrentExpr} / ${batteryAhExpr}
    WHEN ${jsonSpecNumber('capacity_kwh')} IS NOT NULL AND ${jsonSpecNumber('max_power_w')} IS NOT NULL
      THEN ${jsonSpecNumber('max_power_w')} / (${jsonSpecNumber('capacity_kwh')} * 1000)
    ELSE NULL END)`,
  module_power: jsonSpecNumber('power_w'),
  voc: jsonSpecNumber('voc_v'),
  isc: jsonSpecNumber('isc_a'),
  glass: `CASE WHEN ${jsonSpecText('back_glass')} IS NOT NULL OR ${jsonSpecText('bifaciality')} IS NOT NULL
    OR ${jsonSpecText('bifacial_power_w')} IS NOT NULL OR LOWER(p.name) REGEXP 'bifacial|dual[- ]{0,1}glass'
    THEN 1 ELSE 0 END`,
};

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
  if (query.material_tag) { where.push('p.material_tag = ?'); params.push(query.material_tag); }
  if (query.service_usage === 'retail') {
    where.push("(p.product_type <> 'service' OR p.service_retail_enabled = 1)");
  } else if (query.service_usage === 'package') {
    where.push("(p.product_type <> 'service' OR p.service_package_enabled = 1)");
  }
  if (query.status) { where.push('p.status = ?'); params.push(query.status); }
  // active_only=1（产品选择列表）：停用产品(status=inactive)对所有角色完全不可见，
  // 无论是否传 sale_status 筛选，都强制只查 active 产品。
  if (query.active_only === '1' && !query.status) {
    where.push("p.status = 'active'");
  }
  if (query.sale_status) {
    const saleStatus = str(query.sale_status, { max: 20 });
    if (!SALE_STATUS_ENUM.includes(saleStatus)) badRequest('invalid_sale_status');
    where.push('p.sale_status = ?');
    params.push(saleStatus);
  } else if (query.active_only === '1') {
    // 默认仅在售产品；管理员勾选「显示已下架」时由前端显式传 sale_status=off_sale 覆盖
    where.push("p.sale_status = 'on_sale'");
  }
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
    material_tag: 'p.material_tag',
    product_type: 'p.product_type',
    brand: 'p.brand',
    model: 'p.model',
    unit: 'p.unit',
    sale_price: 'p.sale_price',
    cost_price: 'p.cost_price',
    gross_margin: 'p.gross_margin',
    status: 'p.status',
    sale_status: 'p.sale_status',
    created_at: 'p.created_at',
    ...SPEC_SORT_SQL,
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
  const bomType = product.product_type === 'combination'
    ? 'combination'
    : product.product_type === 'service_package' ? 'service_package' : 'sales';
  let [components] = await db.query(
    `SELECT ${BOM_COMPONENT_SELECT}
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
  // 套餐价格实时汇总；服务组合自动模式实时汇总，手动模式取手动售价
  if (isPackage(product) || product.product_type === 'service_package') {
    const priced = await priceLines(db, components);
    components = priced.lines;
    const manual = product.product_type === 'service_package'
      && product.service_package_pricing_mode === 'manual';
    salePrice = manual ? roundMoney(product.sale_price || 0) : priced.total_sale_price;
    bomCost = priced.total_cost_price;
  } else if (product.product_type === 'combination') {
    salePrice = sumBomPrice(components, 'component_sale_price');
    bomCost = sumBomPrice(components, 'component_cost_price');
  }
  product.parameter_values = await productParams.loadProductParameterValues(db, id);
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

function assertNoMaterialPriceInput(body, productType) {
  if (productType !== 'material') return;
  const input = body || {};
  const fields = MATERIAL_PRICE_FIELDS.filter((field) => Object.prototype.hasOwnProperty.call(input, field));
  if (fields.length) fail('price_fields_not_allowed', 400, { fields });
}

function assertNoProcurementAttributeInput(body) {
  const input = body || {};
  const fields = PROCUREMENT_ATTRIBUTE_FIELDS.filter((field) => Object.prototype.hasOwnProperty.call(input, field));
  if (fields.length) fail('procurement_fields_not_allowed', 400, { fields });
}

async function createProduct(db, body, user) {
  const requestedType = body && body.product_type ? String(body.product_type) : 'material';
  assertNoMaterialPriceInput(body, requestedType);
  assertNoProcurementAttributeInput(body);
  const payload = buildPayload(body, { partial: false });
  const actor = { id: user && user.id, name: user && user.name };
  // 产品与服务仅管理员维护；门店角色只能在产品主数据里自建模拟套餐
  if (!isAdmin(user) && payload.product_type !== 'package') fail('product_maintain_forbidden', 403);
  // 物料分类标签仅对物料生效：未传时默认主材
  if (payload.product_type === 'material') {
    if (!payload.material_tag) payload.material_tag = 'main_material';
  } else {
    delete payload.material_tag;
  }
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
    payload.sale_status = 'off_sale';
  } else if (payload.product_type === 'service') {
    payload.unit = '';
    if (!payload.service_description) badRequest('service_description_required');
    const mode = payload.service_pricing_mode || 'fixed';
    payload.service_pricing_mode = mode;
    payload.category = 'other';
    payload.cost_price = 0;
    payload.gross_margin = 0;
    payload.sale_price = mode === 'ratio' ? 0 : roundMoney(body.sale_price || 0);
    if (mode === 'fixed' && Number(payload.sale_price) < 0) badRequest('invalid_sale_price');
  } else if (payload.product_type === 'service_package') {
    payload.category = 'other';
    payload.unit = payload.unit || 'set';
    payload.sale_price = 0;
    payload.cost_price = 0;
    payload.gross_margin = 0;
  } else if (payload.product_type === 'material') {
    // 产品管理不维护价格：初始化占位价格，成本价由采购维护、销售价由销售定价模块核算
    payload.cost_price = 0;
    payload.gross_margin = 30;
    payload.sale_price = 0;
    delete payload.min_sale_price;
  } else if (payload.product_type !== 'combination') {
    // 非物料类型沿用既有定价逻辑
    if (payload.gross_margin === undefined) payload.gross_margin = 30;
    payload.sale_price = salePriceByMargin(payload.cost_price, payload.gross_margin);
  }
  if (['service', 'service_package'].includes(payload.product_type)) delete payload.min_sale_price;
  else delete payload.min_service_price;
  const input = body || {};
  const hasParameterValues = productParams.hasOwn(input, 'parameter_values');
  const hasSpecJson = productParams.hasOwn(input, 'spec_json');
  delete payload.spec_json;
  const resolvedParams = await productParams.resolveProductParameters(
    db,
    payload.category,
    hasParameterValues ? 'eav' : (hasSpecJson ? 'spec' : 'eav'),
    hasParameterValues ? input.parameter_values : (hasSpecJson ? input.spec_json : {})
  );
  if (hasParameterValues || hasSpecJson) payload.spec_json = JSON.stringify(resolvedParams.specObject);
  const id = await withTransaction(db, async (conn) => {
    await assertProductUnique(conn, payload);
    payload.code = await nextCode(conn, 'product', 'PRD', { width: 4 });
    const columns = Object.keys(payload);
    const [inserted] = await conn.query(
      `INSERT INTO products (${columns.map((c) => `\`${c}\``).join(',')})
       VALUES (${columns.map(() => '?').join(',')})`,
      columns.map((c) => payload[c])
    );
    await productParams.replaceProductParameterValues(conn, inserted.insertId, resolvedParams.entries);
    if (['material', 'service'].includes(payload.product_type)) {
      await salesPricing.initializePricing(conn, inserted.insertId);
    }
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
  // 已有服务的价格字段由销售定价模块统一维护；PDM 仅维护服务目录、简介、用途和 BOM。
  const input = before.product_type === 'service'
    ? salesPricing.omitServicePriceFields(body || {})
    : (body || {});
  const nextType = input.product_type || before.product_type;
  assertNoMaterialPriceInput(input, nextType);
  assertNoProcurementAttributeInput(input);
  const actor = { id: user && user.id, name: user && user.name };
  // 套餐仅在模拟态可编辑；在售/作废仅允许管理员维护最低售价，避免改动已上架内容
  if (isPackage(before) && before.package_status !== 'draft') {
    const changedKeys = Object.keys(input || {}).filter((key) => input[key] !== undefined);
    const floorOnly = changedKeys.length > 0 && changedKeys.every((key) => key === 'min_sale_price');
    if (!floorOnly) conflict('package_not_editable');
    if (!isAdmin(user)) fail('package_edit_forbidden', 403);
  } else if (!isAdmin(user)) {
    if (!canEditPackage(user, before)) fail('package_edit_forbidden', 403);
    // 上架审批期间锁定套餐，避免审批内容与提交内容不一致
    await assertNoPendingPublish(db, id);
  }
  const payload = buildPayload(input, { partial: true });
  // 非物料类型不保存物料分类标签
  if (before.product_type !== 'material') delete payload.material_tag;
  // 最低限价按产品类型区分：服务类只保留最低服务价，其余只保留最低售价
  if (['service', 'service_package'].includes(before.product_type)) delete payload.min_sale_price;
  else delete payload.min_service_price;
  if (isPackage(before)) {
    // 套餐的类型、分类、状态与价格均不允许人工维护；在售状态随套餐生命周期自动联动
    for (const field of ['product_type', 'category', 'status', 'sale_status', 'sale_price', 'cost_price', 'gross_margin']) {
      delete payload[field];
    }
  } else if (before.product_type === 'service_package') {
    // 服务包组件与价格由服务项自动汇总；通用编辑仅允许基础信息
    for (const field of ['product_type', 'category', 'sale_price', 'cost_price', 'gross_margin']) {
      delete payload[field];
    }
  } else if (before.product_type === 'service') {
    for (const field of [
      'product_type',
      'category',
      'cost_price',
      'gross_margin',
      ...salesPricing.SERVICE_PRICE_FIELDS,
    ]) delete payload[field];
    payload.unit = '';
    const nextDescription = Object.prototype.hasOwnProperty.call(payload, 'service_description')
      ? payload.service_description
      : before.service_description;
    if (!nextDescription || !String(nextDescription).trim()) badRequest('service_description_required');
  } else if (before.product_type === 'material') {
    // 产品管理不维护任何价格字段：成本价由采购管理维护，销售价由销售管理核算
    for (const field of MATERIAL_PRICE_FIELDS) delete payload[field];
  } else if (before.product_type === 'combination') {
    // 组合价格与毛利率由成员自动汇总，不允许人工维护
    delete payload.gross_margin;
  } else {
    // 其它类型沿用既有定价逻辑
    delete payload.sale_price;
    if (payload.cost_price !== undefined || payload.gross_margin !== undefined) {
      const cost = payload.cost_price !== undefined ? payload.cost_price : Number(before.cost_price);
      const margin = payload.gross_margin !== undefined
        ? payload.gross_margin
        : Number(before.gross_margin === null || before.gross_margin === undefined ? 30 : before.gross_margin);
      payload.sale_price = salePriceByMargin(cost, margin);
    }
  }
  const nextCategory = payload.category !== undefined ? payload.category : before.category;
  const categoryChanged = nextCategory !== before.category;
  const hasParameterValues = productParams.hasOwn(input, 'parameter_values');
  const hasSpecJson = productParams.hasOwn(input, 'spec_json');
  delete payload.spec_json;
  let resolvedParams = null;
  let paramChanged = false;
  if (hasParameterValues || hasSpecJson || categoryChanged) {
    const mode = hasParameterValues ? 'eav' : (hasSpecJson ? 'spec' : 'eav');
    const raw = hasParameterValues ? input.parameter_values : (hasSpecJson ? input.spec_json : {});
    const resolved = await productParams.resolveProductParameters(db, nextCategory, mode, raw);
    let specObject = resolved.specObject;
    if (!categoryChanged) {
      // 同类编辑保留未纳入模板的历史扩展字段，同时清理被模板接管的旧键，避免旧值残留
      const existingSpec = parseJson(before.spec_json, {}) || {};
      const cleaned = { ...existingSpec };
      for (const key of resolved.templateSpecKeys) delete cleaned[key];
      specObject = { ...cleaned, ...resolved.specObject };
    }
    resolvedParams = { ...resolved, specObject };
    payload.spec_json = JSON.stringify(specObject);
    paramChanged = true;
  }
  const columns = Object.keys(payload);
  if (!columns.length && !paramChanged) badRequest('nothing_to_update');
  await withTransaction(db, async (conn) => {
    if (columns.length) {
      await conn.query(
        `UPDATE products SET ${columns.map((c) => `\`${c}\` = ?`).join(', ')} WHERE id = ?`,
        [...columns.map((c) => payload[c]), id]
      );
    }
    if (resolvedParams) {
      await productParams.replaceProductParameterValues(conn, id, resolvedParams.entries);
    }
    // 组件价格/服务比例变更后，同步刷新引用它的组合、服务包与套餐价格
    if (columns.length && !isPackage(before) && before.product_type !== 'service_package') {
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
    if (parentType === 'combination' && ['combination', 'service_package'].includes(component.product_type)) {
      badRequest('component_cannot_be_combination');
    }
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

async function setSaleStatus(db, id, saleStatus, user, options = {}) {
  const before = await rawProduct(db, id);
  if (isPackage(before)) conflict('package_sale_status_managed_by_lifecycle');
  const actor = { id: user && user.id, name: user && user.name };
  const next = str(saleStatus, { max: 20 }) || '';
  if (!SALE_STATUS_ENUM.includes(next)) badRequest('invalid_sale_status');
  // 下架原因：off_sale 时管理员必填（on_sale 时忽略，清空旧原因）
  const reason = str(options.reason, { max: 200 }) || null;
  if (next === 'off_sale' && !reason) badRequest('off_sale_reason_required');
  // 生效时间：空/过去 = 立即执行；未来时间 = 落库为 pending 计划由定时任务执行
  const effectiveAtRaw = options.effective_at ? new Date(options.effective_at) : null;
  const effectiveAt = effectiveAtRaw && !Number.isNaN(effectiveAtRaw.getTime())
    ? effectiveAtRaw
    : null;
  const now = new Date();
  const isScheduled = effectiveAt && effectiveAt.getTime() > now.getTime() + 60 * 1000;

  if (isScheduled) {
    // 定时模式：同一产品同一方向的旧 pending 计划先取消，避免并发冲突
    await withTransaction(db, async (conn) => {
      await conn.query(
        `UPDATE product_sale_status_plans
           SET status='cancelled', updated_at=NOW()
         WHERE product_id=? AND target_sale_status=? AND status='pending'`,
        [id, next]
      );
      const [result] = await conn.query(
        `INSERT INTO product_sale_status_plans
           (product_id, target_sale_status, effective_at, reason, actor_id, actor_name)
         VALUES (?,?,?,?,?,?)`,
        [id, next, effectiveAt, reason, actor.id || null, actor.name || null]
      );
      await record(conn, {
        module: 'pdm', entity: 'product', entityId: id,
        action: next === 'on_sale' ? 'sale_on_scheduled' : 'sale_off_scheduled', actor,
        before: { sale_status: before.sale_status },
        after: { sale_status: next, effective_at: effectiveAt, reason: reason },
        remark: `计划执行于 ${effectiveAt.toISOString()}`,
      });
      return { plan_id: result.insertId };
    });
    return {
      id: Number(id), sale_status: before.sale_status, name: before.name, code: before.code,
      scheduled: true, effective_at: effectiveAt, plan_status: 'pending',
    };
  }

  // 立即执行：清掉该产品同方向所有 pending 计划（避免未来反悔后又被旧计划覆盖）
  await withTransaction(db, async (conn) => {
    await conn.query(
      `UPDATE product_sale_status_plans
         SET status='cancelled', updated_at=NOW()
       WHERE product_id=? AND target_sale_status=? AND status='pending'`,
      [id, next]
    );
    await conn.query(
      `UPDATE products SET sale_status = ?, off_sale_reason = ? WHERE id = ?`,
      [next, next === 'off_sale' ? reason : null, id]
    );
    await record(conn, {
      module: 'pdm', entity: 'product', entityId: id,
      action: next === 'on_sale' ? 'sale_on' : 'sale_off', actor,
      before: { sale_status: before.sale_status, off_sale_reason: before.off_sale_reason || null },
      after: { sale_status: next, off_sale_reason: next === 'off_sale' ? reason : null },
      remark: reason || null,
    });
  });
  return {
    id: Number(id), sale_status: next, name: before.name, code: before.code,
    off_sale_reason: next === 'off_sale' ? reason : null, scheduled: false,
  };
}

/**
 * 定时任务调用：扫描 product_sale_status_plans 中到期的 pending 记录，执行上下架。
 * 幂等：每条计划仅执行一次，执行后置 done；失败置 failed 并记录 error_message。
 */
async function runSaleStatusPlanScan(db) {
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      `SELECT p.id AS plan_id, p.product_id, p.target_sale_status, p.reason, p.actor_id, p.actor_name,
              prod.name, prod.code, prod.sale_status AS current_status
         FROM product_sale_status_plans p
         JOIN products prod ON prod.id = p.product_id
        WHERE p.status = 'pending' AND p.effective_at <= NOW()
        ORDER BY p.effective_at ASC
        LIMIT 50`
    );
    let executed = 0;
    let failed = 0;
    for (const row of rows) {
      try {
        // 若当前状态已等于目标状态（例如管理员已手动操作），直接置 done 不重复执行
        if (row.current_status === row.target_sale_status) {
          await conn.query(
            `UPDATE product_sale_status_plans
               SET status='done', executed_at=NOW(), error_message=NULL
             WHERE id=? AND status='pending'`,
            [row.plan_id]
          );
          executed += 1;
          continue;
        }
        await conn.query(
          `UPDATE products SET sale_status = ?, off_sale_reason = ? WHERE id = ?`,
          [
            row.target_sale_status,
            row.target_sale_status === 'off_sale' ? row.reason : null,
            row.product_id,
          ]
        );
        await record(conn, {
          module: 'pdm', entity: 'product', entityId: row.product_id,
          action: row.target_sale_status === 'on_sale' ? 'sale_on' : 'sale_off',
          actor: { id: row.actor_id, name: row.actor_name || '系统定时任务' },
          before: { sale_status: row.current_status },
          after: { sale_status: row.target_sale_status, off_sale_reason: row.target_sale_status === 'off_sale' ? row.reason : null },
          remark: `定时计划执行（plan#${row.plan_id}）${row.reason || ''}`,
        });
        await conn.query(
          `UPDATE product_sale_status_plans
             SET status='done', executed_at=NOW(), error_message=NULL
           WHERE id=? AND status='pending'`,
          [row.plan_id]
        );
        executed += 1;
      } catch (error) {
        failed += 1;
        await conn.query(
          `UPDATE product_sale_status_plans
             SET status='failed', executed_at=NOW(), error_message=?
           WHERE id=? AND status='pending'`,
          [String(error.message || error).slice(0, 500), row.plan_id]
        ).catch(() => {});
      }
    }
    return { scanned: rows.length, executed, failed };
  });
}

/** 查询某产品的待执行/历史上下架计划（前端用于展示定时任务入口） */
async function listSaleStatusPlans(db, productId) {
  const pid = Number(productId);
  if (!Number.isInteger(pid) || pid < 1) badRequest('invalid_product_id');
  const [rows] = await db.query(
    `SELECT id, product_id, target_sale_status, effective_at, reason, status,
            actor_id, actor_name, executed_at, error_message, created_at
       FROM product_sale_status_plans
      WHERE product_id = ?
      ORDER BY created_at DESC
      LIMIT 50`,
    [pid]
  );
  return rows;
}

/** 取消待执行的定时计划（admin） */
async function cancelSaleStatusPlan(db, planId, user) {
  const pid = Number(planId);
  if (!Number.isInteger(pid) || pid < 1) badRequest('invalid_plan_id');
  const actor = { id: user && user.id, name: user && user.name };
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      `SELECT id, product_id, target_sale_status, status FROM product_sale_status_plans WHERE id=?`,
      [pid]
    );
    if (!rows.length) notFound('plan_not_found');
    const plan = rows[0];
    if (plan.status !== 'pending') conflict('plan_not_cancellable');
    await conn.query(
      `UPDATE product_sale_status_plans SET status='cancelled', updated_at=NOW() WHERE id=?`,
      [pid]
    );
    await record(conn, {
      module: 'pdm', entity: 'product', entityId: plan.product_id,
      action: 'sale_plan_cancelled', actor,
      before: { status: 'pending', target_sale_status: plan.target_sale_status },
      after: { status: 'cancelled' },
    });
    return { id: pid, status: 'cancelled' };
  });
}

/**
 * 批量维护在售状态：按供应商维度或品牌维度，对物料产品批量上架/下架。
 * 归属产品管理模块（在售状态统一在此维护）。
 */
async function batchSetSaleStatus(db, body = {}, user = {}) {
  const next = str(body.sale_status, { max: 20 }) || '';
  if (!SALE_STATUS_ENUM.includes(next)) badRequest('invalid_sale_status');
  const supplierId = body.supplier_id === undefined || body.supplier_id === null || body.supplier_id === ''
    ? null : Number(body.supplier_id);
  const brand = body.brand === undefined || body.brand === null ? '' : String(body.brand).trim();
  if (supplierId !== null && (!Number.isInteger(supplierId) || supplierId < 1)) badRequest('invalid_supplier_id');
  if (!supplierId && !brand) badRequest('batch_scope_required');
  const where = ["p.product_type = 'material'", 'p.sale_status <> ?'];
  const params = [next];
  if (supplierId) { where.push('p.supplier_id = ?'); params.push(supplierId); }
  if (brand) { where.push('p.brand = ?'); params.push(brand); }
  const actor = { id: user && user.id, name: user && user.name };
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      `SELECT p.id FROM products p WHERE ${where.join(' AND ')}`, params
    );
    if (!rows.length) return { sale_status: next, affected: 0, scope: { supplier_id: supplierId, brand: brand || null } };
    const ids = rows.map((row) => Number(row.id));
    await conn.query('UPDATE products SET sale_status = ? WHERE id IN (?)', [next, ids]);
    await record(conn, {
      module: 'pdm',
      entity: 'product',
      entityId: ids[0],
      action: next === 'on_sale' ? 'batch_sale_on' : 'batch_sale_off',
      actor,
      before: { sale_status: next === 'on_sale' ? 'off_sale' : 'on_sale' },
      after: { sale_status: next },
      remark: `批量${next === 'on_sale' ? '上架' : '下架'} ${ids.length} 个产品；维度：${supplierId ? `供应商#${supplierId}` : ''}${supplierId && brand ? ' + ' : ''}${brand ? `品牌 ${brand}` : ''}`,
    });
    return { sale_status: next, affected: ids.length, scope: { supplier_id: supplierId, brand: brand || null } };
  });
}

/**
 * 批量维护启用状态：按供应商维度或品牌维度，对物料产品批量启用/停用。
 * 归属产品管理模块。
 */
async function batchSetStatus(db, body = {}, user = {}) {
  const next = str(body.status, { max: 20 }) || '';
  if (!STATUS_ENUM.includes(next)) badRequest('invalid_status');
  const supplierId = body.supplier_id === undefined || body.supplier_id === null || body.supplier_id === ''
    ? null : Number(body.supplier_id);
  const brand = body.brand === undefined || body.brand === null ? '' : String(body.brand).trim();
  if (supplierId !== null && (!Number.isInteger(supplierId) || supplierId < 1)) badRequest('invalid_supplier_id');
  if (!supplierId && !brand) badRequest('batch_scope_required');
  const where = ["p.product_type = 'material'", 'p.status <> ?'];
  const params = [next];
  if (supplierId) { where.push('p.supplier_id = ?'); params.push(supplierId); }
  if (brand) { where.push('p.brand = ?'); params.push(brand); }
  const actor = { id: user && user.id, name: user && user.name };
  return withTransaction(db, async (conn) => {
    const [rows] = await conn.query(
      `SELECT p.id FROM products p WHERE ${where.join(' AND ')}`, params
    );
    if (!rows.length) return { status: next, affected: 0, scope: { supplier_id: supplierId, brand: brand || null } };
    const ids = rows.map((row) => Number(row.id));
    await conn.query('UPDATE products SET status = ? WHERE id IN (?)', [next, ids]);
    await record(conn, {
      module: 'pdm',
      entity: 'product',
      entityId: ids[0],
      action: next === 'active' ? 'batch_activate' : 'batch_deactivate',
      actor,
      before: { status: next === 'active' ? 'inactive' : 'active' },
      after: { status: next },
      remark: `批量${next === 'active' ? '启用' : '停用'} ${ids.length} 个产品；维度：${supplierId ? `供应商#${supplierId}` : ''}${supplierId && brand ? ' + ' : ''}${brand ? `品牌 ${brand}` : ''}`,
    });
    return { status: next, affected: ids.length, scope: { supplier_id: supplierId, brand: brand || null } };
  });
}

// 产品删除阻断：按引用来源归类，并补充可供管理员定位业务数据的摘要信息
const PRODUCT_DELETE_BLOCKER_KINDS = {
  'stocks.product_id': 'stock',
  'stock_movements.product_id': 'stock_movement',
  'sales_order_items.product_id': 'sales_order',
  'material_issue_items.product_id': 'material_issue',
  'product_bom_items.component_product_id': 'bom_component',
  'supplier_price_requests.product_id': 'supplier_price_request',
  'electrical_quote_items.product_id': 'electrical_quote',
  'structural_quote_items.product_id': 'structural_quote',
  'project_assembly_tasks.box_product_id': 'assembly_task',
  'project_solution_confirmations.product_id': 'solution_confirmation',
  'surveys.ac_cable_product_id': 'survey_cable',
  'surveys.dc_cable_product_id': 'survey_cable',
};

const PRODUCT_DELETE_BLOCKER_INFO = {
  async stock(db, id) {
    const [rows] = await db.query(
      `SELECT s.qty, s.store_id, st.name AS store_name, p.unit
       FROM stocks s
       LEFT JOIN stores st ON st.id = s.store_id
       LEFT JOIN products p ON p.id = s.product_id
       WHERE s.product_id = ? ORDER BY s.id`,
      [id]
    );
    return {
      count: rows.length,
      refs: rows.map((row) => ({
        store: row.store_name || `#${row.store_id}`,
        qty: Number(row.qty) || 0,
        unit: row.unit || '',
      })),
    };
  },
  async stock_movement(db, id) {
    const [rows] = await db.query(
      `SELECT COALESCE(st.name, CONCAT('#', m.store_id)) AS store, COUNT(*) AS total
       FROM stock_movements m
       LEFT JOIN stores st ON st.id = m.store_id
       WHERE m.product_id = ?
       GROUP BY m.store_id, st.name ORDER BY total DESC`,
      [id]
    );
    return {
      count: rows.reduce((sum, row) => sum + Number(row.total || 0), 0),
      refs: rows.slice(0, 5).map((row) => ({ store: row.store, count: Number(row.total) || 0 })),
    };
  },
  async sales_order(db, id) {
    const [[{ total }]] = await db.query(
      'SELECT COUNT(DISTINCT order_id) AS total FROM sales_order_items WHERE product_id = ?', [id]
    );
    const [rows] = await db.query(
      `SELECT DISTINCT o.id, o.order_no
       FROM sales_order_items i JOIN sales_orders o ON o.id = i.order_id
       WHERE i.product_id = ? ORDER BY o.id DESC LIMIT 5`,
      [id]
    );
    return { count: Number(total) || 0, refs: rows.map((row) => ({ order_no: row.order_no })) };
  },
  async material_issue(db, id) {
    const [[{ total }]] = await db.query(
      'SELECT COUNT(DISTINCT issue_id) AS total FROM material_issue_items WHERE product_id = ?', [id]
    );
    const [rows] = await db.query(
      `SELECT DISTINCT mi.id, mi.issue_no, mi.status
       FROM material_issue_items i JOIN material_issues mi ON mi.id = i.issue_id
       WHERE i.product_id = ? ORDER BY mi.id DESC LIMIT 5`,
      [id]
    );
    return {
      count: Number(total) || 0,
      refs: rows.map((row) => ({ issue_no: row.issue_no, status: row.status })),
    };
  },
  async bom_component(db, id) {
    const [[{ total }]] = await db.query(
      'SELECT COUNT(DISTINCT parent_product_id) AS total FROM product_bom_items WHERE component_product_id = ?',
      [id]
    );
    const [rows] = await db.query(
      `SELECT DISTINCT p.id, p.code, p.name, p.product_type
       FROM product_bom_items b JOIN products p ON p.id = b.parent_product_id
       WHERE b.component_product_id = ? ORDER BY p.id DESC LIMIT 5`,
      [id]
    );
    return {
      count: Number(total) || 0,
      refs: rows.map((row) => ({ code: row.code, name: row.name, product_type: row.product_type })),
    };
  },
  async supplier_price_request(db, id) {
    const [[{ total }]] = await db.query(
      'SELECT COUNT(*) AS total FROM supplier_price_requests WHERE product_id = ?', [id]
    );
    return { count: Number(total) || 0, refs: [] };
  },
  async electrical_quote(db, id) {
    const [[{ total }]] = await db.query(
      `SELECT COUNT(DISTINCT p.id) AS total
       FROM electrical_quote_items i
       JOIN electrical_quotes q ON q.id = i.electrical_quote_id
       JOIN projects p ON p.id = q.project_id
       WHERE i.product_id = ?`,
      [id]
    );
    const [rows] = await db.query(
      `SELECT DISTINCT p.id, p.project_no
       FROM electrical_quote_items i
       JOIN electrical_quotes q ON q.id = i.electrical_quote_id
       JOIN projects p ON p.id = q.project_id
       WHERE i.product_id = ? ORDER BY p.id DESC LIMIT 5`,
      [id]
    );
    return { count: Number(total) || 0, refs: rows.map((row) => ({ project_no: row.project_no })) };
  },
  async structural_quote(db, id) {
    const [[{ total }]] = await db.query(
      `SELECT COUNT(DISTINCT p.id) AS total
       FROM structural_quote_items i
       JOIN structural_quotes q ON q.id = i.structural_quote_id
       JOIN projects p ON p.id = q.project_id
       WHERE i.product_id = ?`,
      [id]
    );
    const [rows] = await db.query(
      `SELECT DISTINCT p.id, p.project_no
       FROM structural_quote_items i
       JOIN structural_quotes q ON q.id = i.structural_quote_id
       JOIN projects p ON p.id = q.project_id
       WHERE i.product_id = ? ORDER BY p.id DESC LIMIT 5`,
      [id]
    );
    return { count: Number(total) || 0, refs: rows.map((row) => ({ project_no: row.project_no })) };
  },
  async assembly_task(db, id) {
    const [[{ total }]] = await db.query(
      `SELECT COUNT(DISTINCT p.id) AS total
       FROM project_assembly_tasks t JOIN projects p ON p.id = t.project_id
       WHERE t.box_product_id = ?`,
      [id]
    );
    const [rows] = await db.query(
      `SELECT DISTINCT p.id, p.project_no
       FROM project_assembly_tasks t JOIN projects p ON p.id = t.project_id
       WHERE t.box_product_id = ? ORDER BY p.id DESC LIMIT 5`,
      [id]
    );
    return { count: Number(total) || 0, refs: rows.map((row) => ({ project_no: row.project_no })) };
  },
  async solution_confirmation(db, id) {
    const [[{ total }]] = await db.query(
      `SELECT COUNT(DISTINCT p.id) AS total
       FROM project_solution_confirmations c JOIN projects p ON p.id = c.project_id
       WHERE c.product_id = ?`,
      [id]
    );
    const [rows] = await db.query(
      `SELECT DISTINCT p.id, p.project_no
       FROM project_solution_confirmations c JOIN projects p ON p.id = c.project_id
       WHERE c.product_id = ? ORDER BY p.id DESC LIMIT 5`,
      [id]
    );
    return { count: Number(total) || 0, refs: rows.map((row) => ({ project_no: row.project_no })) };
  },
  async survey_cable(db, id) {
    const [[{ total }]] = await db.query(
      `SELECT COUNT(DISTINCT p.id) AS total
       FROM surveys s JOIN projects p ON p.id = s.project_id
       WHERE s.ac_cable_product_id = ? OR s.dc_cable_product_id = ?`,
      [id, id]
    );
    const [rows] = await db.query(
      `SELECT DISTINCT p.id, p.project_no
       FROM surveys s JOIN projects p ON p.id = s.project_id
       WHERE s.ac_cable_product_id = ? OR s.dc_cable_product_id = ?
       ORDER BY p.id DESC LIMIT 5`,
      [id, id]
    );
    return { count: Number(total) || 0, refs: rows.map((row) => ({ project_no: row.project_no })) };
  },
};

/**
 * 扫描库内所有业务表对产品的引用，返回带业务摘要的阻断项：
 * [{ table, column, kind, count, refs }]，供前端展示不能删除的原因与前提条件。
 */
async function collectProductDeleteBlockers(db, id) {
  const [columns] = await db.query(
    `SELECT table_name AS tbl, column_name AS col
     FROM information_schema.columns
     WHERE table_schema = DATABASE() AND column_name LIKE '%product_id'`
  );
  const ownBomColumn = 'product_bom_items.parent_product_id';
  const blockers = [];
  const resolvedKinds = new Set();
  for (const { tbl, col } of columns) {
    if (`${tbl}.${col}` === ownBomColumn) continue;
    // 上架申请、EAV 参数值随产品一并删除，不作为引用阻断
    if (tbl === 'package_publish_requests') continue;
    if (tbl === 'product_parameter_values') continue;
    const kind = PRODUCT_DELETE_BLOCKER_KINDS[`${tbl}.${col}`] || null;
    if (kind && resolvedKinds.has(kind)) continue;
    const [[{ total }]] = await db.query(
      `SELECT COUNT(*) AS total FROM \`${tbl}\` WHERE \`${col}\` = ?`, [id]
    );
    if (!Number(total)) continue;
    if (kind) {
      resolvedKinds.add(kind);
      const info = await PRODUCT_DELETE_BLOCKER_INFO[kind](db, id);
      if (info && info.count > 0) {
        blockers.push({ table: tbl, column: col, kind, count: info.count, refs: info.refs || [] });
      }
    } else {
      blockers.push({ table: tbl, column: col, kind: 'generic', count: Number(total), refs: [] });
    }
  }
  return blockers;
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

  const blockers = await collectProductDeleteBlockers(db, id);
  if (blockers.length) {
    fail('product_in_use', 409, {
      tables: [...new Set(blockers.map((item) => item.table))],
      blockers,
    });
  }

  await withTransaction(db, async (conn) => {
    await conn.query('DELETE FROM product_bom_items WHERE parent_product_id = ?', [id]);
    await conn.query('DELETE FROM package_publish_requests WHERE product_id = ?', [id]);
    await conn.query('DELETE FROM product_parameter_values WHERE product_id = ?', [id]);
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
    "UPDATE products SET package_status = 'on_sale', status = 'active', sale_status = 'on_sale' WHERE id = ?", [product.id]
  );
  await record(conn, {
    module: 'pdm', entity: 'product', entityId: product.id, action,
    actor: { id: user.id, name: user.name },
    before: { package_status: product.package_status },
    after: { package_status: 'on_sale', status: 'active', sale_status: 'on_sale' },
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
        "UPDATE products SET package_status = 'void', status = 'inactive', sale_status = 'off_sale' WHERE id = ?", [id]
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
      "UPDATE products SET package_status = 'draft', status = 'inactive', sale_status = 'off_sale' WHERE id = ?", [id]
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
      `SELECT ${BOM_COMPONENT_SELECT}
       FROM product_bom_items b JOIN products c ON c.id = b.component_product_id
       WHERE b.bom_type = 'sales' AND b.parent_product_id IN (${ids.map(() => '?').join(',')})
       ORDER BY b.sort_order, b.id`,
      ids
    );
    for (const row of rows) {
      row.spec_json = parseJson(row.spec_json, null);
      const ownLines = lines.filter((line) => Number(line.parent_product_id) === Number(row.id));
      const priced = await priceLines(db, ownLines);
      applyPackagePricing(row, priced.lines);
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

  let leaves = [];
  for (const line of product.components) {
    const type = line.component_product_type;
    const lineQty = Number(line.qty);
    if (type === 'combination') {
      const expanded = await expandComboLines(db, [{
        product_id: Number(line.component_product_id),
        product_type: type,
        code: line.component_code,
        name: line.component_name,
        unit: line.component_unit,
        qty: lineQty,
        sale_price: Number(line.unit_price || line.component_sale_price),
        cost_price: Number(line.cost_price || line.component_cost_price),
      }]);
      leaves.push(...expanded);
    } else if (type === 'service_package') {
      for (const service of line.service_members || []) {
        leaves.push({
          product_id: Number(service.product_id),
          code: service.product_code,
          name: service.product_name,
          unit: service.unit,
          product_type: 'service',
          qty: Math.round(lineQty * Number(service.qty || 1) * 1000) / 1000,
          sale_price: Number(service.unit_price || 0),
          cost_price: 0,
        });
      }
    } else {
      leaves.push({
        product_id: Number(line.component_product_id),
        code: line.component_code,
        name: line.component_name,
        unit: line.component_unit,
        product_type: type,
        qty: lineQty,
        sale_price: Number(line.unit_price || line.component_sale_price),
        cost_price: Number(line.cost_price || line.component_cost_price),
      });
    }
  }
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
    const lines = await loadBomComponentLines(db, 'sales', packageIds);
    const servicePackageIds = [...new Set(lines
      .filter((line) => line.component_product_type === 'service_package')
      .map((line) => Number(line.component_product_id)))];
    const serviceMembers = await loadServiceMembersMap(db, servicePackageIds);
    for (const line of lines) {
      const key = Number(line.parent_product_id);
      if (!map.has(key)) map.set(key, []);
      const type = line.component_product_type;
      const lineQty = Number(line.qty);
      if (type === 'service_package') {
        for (const service of serviceMembers.get(Number(line.component_product_id)) || []) {
          map.get(key).push({
            product_id: Number(service.id),
            product_code: service.code,
            product_name: service.name,
            unit: service.unit,
            product_type: 'service',
            qty: Math.round(lineQty * Number(service.member_qty || 1) * 1000) / 1000,
          });
        }
        continue;
      }
      const leaves = await expandComboLines(db, [{
        product_id: Number(line.component_product_id),
        product_type: type,
        code: line.component_code,
        name: line.component_name,
        unit: line.component_unit,
        qty: lineQty,
        sale_price: Number(line.component_sale_price),
        cost_price: Number(line.component_cost_price),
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

// ---------------------------------------------------------------------------
// 服务包（仅系统管理员维护，销售/店长可查看）与套餐预览/项目套餐解析
// ---------------------------------------------------------------------------
function standardLineFromProduct(product, qty) {
  return {
    component_product_id: Number(product.id),
    qty: Number(qty),
    component_code: product.code,
    component_name: product.name,
    component_unit: product.unit,
    component_category: product.category,
    component_product_type: product.product_type,
    component_cost_price: roundMoney(product.cost_price || 0),
    component_sale_price: roundMoney(product.sale_price || 0),
    component_service_description: product.service_description || null,
    component_service_pricing_mode: product.service_pricing_mode || 'fixed',
    component_service_ratio_module: Number(product.service_ratio_module || 0),
    component_service_ratio_inverter: Number(product.service_ratio_inverter || 0),
    component_service_ratio_battery: Number(product.service_ratio_battery || 0),
    component_service_package_pricing_mode: product.service_package_pricing_mode || 'auto',
  };
}

async function buildInputLines(db, items, { allowPackage = false } = {}) {
  const list = Array.isArray(items) ? items : [];
  if (!list.length) badRequest('bom_items_required');
  const normalized = [];
  const seen = new Set();
  for (const item of list) {
    const componentId = Number(item.component_product_id || item.product_id || item.id);
    if (!componentId) badRequest('component_required');
    if (seen.has(componentId)) continue;
    seen.add(componentId);
    const qty = item.qty === undefined || item.qty === null || item.qty === '' ? 1 : Number(item.qty);
    if (!Number.isFinite(qty) || qty <= 0) badRequest('invalid_quantity');
    if (!Number.isInteger(qty)) badRequest('quantity_must_be_integer');
    normalized.push({ componentId, qty });
  }
  const ids = normalized.map((item) => item.componentId);
  const [products] = await db.query(
    `SELECT * FROM products WHERE id IN (${ids.map(() => '?').join(',')})`, ids
  );
  const map = new Map(products.map((row) => [Number(row.id), row]));
  return normalized.map((item) => {
    const product = map.get(item.componentId);
    if (!product) badRequest('component_not_found');
    if (!allowPackage && product.product_type === 'package') badRequest('component_cannot_be_package');
    return standardLineFromProduct(product, item.qty);
  });
}

async function previewPackage(db, body = {}) {
  const lines = await buildInputLines(db, body.lines || [], { allowPackage: false });
  const priced = await priceLines(db, lines);
  return {
    lines: priced.lines,
    total_sale_price: priced.total_sale_price,
    total_cost_price: priced.total_cost_price,
    gross_margin: priced.gross_margin,
    bases: priced.bases,
  };
}

/** 展开套餐报价行为叶子组件快照：组合展开到成员，服务包展开到服务项。 */
function expandProposalComponents(lines) {
  const components = [];
  for (const line of lines) {
    const qty = Number(line.qty) || 0;
    const type = line.component_product_type;
    if (type === 'combination') {
      for (const member of line.component_members || []) {
        components.push({
          product_id: Number(member.product_id),
          product_code: member.product_code,
          product_name: member.product_name,
          product_type: member.product_type || 'material',
          unit: member.unit,
          qty: Math.round(qty * Number(member.qty || 0) * 1000) / 1000,
          unit_price: Number(member.unit_price || 0),
        });
      }
    } else if (type === 'service_package') {
      for (const service of line.service_members || []) {
        components.push({
          product_id: Number(service.product_id),
          product_code: service.product_code,
          product_name: service.product_name,
          product_type: 'service',
          unit: service.unit,
          qty: Math.round(qty * Number(service.qty || 0) * 1000) / 1000,
          unit_price: Number(service.unit_price || 0),
          pricing_mode: service.pricing_mode,
        });
      }
    } else {
      components.push({
        product_id: Number(line.component_product_id),
        product_code: line.component_code,
        product_name: line.component_name,
        product_type: type,
        unit: line.component_unit,
        qty,
        unit_price: Number(line.unit_price || 0),
      });
    }
  }
  return components;
}

/** 解析项目套餐/报价套餐的组件行与实时价格（支持材料、组合、服务、服务包）。 */
async function resolveProposalLines(db, items) {
  const lines = await buildInputLines(db, items, { allowPackage: false });
  for (const line of lines) {
    if (!['material', 'combination', 'service', 'service_package'].includes(line.component_product_type)) {
      badRequest('component_type_not_allowed');
    }
  }
  const priced = await priceLines(db, lines);
  return {
    lines: priced.lines,
    components: expandProposalComponents(priced.lines),
    total_sale_price: priced.total_sale_price,
    total_cost_price: priced.total_cost_price,
    gross_margin: priced.gross_margin,
    bases: priced.bases,
  };
}

async function listServicePackages(db, query = {}, user) {
  const { page, pageSize, offset } = pageParams(query);
  const where = ["p.product_type = 'service_package'"];
  const params = [];
  if (query.status) { where.push('p.status = ?'); params.push(query.status); }
  if (query.keyword) {
    where.push('(p.code LIKE ? OR p.name LIKE ? OR p.name_en LIKE ? OR p.spec LIKE ?)');
    const like = `%${query.keyword}%`;
    params.push(like, like, like, like);
  }
  const clause = `WHERE ${where.join(' AND ')}`;
  const order = sortClause(query, {
    id: 'p.id',
    code: 'p.code',
    name: 'p.name',
    status: 'p.status',
    created_at: 'p.created_at',
  }, 'p.id DESC');
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM products p ${clause}`, params);
  const [rows] = await db.query(
    `SELECT p.* FROM products p ${clause} ${order} LIMIT ? OFFSET ?`,
    [...params, pageSize, offset]
  );
  if (rows.length) {
    const ids = rows.map((row) => Number(row.id));
    const [lines] = await db.query(
      `SELECT ${BOM_COMPONENT_SELECT}
       FROM product_bom_items b JOIN products c ON c.id = b.component_product_id
       WHERE b.bom_type = 'service_package' AND b.parent_product_id IN (${ids.map(() => '?').join(',')})
       ORDER BY b.sort_order, b.id`,
      ids
    );
    for (const row of rows) {
      row.spec_json = parseJson(row.spec_json, null);
      const ownLines = lines.filter((line) => Number(line.parent_product_id) === Number(row.id));
      const priced = await priceLines(db, ownLines);
      const manual = row.service_package_pricing_mode === 'manual';
      row.service_package_pricing_mode = manual ? 'manual' : 'auto';
      row.components = priced.lines;
      row.component_count = ownLines.length;
      row.auto_sale_price = priced.total_sale_price;
      row.sale_price = manual ? roundMoney(row.sale_price || 0) : priced.total_sale_price;
      row.cost_price = priced.total_cost_price;
      row.gross_margin = row.sale_price > 0
        ? roundMoney((row.sale_price - row.cost_price) / row.sale_price * 100)
        : 0;
      row.has_ratio_pricing = !manual && ownLines.some((line) => line.component_product_type === 'service'
        && line.component_service_pricing_mode === 'ratio');
      row.permissions = {
        edit: isAdmin(user),
        delete: isAdmin(user),
      };
    }
  }
  return paged(rows, total, page, pageSize);
}

async function getServicePackage(db, id, user) {
  const product = await rawProduct(db, id);
  if (product.product_type !== 'service_package') badRequest('not_a_service_package');
  const lines = await loadBomComponentLines(db, 'service_package', id);
  const priced = await priceLines(db, lines);
  const manual = product.service_package_pricing_mode === 'manual';
  const salePrice = manual ? roundMoney(product.sale_price || 0) : priced.total_sale_price;
  const bomCost = priced.total_cost_price;
  return {
    ...product,
    spec_json: parseJson(product.spec_json, null),
    service_package_pricing_mode: manual ? 'manual' : 'auto',
    sale_price: salePrice,
    auto_sale_price: priced.total_sale_price,
    bom_cost: bomCost,
    gross_margin: salePrice > 0
      ? roundMoney((salePrice - bomCost) / salePrice * 100)
      : 0,
    margin: salePrice > 0
      ? roundMoney((salePrice - bomCost) / salePrice * 100)
      : 0,
    components: priced.lines,
    component_count: priced.lines.length,
    has_ratio_pricing: !manual && lines.some((line) => line.component_product_type === 'service'
      && line.component_service_pricing_mode === 'ratio'),
    permissions: { edit: isAdmin(user), delete: isAdmin(user) },
  };
}

async function normalizeServicePackageItems(db, items) {
  const list = Array.isArray(items) ? items : [];
  if (!list.length) badRequest('service_package_items_required');
  const normalized = [];
  const seen = new Set();
  for (const item of list) {
    const componentId = Number(item.component_product_id || item.product_id || item.id);
    if (!componentId) badRequest('service_required');
    if (seen.has(componentId)) continue;
    seen.add(componentId);
    const qty = item.qty === undefined || item.qty === null || item.qty === '' ? 1 : Number(item.qty);
    if (!Number.isFinite(qty) || qty <= 0) badRequest('invalid_quantity');
    if (!Number.isInteger(qty)) badRequest('quantity_must_be_integer');
    normalized.push({ componentId, qty, sortOrder: normalized.length });
  }
  const ids = normalized.map((item) => item.componentId);
  const [rows] = await db.query(
    `SELECT id, product_type FROM products WHERE id IN (${ids.map(() => '?').join(',')})`, ids
  );
  const map = new Map(rows.map((row) => [Number(row.id), row]));
  for (const item of normalized) {
    const product = map.get(item.componentId);
    if (!product) badRequest('component_not_found');
    if (product.product_type !== 'service') badRequest('service_item_required');
  }
  return normalized;
}

async function insertServicePackageItems(conn, packageId, items) {
  await conn.query("DELETE FROM product_bom_items WHERE parent_product_id = ? AND bom_type = 'service_package'", [packageId]);
  for (const item of items) {
    await conn.query(
      `INSERT INTO product_bom_items
       (parent_product_id, component_product_id, qty, unit, bom_type, sort_order, remark)
       VALUES (?,?,?,?,?,?,?)`,
      [packageId, item.componentId, item.qty, null, 'service_package', item.sortOrder, null]
    );
  }
}

async function createServicePackage(db, body = {}, user) {
  if (!isAdmin(user)) fail('service_package_maintain_forbidden', 403);
  const name = str(body.name, { required: true, max: 160, field: 'name' });
  const nameEn = str(body.name_en, { max: 160 });
  const nameKm = str(body.name_km, { max: 160 });
  const spec = str(body.spec, { max: 255 });
  const status = STATUS_ENUM.includes(body.status) ? body.status : 'active';
  if (body.service_package_pricing_mode !== undefined
    && !['auto', 'manual'].includes(body.service_package_pricing_mode)) {
    badRequest('invalid_service_package_pricing_mode');
  }
  const pricingMode = body.service_package_pricing_mode === 'manual' ? 'manual' : 'auto';
  let manualPrice = 0;
  if (pricingMode === 'manual') {
    const value = Number(body.sale_price);
    if (body.sale_price === undefined || body.sale_price === null || body.sale_price === ''
      || !Number.isFinite(value) || value < 0) {
      badRequest('invalid_sale_price');
    }
    manualPrice = roundMoney(value);
  }
  const items = await normalizeServicePackageItems(db, body.items || []);
  let minServicePrice = null;
  if (body.min_service_price !== undefined && body.min_service_price !== null && body.min_service_price !== '') {
    const value = Number(body.min_service_price);
    if (!Number.isFinite(value) || value < 0) badRequest('invalid_min_service_price');
    minServicePrice = roundMoney(value);
  }
  const actor = { id: user && user.id, name: user && user.name };
  const id = await withTransaction(db, async (conn) => {
    const code = await nextCode(conn, 'product', 'PRD', { width: 4 });
    const [inserted] = await conn.query(
      `INSERT INTO products
       (code, name, name_en, name_km, product_type, category, unit, spec, sale_price, min_service_price, cost_price,
        gross_margin, status, service_pricing_mode, service_ratio_module, service_ratio_inverter,
        service_ratio_battery, service_package_pricing_mode, created_by, created_by_name, store_id)
       VALUES (?,?,?,?, 'service_package', 'other', 'set', ?, ?, ?, 0, 0, ?, 'fixed', 0, 0, 0, ?, ?, ?, ?)`,
      [code, name, nameEn, nameKm, spec, manualPrice, minServicePrice, status, pricingMode,
        user.id, user.name || null, user.store_id || null]
    );
    await insertServicePackageItems(conn, inserted.insertId, items);
    const pricing = await recalcServicePackagePricing(conn, inserted.insertId);
    const [rows] = await conn.query('SELECT * FROM products WHERE id = ?', [inserted.insertId]);
    await record(conn, {
      module: 'pdm', entity: 'product_service_package', entityId: inserted.insertId,
      action: 'create', actor,
      after: { ...rows[0], items: items.map((item) => ({ product_id: item.componentId, qty: item.qty })), sale_price: pricing.sale_price },
    });
    return inserted.insertId;
  });
  return getServicePackage(db, id, user);
}

async function updateServicePackage(db, id, body = {}, user) {
  if (!isAdmin(user)) fail('service_package_maintain_forbidden', 403);
  const before = await rawProduct(db, id);
  if (before.product_type !== 'service_package') badRequest('not_a_service_package');
  const actor = { id: user && user.id, name: user && user.name };
  const updates = {};
  if (Object.prototype.hasOwnProperty.call(body, 'name')) {
    updates.name = str(body.name, { required: true, max: 160, field: 'name' });
  }
  if (Object.prototype.hasOwnProperty.call(body, 'name_en')) updates.name_en = str(body.name_en, { max: 160 });
  if (Object.prototype.hasOwnProperty.call(body, 'name_km')) updates.name_km = str(body.name_km, { max: 160 });
  if (Object.prototype.hasOwnProperty.call(body, 'spec')) updates.spec = str(body.spec, { max: 255 });
  if (Object.prototype.hasOwnProperty.call(body, 'min_service_price')) {
    if (body.min_service_price === null || body.min_service_price === undefined || body.min_service_price === '') {
      updates.min_service_price = null;
    } else {
      const value = Number(body.min_service_price);
      if (!Number.isFinite(value) || value < 0) badRequest('invalid_min_service_price');
      updates.min_service_price = roundMoney(value);
    }
  }
  if (Object.prototype.hasOwnProperty.call(body, 'status')) {
    if (!STATUS_ENUM.includes(body.status)) badRequest('invalid_status');
    updates.status = body.status;
  }
  const hasMode = Object.prototype.hasOwnProperty.call(body, 'service_package_pricing_mode');
  const hasSalePrice = Object.prototype.hasOwnProperty.call(body, 'sale_price');
  let finalMode = before.service_package_pricing_mode === 'manual' ? 'manual' : 'auto';
  if (hasMode) {
    if (!['auto', 'manual'].includes(body.service_package_pricing_mode)) {
      badRequest('invalid_service_package_pricing_mode');
    }
    finalMode = body.service_package_pricing_mode;
    updates.service_package_pricing_mode = finalMode;
  }
  if (finalMode === 'manual') {
    if (hasSalePrice) {
      const value = Number(body.sale_price);
      if (body.sale_price === null || body.sale_price === '' || !Number.isFinite(value) || value < 0) {
        badRequest('invalid_sale_price');
      }
      updates.sale_price = roundMoney(value);
    } else if (before.service_package_pricing_mode !== 'manual') {
      badRequest('sale_price_required');
    }
    updates.service_package_pricing_mode = 'manual';
  }
  let items = null;
  if (Object.prototype.hasOwnProperty.call(body, 'items')) {
    items = await normalizeServicePackageItems(db, body.items || []);
  }
  if (!Object.keys(updates).length && !items) badRequest('nothing_to_update');
  await withTransaction(db, async (conn) => {
    const columns = Object.keys(updates);
    if (columns.length) {
      await conn.query(
        `UPDATE products SET ${columns.map((c) => `\`${c}\` = ?`).join(', ')} WHERE id = ?`,
        [...columns.map((c) => updates[c]), id]
      );
    }
    if (items) await insertServicePackageItems(conn, id, items);
    const pricing = await recalcServicePackagePricing(conn, id);
    await recalcParentsForComponent(conn, id);
    const [rows] = await conn.query('SELECT * FROM products WHERE id = ?', [id]);
    await record(conn, {
      module: 'pdm', entity: 'product_service_package', entityId: id,
      action: 'update', actor, before,
      after: {
        ...rows[0],
        sale_price: pricing.sale_price,
      },
    });
  });
  return getServicePackage(db, id, user);
}

async function deleteServicePackage(db, id, user) {
  if (!isAdmin(user)) fail('service_package_maintain_forbidden', 403);
  const product = await rawProduct(db, id);
  if (product.product_type !== 'service_package') badRequest('not_a_service_package');
  const [[ref]] = await db.query(
    'SELECT COUNT(*) AS total FROM product_bom_items WHERE component_product_id = ?', [id]
  );
  if (Number(ref.total) > 0) fail('service_package_in_use', 409);
  const actor = { id: user && user.id, name: user && user.name };
  await withTransaction(db, async (conn) => {
    await conn.query('DELETE FROM product_bom_items WHERE parent_product_id = ?', [id]);
    await conn.query('DELETE FROM products WHERE id = ?', [id]);
    await record(conn, {
      module: 'pdm', entity: 'product_service_package', entityId: id,
      action: 'delete', actor, before: product,
    });
  });
  return { id: Number(id), deleted: true };
}

module.exports = {
  listProducts, getProduct, createProduct, updateProduct,
  saveBom, saveCombination, setStatus, setSaleStatus, batchSetSaleStatus, batchSetStatus, deleteProduct,
  runSaleStatusPlanScan, listSaleStatusPlans, cancelSaleStatusPlan,
  listPackages, listCombinations, expandPackage, packageSnapshot,
  requestPublish, reviewPublishRequest, setPackageStatus,
  listServicePackages, getServicePackage, createServicePackage,
  updateServicePackage, deleteServicePackage,
  previewPackage, resolveProposalLines, recalcParentsForComponent,
  buildInputLines, priceLines, calcServicePrice, computeBases,
};
