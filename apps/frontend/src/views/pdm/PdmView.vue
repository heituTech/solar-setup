<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { Close } from '@element-plus/icons-vue';
import { get, post, patch, put, del } from '@/api/client';
import { money } from '@/utils/format';
import { DEFAULT_GROSS_MARGIN } from '@/utils/pricing';
import { defaultCategoryFor } from '@/utils/pickerCategory';
import { MATERIAL_TAGS, materialTagLabel } from '@/utils/materialCategory';
import { MATERIAL_SPEC_COLUMNS } from '@/utils/productSpecColumns';
import { downloadPackagePdf } from '@/utils/packagePdf';
import { t } from '@/i18n';
import { useAuthStore } from '@/stores/auth';
import ScrollTable from '@/components/ScrollTable.vue';
import PackageSimulator from '@/components/PackageSimulator.vue';
import ProductPicker from '@/components/ProductPicker.vue';
import SelectPopupButton from '@/components/SelectPopupButton.vue';

const auth = useAuthStore();
const router = useRouter();
// 产品主数据维护仅系统管理员；店长/店员只读查看，且接口层已对非管理员隐藏成本
const canMaintain = computed(() => auth.role === 'admin');
// 套餐：门店角色可自建模拟套餐（仅本人可见），上架需店长审批
const canMaintainPackages = computed(() => ['admin', 'store_manager', 'store_clerk'].includes(auth.role));

const active = ref('products');
const options = ref({ suppliers: [], product_categories: [], products: [] });

const productTableRef = ref(null);
const packageTableRef = ref(null);
const productState = reactive({ keyword: '', category: '', material_tag: '', status: '', sale_status: '' });
const packageState = reactive({ keyword: '', package_status: '' });

const categoryLabel = (value) => (options.value.product_categories.find((item) => item.value === value) || {}).label || value;
// 产品主数据查询列表：按筛选分类展示与产品选择器一致的专属规格列
const productSpecColumns = computed(() => (active.value === 'products'
  ? (MATERIAL_SPEC_COLUMNS[productState.category] || []) : []));
const componentProducts = computed(() => (options.value.products || []).filter((item) => item.product_type !== 'package'));
const supplierName = (id) => (options.value.suppliers.find((item) => item.id === id) || {}).name || '-';

async function loadOptions() { options.value = await get('/master/options'); }

function fetchProducts({ page, page_size, sort_by, sort_order }) {
  const query = new URLSearchParams({ page, page_size });
  // 产品与服务中心分页签展示，类型由当前页签固定
  query.set('product_type', active.value === 'services' ? 'service' : 'material');
  if (productState.keyword) query.set('keyword', productState.keyword);
  if (active.value === 'products' && productState.category) query.set('category', productState.category);
  if (active.value === 'products' && productState.material_tag) query.set('material_tag', productState.material_tag);
  if (productState.status) query.set('status', productState.status);
  if (productState.sale_status) query.set('sale_status', productState.sale_status);
  if (sort_by && sort_order) { query.set('sort_by', sort_by); query.set('sort_order', sort_order); }
  return get(`/pdm/products?${query.toString()}`);
}

function fetchPackages({ page, page_size, sort_by, sort_order }) {
  const query = new URLSearchParams({ page, page_size });
  if (packageState.keyword) query.set('keyword', packageState.keyword);
  if (packageState.package_status) query.set('package_status', packageState.package_status);
  if (sort_by && sort_order) { query.set('sort_by', sort_by); query.set('sort_order', sort_order); }
  return get(`/pdm/packages?${query.toString()}`);
}

function loadProducts() { productTableRef.value?.reload(); }
function loadPackages() { packageTableRef.value?.reload(); }

// ---------------- 产品物料 ----------------
const productDialog = ref(false);
const productEditingId = ref(null);
const productForm = ref({});
const specForm = ref({});
const parameterTemplate = ref([]);
const parameterTemplateLoading = ref(false);
let parameterTemplateRequestSeq = 0;
// 规格参数完全由品类参数模板驱动：仅展示当前品类绑定的允许参数
const specFields = computed(() => parameterTemplate.value.filter((field) => field.status === 'active'));

function fieldRules(field) {
  return field && field.validation_rules && typeof field.validation_rules === 'object'
    ? field.validation_rules : {};
}
function fieldRule(field, key) {
  const rules = fieldRules(field);
  return rules[key] === undefined || rules[key] === null || rules[key] === '' ? undefined : rules[key];
}
function fieldOptions(field) {
  const options = fieldRules(field).options;
  if (!Array.isArray(options)) return [];
  return options.map((item) => (item && typeof item === 'object'
    ? { value: String(item.value), label: String(item.label === undefined ? item.value : item.label) }
    : { value: String(item), label: String(item) }));
}
function coerceSpecValue(field, raw) {
  if (raw === undefined || raw === null || raw === '') return undefined;
  if (field.data_type === 'number') {
    const num = Number(raw);
    return Number.isFinite(num) ? num : undefined;
  }
  if (field.data_type === 'boolean') {
    return raw === true || raw === 1 || raw === '1' || raw === 'true';
  }
  return String(raw);
}
function buildSpecForm(fields, detail) {
  const result = {};
  const eav = detail && detail.parameter_values ? detail.parameter_values : {};
  const legacy = detail && detail.spec_json && typeof detail.spec_json === 'object' ? detail.spec_json : {};
  for (const field of fields) {
    let raw = eav[field.code];
    if ((raw === undefined || raw === null || raw === '') && field.spec_key
      && Object.prototype.hasOwnProperty.call(legacy, field.spec_key)) {
      raw = legacy[field.spec_key];
    }
    const value = coerceSpecValue(field, raw);
    if (value !== undefined) result[field.code] = value;
  }
  return result;
}
function validateSpecFields(fields, form) {
  for (const field of fields) {
    const raw = form[field.code];
    const empty = raw === undefined || raw === null || raw === '';
    if (field.is_required && empty) {
      return t('请填写必填参数：{name}', { name: t(field.name) });
    }
    if (empty) continue;
    const rules = fieldRules(field);
    if (field.data_type === 'number') {
      const num = Number(raw);
      if (!Number.isFinite(num)) return t('参数「{name}」必须为数字', { name: t(field.name) });
      if (rules.integer && !Number.isInteger(num)) return t('参数「{name}」必须为整数', { name: t(field.name) });
      if (rules.min !== undefined && num < Number(rules.min)) {
        return t('参数「{name}」不能小于 {min}', { name: t(field.name), min: rules.min });
      }
      if (rules.max !== undefined && num > Number(rules.max)) {
        return t('参数「{name}」不能大于 {max}', { name: t(field.name), max: rules.max });
      }
    } else if (field.data_type === 'select') {
      const options = fieldOptions(field);
      const text = String(raw);
      if (options.length && !options.some((item) => item.value === text)) {
        return t('参数「{name}」不在可选范围内', { name: t(field.name) });
      }
    } else if (field.data_type === 'text') {
      const text = String(raw);
      if (rules.minLength !== undefined && text.length < Number(rules.minLength)) {
        return t('参数「{name}」长度不能少于 {min} 位', { name: t(field.name), min: rules.minLength });
      }
      if (rules.maxLength !== undefined && text.length > Number(rules.maxLength)) {
        return t('参数「{name}」长度不能超过 {max} 位', { name: t(field.name), max: rules.maxLength });
      }
      if (rules.pattern) {
        let regexp = null;
        try { regexp = new RegExp(rules.pattern); } catch { regexp = null; }
        if (regexp && !regexp.test(text)) return t('参数「{name}」格式不符合校验规则', { name: t(field.name) });
      }
    }
  }
  return '';
}
async function loadCategoryTemplate(category) {
  const seq = ++parameterTemplateRequestSeq;
  parameterTemplateLoading.value = true;
  try {
    if (!category) {
      if (seq === parameterTemplateRequestSeq) parameterTemplate.value = [];
      return;
    }
    const data = await get(`/pdm/categories/${encodeURIComponent(category)}/parameters`);
    if (seq !== parameterTemplateRequestSeq) return;
    parameterTemplate.value = (data && data.parameters) || [];
  } catch (error) {
    if (seq === parameterTemplateRequestSeq) {
      parameterTemplate.value = [];
      ElMessage.error(error.message || t('加载品类参数模板失败'));
    }
  } finally {
    if (seq === parameterTemplateRequestSeq) parameterTemplateLoading.value = false;
  }
}
function onProductCategoryChange(category) {
  specForm.value = {};
  loadCategoryTemplate(category);
}
function blankProduct(productType = 'material') {
  return {
    product_type: productType, name: '', name_en: '', name_km: '',
    category: productType === 'service' ? 'other' : 'module',
    material_tag: productType === 'service' ? null : 'main_material',
    brand: '', model: '', spec: '', unit: productType === 'service' ? '' : 'pcs',
    sale_status: 'on_sale',
    sale_price: 0, cost_price: 0, gross_margin: DEFAULT_GROSS_MARGIN, supplier_id: null,
    min_sale_price: null, min_service_price: null,
    service_description: '', service_pricing_mode: 'fixed',
    service_ratio_module: 0, service_ratio_inverter: 0, service_ratio_battery: 0,
    service_retail_enabled: false, service_package_enabled: false,
  };
}

function openProductCreate(productType = 'material') {
  productForm.value = blankProduct(productType);
  specForm.value = {};
  parameterTemplate.value = [];
  productEditingId.value = null;
  productDialog.value = true;
  loadCategoryTemplate(productForm.value.category);
}

async function openProductEdit(row) {
  const detail = await get(`/pdm/products/${row.id}`);
  productForm.value = {
    product_type: detail.product_type === 'service' ? 'service' : 'material',
    name: detail.name || '', name_en: detail.name_en || '', name_km: detail.name_km || '',
    category: detail.category || 'other', material_tag: detail.material_tag || 'main_material',
    brand: detail.brand || '', model: detail.model || '',
    spec: detail.spec || '', unit: detail.product_type === 'service' ? '' : (detail.unit || 'pcs'),
    sale_status: detail.sale_status === 'off_sale' ? 'off_sale' : 'on_sale',
    sale_price: Number(detail.sale_price || 0), cost_price: Number(detail.cost_price || 0),
    gross_margin: Number(detail.gross_margin === null || detail.gross_margin === undefined
      ? DEFAULT_GROSS_MARGIN : detail.gross_margin),
    supplier_id: detail.supplier_id || null,
    min_sale_price: detail.min_sale_price === null || detail.min_sale_price === undefined
      ? null : Number(detail.min_sale_price),
    min_service_price: detail.min_service_price === null || detail.min_service_price === undefined
      ? null : Number(detail.min_service_price),
    service_description: detail.service_description || '',
    service_retail_enabled: Boolean(Number(detail.service_retail_enabled)),
    service_package_enabled: Boolean(Number(detail.service_package_enabled)),
    service_pricing_mode: detail.service_pricing_mode === 'ratio' ? 'ratio' : 'fixed',
    service_ratio_module: Number(detail.service_ratio_module || 0),
    service_ratio_inverter: Number(detail.service_ratio_inverter || 0),
    service_ratio_battery: Number(detail.service_ratio_battery || 0),
  };
  specForm.value = {};
  parameterTemplate.value = [];
  productEditingId.value = row.id;
  productDialog.value = true;
  await loadCategoryTemplate(productForm.value.category);
  specForm.value = buildSpecForm(specFields.value, detail);
}

function goServicePricing() {
  const productId = productEditingId.value;
  productDialog.value = false;
  router.push({
    path: '/sales/product-pricing',
    query: { target: 'service', ...(productId ? { product_id: productId } : {}) },
  });
}

async function saveProduct() {
  if (!productForm.value.name) {
    return ElMessage.warning(t(productForm.value.product_type === 'service' ? '请填写服务名称' : '请填写产品名称'));
  }
  if (productForm.value.product_type === 'service') {
    const description = String(productForm.value.service_description || '').trim();
    if (!description) return ElMessage.warning(t('请填写服务简介'));
    if (description.length > 500) return ElMessage.warning(t('服务简介不能超过 500 字'));
    productForm.value.service_description = description;
  }
  const specError = validateSpecFields(specFields.value, specForm.value);
  if (specError) return ElMessage.warning(specError);
  const parameterValues = {};
  for (const field of specFields.value) {
    const value = specForm.value[field.code];
    if (value === undefined || value === null || value === '') continue;
    parameterValues[field.code] = value;
  }
  const payload = { ...productForm.value, parameter_values: parameterValues };
  if (productForm.value.product_type === 'service') {
    payload.sale_price = payload.service_pricing_mode === 'ratio' ? 0 : Number(payload.sale_price || 0);
    payload.cost_price = 0;
    payload.gross_margin = 0;
    payload.unit = '';
  } else {
    // 产品管理只维护基础信息，成本价与销售价分别由采购管理、销售管理维护
    delete payload.cost_price;
    delete payload.sale_price;
    delete payload.gross_margin;
    delete payload.min_sale_price;
  }
  try {
    if (productEditingId.value) await patch(`/pdm/products/${productEditingId.value}`, payload);
    else await post('/pdm/products', payload);
    ElMessage.success(t('已保存'));
    productDialog.value = false;
    await loadProducts();
    await loadOptions();
  } catch (error) {
    if (error.code === 'product_duplicate') {
      const code = error.details && error.details.code;
      ElMessage.error(code
        ? t('已存在相同供应商、品牌和型号的产品：{code}', { code })
        : t('已存在相同供应商、品牌和型号的产品'));
    } else if (error.code === 'parameter_required') {
      const name = (error.details && error.details.name) || '';
      ElMessage.error(t('请填写必填参数：{name}', { name }));
    } else if (error.code === 'parameter_not_allowed_for_category') {
      ElMessage.error(t('当前品类参数模板不允许该参数'));
    } else if (error.code === 'invalid_parameter_value') {
      const detail = error.details || {};
      ElMessage.error(detail.name
        ? t('参数「{name}」值不合法', { name: detail.name })
        : t('参数值不合法'));
    } else {
      ElMessage.error(error.message || t('保存失败'));
    }
  }
}

// 物理删除被引用时：弹窗列出不能删除的原因与需先满足的前提条件
const deleteBlockedVisible = ref(false);
const deleteBlockedName = ref('');
const deleteBlockedItems = ref([]);

function joinDeleteRefs(refs, formatter) {
  const list = Array.isArray(refs) ? refs : [];
  return list.map(formatter).filter(Boolean).join(t('、'));
}

function describeDeleteBlocker(blocker) {
  const refs = Array.isArray(blocker.refs) ? blocker.refs : [];
  const count = Number(blocker.count) || 0;
  switch (blocker.kind) {
    case 'stock': {
      const text = joinDeleteRefs(refs, (ref) => t('门店「{store}」库存 {qty}{unit}', {
        store: ref.store || '-',
        qty: Number(ref.qty || 0),
        unit: ref.unit ? ` ${ref.unit}` : '',
      }));
      return {
        reason: text ? t('存在门店库存记录：{refs}', { refs: text }) : t('存在门店库存记录'),
        prerequisite: t('请先在「库存领料 → 门店库存」中删除该产品的库存记录（删除库存会同时清理该门店该产品的出入库流水），再删除。'),
      };
    }
    case 'stock_movement': {
      const text = joinDeleteRefs(refs, (ref) => t('门店「{store}」{count} 条', {
        store: ref.store || '-',
        count: Number(ref.count || 0),
      }));
      return {
        reason: text ? t('存在出入库流水记录：{refs}', { refs: text }) : t('存在出入库流水记录'),
        prerequisite: t('请先在「库存领料 → 出入库流水」中删除该产品的流水记录，或删除对应门店的库存记录，再删除。'),
      };
    }
    case 'sales_order': {
      const text = joinDeleteRefs(refs, (ref) => ref.order_no || '');
      return {
        reason: text ? t('被销售订单引用：{refs}', { refs: text }) : t('被销售订单引用'),
        prerequisite: t('请先取消并删除这些销售订单（仅系统管理员可删除已取消、未收款且无退款的订单），再删除。'),
      };
    }
    case 'material_issue': {
      const text = joinDeleteRefs(refs, (ref) => ref.issue_no || '');
      return {
        reason: text ? t('被领料单引用：{refs}', { refs: text }) : t('被领料单引用'),
        prerequisite: t('未出库且无退料的领料单可由系统管理员在「库存领料 → 领料单」删除；已出库领料单需保留追溯，无法删除，相应产品不能硬删除。'),
      };
    }
    case 'bom_component': {
      const text = joinDeleteRefs(refs, (ref) => [ref.code, ref.name].filter(Boolean).join(' '));
      return {
        reason: text ? t('被其他产品/组合/套餐/服务组合引用：{refs}', { refs: text }) : t('被其他产品/组合/套餐/服务组合引用'),
        prerequisite: t('请先在对应套餐、产品组合或服务组合的明细中移除该产品，再删除。'),
      };
    }
    case 'supplier_price_request':
      return {
        reason: t('存在 {count} 条供货价变更申请记录', { count }),
        prerequisite: t('请先在「供货价变更审批」处理完该产品的申请记录；历史申请记录当前无删除入口，需在数据库中清理后再删除产品。'),
      };
    case 'electrical_quote': {
      const text = joinDeleteRefs(refs, (ref) => ref.project_no || '');
      return {
        reason: text ? t('被项目电气报价明细引用：{refs}', { refs: text }) : t('被项目电气报价明细引用'),
        prerequisite: t('请先在对应项目的电气报价中移除该产品明细（或删除对应项目），再删除。'),
      };
    }
    case 'structural_quote': {
      const text = joinDeleteRefs(refs, (ref) => ref.project_no || '');
      return {
        reason: text ? t('被项目结构报价明细引用：{refs}', { refs: text }) : t('被项目结构报价明细引用'),
        prerequisite: t('请先在对应项目的结构报价中移除该产品明细（或删除对应项目），再删除。'),
      };
    }
    case 'assembly_task': {
      const text = joinDeleteRefs(refs, (ref) => ref.project_no || '');
      return {
        reason: text ? t('被项目装配任务引用：{refs}', { refs: text }) : t('被项目装配任务引用'),
        prerequisite: t('请先在项目执行 → 装配任务中删除引用该产品的装配记录，或更换箱体产品，再删除。'),
      };
    }
    case 'solution_confirmation': {
      const text = joinDeleteRefs(refs, (ref) => ref.project_no || '');
      return {
        reason: text ? t('被项目方案确认引用：{refs}', { refs: text }) : t('被项目方案确认引用'),
        prerequisite: t('请先更新项目方案确认，更换为该产品以外的方案（或删除尚未开工的项目），再删除。'),
      };
    }
    case 'survey_cable': {
      const text = joinDeleteRefs(refs, (ref) => ref.project_no || '');
      return {
        reason: text ? t('被项目勘测线缆选型引用：{refs}', { refs: text }) : t('被项目勘测线缆选型引用'),
        prerequisite: t('请先在项目勘测中修改交流/直流线缆产品，取消对该产品的引用，再删除。'),
      };
    }
    default:
      return {
        reason: t('被数据表 {table} 引用（{count} 条）', { table: blocker.table || '-', count }),
        prerequisite: t('请先清理该表的引用记录后再删除。'),
      };
  }
}

function showDeleteBlocked(name, error, fallbackMessage) {
  const blockers = error && error.details && Array.isArray(error.details.blockers)
    ? error.details.blockers : [];
  deleteBlockedName.value = name || '';
  deleteBlockedItems.value = blockers.length
    ? blockers.map(describeDeleteBlocker)
    : [{ reason: fallbackMessage, prerequisite: '' }];
  deleteBlockedVisible.value = true;
}

/** 系统管理员物理删除主数据：产品、服务、产品组合（套餐/服务组合使用各自删除入口）。 */
async function deleteMasterRow(row) {
  try {
    await ElMessageBox.confirm(
      t('确认永久删除「{name}」？删除后不可恢复。', { name: row.name }), t('删除'),
      { confirmButtonText: t('删除'), cancelButtonText: t('取消'), type: 'error' }
    );
  } catch { return; }
  try {
    await del(`/pdm/products/${row.id}`);
    ElMessage.success(t('已删除'));
    if (active.value === 'combinations') await loadCombos();
    else await loadProducts();
    await loadOptions();
  } catch (error) {
    if (error.code === 'product_in_use') {
      showDeleteBlocked(row.name, error, t('该数据已被业务单据或主数据引用，不能删除'));
    } else {
      ElMessage.error(error.message || t('操作失败'));
    }
  }
}

async function toggleProduct(row) {
  const next = row.status === 'active' ? 'inactive' : 'active';
  try {
    if (next === 'inactive') {
      await ElMessageBox.confirm(t('确认停用「{name}」？', { name: row.name }), t('提示'), {
        confirmButtonText: t('确认停用'), cancelButtonText: t('取消'), type: 'warning',
      });
    }
    await post(`/pdm/products/${row.id}/status`, { status: next });
    ElMessage.success(next === 'active' ? t('启用') : t('已停用'));
    await loadProducts();
    await loadOptions();
  } catch (error) { if (error !== 'cancel') ElMessage.error(error.message); }
}

// 在售状态（商品上下架）：仅产品管理模块维护
async function toggleSaleStatus(row) {
  const next = row.sale_status === 'on_sale' ? 'off_sale' : 'on_sale';
  try {
    if (next === 'off_sale') {
      await ElMessageBox.confirm(t('确认下架「{name}」？', { name: row.name }), t('提示'), {
        confirmButtonText: t('确认下架'), cancelButtonText: t('取消'), type: 'warning',
      });
    }
    await post(`/pdm/products/${row.id}/sale-status`, { sale_status: next });
    ElMessage.success(next === 'on_sale' ? t('已上架') : t('已下架'));
    await loadProducts();
    await loadOptions();
  } catch (error) { if (error !== 'cancel') ElMessage.error(error.message); }
}

// ---------------- 批量操作（上下架 / 启用停用，按供应商或品牌维度） ----------------
const batchDialog = ref(false);
const batchSaving = ref(false);
// field: sale_status（在售状态，上下架） | status（启用状态）
const batchForm = reactive({ dimension: 'supplier', supplier_id: null, brand: '', field: 'sale_status', value: 'on_sale' });
const brandOptions = computed(() => [...new Set((options.value.products || [])
  .map((item) => (item.brand || '').trim()).filter(Boolean))].sort());
const batchActionLabel = computed(() => {
  if (batchForm.field === 'status') return batchForm.value === 'active' ? t('启用') : t('停用');
  return batchForm.value === 'on_sale' ? t('上架') : t('下架');
});
const batchDialogTitle = computed(() => t('批量{action}', { action: batchActionLabel.value }));

function openBatch(field, value) {
  batchForm.dimension = 'supplier';
  batchForm.supplier_id = null;
  batchForm.brand = '';
  batchForm.field = field;
  batchForm.value = value;
  batchDialog.value = true;
}

async function submitBatch() {
  const payload = { [batchForm.field]: batchForm.value };
  if (batchForm.dimension === 'supplier') {
    if (!batchForm.supplier_id) return ElMessage.warning(t('请选择供应商'));
    payload.supplier_id = batchForm.supplier_id;
  } else {
    if (!batchForm.brand) return ElMessage.warning(t('请选择品牌'));
    payload.brand = batchForm.brand;
  }
  const actionLabel = batchActionLabel.value;
  try {
    await ElMessageBox.confirm(
      t('确认按所选维度批量{action}全部产品？', { action: actionLabel }),
      t('提示'), { confirmButtonText: t('确认执行'), cancelButtonText: t('取消'), type: 'warning' }
    );
  } catch (error) { return undefined; }
  batchSaving.value = true;
  try {
    const endpoint = batchForm.field === 'status'
      ? '/pdm/products/batch-status'
      : '/pdm/products/batch-sale-status';
    const res = await post(endpoint, payload);
    ElMessage.success(t('批量{action}完成，共影响 {count} 个产品', { action: actionLabel, count: res.affected }));
    batchDialog.value = false;
    await loadProducts();
    await loadOptions();
  } catch (error) {
    ElMessage.error(error.message || t('操作失败'));
  } finally {
    batchSaving.value = false;
  }
  return undefined;
}

// ---------------- 套餐 ----------------
const PACKAGE_GROUPS = [
  { key: 'product', label: '产品' },
  { key: 'combination', label: '产品组合' },
  { key: 'service', label: '服务' },
  { key: 'service_package', label: '服务组合' },
];
const packageDialog = ref(false);
const packageEditingId = ref(null);
const packageForm = ref({});
const packageLines = ref([]);
const packageExtraProducts = ref([]);

const PACKAGE_STATUS_LABEL = { draft: '模拟', on_sale: '在售', void: '作废' };
const packageStatusLabel = (value) => t(PACKAGE_STATUS_LABEL[value] || value || '-');
const packageStatusType = (value) => (value === 'on_sale' ? 'success' : value === 'void' ? 'info' : 'warning');

function groupOfProduct(product) {
  if (!product) return null;
  if (product.product_type === 'combination') return 'combination';
  if (product.product_type === 'service') return 'service';
  if (product.product_type === 'service_package') return 'service_package';
  return 'product';
}

const pickedProducts = ref(new Map());
const componentMap = computed(() => {
  const map = new Map((options.value.products || []).map((item) => [Number(item.id), item]));
  for (const [id, product] of pickedProducts.value) if (!map.has(Number(id))) map.set(Number(id), product);
  return map;
});

function blankPackage() {
  return { name: '', name_en: '', name_km: '', spec: '', min_sale_price: null };
}

function extraProductFromLine(line) {
  return {
    id: Number(line.component_product_id),
    code: line.component_code,
    name: line.component_name,
    unit: line.component_unit,
    product_type: line.component_product_type,
    category: line.component_category,
    sale_price: line.component_sale_price,
    cost_price: line.component_cost_price,
    service_pricing_mode: line.component_service_pricing_mode,
  };
}

// 套餐明细（只读）：在售套餐全员可见，可查看套餐各项内容与各项售价；创建者与管理员另可编辑、删除
const packageDetailVisible = ref(false);
const packageDetail = ref(null);
const packageDetailGroups = computed(() => {
  const lines = packageDetail.value?.components || [];
  return PACKAGE_GROUPS
    .map((group) => ({
      ...group,
      lines: lines.filter((line) => groupOfProduct({ product_type: line.component_product_type }) === group.key),
    }))
    .filter((group) => group.lines.length);
});
const packageDetailTotals = computed(() => {
  const lines = packageDetail.value?.components || [];
  const round = (value) => Math.round(value * 100) / 100;
  let product = 0;
  let service = 0;
  for (const line of lines) {
    const amount = Number(line.component_sale_price || 0) * Number(line.qty || 0);
    const group = groupOfProduct({ product_type: line.component_product_type });
    if (group === 'service' || group === 'service_package') service += amount;
    else product += amount;
  }
  product = round(product);
  service = round(service);
  return { product, service, total: round(product + service) };
});

async function openPackageDetail(row) {
  try {
    const detail = await get(`/pdm/products/${row.id}`);
    // 产品组合展开成员，便于直接看到套餐内实际包含的产品与服务
    const comboLines = (detail.components || []).filter((line) => line.component_product_type === 'combination');
    await Promise.all(comboLines.map(async (line) => {
      try {
        const combo = await get(`/pdm/products/${line.component_product_id}`);
        line.members = combo.components || [];
      } catch {
        line.members = [];
      }
    }));
    packageDetail.value = detail;
    packageDetailVisible.value = true;
  } catch (error) {
    ElMessage.error(error.message || t('加载套餐明细失败'));
  }
}

const exportingPackagePdf = ref(false);

async function exportPackagePdf() {
  if (!packageDetail.value || exportingPackagePdf.value) return;
  exportingPackagePdf.value = true;
  try {
    await downloadPackagePdf(packageDetail.value);
  } catch (error) {
    ElMessage.error(error.message || t('导出失败'));
  } finally {
    exportingPackagePdf.value = false;
  }
}

function openPackageCreate() {
  packageForm.value = blankPackage();
  packageLines.value = [];
  packageExtraProducts.value = [];
  packageEditingId.value = null;
  packageDialog.value = true;
}

async function openPackageEdit(row) {
  const detail = await get(`/pdm/products/${row.id}`);
  packageForm.value = {
    name: detail.name || '', name_en: detail.name_en || '', name_km: detail.name_km || '',
    spec: detail.spec || '',
    min_sale_price: detail.min_sale_price === null || detail.min_sale_price === undefined
      ? null : Number(detail.min_sale_price),
  };
  packageExtraProducts.value = (detail.components || []).map(extraProductFromLine);
  packageLines.value = (detail.components || []).map((line) => ({
    component_product_id: line.component_product_id,
    qty: Number(line.qty || 1),
    group: groupOfProduct({ product_type: line.component_product_type }),
  }));
  packageEditingId.value = row.id;
  packageDialog.value = true;
}

async function savePackage() {
  if (!packageForm.value.name) return ElMessage.warning(t('请填写产品名称'));
  if (!packageLines.value.length) return ElMessage.warning(t('至少添加一个组件'));
  if (packageLines.value.some((line) => !line.component_product_id)) return ElMessage.warning(t('请选择所有组件'));
  const lines = packageLines.value.filter((line) => line.component_product_id && Number(line.qty) > 0);
  if (!lines.length) return ElMessage.warning(t('至少添加一个组件'));
  // 售价/成本由组件自动汇总，不提交人工价格
  const payload = { ...packageForm.value, product_type: 'package', category: 'package', unit: 'set' };
  try {
    let id = packageEditingId.value;
    if (id) await patch(`/pdm/products/${id}`, payload);
    else id = (await post('/pdm/products', payload)).id;
    await put(`/pdm/products/${id}/bom`, {
      items: lines.map((line, index) => ({
        component_product_id: line.component_product_id, qty: Number(line.qty), sort_order: index,
      })),
    });
    ElMessage.success(t('已保存'));
    packageDialog.value = false;
    await loadPackages();
    await loadOptions();
  } catch (error) {
    ElMessage.error(error.code === 'combination_required' ? t('套餐至少包含一个产品组合') : (error.message || t('保存失败')));
  }
}

async function submitPackagePublish(row) {
  try {
    await ElMessageBox.confirm(
      t('提交后套餐将进入店长审批，审批期间不能修改。确认提交「{name}」上架？', { name: row.name }),
      t('提交上架'), { confirmButtonText: t('提交'), cancelButtonText: t('取消'), type: 'warning' }
    );
  } catch { return; }
  try {
    const result = await post(`/pdm/products/${row.id}/publish-request`, {});
    ElMessage.success(result && result.auto_approved ? t('已上架') : t('已提交，等待店长审批'));
    await loadPackages();
    await loadOptions();
  } catch (error) { ElMessage.error(error.message || t('操作失败')); }
}

async function voidPackage(row) {
  try {
    await ElMessageBox.confirm(
      t('确认作废套餐「{name}」？作废后不可再被引用。', { name: row.name }),
      t('作废套餐'), { confirmButtonText: t('作废'), cancelButtonText: t('取消'), type: 'warning' }
    );
  } catch { return; }
  try {
    await post(`/pdm/products/${row.id}/package-status`, { action: 'void' });
    ElMessage.success(t('已作废'));
    await loadPackages();
    await loadOptions();
  } catch (error) { ElMessage.error(error.message || t('操作失败')); }
}

async function restorePackage(row) {
  try {
    await post(`/pdm/products/${row.id}/package-status`, { action: 'restore' });
    ElMessage.success(t('已恢复为模拟'));
    await loadPackages();
  } catch (error) { ElMessage.error(error.message || t('操作失败')); }
}

/** 系统管理员物理删除：已被业务单据引用的产品由后端拦截并返回引用表。 */
async function deletePackage(row) {
  try {
    await ElMessageBox.confirm(
      t('确认永久删除「{name}」？删除后不可恢复。', { name: row.name }),
      t('删除套餐'), { confirmButtonText: t('删除'), cancelButtonText: t('取消'), type: 'error' }
    );
  } catch { return; }
  try {
    await del(`/pdm/products/${row.id}`);
    ElMessage.success(t('已删除'));
    await loadPackages();
    await loadOptions();
  } catch (error) {
    if (error.code === 'product_in_use') {
      showDeleteBlocked(row.name, error, t('该套餐已被业务单据引用，不能删除'));
    } else {
      ElMessage.error(error.message || t('操作失败'));
    }
  }
}

// ---------------- 服务组合（仅管理员维护，销售/店长可查看） ----------------
const servicePackageTableRef = ref(null);
const servicePackageState = reactive({ keyword: '', status: '' });
const servicePackageDialog = ref(false);
const servicePackageEditingId = ref(null);
const servicePackageForm = ref({});
const servicePackageExtraServices = ref([]);
const servicePackageDetailVisible = ref(false);
const servicePackageDetail = ref(null);

function fetchServicePackages({ page, page_size, sort_by, sort_order }) {
  const query = new URLSearchParams({ page, page_size });
  if (servicePackageState.keyword) query.set('keyword', servicePackageState.keyword);
  if (servicePackageState.status) query.set('status', servicePackageState.status);
  if (sort_by && sort_order) { query.set('sort_by', sort_by); query.set('sort_order', sort_order); }
  return get(`/pdm/service-packages?${query.toString()}`);
}
function loadServicePackages() { servicePackageTableRef.value?.reload(); }

const serviceOptions = computed(() => {
  const map = new Map((options.value.products || [])
    .filter((item) => item.product_type === 'service')
    .map((item) => [Number(item.id), item]));
  for (const item of servicePackageExtraServices.value) map.set(Number(item.id), item);
  return [...map.values()];
});
const servicePackageSelectedServices = computed(() => (servicePackageForm.value.service_ids || [])
  .map((id) => serviceOptions.value.find((item) => Number(item.id) === Number(id)))
  .filter(Boolean));
const servicePackageHasRatio = computed(() => servicePackageSelectedServices.value
  .some((service) => service.service_pricing_mode === 'ratio'));
// 自动定价参考值：固定价服务按 单价 × 数量 累加；比例服务在套餐上下文中动态计算
const servicePackageAutoPrice = computed(() => {
  const qtys = servicePackageForm.value.service_qtys || {};
  const total = servicePackageSelectedServices.value.reduce((sum, service) => {
    if (service.service_pricing_mode === 'ratio') return sum;
    const qty = Math.max(1, Math.floor(Number(qtys[String(service.id)] || 1)));
    return sum + Number(service.sale_price || 0) * qty;
  }, 0);
  return Math.round(total * 100) / 100;
});
const servicePackageEffectivePrice = computed(() => (
  servicePackageForm.value.service_package_pricing_mode === 'manual'
    ? Number(servicePackageForm.value.sale_price || 0)
    : servicePackageAutoPrice.value
));
function servicePackageLineAmount(service) {
  const qty = Math.max(1, Math.floor(Number(servicePackageForm.value.service_qtys?.[String(service.id)] || 1)));
  return Math.round(Number(service.sale_price || 0) * qty * 100) / 100;
}
function onServicePackagePricingModeChange(mode) {
  // 切换手动定价时默认带出明细累加价，便于在此基础上调整
  if (mode === 'manual') servicePackageForm.value.sale_price = servicePackageAutoPrice.value;
}
const servicePackageComponentNames = (row) => (row.components || [])
  .map((item) => {
    const name = item.component_name || '';
    if (!name) return '';
    return Number(item.qty) > 1 ? `${name} ×${item.qty}` : name;
  })
  .filter(Boolean)
  .join('、');

function syncServicePackageQuantities() {
  const ids = servicePackageForm.value.service_ids || [];
  const next = {};
  ids.forEach((id) => {
    const key = String(id);
    next[key] = Number(servicePackageForm.value.service_qtys?.[key] || 1);
  });
  servicePackageForm.value.service_qtys = next;
}

function openServicePackageCreate() {
  servicePackageForm.value = {
    name: '', name_en: '', name_km: '', spec: '', service_ids: [], service_qtys: {},
    service_package_pricing_mode: 'auto', sale_price: 0, min_service_price: null,
  };
  servicePackageExtraServices.value = [];
  servicePackageEditingId.value = null;
  servicePackageDialog.value = true;
}
async function openServicePackageEdit(row) {
  try {
    const detail = await get(`/pdm/service-packages/${row.id}`);
    servicePackageExtraServices.value = (detail.components || []).map((line) => ({
      id: Number(line.component_product_id),
      code: line.component_code,
      name: line.component_name,
      unit: line.component_unit,
      product_type: 'service',
      sale_price: Number(line.component_sale_price || 0),
      cost_price: Number(line.component_cost_price || 0),
      service_pricing_mode: line.component_service_pricing_mode,
      service_ratio_module: line.component_service_ratio_module,
      service_ratio_inverter: line.component_service_ratio_inverter,
      service_ratio_battery: line.component_service_ratio_battery,
      service_description: line.component_service_description,
    }));
    const serviceIds = (detail.components || []).map((line) => Number(line.component_product_id));
    const serviceQtys = {};
    (detail.components || []).forEach((line) => {
      serviceQtys[String(line.component_product_id)] = Math.max(1, Number(line.qty) || 1);
    });
    servicePackageForm.value = {
      name: detail.name || '', name_en: detail.name_en || '', name_km: detail.name_km || '',
      spec: detail.spec || '',
      service_ids: serviceIds,
      service_qtys: serviceQtys,
      service_package_pricing_mode: detail.service_package_pricing_mode === 'manual' ? 'manual' : 'auto',
      sale_price: Number(detail.sale_price || 0),
      min_service_price: detail.min_service_price === null || detail.min_service_price === undefined
        ? null : Number(detail.min_service_price),
    };
    servicePackageEditingId.value = row.id;
    servicePackageDialog.value = true;
  } catch (error) { ElMessage.error(error.message || t('加载服务组合失败')); }
}
async function openServicePackageDetail(row) {
  try {
    servicePackageDetail.value = await get(`/pdm/service-packages/${row.id}`);
    servicePackageDetailVisible.value = true;
  } catch (error) { ElMessage.error(error.message || t('加载服务组合失败')); }
}
async function saveServicePackage() {
  if (!servicePackageForm.value.name) return ElMessage.warning(t('请填写服务组合名称'));
  if (!servicePackageForm.value.service_ids.length) return ElMessage.warning(t('请至少选择一个服务项'));
  const pricingMode = servicePackageForm.value.service_package_pricing_mode === 'manual' ? 'manual' : 'auto';
  if (pricingMode === 'manual') {
    const price = Number(servicePackageForm.value.sale_price);
    if (servicePackageForm.value.sale_price === null || servicePackageForm.value.sale_price === ''
      || !Number.isFinite(price) || price < 0) {
      return ElMessage.warning(t('请填写服务组合售价'));
    }
  }
  const items = servicePackageForm.value.service_ids.map((id) => ({
    component_product_id: id,
    qty: Math.max(1, Math.floor(Number(servicePackageForm.value.service_qtys?.[String(id)] || 1))),
  }));
  const payload = {
    name: servicePackageForm.value.name,
    name_en: servicePackageForm.value.name_en,
    name_km: servicePackageForm.value.name_km,
    spec: servicePackageForm.value.spec,
    service_package_pricing_mode: pricingMode,
    min_service_price: servicePackageForm.value.min_service_price,
    items,
  };
  if (pricingMode === 'manual') {
    payload.sale_price = Math.round(Number(servicePackageForm.value.sale_price) * 100) / 100;
  }
  try {
    if (servicePackageEditingId.value) {
      await patch(`/pdm/service-packages/${servicePackageEditingId.value}`, payload);
    } else {
      await post('/pdm/service-packages', payload);
    }
    ElMessage.success(t('已保存'));
    servicePackageDialog.value = false;
    await loadServicePackages();
    await loadOptions();
  } catch (error) { ElMessage.error(error.message || t('保存失败')); }
}
async function toggleServicePackage(row) {
  const next = row.status === 'active' ? 'inactive' : 'active';
  try {
    if (next === 'inactive') {
      await ElMessageBox.confirm(t('确认停用服务组合「{name}」？', { name: row.name }), t('提示'), {
        confirmButtonText: t('确认停用'), cancelButtonText: t('取消'), type: 'warning',
      });
    }
    await patch(`/pdm/service-packages/${row.id}`, { status: next });
    ElMessage.success(next === 'active' ? t('启用') : t('已停用'));
    await loadServicePackages();
    await loadOptions();
  } catch (error) { if (error !== 'cancel') ElMessage.error(error.message || t('操作失败')); }
}
async function deleteServicePackage(row) {
  try {
    await ElMessageBox.confirm(
      t('确认永久删除服务组合「{name}」？删除后不可恢复。', { name: row.name }), t('删除服务组合'),
      { confirmButtonText: t('删除'), cancelButtonText: t('取消'), type: 'error' }
    );
  } catch { return; }
  try {
    await del(`/pdm/service-packages/${row.id}`);
    ElMessage.success(t('已删除'));
    await loadServicePackages();
    await loadOptions();
  } catch (error) {
    ElMessage.error(error.code === 'service_package_in_use'
      ? t('该服务组合已被套餐引用，不能删除')
      : (error.message || t('操作失败')));
  }
}

// ---------------- 产品组合 ----------------
const comboTableRef = ref(null);
const comboState = reactive({ keyword: '', status: '' });
const comboDialog = ref(false);
const comboEditingId = ref(null);
const comboForm = ref({});
const comboLines = ref([]);

const comboCost = computed(() => Math.round(comboLines.value.reduce((sum, line) => {
  const product = componentMap.value.get(Number(line.component_product_id));
  return sum + (product ? Number(product.cost_price) * Number(line.qty || 0) : 0);
}, 0) * 100) / 100);
// 组合售价 = Σ(成员售价)，由后端落库，前端仅展示
const comboSaleTotal = computed(() => Math.round(comboLines.value.reduce((sum, line) => {
  const product = componentMap.value.get(Number(line.component_product_id));
  return sum + (product ? Number(product.sale_price) * Number(line.qty || 0) : 0);
}, 0) * 100) / 100);

function fetchCombos({ page, page_size, sort_by, sort_order }) {
  const query = new URLSearchParams({ page, page_size });
  if (comboState.keyword) query.set('keyword', comboState.keyword);
  if (comboState.status) query.set('status', comboState.status);
  if (sort_by && sort_order) { query.set('sort_by', sort_by); query.set('sort_order', sort_order); }
  return get(`/pdm/combinations?${query.toString()}`);
}
function loadCombos() { comboTableRef.value?.reload(); }

function openComboCreate() {
  comboForm.value = { name: '', name_en: '', name_km: '', spec: '', min_sale_price: null };
  comboLines.value = [{ component_product_id: null, qty: 1 }];
  comboEditingId.value = null;
  comboDialog.value = true;
}
async function openComboEdit(row) {
  const detail = await get(`/pdm/products/${row.id}`);
  comboForm.value = {
    name: detail.name || '', name_en: detail.name_en || '', name_km: detail.name_km || '',
    spec: detail.spec || '',
    min_sale_price: detail.min_sale_price === null || detail.min_sale_price === undefined
      ? null : Number(detail.min_sale_price),
  };
  comboLines.value = (detail.components || []).map((line) => ({
    component_product_id: line.component_product_id, qty: Number(line.qty || 1),
  }));
  if (!comboLines.value.length) comboLines.value = [{ component_product_id: null, qty: 1 }];
  comboEditingId.value = row.id;
  comboDialog.value = true;
}
function addComboItem() { comboLines.value.push({ component_product_id: null, qty: 1 }); }
function removeComboItem(index) { comboLines.value.splice(index, 1); }

async function saveCombo() {
  if (!comboForm.value.name) return ElMessage.warning(t('请填写产品名称'));
  if (!comboLines.value.length) return ElMessage.warning(t('至少添加一个成员'));
  if (comboLines.value.some((line) => !line.component_product_id)) return ElMessage.warning(t('请选择所有成员'));
  const lines = comboLines.value.filter((line) => line.component_product_id && Number(line.qty) > 0);
  if (!lines.length) return ElMessage.warning(t('至少添加一个成员'));
  const payload = {
    ...comboForm.value, product_type: 'combination', category: 'combination', unit: 'set',
    cost_price: comboCost.value,
  };
  try {
    let id = comboEditingId.value;
    if (id) await patch(`/pdm/products/${id}`, payload);
    else id = (await post('/pdm/products', payload)).id;
    await put(`/pdm/products/${id}/combination`, {
      items: lines.map((line, index) => ({
        component_product_id: line.component_product_id, qty: Number(line.qty), sort_order: index,
      })),
    });
    ElMessage.success(t('已保存'));
    comboDialog.value = false;
    await loadCombos();
    await loadOptions();
  } catch (error) { ElMessage.error(error.message || t('保存失败')); }
}

async function toggleCombo(row) {
  await toggleProduct(row);
  await loadCombos();
}

// ---------------- 组件选择器（弹窗 + 分类筛选 + 分页查询） ----------------
const pickerVisible = ref(false);
const pickerKeyword = ref('');
const pickerMode = ref('package');
const pickerGroup = ref('product');
const pickerCategory = ref('');
const pickerStatus = ref('active');
const pickerIndex = ref(-1);
const pickerTableRef = ref(null);
const pickerSelectedRow = ref(null);
let pickerTimer = null;
let pickerMuted = false;

const materialCategories = computed(() => (options.value.product_categories || [])
  .filter((item) => !['package', 'combination'].includes(item.value)));
const pickerCategoryOptions = computed(() => {
  const base = materialCategories.value;
  if (pickerMode.value === 'package' && pickerGroup.value === 'combination') {
    return [{ value: 'combination', label: '产品组合' }, ...base];
  }
  return base;
});

function pickerTypes() {
  if (pickerMode.value === 'combo') return ['material', 'service'];
  if (pickerGroup.value === 'service') return ['service'];
  if (pickerGroup.value === 'combination') return ['combination'];
  return ['material'];
}

function fetchPicker({ page, page_size }) {
  const query = new URLSearchParams({ page, page_size, types: pickerTypes().join(',') });
  if (pickerKeyword.value.trim()) query.set('keyword', pickerKeyword.value.trim());
  if (pickerCategory.value) query.set('category', pickerCategory.value);
  if (pickerStatus.value) query.set('status', pickerStatus.value);
  return get(`/pdm/products?${query.toString()}`);
}

function reloadPicker() {
  pickerSelectedRow.value = null;
  pickerTableRef.value?.reload();
}
watch(pickerKeyword, () => {
  if (pickerMuted) return;
  clearTimeout(pickerTimer);
  pickerTimer = setTimeout(reloadPicker, 300);
}, { flush: 'sync' });

function componentLabel(id) {
  const product = componentMap.value.get(Number(id));
  if (!product) return '';
  const prefix = product.product_type === 'combination' ? `【${t('产品组合')}】` : '';
  if (product.product_type === 'service') return `${prefix}${product.code} ${product.name}`;
  return `${prefix}${product.code} ${product.name}（${product.unit}）`;
}
function openPicker(mode, index) {
  clearTimeout(pickerTimer);
  pickerMuted = true;
  pickerMode.value = mode;
  pickerIndex.value = index;
  pickerKeyword.value = '';
  pickerStatus.value = 'active';
  pickerSelectedRow.value = null;
  pickerGroup.value = (mode === 'package' && packageLines.value[index]?.group) || 'product';
  // 与门店开单、项目报价共用默认分类逻辑：逆变器 → 光伏板 → 电池，三类齐了就不再限制分类
  const lines = mode === 'package' ? packageLines.value : comboLines.value;
  const picked = lines
    .map((line) => componentMap.value.get(Number(line.component_product_id)))
    .filter(Boolean);
  pickerCategory.value = pickerTypes().includes('material') ? defaultCategoryFor(picked) : '';
  pickerVisible.value = true;
  pickerMuted = false;
  // 首次打开由 ScrollTable 挂载时自动加载；已挂载则按最新筛选条件重新查询
  if (pickerTableRef.value) pickerTableRef.value.reload();
}
function selectPickerRow(row) { pickerSelectedRow.value = row; }
function onPickerLoaded({ append }) {
  if (!append) pickerSelectedRow.value = null;
}
function pickerRowClass({ row }) {
  return row.id === pickerSelectedRow.value?.id ? 'picker-selected' : '';
}
function confirmPicker() {
  const row = pickerSelectedRow.value;
  if (!row) return ElMessage.warning(t('请选择组件'));
  choosePicker(row);
}
function choosePicker(row) {
  const lines = pickerMode.value === 'package' ? packageLines.value : comboLines.value;
  if (lines[pickerIndex.value]) lines[pickerIndex.value].component_product_id = row.id;
  const next = new Map(pickedProducts.value);
  next.set(Number(row.id), row);
  pickedProducts.value = next;
  pickerVisible.value = false;
}

onMounted(loadOptions);
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div class="page-title">{{ $t('产品主数据（PDM）') }}</div>
      <el-button v-if="active === 'packages' && canMaintainPackages" type="primary" @click="openPackageCreate">+ {{ $t('新增套餐') }}</el-button>
      <el-button v-else-if="active === 'service_packages' && canMaintain" type="primary" @click="openServicePackageCreate">+ {{ $t('新增服务组合') }}</el-button>
      <template v-else-if="canMaintain">
        <el-button v-if="active === 'products'" type="primary" @click="openProductCreate('material')">+ {{ $t('新增产品') }}</el-button>
        <el-button v-else-if="active === 'combinations'" type="primary" @click="openComboCreate">+ {{ $t('新增产品组合') }}</el-button>
        <el-button v-else-if="active === 'services'" type="primary" @click="openProductCreate('service')">+ {{ $t('新增服务') }}</el-button>
      </template>
      <template v-if="active === 'products' && canMaintain">
        <el-button @click="openBatch('sale_status', 'on_sale')">{{ $t('批量上架') }}</el-button>
        <el-button @click="openBatch('sale_status', 'off_sale')">{{ $t('批量下架') }}</el-button>
        <el-button @click="openBatch('status', 'active')">{{ $t('批量启用') }}</el-button>
        <el-button @click="openBatch('status', 'inactive')">{{ $t('批量停用') }}</el-button>
      </template>
    </div>

    <el-tabs v-model="active" type="border-card">
      <el-tab-pane :label="$t('产品')" name="products" />
      <el-tab-pane :label="$t('产品组合')" name="combinations" />
      <el-tab-pane :label="$t('服务')" name="services" />
      <el-tab-pane :label="$t('服务组合')" name="service_packages" />
      <el-tab-pane :label="$t('套餐')" name="packages" />
    </el-tabs>

    <!-- 批量操作（上下架 / 启用停用）：按供应商维度或品牌维度 -->
    <el-dialog v-model="batchDialog" :title="batchDialogTitle" width="520px">
      <el-form label-width="120px">
        <el-form-item :label="$t('操作类型')">
          <el-tag :type="batchForm.value === 'on_sale' || batchForm.value === 'active' ? 'success' : 'info'">
            {{ batchActionLabel }}
          </el-tag>
          <span class="muted" style="margin-left:10px">
            {{ batchForm.field === 'status' ? $t('产品启用状态') : $t('产品在售状态') }}
          </span>
        </el-form-item>
        <el-form-item :label="$t('批量维度')">
          <el-radio-group v-model="batchForm.dimension">
            <el-radio value="supplier">{{ $t('按供应商') }}</el-radio>
            <el-radio value="brand">{{ $t('按品牌') }}</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item v-if="batchForm.dimension === 'supplier'" :label="$t('供应商')" required>
          <el-select v-model="batchForm.supplier_id" filterable :placeholder="$t('请选择供应商')" style="width:100%">
            <el-option v-for="item in options.suppliers" :key="item.id" :label="item.name" :value="item.id" />
          </el-select>
        </el-form-item>
        <el-form-item v-else :label="$t('品牌')" required>
          <el-select v-model="batchForm.brand" filterable allow-create :placeholder="$t('请选择品牌')" style="width:100%">
            <el-option v-for="item in brandOptions" :key="item" :label="item" :value="item" />
          </el-select>
        </el-form-item>
        <div class="muted">{{ $t('批量操作仅影响所选维度下的物料产品，不改变价格与库存数据。') }}</div>
      </el-form>
      <template #footer>
        <el-button @click="batchDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="batchSaving" @click="submitBatch">{{ $t('确认执行') }}</el-button>
      </template>
    </el-dialog>

    <!-- 产品 / 服务 -->
    <template v-if="active === 'products' || active === 'services'">
      <div class="filters mt12">
        <el-input v-model="productState.keyword" :placeholder="$t('编码 / 名称 / 关键字')" clearable style="width:220px"
          @keyup.enter="loadProducts" />
        <el-select v-if="active === 'products'" v-model="productState.category" :placeholder="$t('分类')" clearable style="width:140px" @change="loadProducts">
          <el-option v-for="item in options.product_categories.filter((c) => !['package', 'combination'].includes(c.value))"
            :key="item.value" :label="$t(item.label)" :value="item.value" />
        </el-select>
        <el-select v-if="active === 'products'" v-model="productState.material_tag" :placeholder="$t('分类标签')" clearable style="width:140px" @change="loadProducts">
          <el-option v-for="item in MATERIAL_TAGS" :key="item.value" :label="$t(item.label)" :value="item.value" />
        </el-select>
        <el-select v-model="productState.status" :placeholder="$t('状态')" clearable style="width:110px" @change="loadProducts">
          <el-option :label="$t('启用')" value="active" />
          <el-option :label="$t('停用')" value="inactive" />
        </el-select>
        <el-select v-model="productState.sale_status" :placeholder="$t('在售状态')" clearable style="width:120px" @change="loadProducts">
          <el-option :label="$t('上架在售')" value="on_sale" />
          <el-option :label="$t('已下架')" value="off_sale" />
        </el-select>
        <el-button @click="loadProducts">{{ $t('查询') }}</el-button>
      </div>
      <ScrollTable ref="productTableRef" :key="active" :loader="fetchProducts" height="calc(100vh - 360px)">
        <el-table-column prop="code" :label="$t('编码')" min-width="110" sortable="custom" />
        <el-table-column prop="name" :label="$t(active === 'services' ? '服务名称' : '产品名称')" min-width="180" sortable="custom" />
        <template v-if="active === 'products'">
          <el-table-column prop="category" :label="$t('分类')" min-width="110" sortable="custom">
            <template #default="{ row }">{{ $t(categoryLabel(row.category)) }}</template>
          </el-table-column>
          <el-table-column v-for="col in productSpecColumns" :key="col.key" :prop="col.key"
            :label="$t(col.label)" :min-width="col.minWidth || 105" sortable="custom">
            <template #default="{ row }">{{ col.value(row) }}</template>
          </el-table-column>
          <el-table-column prop="material_tag" :label="$t('分类标签')" min-width="110" sortable="custom">
            <template #default="{ row }">{{ $t(materialTagLabel(row.material_tag)) }}</template>
          </el-table-column>
          <el-table-column prop="brand" :label="$t('品牌')" min-width="110" sortable="custom" />
          <el-table-column prop="model" :label="$t('型号')" min-width="130" sortable="custom" />
          <el-table-column prop="unit" :label="$t('单位')" width="80" sortable="custom" />
        </template>
        <template v-else>
          <el-table-column prop="service_description" :label="$t('服务简介')" min-width="260" show-overflow-tooltip />
          <el-table-column :label="$t('定价方式')" width="150">
            <template #default="{ row }">
              <el-tag size="small" :type="row.service_pricing_mode === 'ratio' ? 'warning' : 'info'">
                {{ row.service_pricing_mode === 'ratio' ? $t('按比例计算') : $t('固定价格') }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column :label="$t('服务用途')" width="160">
            <template #default="{ row }">
              <el-tag v-if="Number(row.service_retail_enabled)" size="small" type="success">{{ $t('可零售服务') }}</el-tag>
              <el-tag v-if="Number(row.service_package_enabled)" size="small" type="warning" style="margin-left:4px">{{ $t('套餐服务') }}</el-tag>
              <span v-if="!Number(row.service_retail_enabled) && !Number(row.service_package_enabled)">-</span>
            </template>
          </el-table-column>
          <el-table-column prop="sale_price" :label="$t('售价')" min-width="140" align="right">
            <template #default="{ row }">
              <span v-if="row.service_pricing_mode === 'ratio'">
                {{ $t('按比例') }}：{{ row.service_ratio_module }}% / {{ row.service_ratio_inverter }}% / {{ row.service_ratio_battery }}%
              </span>
              <span v-else>{{ money(row.sale_price) }}</span>
            </template>
          </el-table-column>
        </template>
        <el-table-column prop="status" :label="$t('状态')" width="90" sortable="custom">
          <template #default="{ row }">
            <el-tag size="small" :type="row.status === 'active' ? 'success' : 'info'">
              {{ row.status === 'active' ? $t('启用') : $t('停用') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="sale_status" :label="$t('在售状态')" width="110" sortable="custom">
          <template #default="{ row }">
            <el-tag size="small" :type="row.sale_status === 'off_sale' ? 'info' : 'success'">
              {{ row.sale_status === 'off_sale' ? $t('已下架') : $t('上架在售') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column v-if="canMaintain" :label="$t('操作')" width="300" class-name="col-actions" fixed="right">
          <template #default="{ row }">
            <el-button size="small" text type="primary" @click="openProductEdit(row)">{{ $t('编辑') }}</el-button>
            <el-button size="small" text :type="row.status === 'active' ? 'danger' : 'success'" @click="toggleProduct(row)">
              {{ row.status === 'active' ? $t('停用') : $t('启用') }}
            </el-button>
            <el-button size="small" text :type="row.sale_status === 'on_sale' ? 'warning' : 'success'" @click="toggleSaleStatus(row)">
              {{ row.sale_status === 'on_sale' ? $t('下架') : $t('上架') }}
            </el-button>
            <el-button size="small" text type="danger" @click="deleteMasterRow(row)">{{ $t('删除') }}</el-button>
          </template>
        </el-table-column>
      </ScrollTable>
    </template>

    <!-- 服务组合：所有角色可查看，仅系统管理员可新增/编辑/停用/删除 -->
    <template v-else-if="active === 'service_packages'">
      <div class="filters mt12">
        <el-input v-model="servicePackageState.keyword" :placeholder="$t('编码 / 名称 / 关键字')" clearable style="width:220px"
          @keyup.enter="loadServicePackages" />
        <el-select v-model="servicePackageState.status" :placeholder="$t('状态')" clearable style="width:110px" @change="loadServicePackages">
          <el-option :label="$t('启用')" value="active" />
          <el-option :label="$t('停用')" value="inactive" />
        </el-select>
        <el-button @click="loadServicePackages">{{ $t('查询') }}</el-button>
      </div>
      <ScrollTable ref="servicePackageTableRef" :loader="fetchServicePackages" height="calc(100vh - 360px)">
        <el-table-column prop="code" :label="$t('编码')" min-width="110" sortable="custom" />
        <el-table-column prop="name" :label="$t('服务组合名称')" min-width="180" sortable="custom" />
        <el-table-column :label="$t('包含服务')" min-width="260" show-overflow-tooltip>
          <template #default="{ row }">{{ servicePackageComponentNames(row) || '-' }}</template>
        </el-table-column>
        <el-table-column prop="component_count" :label="$t('服务项数')" width="90" align="center" />
        <el-table-column :label="$t('参考售价')" min-width="160" align="right">
          <template #default="{ row }">
            <el-tag v-if="row.service_package_pricing_mode === 'manual'" size="small" type="warning" style="margin-right:6px">
              {{ $t('手动定价') }}
            </el-tag>
            <span v-if="row.has_ratio_pricing">{{ $t('按比例计价') }}</span>
            <span v-else>{{ money(row.sale_price) }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="status" :label="$t('状态')" width="90">
          <template #default="{ row }">
            <el-tag size="small" :type="row.status === 'active' ? 'success' : 'info'">
              {{ row.status === 'active' ? $t('启用') : $t('停用') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="$t('操作')" width="210" class-name="col-actions" fixed="right">
          <template #default="{ row }">
            <el-button size="small" text type="primary" @click="openServicePackageDetail(row)">{{ $t('查看') }}</el-button>
            <template v-if="canMaintain">
              <el-button size="small" text type="primary" @click="openServicePackageEdit(row)">{{ $t('编辑') }}</el-button>
              <el-button size="small" text :type="row.status === 'active' ? 'danger' : 'success'" @click="toggleServicePackage(row)">
                {{ row.status === 'active' ? $t('停用') : $t('启用') }}
              </el-button>
              <el-button size="small" text type="danger" @click="deleteServicePackage(row)">{{ $t('删除') }}</el-button>
            </template>
          </template>
        </el-table-column>
      </ScrollTable>
    </template>

    <!-- 套餐 -->
    <template v-else-if="active === 'packages'">
      <div class="filters mt12">
        <el-input v-model="packageState.keyword" :placeholder="$t('编码 / 名称 / 关键字')" clearable style="width:220px"
          @keyup.enter="loadPackages" />
        <el-select v-model="packageState.package_status" :placeholder="$t('状态')" clearable style="width:120px" @change="loadPackages">
          <el-option :label="$t('模拟')" value="draft" />
          <el-option :label="$t('在售')" value="on_sale" />
          <el-option :label="$t('作废')" value="void" />
        </el-select>
        <el-button @click="loadPackages">{{ $t('查询') }}</el-button>
      </div>
      <ScrollTable ref="packageTableRef" :loader="fetchPackages" height="calc(100vh - 360px)">
        <el-table-column prop="code" :label="$t('编码')" min-width="110" sortable="custom" />
        <el-table-column prop="name" :label="$t('套餐名称')" min-width="190" sortable="custom" />
        <el-table-column prop="spec" :label="$t('包含组件')" min-width="220" show-overflow-tooltip />
        <el-table-column prop="component_count" :label="$t('产品项数')" width="90" align="center" />
        <el-table-column v-if="canMaintain" :label="$t('套餐成本')" min-width="110" align="right">
          <template #default="{ row }">{{ money(row.bom_cost) }}</template>
        </el-table-column>
        <el-table-column prop="sale_price" :label="$t('套餐售价')" min-width="110" align="right" sortable="custom">
          <template #default="{ row }">{{ money(row.sale_price) }}</template>
        </el-table-column>
        <el-table-column v-if="canMaintain" :label="$t('毛利率')" min-width="90" align="right">
          <template #default="{ row }">{{ row.margin }}%</template>
        </el-table-column>
        <el-table-column :label="$t('状态')" width="140" sortable="custom" prop="package_status">
          <template #default="{ row }">
            <el-tag size="small" :type="packageStatusType(row.package_status)">
              {{ packageStatusLabel(row.package_status) }}
            </el-tag>
            <el-tag v-if="row.pending_request_status" size="small" type="warning" style="margin-left:4px">
              {{ $t('待审批') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="created_by_name" :label="$t('创建人')" width="110" sortable="custom" />
        <el-table-column prop="created_at" :label="$t('创建时间')" min-width="160" sortable="custom" />
        <el-table-column :label="$t('操作')" width="330" class-name="col-actions" fixed="right">
          <template #default="{ row }">
            <el-button size="small" text type="primary" @click="openPackageDetail(row)">{{ $t('查看') }}</el-button>
            <el-button v-if="row.package_status === 'draft' && row.permissions && row.permissions.edit" size="small" text type="primary"
              @click="openPackageEdit(row)">{{ $t('编辑') }}</el-button>
            <el-button v-if="row.package_status === 'draft' && row.permissions && row.permissions.publish" size="small" text type="success"
              @click="submitPackagePublish(row)">{{ $t('提交上架') }}</el-button>
            <el-button v-if="row.permissions && row.permissions.restore" size="small" text type="primary"
              @click="restorePackage(row)">{{ $t('恢复模拟') }}</el-button>
            <el-button v-if="row.permissions && row.permissions.void" size="small" text type="danger"
              @click="voidPackage(row)">{{ $t('作废') }}</el-button>
            <el-button v-if="row.permissions && row.permissions.delete" size="small" text type="danger"
              @click="deletePackage(row)">{{ $t('删除') }}</el-button>
          </template>
        </el-table-column>
      </ScrollTable>
    </template>

    <!-- 产品组合 -->
    <template v-else-if="active === 'combinations'">
      <div class="filters mt12">
        <el-input v-model="comboState.keyword" :placeholder="$t('编码 / 名称 / 关键字')" clearable style="width:220px"
          @keyup.enter="loadCombos" />
        <el-select v-model="comboState.status" :placeholder="$t('状态')" clearable style="width:110px" @change="loadCombos">
          <el-option :label="$t('启用')" value="active" />
          <el-option :label="$t('停用')" value="inactive" />
        </el-select>
        <el-button @click="loadCombos">{{ $t('查询') }}</el-button>
      </div>
      <ScrollTable ref="comboTableRef" :loader="fetchCombos" height="calc(100vh - 360px)">
        <el-table-column prop="code" :label="$t('编码')" min-width="110" sortable="custom" />
        <el-table-column prop="name" :label="$t('组合名称')" min-width="200" sortable="custom" />
        <el-table-column prop="spec" :label="$t('包含组件')" min-width="260" show-overflow-tooltip />
        <el-table-column prop="component_count" :label="$t('成员数')" width="90" align="center" />
        <el-table-column :label="$t('售价')" min-width="120" align="right">
          <template #default="{ row }">{{ money(row.sale_price) }}</template>
        </el-table-column>
        <el-table-column v-if="canMaintain" :label="$t('组合成本')" min-width="120" align="right">
          <template #default="{ row }">{{ money(row.bom_cost) }}</template>
        </el-table-column>
        <el-table-column prop="status" :label="$t('状态')" width="90" sortable="custom">
          <template #default="{ row }">
            <el-tag size="small" :type="row.status === 'active' ? 'success' : 'info'">
              {{ row.status === 'active' ? $t('启用') : $t('停用') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column v-if="canMaintain" :label="$t('操作')" width="220" class-name="col-actions" fixed="right">
          <template #default="{ row }">
            <el-button size="small" text type="primary" @click="openComboEdit(row)">{{ $t('编辑') }}</el-button>
            <el-button size="small" text :type="row.status === 'active' ? 'danger' : 'success'" @click="toggleCombo(row)">
              {{ row.status === 'active' ? $t('停用') : $t('启用') }}
            </el-button>
            <el-button size="small" text type="danger" @click="deleteMasterRow(row)">{{ $t('删除') }}</el-button>
          </template>
        </el-table-column>
      </ScrollTable>
    </template>

    <!-- 产品组合编辑 -->
    <el-dialog v-model="comboDialog" :title="$t(`${comboEditingId ? '编辑' : '新增'}产品组合`)" width="820px">
      <el-form label-width="110px">
        <el-row :gutter="12">
          <el-col :xs="24" :sm="12"><el-form-item :label="$t('组合名称')" required><el-input v-model="comboForm.name" /></el-form-item></el-col>
          <el-col :xs="24" :sm="12"><el-form-item :label="$t('英文名称')"><el-input v-model="comboForm.name_en" /></el-form-item></el-col>
        </el-row>
        <el-row :gutter="12">
          <el-col :xs="24" :sm="8"><el-form-item :label="$t('高棉语名称')"><el-input v-model="comboForm.name_km" /></el-form-item></el-col>
          <el-col :xs="24" :sm="8"><el-form-item :label="$t('组合售价')"><b>{{ money(comboSaleTotal) }}</b></el-form-item></el-col>
          <el-col :xs="24" :sm="8"><el-form-item :label="$t('组合成本')"><b>{{ money(comboCost) }}</b></el-form-item></el-col>
        </el-row>
        <el-form-item :label="$t('说明')"><el-input v-model="comboForm.spec" /></el-form-item>
        <el-form-item :label="$t('最低售价')">
          <el-input-number v-model="comboForm.min_sale_price" :min="0" :precision="2" :value-on-clear="null" style="width:220px" />
          <span class="muted" style="margin-left:8px">{{ $t('促销后金额不得低于该价格，留空表示不限制') }}</span>
        </el-form-item>
        <el-form-item :label="$t('组合成员')">
          <div class="component-lines" style="width:100%">
            <div v-for="(line, index) in comboLines" :key="index" class="line-row">
              <SelectPopupButton class="picker-field"
                :model-value="line.component_product_id ? componentLabel(line.component_product_id) : ''"
                :placeholder="$t('选择组件')" @click="openPicker('combo', index)" />
              <el-input-number v-model="line.qty" class="line-qty" :min="1" :precision="0" :step="1" />
              <span class="muted line-price">
                {{ money((componentMap.get(line.component_product_id)?.cost_price || 0) * Number(line.qty || 0)) }}
              </span>
              <el-button class="line-delete" type="danger" circle plain :icon="Close"
                :title="$t('删除')" :aria-label="$t('删除')" @click="removeComboItem(index)" />
            </div>
            <el-button text type="primary" @click="addComboItem">+ {{ $t('添加成员') }}</el-button>
          </div>
        </el-form-item>
        <div class="muted" style="margin-left:110px">{{ $t('按成员售价与成本自动计算') }}</div>
      </el-form>
      <template #footer>
        <el-button @click="comboDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="saveCombo">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>

    <!-- 组件选择器 -->
    <el-dialog v-model="pickerVisible" :title="$t('选择组件')" width="820px">
      <div class="picker-filters" style="display:flex;gap:8px;margin-bottom:10px;flex-wrap:wrap">
        <el-input v-model="pickerKeyword" :placeholder="$t('编码 / 名称 / 关键字')" clearable style="width:260px" />
        <el-select v-model="pickerCategory" :placeholder="$t('分类')" clearable style="width:160px" @change="reloadPicker">
          <el-option v-for="item in pickerCategoryOptions" :key="item.value" :value="item.value" :label="$t(item.label)" />
        </el-select>
        <el-select v-model="pickerStatus" :placeholder="$t('状态')" style="width:130px" @change="reloadPicker">
          <el-option :label="$t('启用')" value="active" />
          <el-option :label="$t('停用')" value="inactive" />
          <el-option :label="$t('全部')" value="" />
        </el-select>
      </div>
      <ScrollTable ref="pickerTableRef" :loader="fetchPicker" height="400px" highlight-current-row
        :row-class-name="pickerRowClass" @row-click="selectPickerRow" @loaded="onPickerLoaded">
        <el-table-column prop="code" :label="$t('编码')" width="110" />
        <el-table-column prop="name" :label="$t('产品名称')" min-width="220" />
        <el-table-column :label="$t('分类')" width="120">
          <template #default="{ row }">{{ row.product_type === 'combination' ? $t('产品组合') : $t(categoryLabel(row.category)) }}</template>
        </el-table-column>
        <el-table-column prop="unit" :label="$t('单位')" width="80" />
        <el-table-column :label="$t('状态')" width="90">
          <template #default="{ row }">
            <el-tag size="small" :type="row.status === 'active' ? 'success' : 'info'">
              {{ row.status === 'active' ? $t('启用') : $t('停用') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="$t('单价')" width="110" align="right">
          <template #default="{ row }">{{ money(row.sale_price) }}</template>
        </el-table-column>
      </ScrollTable>
      <div class="picker-footer">
        <div class="picker-actions">
          <el-button @click="pickerVisible = false">{{ $t('取消') }}</el-button>
          <el-button type="primary" :disabled="!pickerSelectedRow" @click="confirmPicker">{{ $t('确认选择') }}</el-button>
        </div>
      </div>
    </el-dialog>

    <!-- 产品 / 服务编辑 -->
    <el-dialog v-model="productDialog" :title="$t(`${productEditingId ? '编辑' : '新增'}${productForm.product_type === 'service' ? '服务' : '产品'}`)" width="760px">
      <el-form label-width="120px">
        <el-row :gutter="12">
          <el-col :xs="24" :sm="12"><el-form-item :label="$t(productForm.product_type === 'service' ? '服务名称' : '产品名称')" required><el-input v-model="productForm.name" /></el-form-item></el-col>
          <el-col :xs="24" :sm="12"><el-form-item :label="$t('英文名称')"><el-input v-model="productForm.name_en" /></el-form-item></el-col>
        </el-row>
        <el-row :gutter="12">
          <el-col :xs="24" :sm="12"><el-form-item :label="$t('高棉语名称')"><el-input v-model="productForm.name_km" /></el-form-item></el-col>
          <el-col v-if="productForm.product_type !== 'service'" :xs="24" :sm="12">
            <el-form-item :label="$t('单位')"><el-input v-model="productForm.unit" /></el-form-item>
          </el-col>
        </el-row>
        <el-form-item :label="$t('在售状态')">
          <el-radio-group v-model="productForm.sale_status">
            <el-radio value="on_sale">{{ $t('上架在售') }}</el-radio>
            <el-radio value="off_sale">{{ $t('已下架') }}</el-radio>
          </el-radio-group>
        </el-form-item>

        <template v-if="productForm.product_type === 'service'">
          <el-form-item :label="$t('服务简介')" required>
            <el-input v-model="productForm.service_description" type="textarea" :rows="4"
              maxlength="500" show-word-limit :placeholder="$t('请输入服务简介（500字以内）')" />
          </el-form-item>
          <el-form-item :label="$t('服务用途')">
            <el-checkbox v-model="productForm.service_retail_enabled">{{ $t('可零售服务') }}</el-checkbox>
            <el-checkbox v-model="productForm.service_package_enabled">{{ $t('套餐服务') }}</el-checkbox>
            <div class="muted" style="width:100%">{{ $t('勾选“可零售服务”后可在门店销售选择；勾选“套餐服务”后可在套餐定制中选择') }}</div>
          </el-form-item>
          <el-form-item v-if="productEditingId" :label="$t('当前定价')">
            <div class="service-pricing-readonly">
              <div class="service-pricing-readonly__line">
                <el-tag :type="productForm.service_pricing_mode === 'ratio' ? 'warning' : 'success'" size="small">
                  {{ productForm.service_pricing_mode === 'ratio' ? $t('按比例计算') : $t('固定价格') }}
                </el-tag>
                <b v-if="productForm.service_pricing_mode === 'fixed'">{{ money(productForm.sale_price) }}</b>
              </div>
              <div v-if="productForm.service_pricing_mode === 'ratio'" class="service-pricing-readonly__ratios">
                <span>{{ $t('光伏板') }} {{ Number(productForm.service_ratio_module || 0) }}%</span>
                <span>{{ $t('逆变器') }} {{ Number(productForm.service_ratio_inverter || 0) }}%</span>
                <span>{{ $t('电池') }} {{ Number(productForm.service_ratio_battery || 0) }}%</span>
              </div>
              <div class="muted">
                {{ $t('最低服务价') }}：{{ productForm.min_service_price === null || productForm.min_service_price === undefined || productForm.min_service_price === '' ? '-' : money(productForm.min_service_price) }}
              </div>
              <div class="muted service-pricing-readonly__tip">
                {{ $t('服务价格已统一由「销售管理 - 销售定价」维护，避免两个入口重复修改导致口径不一致。') }}
              </div>
              <el-button type="primary" plain size="small" @click="goServicePricing">
                {{ $t('前往销售定价配置') }}
              </el-button>
            </div>
          </el-form-item>

          <template v-else>
            <el-form-item :label="$t('定价方式')" required>
              <el-radio-group v-model="productForm.service_pricing_mode">
                <el-radio value="fixed">{{ $t('固定价格') }}</el-radio>
                <el-radio value="ratio">{{ $t('按比例计算') }}</el-radio>
              </el-radio-group>
            </el-form-item>
            <el-form-item v-if="productForm.service_pricing_mode === 'fixed'" :label="$t('固定价格')">
              <el-input-number v-model="productForm.sale_price" :min="0" :precision="2" style="width:220px" />
            </el-form-item>
            <template v-else>
              <el-form-item :label="$t('光伏板价格比例')">
                <el-input-number v-model="productForm.service_ratio_module" :min="0" :max="100" :precision="2" style="width:180px" />
                <span class="muted" style="margin-left:8px">%</span>
              </el-form-item>
              <el-form-item :label="$t('逆变器价格比例')">
                <el-input-number v-model="productForm.service_ratio_inverter" :min="0" :max="100" :precision="2" style="width:180px" />
                <span class="muted" style="margin-left:8px">%</span>
              </el-form-item>
              <el-form-item :label="$t('电池价格比例')">
                <el-input-number v-model="productForm.service_ratio_battery" :min="0" :max="100" :precision="2" style="width:180px" />
                <span class="muted" style="margin-left:8px">%</span>
              </el-form-item>
              <div class="muted" style="margin:0 0 12px 120px">
                {{ $t('服务项售价 = 套餐内光伏板金额 × 光伏板比例 + 套餐内逆变器金额 × 逆变器比例 + 套餐内电池金额 × 电池比例') }}
              </div>
            </template>
            <el-form-item :label="$t('最低服务价')">
              <el-input-number v-model="productForm.min_service_price" :min="0" :precision="2" :value-on-clear="null" style="width:220px" />
              <span class="muted" style="margin-left:8px">{{ $t('促销后金额不得低于该价格，留空表示不限制') }}</span>
            </el-form-item>
          </template>
        </template>

        <template v-else>
          <el-row :gutter="12">
            <el-col :xs="24" :sm="12">
              <el-form-item :label="$t('分类')">
                <el-select v-model="productForm.category" style="width:100%" @change="onProductCategoryChange">
                  <el-option v-for="item in options.product_categories.filter((c) => c.value !== 'package')" :key="item.value"
                    :label="$t(item.label)" :value="item.value" />
                </el-select>
              </el-form-item>
            </el-col>
            <el-col :xs="24" :sm="12">
              <el-form-item :label="$t('分类标签')">
                <el-select v-model="productForm.material_tag" style="width:100%">
                  <el-option v-for="item in MATERIAL_TAGS" :key="item.value" :label="$t(item.label)" :value="item.value" />
                </el-select>
              </el-form-item>
            </el-col>
          </el-row>
          <el-row :gutter="12">
            <el-col :xs="24" :sm="12"><el-form-item :label="$t('供应商')">
              <el-select v-model="productForm.supplier_id" clearable filterable style="width:100%">
                <el-option v-for="item in options.suppliers" :key="item.id" :label="item.name" :value="item.id" />
              </el-select>
            </el-form-item></el-col>
          </el-row>
          <el-row :gutter="12">
            <el-col :xs="24" :sm="12" :lg="8"><el-form-item :label="$t('品牌')"><el-input v-model="productForm.brand" /></el-form-item></el-col>
            <el-col :xs="24" :sm="12" :lg="8"><el-form-item :label="$t('型号')"><el-input v-model="productForm.model" /></el-form-item></el-col>
            <el-col :xs="24" :sm="12" :lg="8"><el-form-item :label="$t('规格')"><el-input v-model="productForm.spec" /></el-form-item></el-col>
          </el-row>
          <el-form-item v-if="parameterTemplateLoading" :label="$t('规格参数')">
            <span class="muted">{{ $t('加载中...') }}</span>
          </el-form-item>
          <el-form-item v-else-if="specFields.length" :label="$t('规格参数')">
            <el-row :gutter="12" style="width:100%;max-height:320px;overflow:auto">
              <el-col v-for="field in specFields" :key="field.code" :xs="24" :sm="12" :lg="8">
                <div class="muted" style="margin-bottom:4px">
                  <span v-if="field.is_required" style="color:#f56c6c">* </span>{{ $t(field.name) }}<span v-if="field.unit"> ({{ field.unit }})</span>
                </div>
                <el-input v-if="field.data_type === 'text'" v-model="specForm[field.code]" clearable />
                <el-input-number v-else-if="field.data_type === 'number'" v-model="specForm[field.code]"
                  :min="fieldRule(field, 'min')" :max="fieldRule(field, 'max')"
                  :precision="fieldRules(field).integer ? 0 : 2" :step="fieldRules(field).integer ? 1 : 0.01"
                  :value-on-clear="null" style="width:100%" />
                <el-select v-else-if="field.data_type === 'select'" v-model="specForm[field.code]" clearable style="width:100%">
                  <el-option v-for="item in fieldOptions(field)" :key="item.value" :label="item.label" :value="item.value" />
                </el-select>
                <el-switch v-else-if="field.data_type === 'boolean'" v-model="specForm[field.code]" />
                <el-input v-else v-model="specForm[field.code]" clearable />
              </el-col>
            </el-row>
          </el-form-item>
        </template>
      </el-form>
      <template #footer>
        <el-button @click="productDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="saveProduct">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>

    <!-- 套餐明细（只读）：所有角色均可查看套餐各项内容与各项价格 -->
    <el-dialog v-model="packageDetailVisible" :title="$t('套餐明细')" width="880px">
      <template v-if="packageDetail">
        <el-descriptions :column="2" border size="small">
          <el-descriptions-item :label="$t('套餐编码')">{{ packageDetail.code }}</el-descriptions-item>
          <el-descriptions-item :label="$t('套餐名称')">{{ packageDetail.name }}</el-descriptions-item>
          <el-descriptions-item :label="$t('状态')">
            <el-tag size="small" :type="packageStatusType(packageDetail.package_status)">
              {{ packageStatusLabel(packageDetail.package_status) }}
            </el-tag>
          </el-descriptions-item>
          <el-descriptions-item :label="$t('套餐售价')">{{ money(packageDetail.sale_price) }}</el-descriptions-item>
          <el-descriptions-item :label="$t('产品项数')">{{ packageDetail.component_count }}</el-descriptions-item>
          <el-descriptions-item :label="$t('创建人')">{{ packageDetail.created_by_name || '-' }}</el-descriptions-item>
          <el-descriptions-item :label="$t('创建时间')">{{ packageDetail.created_at }}</el-descriptions-item>
          <el-descriptions-item :label="$t('说明')">{{ packageDetail.spec || '-' }}</el-descriptions-item>
        </el-descriptions>
        <div v-for="group in packageDetailGroups" :key="group.key" class="pkg-detail-group">
          <div class="pkg-detail-title">{{ $t(group.label) }}（{{ group.lines.length }}）</div>
          <el-table :data="group.lines" size="small" border>
            <el-table-column prop="component_code" :label="$t('组件编码')" width="110" />
            <el-table-column :label="$t('组件名称')" min-width="240">
              <template #default="{ row }">
                <div>{{ row.component_name }}</div>
                <div v-for="(member, memberIndex) in (row.members || [])" :key="memberIndex" class="muted">
                  {{ $t('包含组件：{name} × {qty}{unit}（单价 {price}，小计 {subtotal}）', {
                    name: member.component_name,
                    qty: Number(member.qty || 0) * Number(row.qty || 0),
                    unit: member.component_unit || '',
                    price: money(member.component_sale_price),
                    subtotal: money(Number(member.component_sale_price || 0) * Number(member.qty || 0) * Number(row.qty || 0)),
                  }) }}
                </div>
                <div v-for="(service, serviceIndex) in (row.service_members || [])" :key="`s-${serviceIndex}`" class="muted">
                  {{ $t('包含服务：{name} × {qty}（服务单价 {price}{ratio}）', {
                    name: service.product_name,
                    qty: Number(service.qty || 0) * Number(row.qty || 0),
                    price: money(service.unit_price),
                    ratio: service.pricing_mode === 'ratio' ? $t('，按比例计算') : '',
                  }) }}
                </div>
              </template>
            </el-table-column>
            <el-table-column prop="qty" :label="$t('数量')" width="80" align="right" />
            <el-table-column prop="component_unit" :label="$t('单位')" width="70" />
            <el-table-column :label="$t('组件售价')" width="110" align="right">
              <template #default="{ row }">{{ money(row.component_sale_price) }}</template>
            </el-table-column>
            <el-table-column :label="$t('小计')" width="110" align="right">
              <template #default="{ row }">{{ money(Number(row.component_sale_price || 0) * Number(row.qty || 0)) }}</template>
            </el-table-column>
          </el-table>
        </div>
        <div v-if="!packageDetailGroups.length" class="muted" style="margin-top:12px">{{ $t('套餐暂无组件') }}</div>
        <div class="pkg-detail-totals">
          <span>{{ $t('产品价格小计') }}：<b>{{ money(packageDetailTotals.product) }}</b></span>
          <span>{{ $t('服务价格小计') }}：<b>{{ money(packageDetailTotals.service) }}</b></span>
          <span class="pkg-detail-total">{{ $t('总计价格') }}：<b>{{ money(packageDetailTotals.total) }}</b></span>
        </div>
      </template>
      <template #footer>
        <el-button type="primary" :loading="exportingPackagePdf" @click="exportPackagePdf">{{ $t('导出 PDF') }}</el-button>
        <el-button @click="packageDetailVisible = false">{{ $t('关闭') }}</el-button>
      </template>
    </el-dialog>

    <!-- 套餐编辑（使用公共套餐模拟器组件） -->
    <el-dialog v-model="packageDialog" :title="$t(`${packageEditingId ? '编辑' : '新增'}套餐`)" width="860px">
      <PackageSimulator v-model:form="packageForm" v-model:lines="packageLines"
        :options="options" :extra-products="packageExtraProducts" :show-cost="canMaintain" show-min-price />
      <template #footer>
        <el-button @click="packageDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="savePackage">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>

    <!-- 服务组合查看 -->
    <el-dialog v-model="servicePackageDetailVisible" :title="$t('服务组合明细')" width="820px">
      <template v-if="servicePackageDetail">
        <el-descriptions :column="2" border size="small">
          <el-descriptions-item :label="$t('服务组合编码')">{{ servicePackageDetail.code }}</el-descriptions-item>
          <el-descriptions-item :label="$t('服务组合名称')">{{ servicePackageDetail.name }}</el-descriptions-item>
          <el-descriptions-item :label="$t('服务项数')">{{ servicePackageDetail.component_count }}</el-descriptions-item>
          <el-descriptions-item :label="$t('状态')">
            <el-tag size="small" :type="servicePackageDetail.status === 'active' ? 'success' : 'info'">
              {{ servicePackageDetail.status === 'active' ? $t('启用') : $t('停用') }}
            </el-tag>
          </el-descriptions-item>
          <el-descriptions-item :label="$t('定价方式')">
            {{ servicePackageDetail.service_package_pricing_mode === 'manual' ? $t('手动定价') : $t('明细累加') }}
          </el-descriptions-item>
          <el-descriptions-item :label="$t('参考售价')">
            <span v-if="servicePackageDetail.has_ratio_pricing">{{ $t('按比例计价') }}</span>
            <span v-else>{{ money(servicePackageDetail.sale_price) }}</span>
          </el-descriptions-item>
          <el-descriptions-item :label="$t('说明')">{{ servicePackageDetail.spec || '-' }}</el-descriptions-item>
        </el-descriptions>
        <el-table :data="servicePackageDetail.components || []" size="small" border style="margin-top:12px">
          <el-table-column prop="component_code" :label="$t('服务编码')" width="110" />
          <el-table-column prop="component_name" :label="$t('服务名称')" min-width="150" />
          <el-table-column prop="qty" :label="$t('数量')" width="80" align="right" />
          <el-table-column :label="$t('服务简介')" min-width="260">
            <template #default="{ row }">{{ row.component_service_description || '-' }}</template>
          </el-table-column>
          <el-table-column :label="$t('定价方式')" width="150">
            <template #default="{ row }">
              <span v-if="row.component_service_pricing_mode === 'ratio'">
                {{ $t('按比例') }}：{{ row.component_service_ratio_module }}% / {{ row.component_service_ratio_inverter }}% / {{ row.component_service_ratio_battery }}%
              </span>
              <span v-else>{{ $t('固定价格') }}</span>
            </template>
          </el-table-column>
          <el-table-column :label="$t('单价')" width="110" align="right">
            <template #default="{ row }">
              <span v-if="row.component_service_pricing_mode === 'ratio'">{{ $t('按比例') }}</span>
              <span v-else>{{ money(row.unit_price) }}</span>
            </template>
          </el-table-column>
          <el-table-column :label="$t('金额')" width="110" align="right">
            <template #default="{ row }">
              <span v-if="row.component_service_pricing_mode === 'ratio'">{{ $t('按比例') }}</span>
              <span v-else>{{ money(row.amount) }}</span>
            </template>
          </el-table-column>
        </el-table>
        <div class="service-pkg-summary">
          <span>
            {{ $t('明细累加价') }}：
            <b>{{ money(servicePackageDetail.auto_sale_price) }}</b>
            <span v-if="servicePackageDetail.has_ratio_pricing" class="muted"> · {{ $t('含按比例计价服务，实际以套餐/项目为准') }}</span>
          </span>
          <span>
            {{ $t('服务组合售价') }}：
            <b v-if="servicePackageDetail.service_package_pricing_mode !== 'manual' && servicePackageDetail.has_ratio_pricing">
              {{ $t('按比例计价') }}
            </b>
            <b v-else>{{ money(servicePackageDetail.sale_price) }}</b>
          </span>
        </div>
      </template>
      <template #footer>
        <el-button @click="servicePackageDetailVisible = false">{{ $t('关闭') }}</el-button>
      </template>
    </el-dialog>

    <!-- 服务组合编辑（仅系统管理员） -->
    <el-dialog v-model="servicePackageDialog" :title="$t(`${servicePackageEditingId ? '编辑' : '新增'}服务组合`)" width="760px">
      <el-form label-width="110px">
        <el-row :gutter="12">
          <el-col :xs="24" :sm="12"><el-form-item :label="$t('服务组合名称')" required><el-input v-model="servicePackageForm.name" /></el-form-item></el-col>
          <el-col :xs="24" :sm="12"><el-form-item :label="$t('英文名称')"><el-input v-model="servicePackageForm.name_en" /></el-form-item></el-col>
        </el-row>
        <el-row :gutter="12">
          <el-col :xs="24" :sm="12"><el-form-item :label="$t('高棉语名称')"><el-input v-model="servicePackageForm.name_km" /></el-form-item></el-col>
          <el-col :xs="24" :sm="12"><el-form-item :label="$t('说明')"><el-input v-model="servicePackageForm.spec" /></el-form-item></el-col>
        </el-row>
        <el-row :gutter="12">
          <el-col :xs="24" :sm="12">
            <el-form-item :label="$t('定价方式')">
              <el-radio-group v-model="servicePackageForm.service_package_pricing_mode" @change="onServicePackagePricingModeChange">
                <el-radio-button value="auto">{{ $t('明细累加') }}</el-radio-button>
                <el-radio-button value="manual">{{ $t('手动定价') }}</el-radio-button>
              </el-radio-group>
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12">
            <el-form-item :label="$t('售价')">
              <el-input-number v-if="servicePackageForm.service_package_pricing_mode === 'manual'"
                v-model="servicePackageForm.sale_price" :min="0" :precision="2" :step="1" style="width:100%" />
              <span v-else>
                {{ money(servicePackageAutoPrice) }}
                <span v-if="servicePackageHasRatio" class="muted"> · {{ $t('含按比例计价服务，实际以套餐/项目为准') }}</span>
              </span>
            </el-form-item>
          </el-col>
        </el-row>
        <el-form-item :label="$t('最低服务价')">
          <el-input-number v-model="servicePackageForm.min_service_price" :min="0" :precision="2" :value-on-clear="null" style="width:220px" />
          <span class="muted" style="margin-left:8px">{{ $t('促销后金额不得低于该价格，留空表示不限制') }}</span>
        </el-form-item>
        <el-form-item :label="$t('包含服务项')" required>
          <el-select v-model="servicePackageForm.service_ids" multiple filterable style="width:100%"
            :placeholder="$t('请选择一个或多个服务项')" @change="syncServicePackageQuantities">
            <el-option v-for="item in serviceOptions" :key="item.id" :value="item.id"
              :label="`${item.code} ${item.name}`" />
          </el-select>
        </el-form-item>
        <div v-if="servicePackageSelectedServices.length" class="service-pkg-price-title">{{ $t('价格明细') }}</div>
        <div v-for="service in servicePackageSelectedServices" :key="service.id" class="service-pkg-preview">
          <div class="service-pkg-row">
            <div class="service-pkg-name">
              <b>{{ service.code }} {{ service.name }}</b>
              <el-tag size="small" style="margin-left:8px" :type="service.service_pricing_mode === 'ratio' ? 'warning' : 'info'">
                {{ service.service_pricing_mode === 'ratio' ? $t('按比例计算') : $t('固定价格') }}
              </el-tag>
            </div>
            <div class="service-pkg-pricing">
              <div class="service-pkg-field">
                <span class="muted">{{ $t('单价') }}</span>
                <span v-if="service.service_pricing_mode === 'ratio'">{{ $t('按比例') }}</span>
                <span v-else>{{ money(service.sale_price) }}</span>
              </div>
              <div class="service-pkg-qty">
                <span class="muted">{{ $t('数量') }}</span>
                <el-input-number v-model="servicePackageForm.service_qtys[String(service.id)]"
                  :min="1" :precision="0" :step="1" size="small" style="width:110px" />
              </div>
              <div class="service-pkg-field">
                <span class="muted">{{ $t('金额') }}</span>
                <b v-if="service.service_pricing_mode !== 'ratio'">{{ money(servicePackageLineAmount(service)) }}</b>
                <b v-else>{{ $t('按比例') }}</b>
              </div>
            </div>
          </div>
          <div class="muted">{{ service.service_description || '-' }}</div>
        </div>
        <div v-if="servicePackageSelectedServices.length" class="service-pkg-summary">
          <span>
            {{ $t('明细累加价') }}：<b>{{ money(servicePackageAutoPrice) }}</b>
            <span v-if="servicePackageHasRatio" class="muted"> · {{ $t('含按比例计价服务，实际以套餐/项目为准') }}</span>
          </span>
          <span>
            {{ $t('服务组合售价') }}：<b>{{ money(servicePackageEffectivePrice) }}</b>
          </span>
        </div>
      </el-form>
      <template #footer>
        <el-button @click="servicePackageDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="saveServicePackage">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>

    <!-- 物理删除被引用：列出不能删除的原因与前提条件 -->
    <el-dialog v-model="deleteBlockedVisible" :title="$t('无法删除「{name}」', { name: deleteBlockedName })" width="640px">
      <div class="delete-blocked-intro">{{ $t('该产品仍被以下数据引用，请先满足前提条件后再删除：') }}</div>
      <div v-for="(item, index) in deleteBlockedItems" :key="index" class="delete-blocked-item">
        <div><b>{{ $t('原因：') }}</b>{{ item.reason }}</div>
        <div v-if="item.prerequisite"><b>{{ $t('前提条件：') }}</b>{{ item.prerequisite }}</div>
      </div>
      <template #footer>
        <el-button type="primary" @click="deleteBlockedVisible = false">{{ $t('知道了') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.pkg-detail-group { margin-top: 12px; }
.pkg-detail-title { font-weight: 600; font-size: 13px; color: #606266; margin-bottom: 6px; }
.pkg-group { margin-bottom: 10px; }
.pkg-group-title { font-weight: 600; font-size: 13px; color: #606266; margin-bottom: 6px; }
.component-lines .line-row { display: grid; grid-template-columns: minmax(0, 1fr) 130px 110px 30px; gap: 8px; margin-bottom: 8px; align-items: center; }
.picker-field { width: 100%; min-width: 0; cursor: pointer; }
.picker-field :deep(.el-input__wrapper),
.picker-field :deep(.el-input__inner) { cursor: pointer; }
.component-lines .line-qty { width: 130px; }
.component-lines .line-price { width: 110px; text-align: right; }
.component-lines .line-delete { width: 30px; height: 30px; min-height: 30px; padding: 0; margin: 0; justify-self: end; }
.package-pricing-note { margin-left: 110px; }
.service-pkg-price-title { margin: 4px 0 8px 110px; font-size: 13px; font-weight: 600; color: #606266; }
.service-pkg-preview { margin: 0 0 10px 110px; padding: 8px 10px; border: 1px solid var(--el-border-color-lighter); border-radius: 6px; font-size: 12px; line-height: 1.6; }
.service-pkg-row { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px; }
.service-pkg-name { min-width: 0; }
.service-pkg-pricing { display: flex; align-items: center; flex-wrap: wrap; gap: 14px; flex: none; }
.service-pkg-field { display: flex; align-items: center; gap: 6px; white-space: nowrap; }
.service-pkg-qty { display: flex; align-items: center; gap: 6px; flex: none; }
.service-pkg-summary { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px; margin: 4px 0 12px 110px; padding: 8px 10px; border-radius: 6px; background: var(--el-fill-color-light); font-size: 13px; }
.service-pkg-summary b { color: var(--el-color-primary); }
.pkg-detail-totals { display: flex; align-items: center; justify-content: flex-end; flex-wrap: wrap; gap: 16px; margin-top: 14px; padding: 10px 12px; border-radius: 6px; background: var(--el-fill-color-light); font-size: 13px; }
.pkg-detail-totals b { color: var(--el-color-primary); }
.pkg-detail-totals .pkg-detail-total { padding-left: 16px; border-left: 1px solid var(--el-border-color); font-weight: 600; }
.picker-footer { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; margin-top: 10px; }
.picker-actions { display: flex; align-items: center; gap: 8px; margin-left: auto; }
.picker-actions .el-button { margin-left: 0; }
:deep(.el-table .picker-selected td) { background: var(--el-color-primary-light-9); }
.delete-blocked-intro { margin-bottom: 10px; color: #606266; font-size: 13px; }
.delete-blocked-item { padding: 10px 12px; margin-bottom: 8px; border-radius: 6px; background: var(--el-fill-color-light); font-size: 13px; line-height: 1.7; }
.delete-blocked-item b { color: #303133; }
.service-pricing-readonly {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  width: 100%;
  padding: 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-fill-color-lighter);
}
.service-pricing-readonly__line {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}
.service-pricing-readonly__ratios {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
  color: var(--el-text-color-regular);
  font-size: 13px;
}
.service-pricing-readonly__tip {
  line-height: 1.55;
  max-width: 460px;
}

@media (max-width: 768px) {
  .picker-filters { display: grid !important; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .picker-filters > .el-input { grid-column: 1 / -1; width: 100% !important; }
  .picker-filters > .el-select { width: 100% !important; min-width: 0; }
  .picker-footer { flex-direction: column; align-items: stretch; }
  .picker-actions { width: 100%; margin-left: 0; }
  .picker-actions .el-button { flex: 1; min-height: 40px; margin: 0; }
  .component-lines .line-row { grid-template-columns: 96px minmax(0, 1fr) 36px; }
  .component-lines .picker-field { grid-column: 1 / -1; }
  .component-lines .line-qty { grid-column: 1; grid-row: 2; width: 96px !important; }
  .component-lines .line-price { grid-column: 2; grid-row: 2; width: auto !important; text-align: right !important; }
  .component-lines .line-delete { grid-column: 3; grid-row: 2; }
  .package-pricing-note { margin-left: 0; }
  .service-pkg-preview { margin-left: 0; }
  .service-pkg-price-title { margin-left: 0; }
  .service-pkg-summary { margin-left: 0; }
}
</style>
