import { t } from '@/i18n';

// 各模块产品/服务选择区域统一使用的类型文案、标签颜色与选中项展示格式
export const PRODUCT_SELECTION_TYPE_LABELS = {
  material: '产品',
  service: '服务',
  package: '套餐',
  combination: '产品组合',
  service_package: '服务包',
  project_package: '项目套餐',
};

// 统一分类展示顺序：产品、产品组合、服务、服务包、套餐
export const PRODUCT_SELECTION_GROUPS = [
  { key: 'material', label: '产品' },
  { key: 'combination', label: '产品组合' },
  { key: 'service', label: '服务' },
  { key: 'service_package', label: '服务包' },
  { key: 'package', label: '套餐' },
];

export function normalizeProductSelectionType(type) {
  if (type === 'package' || type === 'project_package') return 'package';
  if (type === 'service_package') return 'service_package';
  if (type === 'combination') return 'combination';
  if (type === 'service') return 'service';
  return 'material';
}

export function productSelectionTypeLabel(type) {
  return t(PRODUCT_SELECTION_TYPE_LABELS[type] || '产品');
}

export function productSelectionTypeTagType(type) {
  if (type === 'package' || type === 'project_package') return 'warning';
  if (type === 'service' || type === 'service_package') return 'success';
  return 'info';
}

/** 统一选中项展示格式：编码 名称（单位），服务不展示单位 */
export function formatProductSelectionLabel(product) {
  if (!product) return '';
  const code = product.product_code ?? product.code ?? product.component_code ?? '';
  const name = product.product_name ?? product.name ?? product.component_name ?? '';
  const type = product.product_type || product.item_type || product.component_product_type || 'material';
  const unit = product.unit || product.component_unit || '';
  const base = `${code} ${name}`.trim();
  if (!base) return '';
  if (type === 'service' || !unit) return base;
  return `${base}（${unit}）`;
}
