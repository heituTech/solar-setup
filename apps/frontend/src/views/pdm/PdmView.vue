<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { ArrowDown, Close } from '@element-plus/icons-vue';
import { get, post, patch, put, del } from '@/api/client';
import { money } from '@/utils/format';
import { salePriceByMargin, DEFAULT_GROSS_MARGIN } from '@/utils/pricing';
import { defaultCategoryFor } from '@/utils/pickerCategory';
import { t } from '@/i18n';
import { useAuthStore } from '@/stores/auth';
import ScrollTable from '@/components/ScrollTable.vue';

const auth = useAuthStore();
// 产品主数据维护仅系统管理员；店长/店员只读查看，且接口层已对非管理员隐藏成本
const canMaintain = computed(() => auth.role === 'admin');
// 套餐：门店角色可自建模拟套餐（仅本人可见），上架需店长审批
const canMaintainPackages = computed(() => ['admin', 'store_manager', 'store_clerk'].includes(auth.role));

const active = ref('products');
const options = ref({ suppliers: [], product_categories: [], products: [] });

const productTableRef = ref(null);
const packageTableRef = ref(null);
const productState = reactive({ keyword: '', category: '', status: '' });
const packageState = reactive({ keyword: '', package_status: '' });

// 按产品分类展示不同的结构化规格字段，落到 products.spec_json
const SPEC_SCHEMA = {
  module: [
    { key: 'power_w', label: '功率(W)', type: 'number' },
    { key: 'efficiency', label: '效率(%)', type: 'number' },
    { key: 'width_mm', label: '宽度(mm)', type: 'number' },
    { key: 'height_mm', label: '高度(mm)', type: 'number' },
    { key: 'weight_kg', label: '重量(kg)', type: 'number' },
    { key: 'thickness_mm', label: '厚度(mm)', type: 'number' },
    { key: 'cell_type', label: '电池片类型', type: 'text' },
    { key: 'cells', label: '电池片数', type: 'number' },
    { key: 'vmp_v', label: '工作电压 Vmp(V)', type: 'number' },
    { key: 'imp_a', label: '工作电流 Imp(A)', type: 'number' },
    { key: 'voc_v', label: '开路电压 Voc(V)', type: 'number' },
    { key: 'isc_a', label: '短路电流 Isc(A)', type: 'number' },
    { key: 'noct_power_w', label: 'NOCT 最大功率(W)', type: 'number' },
    { key: 'noct_vmp_v', label: 'NOCT 工作电压(V)', type: 'number' },
    { key: 'noct_imp_a', label: 'NOCT 工作电流(A)', type: 'number' },
    { key: 'noct_voc_v', label: 'NOCT 开路电压(V)', type: 'number' },
    { key: 'noct_isc_a', label: 'NOCT 短路电流(A)', type: 'number' },
    { key: 'max_system_voltage', label: '最大系统电压', type: 'text' },
    { key: 'max_series_fuse', label: '最大串联熔丝', type: 'text' },
    { key: 'operating_temp', label: '工作温度', type: 'text' },
    { key: 'bifacial_power_w', label: '双面增益功率(W)', type: 'number' },
    { key: 'bifacial_vmp_v', label: '双面工作电压(V)', type: 'number' },
    { key: 'bifacial_imp_a', label: '双面工作电流(A)', type: 'number' },
    { key: 'bifacial_voc_v', label: '双面开路电压(V)', type: 'number' },
    { key: 'bifacial_isc_a', label: '双面短路电流(A)', type: 'number' },
    { key: 'bifaciality', label: '双面率', type: 'text' },
    { key: 'front_glass', label: '前板玻璃', type: 'text' },
    { key: 'back_glass', label: '背板玻璃', type: 'text' },
    { key: 'frame', label: '边框', type: 'text' },
    { key: 'junction_box', label: '接线盒', type: 'text' },
    { key: 'cable', label: '线缆', type: 'text' },
    { key: 'bypass_diodes', label: '旁路二极管', type: 'number' },
    { key: 'wind_snow_load', label: '风/雪载荷', type: 'text' },
    { key: 'connector', label: '连接器', type: 'text' },
    { key: 'packing', label: '包装', type: 'text' },
    { key: 'warranty_years', label: '质保(年)', type: 'number' },
  ],
  inverter: [
    { key: 'rated_kw', label: '额定功率(kW)', type: 'number' },
    { key: 'phases', label: '相数', type: 'text' },
    { key: 'mppt', label: 'MPPT 路数', type: 'number' },
    { key: 'topology', label: '输入制式', type: 'text' },
    { key: 'rated_input_voltage', label: '额定输入电压', type: 'text' },
    { key: 'input_voltage_range', label: '输入电压范围', type: 'text' },
    { key: 'input_freq_range', label: '输入频率范围', type: 'text' },
    { key: 'rated_power_battery_w', label: '电池逆变功率(W)', type: 'number' },
    { key: 'rated_power_pv_w', label: '光伏逆变功率(W)', type: 'number' },
    { key: 'output_voltage', label: '输出电压', type: 'text' },
    { key: 'output_freq', label: '输出频率', type: 'text' },
    { key: 'waveform', label: '波形', type: 'text' },
    { key: 'transfer_time', label: '切换时间', type: 'text' },
    { key: 'peak_power_va', label: '峰值功率(VA)', type: 'number' },
    { key: 'overload', label: '过载能力', type: 'text' },
    { key: 'grid_output_voltage', label: '并网输出电压', type: 'text' },
    { key: 'grid_voltage_range', label: '馈入电网电压范围', type: 'text' },
    { key: 'grid_freq_range', label: '馈入电网频率范围', type: 'text' },
    { key: 'rated_output_current', label: '标称输出电流', type: 'text' },
    { key: 'power_factor', label: '功率因数', type: 'text' },
    { key: 'max_efficiency', label: '最大转换效率(%)', type: 'number' },
    { key: 'battery_voltage', label: '电池额定电压', type: 'text' },
    { key: 'bulk_charge_voltage', label: '恒压充电电压', type: 'text' },
    { key: 'float_charge_voltage', label: '浮充充电电压', type: 'text' },
    { key: 'pv_charge_mode', label: 'PV 充电方式', type: 'text' },
    { key: 'pv_max_input_power', label: 'PV 最大输入功率', type: 'text' },
    { key: 'mppt_voltage_range', label: 'MPPT 输入电压范围', type: 'text' },
    { key: 'mppt_best_voltage_range', label: '最佳 Vmp 工作范围', type: 'text' },
    { key: 'pv_max_input_voltage', label: '最大 PV 输入电压', type: 'text' },
    { key: 'pv_max_input_current', label: '最大 PV 输入电流', type: 'text' },
    { key: 'pv_max_charge_current', label: '最大 PV 充电电流', type: 'text' },
    { key: 'grid_max_charge_current', label: '最大市电充电电流', type: 'text' },
    { key: 'max_charge_current', label: '最大充电电流', type: 'text' },
    { key: 'lcd', label: 'LCD 显示', type: 'text' },
    { key: 'rs232', label: 'RS232', type: 'text' },
    { key: 'comm_slot', label: '扩展插槽通讯接口', type: 'text' },
    { key: 'parallel', label: '并机接口', type: 'text' },
    { key: 'operating_temp', label: '运行环境温度', type: 'text' },
    { key: 'operating_humidity', label: '运行环境湿度', type: 'text' },
    { key: 'storage_temp', label: '储存温度', type: 'text' },
    { key: 'altitude', label: '海拔', type: 'text' },
    { key: 'noise', label: '噪音', type: 'text' },
    { key: 'certification', label: '标准认证', type: 'text' },
  ],
  battery: [
    { key: 'capacity_kwh', label: '容量(kWh)', type: 'number' },
    { key: 'voltage', label: '电压(V)', type: 'number' },
    { key: 'cycles', label: '循环次数', type: 'number' },
    { key: 'battery_type', label: '电池类型', type: 'text' },
    { key: 'operating_voltage', label: '工作电压', type: 'text' },
    { key: 'max_current_a', label: '最大充放电电流(A)', type: 'number' },
    { key: 'peak_current_a', label: '峰值电流(15s)(A)', type: 'number' },
    { key: 'max_power_w', label: '最大充放电功率(W)', type: 'number' },
    { key: 'dod', label: '放电深度(DOD)', type: 'text' },
    { key: 'scalability', label: '可扩展性', type: 'text' },
    { key: 'communication', label: '通讯接口', type: 'text' },
    { key: 'protection_level', label: '防护等级', type: 'text' },
    { key: 'charge_temp', label: '充电温度', type: 'text' },
    { key: 'discharge_temp', label: '放电温度', type: 'text' },
    { key: 'display', label: '显示', type: 'text' },
    { key: 'installation', label: '安装方式', type: 'text' },
    { key: 'protection', label: '保护功能', type: 'text' },
    { key: 'warranty_years', label: '质保(年)', type: 'number' },
    { key: 'net_weight_kg', label: '净重(kg)', type: 'number' },
    { key: 'gross_weight_kg', label: '毛重(kg)', type: 'number' },
    { key: 'dimensions', label: '产品尺寸', type: 'text' },
    { key: 'package_dimension', label: '包装尺寸', type: 'text' },
    { key: 'charge_voltage', label: '最大充电电压', type: 'text' },
    { key: 'float_voltage', label: '浮充电压', type: 'text' },
    { key: 'cut_off_voltage', label: '截止电压', type: 'text' },
  ],
  bracket: [
    { key: 'material', label: '材质', type: 'text' },
    { key: 'thickness_mm', label: '厚度(mm)', type: 'number' },
  ],
  cable: [
    { key: 'section_mm2', label: '截面积(mm²)', type: 'number' },
    { key: 'voltage', label: '耐压(V)', type: 'number' },
  ],
  distribution_box: [
    { key: 'rated_kw', label: '额定功率(kW)', type: 'number' },
    { key: 'ip', label: '防护等级', type: 'text' },
  ],
  other: [],
  package: [],
};

const categoryLabel = (value) => (options.value.product_categories.find((item) => item.value === value) || {}).label || value;
const componentProducts = computed(() => (options.value.products || []).filter((item) => item.product_type !== 'package'));
const supplierName = (id) => (options.value.suppliers.find((item) => item.id === id) || {}).name || '-';

async function loadOptions() { options.value = await get('/master/options'); }

function fetchProducts({ page, page_size, sort_by, sort_order }) {
  const query = new URLSearchParams({ page, page_size });
  // 产品与服务中心分页签展示，类型由当前页签固定
  query.set('product_type', active.value === 'services' ? 'service' : 'material');
  if (productState.keyword) query.set('keyword', productState.keyword);
  if (active.value === 'products' && productState.category) query.set('category', productState.category);
  if (productState.status) query.set('status', productState.status);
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
const specFields = computed(() => SPEC_SCHEMA[productForm.value.category] || []);
// 售价 = 成本价 ÷（1 - 毛利润率），售价不可直接编辑，由系统管理员维护的毛利润率与成本价联动计算
const productSalePrice = computed(() => salePriceByMargin(productForm.value.cost_price, productForm.value.gross_margin));

function blankProduct(productType = 'material') {
  return {
    product_type: productType, name: '', name_en: '', name_km: '',
    category: productType === 'service' ? 'other' : 'module',
    brand: '', model: '', spec: '', unit: 'pcs', sale_price: 0, cost_price: 0,
    gross_margin: DEFAULT_GROSS_MARGIN, supplier_id: null,
  };
}

function openProductCreate(productType = 'material') {
  productForm.value = blankProduct(productType);
  specForm.value = {};
  productEditingId.value = null;
  productDialog.value = true;
}

async function openProductEdit(row) {
  const detail = await get(`/pdm/products/${row.id}`);
  productForm.value = {
    product_type: detail.product_type === 'service' ? 'service' : 'material',
    name: detail.name || '', name_en: detail.name_en || '', name_km: detail.name_km || '',
    category: detail.category || 'other', brand: detail.brand || '', model: detail.model || '',
    spec: detail.spec || '', unit: detail.unit || 'pcs',
    sale_price: Number(detail.sale_price || 0), cost_price: Number(detail.cost_price || 0),
    gross_margin: Number(detail.gross_margin === null || detail.gross_margin === undefined
      ? DEFAULT_GROSS_MARGIN : detail.gross_margin),
    supplier_id: detail.supplier_id || null,
  };
  specForm.value = detail.spec_json || {};
  productEditingId.value = row.id;
  productDialog.value = true;
}

async function saveProduct() {
  if (!productForm.value.name) return ElMessage.warning(t('请填写产品名称'));
  const payload = { ...productForm.value, sale_price: productSalePrice.value, spec_json: specForm.value };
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
    } else {
      ElMessage.error(error.message || t('保存失败'));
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

// ---------------- 套餐 ----------------
const PACKAGE_GROUPS = [
  { key: 'product', label: '产品' },
  { key: 'service', label: '服务' },
  { key: 'combination', label: '产品组合' },
];
const packageDialog = ref(false);
const packageEditingId = ref(null);
const packageForm = ref({});
const packageLines = ref([]);

const PACKAGE_STATUS_LABEL = { draft: '模拟', on_sale: '在售', void: '作废' };
const packageStatusLabel = (value) => t(PACKAGE_STATUS_LABEL[value] || value || '-');
const packageStatusType = (value) => (value === 'on_sale' ? 'success' : value === 'void' ? 'info' : 'warning');

function groupOfProduct(product) {
  if (!product) return null;
  if (product.product_type === 'combination') return 'combination';
  if (product.product_type === 'service') return 'service';
  return 'product';
}
const packageGroupLines = (group) => packageLines.value
  .map((line, index) => ({ line, index }))
  .filter(({ line }) => line.group === group);

const pickedProducts = ref(new Map());
const componentMap = computed(() => {
  const map = new Map((options.value.products || []).map((item) => [Number(item.id), item]));
  for (const [id, product] of pickedProducts.value) if (!map.has(Number(id))) map.set(Number(id), product);
  return map;
});
const bomCost = computed(() => Math.round(packageLines.value.reduce((sum, line) => {
  const product = componentMap.value.get(Number(line.component_product_id));
  return sum + (product ? Number(product.cost_price) * Number(line.qty || 0) : 0);
}, 0) * 100) / 100);
// 套餐售价由组件售价自动汇总，不允许人工维护
const packageSaleTotal = computed(() => Math.round(packageLines.value.reduce((sum, line) => {
  const product = componentMap.value.get(Number(line.component_product_id));
  return sum + (product ? Number(product.sale_price) * Number(line.qty || 0) : 0);
}, 0) * 100) / 100);
const packageMargin = computed(() => {
  const price = packageSaleTotal.value;
  if (!price) return 0;
  return Math.round((price - bomCost.value) / price * 10000) / 100;
});

function blankPackage() {
  return { name: '', name_en: '', name_km: '', spec: '' };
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

function openPackageCreate() {
  packageForm.value = blankPackage();
  packageLines.value = [];
  packageEditingId.value = null;
  packageDialog.value = true;
}

async function openPackageEdit(row) {
  const detail = await get(`/pdm/products/${row.id}`);
  packageForm.value = {
    name: detail.name || '', name_en: detail.name_en || '', name_km: detail.name_km || '',
    spec: detail.spec || '',
  };
  packageLines.value = (detail.components || []).map((line) => ({
    component_product_id: line.component_product_id,
    qty: Number(line.qty || 1),
    group: groupOfProduct({ product_type: line.component_product_type }),
  }));
  packageEditingId.value = row.id;
  packageDialog.value = true;
}

function addComponent(group) { packageLines.value.push({ component_product_id: null, qty: 1, group }); }
function removeComponent(index) { packageLines.value.splice(index, 1); }

async function savePackage() {
  if (!packageForm.value.name) return ElMessage.warning(t('请填写产品名称'));
  if (!packageLines.value.length) return ElMessage.warning(t('至少添加一个组件'));
  if (packageLines.value.some((line) => !line.component_product_id)) return ElMessage.warning(t('请选择所有组件'));
  const lines = packageLines.value.filter((line) => line.component_product_id && Number(line.qty) > 0);
  if (!lines.length) return ElMessage.warning(t('至少添加一个组件'));
  const hasCombination = lines.some(
    (line) => componentMap.value.get(Number(line.component_product_id))?.product_type === 'combination'
  );
  if (!hasCombination) return ElMessage.warning(t('套餐至少包含一个产品组合'));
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
    ElMessage.error(error.code === 'product_in_use'
      ? t('该套餐已被业务单据引用，不能删除')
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
  comboForm.value = { name: '', name_en: '', name_km: '', spec: '' };
  comboLines.value = [{ component_product_id: null, qty: 1 }];
  comboEditingId.value = null;
  comboDialog.value = true;
}
async function openComboEdit(row) {
  const detail = await get(`/pdm/products/${row.id}`);
  comboForm.value = {
    name: detail.name || '', name_en: detail.name_en || '', name_km: detail.name_km || '',
    spec: detail.spec || '',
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
      <template v-else-if="canMaintain">
        <el-button v-if="active === 'products'" type="primary" @click="openProductCreate('material')">+ {{ $t('新增产品') }}</el-button>
        <el-button v-else-if="active === 'services'" type="primary" @click="openProductCreate('service')">+ {{ $t('新增服务') }}</el-button>
        <el-button v-else-if="active === 'combinations'" type="primary" @click="openComboCreate">+ {{ $t('新增产品组合') }}</el-button>
      </template>
    </div>

    <el-tabs v-model="active" type="border-card">
      <el-tab-pane :label="$t('产品')" name="products" />
      <el-tab-pane :label="$t('服务')" name="services" />
      <el-tab-pane :label="$t('产品组合')" name="combinations" />
      <el-tab-pane :label="$t('套餐')" name="packages" />
    </el-tabs>

    <!-- 产品 / 服务 -->
    <template v-if="active === 'products' || active === 'services'">
      <div class="filters mt12">
        <el-input v-model="productState.keyword" :placeholder="$t('编码 / 名称 / 关键字')" clearable style="width:220px"
          @keyup.enter="loadProducts" />
        <el-select v-if="active === 'products'" v-model="productState.category" :placeholder="$t('分类')" clearable style="width:140px" @change="loadProducts">
          <el-option v-for="item in options.product_categories.filter((c) => !['package', 'combination'].includes(c.value))"
            :key="item.value" :label="$t(item.label)" :value="item.value" />
        </el-select>
        <el-select v-model="productState.status" :placeholder="$t('状态')" clearable style="width:110px" @change="loadProducts">
          <el-option :label="$t('启用')" value="active" />
          <el-option :label="$t('停用')" value="inactive" />
        </el-select>
        <el-button @click="loadProducts">{{ $t('查询') }}</el-button>
      </div>
      <ScrollTable ref="productTableRef" :key="active" :loader="fetchProducts" height="calc(100vh - 360px)">
        <el-table-column prop="code" :label="$t('编码')" min-width="110" sortable="custom" />
        <el-table-column prop="name" :label="$t(active === 'services' ? '服务名称' : '产品名称')" min-width="180" sortable="custom" />
        <el-table-column prop="category" :label="$t('分类')" min-width="110" sortable="custom">
          <template #default="{ row }">{{ $t(categoryLabel(row.category)) }}</template>
        </el-table-column>
        <el-table-column prop="brand" :label="$t('品牌')" min-width="110" sortable="custom" />
        <el-table-column prop="model" :label="$t('型号')" min-width="130" sortable="custom" />
        <el-table-column prop="unit" :label="$t('单位')" width="80" sortable="custom" />
        <el-table-column prop="sale_price" :label="$t('售价')" min-width="110" align="right" sortable="custom">
          <template #default="{ row }">{{ money(row.sale_price) }}</template>
        </el-table-column>
        <el-table-column v-if="canMaintain" prop="cost_price" :label="$t('成本')" min-width="110" align="right" sortable="custom">
          <template #default="{ row }">{{ money(row.cost_price) }}</template>
        </el-table-column>
        <el-table-column v-if="canMaintain" prop="gross_margin" :label="$t('毛利润率')" min-width="110" align="right" sortable="custom">
          <template #default="{ row }">{{ Number(row.gross_margin || 0) }}%</template>
        </el-table-column>
        <el-table-column prop="status" :label="$t('状态')" width="90" sortable="custom">
          <template #default="{ row }">
            <el-tag size="small" :type="row.status === 'active' ? 'success' : 'info'">
              {{ row.status === 'active' ? $t('启用') : $t('停用') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column v-if="canMaintain" :label="$t('操作')" width="160" class-name="col-actions" fixed="right">
          <template #default="{ row }">
            <el-button size="small" text type="primary" @click="openProductEdit(row)">{{ $t('编辑') }}</el-button>
            <el-button size="small" text :type="row.status === 'active' ? 'danger' : 'success'" @click="toggleProduct(row)">
              {{ row.status === 'active' ? $t('停用') : $t('启用') }}
            </el-button>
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
    <template v-else>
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
        <el-table-column v-if="canMaintain" :label="$t('操作')" width="160" class-name="col-actions" fixed="right">
          <template #default="{ row }">
            <el-button size="small" text type="primary" @click="openComboEdit(row)">{{ $t('编辑') }}</el-button>
            <el-button size="small" text :type="row.status === 'active' ? 'danger' : 'success'" @click="toggleCombo(row)">
              {{ row.status === 'active' ? $t('停用') : $t('启用') }}
            </el-button>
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
        <el-form-item :label="$t('组合成员')">
          <div class="component-lines" style="width:100%">
            <div v-for="(line, index) in comboLines" :key="index" class="line-row">
              <el-input class="picker-field" :model-value="line.component_product_id ? componentLabel(line.component_product_id) : ''"
                :placeholder="$t('选择组件')" :suffix-icon="ArrowDown" readonly @click="openPicker('combo', index)" />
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
          <el-col :xs="24" :sm="12">
            <el-form-item :label="$t('分类')">
              <el-select v-model="productForm.category" style="width:100%">
                <el-option v-for="item in options.product_categories.filter((c) => c.value !== 'package')" :key="item.value"
                  :label="$t(item.label)" :value="item.value" />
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
          <el-col :xs="24" :sm="12" :lg="8"><el-form-item :label="$t('单位')"><el-input v-model="productForm.unit" /></el-form-item></el-col>
        </el-row>
        <el-form-item :label="$t('规格')"><el-input v-model="productForm.spec" /></el-form-item>
        <el-row :gutter="12">
          <el-col :xs="24" :sm="8"><el-form-item :label="$t('成本价')"><el-input-number v-model="productForm.cost_price" :min="0" :precision="2" style="width:100%" /></el-form-item></el-col>
          <el-col :xs="24" :sm="8"><el-form-item :label="$t('毛利润率')"><el-input-number v-model="productForm.gross_margin" :min="0" :max="99.99" :precision="2" style="width:100%" /></el-form-item></el-col>
          <el-col :xs="24" :sm="8"><el-form-item :label="$t('销售价')"><el-input-number :model-value="productSalePrice" disabled :precision="2" style="width:100%" /></el-form-item></el-col>
        </el-row>
        <div class="muted" style="margin:0 0 12px 120px">{{ $t('售价 = 成本价 ÷（1 - 毛利润率）') }}</div>
        <el-form-item v-if="specFields.length" :label="$t('规格参数')">
          <el-row :gutter="12" style="width:100%;max-height:320px;overflow:auto">
            <el-col v-for="field in specFields" :key="field.key" :xs="24" :sm="12" :lg="8">
              <div class="muted" style="margin-bottom:4px">{{ $t(field.label) }}</div>
              <el-input v-if="field.type === 'text'" v-model="specForm[field.key]" />
              <el-input-number v-else v-model="specForm[field.key]" :min="0" :precision="2" style="width:100%" />
            </el-col>
          </el-row>
        </el-form-item>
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
                  {{ $t('包含组件') }}：{{ member.component_name }} ×
                  {{ Number(member.qty || 0) * Number(row.qty || 0) }}{{ member.component_unit }}（{{ $t('单价') }}
                  {{ money(member.component_sale_price) }}，{{ $t('小计') }}
                  {{ money(Number(member.component_sale_price || 0) * Number(member.qty || 0) * Number(row.qty || 0)) }}）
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
      </template>
      <template #footer>
        <el-button @click="packageDetailVisible = false">{{ $t('关闭') }}</el-button>
      </template>
    </el-dialog>

    <!-- 套餐编辑 -->
    <el-dialog v-model="packageDialog" :title="$t(`${packageEditingId ? '编辑' : '新增'}套餐`)" width="820px">
      <el-form label-width="110px">
        <el-row :gutter="12">
          <el-col :xs="24" :sm="12"><el-form-item :label="$t('套餐名称')" required><el-input v-model="packageForm.name" /></el-form-item></el-col>
          <el-col :xs="24" :sm="12"><el-form-item :label="$t('英文名称')"><el-input v-model="packageForm.name_en" /></el-form-item></el-col>
        </el-row>
        <el-form-item :label="$t('高棉语名称')"><el-input v-model="packageForm.name_km" /></el-form-item>
        <el-form-item :label="$t('说明')"><el-input v-model="packageForm.spec" /></el-form-item>
        <el-form-item :label="$t('组件清单')">
          <div class="component-lines" style="width:100%">
            <div v-for="group in PACKAGE_GROUPS" :key="group.key" class="pkg-group">
              <div class="pkg-group-title">{{ $t(group.label) }}</div>
              <div v-for="{ line, index } in packageGroupLines(group.key)" :key="index" class="line-row">
                <el-input class="picker-field" :model-value="line.component_product_id ? componentLabel(line.component_product_id) : ''"
                  :placeholder="$t('选择组件')" :suffix-icon="ArrowDown" readonly @click="openPicker('package', index)" />
                <el-input-number v-model="line.qty" class="line-qty" :min="1" :precision="0" :step="1" />
                <span class="muted line-price">
                  {{ money((componentMap.get(line.component_product_id)?.sale_price || 0) * Number(line.qty || 0)) }}
                </span>
                <el-button class="line-delete" type="danger" circle plain :icon="Close"
                  :title="$t('删除')" :aria-label="$t('删除')" @click="removeComponent(index)" />
              </div>
              <el-button text type="primary" @click="addComponent(group.key)">+ {{ $t(group.label) }}</el-button>
            </div>
          </div>
        </el-form-item>
        <el-row :gutter="12">
          <el-col :xs="24" :sm="12" :lg="8"><el-form-item :label="$t('套餐售价')"><b>{{ money(packageSaleTotal) }}</b></el-form-item></el-col>
          <template v-if="canMaintain">
            <el-col :xs="24" :sm="12" :lg="8"><el-form-item :label="$t('套餐成本')"><b>{{ money(bomCost) }}</b></el-form-item></el-col>
            <el-col :xs="24" :sm="12" :lg="8"><el-form-item :label="$t('毛利率')"><b>{{ packageMargin }}%</b></el-form-item></el-col>
          </template>
        </el-row>
        <div class="muted package-pricing-note">{{ $t('套餐售价与成本由组件价格自动汇总，不可手工修改') }}</div>
      </el-form>
      <template #footer>
        <el-button @click="packageDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="savePackage">{{ $t('保存') }}</el-button>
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
.picker-footer { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; margin-top: 10px; }
.picker-actions { display: flex; align-items: center; gap: 8px; margin-left: auto; }
.picker-actions .el-button { margin-left: 0; }
:deep(.el-table .picker-selected td) { background: var(--el-color-primary-light-9); }

@media (max-width: 768px) {
  .picker-filters { display: grid !important; grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .picker-filters > .el-input { grid-column: 1 / -1; width: 100% !important; }
  .picker-filters > .el-select { width: 100% !important; min-width: 0; }
  .picker-footer { flex-direction: column; align-items: stretch; }
  .picker-actions { width: 100%; margin-left: 0; }
  .picker-actions .el-button { flex: 1; min-height: 40px; margin: 0; }
  .component-lines .line-row { grid-template-columns: 110px minmax(0, 1fr) 30px; }
  .component-lines .picker-field { grid-column: 1 / -1; }
  .component-lines .line-qty { width: 110px !important; }
  .component-lines .line-price { width: auto !important; text-align: right !important; }
  .component-lines .line-delete { grid-column: 3; }
  .package-pricing-note { margin-left: 0; }
}
</style>
