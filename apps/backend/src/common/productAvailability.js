'use strict';

/**
 * 全局统一的产品可售性（在售/启用）校验规则。
 *
 * 核心规则（销售系统全局）：
 * - 停用产品（status=inactive）：在销售系统所有场景完全不可见、不可添加，
 *   对所有用户（含管理员）一律拒绝，无任何例外入口。
 * - 已下架产品（sale_status=off_sale）：普通销售不可选；仅管理员(admin)可在特殊
 *   场景手动选用（保留「是否上架」作为唯一产品状态筛选维度），操作全程留痕。
 *
 * 历史单据不受影响：已开单/已报价的明细快照在落库时已固化编码、名称、价格，
 * 后续产品下架/停用不影响历史单据的查看与编辑。
 */

/** 可售状态判定：在售且启用 */
function isProductSellable(product) {
  if (!product) return false;
  return product.sale_status === 'on_sale' && product.status === 'active';
}

/** 是否可绕过「已下架」限制（当前 = 系统管理员）。停用产品不适用绕过。 */
function canBypassOffSale(user) {
  return Boolean(user) && user.role === 'admin';
}

/**
 * 校验单个产品是否处于「已下架或已停用」状态，返回描述对象。
 * - 在售且启用：{ blocked: false }
 * - 已下架：{ blocked: true, reason: 'off_sale', hard: false }（管理员可绕过）
 * - 已停用：{ blocked: true, reason: 'inactive', hard: true }（任何人不可绕过）
 */
function inspectProduct(product) {
  if (!product) return { blocked: true, reason: 'missing', hard: true };
  if (product.status === 'inactive') {
    return { blocked: true, reason: 'inactive', hard: true };
  }
  if (product.sale_status === 'off_sale') {
    return { blocked: true, reason: 'off_sale', hard: false };
  }
  return { blocked: false, reason: null, hard: false };
}

/**
 * 对一批产品做可售性校验。
 * 返回 { sellable, blocked, hardBlocked, bypassableBlocked }：
 * - hardBlocked：停用产品，任何人一律拒绝（含管理员）
 * - bypassableBlocked：已下架产品，仅管理员可绕过
 */
function inspectBatch(products, user) {
  const sellable = [];
  const blocked = [];
  const hardBlocked = [];
  const bypassableBlocked = [];
  const allowBypass = canBypassOffSale(user);
  for (const product of products) {
    const result = inspectProduct(product);
    if (!result.blocked) {
      sellable.push(product);
      continue;
    }
    const entry = { product, reason: result.reason, hard: result.hard, allowBypass: result.hard ? false : allowBypass };
    blocked.push(entry);
    if (result.hard) hardBlocked.push(entry);
    else bypassableBlocked.push(entry);
  }
  return { sellable, blocked, hardBlocked, bypassableBlocked, allowBypass };
}

/**
 * 在事务内写入一条「管理员绕过已下架产品」的留痕审计。
 * （停用产品不存在绕过，因此无对应留痕）
 */
async function recordBypass(conn, product, opts) {
  const { record } = require('./audit');
  const {
    user = {}, context = 'business', entityId = 0, entityType = 'product',
  } = opts || {};
  await record(conn, {
    module: 'product',
    entity: entityType,
    entityId: Number(entityId) || 0,
    action: 'bypass_offsale_product',
    actor: { id: user.id, name: user.name },
    after: {
      context,
      product_id: Number(product.id),
      product_code: product.code,
      product_name: product.name,
      product_type: product.product_type,
      sale_status: product.sale_status,
      status: product.status,
    },
  });
}

module.exports = {
  isProductSellable,
  canBypassOffSale,
  inspectProduct,
  inspectBatch,
  recordBypass,
};
