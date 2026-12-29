/**
 * 产品组合（combination）子项前端实时校验。
 *
 * 设计目的：订单创建选择产品组合时，在前端遍历组合 BOM 的每一个子产品，
 * 一次性判定「启用状态 / 在售状态 / 采购属性可采购」，不发起任何逐子项接口请求。
 * 数据来源为 GET /pdm/products/:id 返回的 components（后端 BOM_COMPONENT_SELECT
 * 已附带 component_status / component_sale_status / component_can_purchase）。
 *
 * 口径与后端 common/productAvailability.js 保持一致：
 *  - status !== 'active'                → inactive（已停用，任何场景不可选）
 *  - sale_status !== 'on_sale'          → off_sale（已下架/停售）
 *  - component_can_purchase === 0        → not_purchasable（采购属性关闭可采购）
 *
 * 空值/旧数据兼容：状态字段缺失时不臆造违规（视为该维度未提供），仅在字段明确为异常值时报错。
 */

export const COMBO_ISSUE_CODES = {
  INACTIVE: 'inactive',
  OFF_SALE: 'off_sale',
  NOT_PURCHASABLE: 'not_purchasable',
  EMPTY_BOM: 'empty_bom',
};

/**
 * 校验单个 BOM 子项。
 * @param {object} component getProduct().components[] 中的一行
 * @param {(key:string, vars?:object)=>string} [translate] 可选 i18n 函数
 * @returns {{valid:boolean, reasons:Array<{code:string,message:string}>}}
 */
export function validateComboComponent(component, translate) {
  const t = typeof translate === 'function'
    ? translate
    : (key) => key;
  const reasons = [];
  if (!component || typeof component !== 'object') {
    return {
      valid: false,
      reasons: [{ code: COMBO_ISSUE_CODES.INACTIVE, message: t('子产品数据缺失') }],
    };
  }
  const status = component.component_status ?? component.status;
  const saleStatus = component.component_sale_status ?? component.sale_status;
  const canPurchaseRaw = component.component_can_purchase ?? component.can_purchase;

  if (status !== undefined && status !== null && status !== '' && status !== 'active') {
    reasons.push({ code: COMBO_ISSUE_CODES.INACTIVE, message: t('产品已停用') });
  }
  if (saleStatus !== undefined && saleStatus !== null && saleStatus !== '' && saleStatus !== 'on_sale') {
    reasons.push({ code: COMBO_ISSUE_CODES.OFF_SALE, message: t('已下架或停售') });
  }
  // 采购属性缺省按默认可采购（COALESCE=1）；仅显式为 0/false/'0' 时拦截
  if (canPurchaseRaw !== undefined && canPurchaseRaw !== null && canPurchaseRaw !== '') {
    const canPurchase = canPurchaseRaw === true || canPurchaseRaw === 1 || canPurchaseRaw === '1';
    if (!canPurchase) {
      reasons.push({ code: COMBO_ISSUE_CODES.NOT_PURCHASABLE, message: t('采购属性标记为不可采购') });
    }
  }
  return { valid: reasons.length === 0, reasons };
}

/**
 * 校验整个产品组合详情。
 * @param {object} detail GET /pdm/products/:id 的组合详情
 * @param {(key:string, vars?:object)=>string} [translate]
 * @returns {{valid:boolean, checked:number, errors:Array<{product_id:?,name:string,code:string,reasons:Array}>}}
 */
export function validateCombinationDetail(detail, translate) {
  const t = typeof translate === 'function' ? translate : (key) => key;
  const components = detail && Array.isArray(detail.components) ? detail.components : [];
  const errors = [];

  if (detail && detail.product_type && detail.product_type !== 'combination') {
    // 非组合类型（套餐/服务组合等）不属于本校验范围，直接放行，避免误伤
    return { valid: true, checked: 0, errors: [], skipped: true };
  }
  if (!components.length) {
    return {
      valid: false,
      checked: 0,
      errors: [{
        product_id: detail?.id ?? null,
        name: detail?.name || t('产品组合'),
        code: detail?.code || '',
        reasons: [{ code: COMBO_ISSUE_CODES.EMPTY_BOM, message: t('组合缺少子项明细，无法开单') }],
      }],
    };
  }

  components.forEach((component) => {
    const result = validateComboComponent(component, t);
    if (!result.valid) {
      errors.push({
        product_id: component.component_product_id ?? component.product_id ?? null,
        name: component.component_name || component.product_name || t('未命名子产品'),
        code: component.component_code || component.product_code || '',
        reasons: result.reasons,
      });
    }
  });

  return { valid: errors.length === 0, checked: components.length, errors };
}

/**
 * 将错误列表格式化为单行摘要（用于 ElMessage 提示）。
 * @param {{errors:Array}} result validateCombinationDetail 的返回
 * @param {number} [maxNames=3]
 * @returns {string}
 */
export function formatComboErrorSummary(result, maxNames = 3) {
  const errors = result?.errors || [];
  if (!errors.length) return '';
  const names = errors.slice(0, maxNames)
    .map((item) => `「${item.code ? `${item.code} ` : ''}${item.name}」`)
    .join('、');
  const rest = errors.length > maxNames ? ` 等 ${errors.length} 个子产品` : '';
  const firstReason = errors[0]?.reasons?.[0]?.message || '';
  return `${names}${rest}${firstReason ? `：${firstReason}` : ''}`;
}
