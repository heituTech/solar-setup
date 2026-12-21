// 产品主数据物料分类标签：主材 / 电气辅材 / 结构材料
export const MATERIAL_TAGS = [
  { value: 'main_material', label: '主材' },
  { value: 'electrical_auxiliary', label: '电气辅材' },
  { value: 'structural_material', label: '结构材料' },
];

// 各业务角色录入物料时仅展示对应分类的物料
export const ROLE_MATERIAL_TAG = {
  store_manager: 'main_material',
  store_clerk: 'main_material',
  electrical_engineer: 'electrical_auxiliary',
  structural_engineer: 'structural_material',
};

export function materialTagLabel(value) {
  const matched = MATERIAL_TAGS.find((item) => item.value === value);
  return matched ? matched.label : '-';
}

export function materialTagForRole(role) {
  return ROLE_MATERIAL_TAG[role] || '';
}

export function filterProductsByTag(products, tag) {
  const list = products || [];
  if (!tag) return list;
  return list.filter((item) => item.material_tag === tag);
}

export function filterProductsByRole(products, role) {
  return filterProductsByTag(products, materialTagForRole(role));
}
