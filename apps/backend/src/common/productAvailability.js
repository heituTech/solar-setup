'use strict';

/**
 * 全局统一的产品可售性（在售/启用）校验规则。
 *
 * 业务管控：产品状态为「已下架(sale_status=off_sale)」或「已停用(status=inactive)」时，
 * 普通销售人员在门店开单、项目工单报价/领料等环节默认不可选择添加。
 *
 * 例外机制：仅管理员(admin)可在前端手动触发显示并添加此类产品，
 * 操作全程留痕（audit_logs），便于审计回溯。
 *
 * 历史单据不受影响：已开单/已报价的明细快照在落库时已固化编码、名称、价格，
 * 后续产品下架/停用不影响历史单据的查看与编辑。
 */

/** 可售状态判定：在售且启用 */
function isProductSellable(product) {
  if (!product) return false;
  return product.sale_status === 'on_sale' && product.status === 'active';
}

/** 是否拥有绕过已下架/停用产品的特殊权限（当前 = 系统管理员） */
function canBypassInactive(user) {
  return Boolean(user) && user.role === 'admin';
}

/**
 * 校验单个产品是否处于「已下架或已停用」状态，返回描述对象。
 * - 若产品在售且启用，返回 { blocked: false }。
 * - 若产品已下架/停用，返回 { blocked: true, reason: 'off_sale'|'inactive' }。
 *
 * 本函数不直接抛错，由调用方在合适时机（进入事务后）统一处理拦截与留痕。
 */
function inspectProduct(product) {
  if (!product) return { blocked: true, reason: 'missing' };
  if (product.sale_status === 'off_sale') return { blocked: true, reason: 'off_sale' };
  if (product.status === 'inactive') return { blocked: true, reason: 'inactive' };
  return { blocked: false, reason: null };
}

/**
 * 对一批产品做可售性校验。
 * 返回 { sellable: [...], blocked: [{ product, reason, allowBypass }] }
 * 其中 allowBypass 表示当前用户是否有权绕过该受限产品。
 */
function inspectBatch(products, user) {
  const sellable = [];
  const blocked = [];
  const allowBypass = canBypassInactive(user);
  for (const product of products) {
    const result = inspectProduct(product);
    if (result.blocked) {
      blocked.push({ product, reason: result.reason, allowBypass });
    } else {
      sellable.push(product);
    }
  }
  return { sellable, blocked, allowBypass };
}

/**
 * 在事务内写入一条「管理员绕过已下架/停用产品」的留痕审计。
 * 调用方须保证已通过 inspectBatch 确认当前用户是 admin。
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
    action: 'bypass_inactive_product',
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
  canBypassInactive,
  inspectProduct,
  inspectBatch,
  recordBypass,
};
