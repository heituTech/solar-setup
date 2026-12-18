// 产品选择器默认分类：按 逆变器 → 光伏板 → 电池 的顺序补齐未选分类
// 门店开单、项目报价、产品主数据中的套餐组件选择共用此逻辑
export const DEFAULT_CATEGORY_ORDER = ['inverter', 'module', 'battery'];

// 明细行本身可能是组合/套餐，展开后的组件分类同样计入已选
export function categoriesOf(item) {
  if (!item) return [];
  const list = [item.category || item.product_category];
  if (Array.isArray(item.components)) {
    for (const line of item.components) list.push(line.component_category || line.category);
  }
  return list.filter(Boolean);
}

/** 返回本次打开选择器时应默认筛选的分类；三类都已选过返回空串表示不加分类条件。 */
export function defaultCategoryFor(items) {
  const picked = new Set((items || []).flatMap(categoriesOf));
  return DEFAULT_CATEGORY_ORDER.find((category) => !picked.has(category)) || '';
}
