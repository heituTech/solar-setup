<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { get } from '@/api/client';
import { defaultCategoryFor } from '@/utils/pickerCategory';
import { materialTagForRole } from '@/utils/materialCategory';
import { useAuthStore } from '@/stores/auth';
import { t } from '@/i18n';
import { money } from '@/utils/format';
import ScrollTable from '@/components/ScrollTable.vue';

// 通用产品/服务/套餐选择器：按类型分页签展示，分类、状态与关键字筛选，服务端分页查询
const props = defineProps({
  modelValue: { type: Boolean, default: false },
  title: { type: String, default: '' },
  types: { type: Array, default: () => ['material', 'combination', 'service', 'service_package', 'package'] },
  // 服务使用场景：retail=仅可零售服务，package=仅套餐服务；不传则不限制
  serviceUsage: { type: String, default: '' },
  // 当前单据已选明细：用于按"逆变器 → 光伏板 → 电池"的补齐顺序给出默认分类筛选
  selectedItems: { type: Array, default: () => [] },
});
const emit = defineEmits(['update:modelValue', 'select']);
const auth = useAuthStore();

const visible = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value),
});

const filters = reactive({ type: 'material', keyword: '', category: '', status: 'active' });
const tableRef = ref(null);
const selectedRow = ref(null);
const categories = ref([]);
let timer = null;
let muted = false;

const typeOptions = computed(() => {
  const allowed = new Set(props.types);
  return [
    { value: 'material', label: t('产品') },
    { value: 'combination', label: t('产品组合') },
    { value: 'service', label: t('服务') },
    { value: 'service_package', label: t('服务组合') },
    { value: 'package', label: t('套餐') },
  ].filter((item) => allowed.has(item.value));
});
const categoryOptions = computed(() => categories.value.filter((item) => props.types.includes(item.value)
  || !['package', 'combination'].includes(item.value)));

function specNum(value) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return null;
  const match = String(value).replace(/,/g, '').match(/-?\d+(?:\.\d+)?/);
  return match ? Number(match[0]) : null;
}
function fmtNum(value, digits = 2) {
  const n = Number(value);
  if (!Number.isFinite(n)) return '';
  const factor = 10 ** digits;
  return String(Math.round(n * factor) / factor);
}
function formatPowerW(value) {
  const n = specNum(value);
  if (n === null) return '—';
  return n >= 1000 ? `${fmtNum(n / 1000, 2)} kW` : `${fmtNum(n, 0)} W`;
}
function specOf(row) {
  return row && row.spec_json && typeof row.spec_json === 'object' ? row.spec_json : {};
}
function inverterPower(row) {
  const s = specOf(row);
  let w = specNum(s.rated_power_w);
  if (w === null) {
    const kw = specNum(s.rated_kw);
    w = kw !== null ? kw * 1000 : (specNum(s.rated_power_battery_w) ?? specNum(s.max_ac_output_w) ?? specNum(s.rated_power_va));
  }
  return formatPowerW(w);
}
function inverterGridType(row) {
  const s = specOf(row);
  const raw = String(s.inverter_type || s.grid_type || '').toLowerCase();
  const source = raw || String(row.name || '').toLowerCase();
  if (source.includes('off')) return 'Off-grid';
  if (source.includes('hybrid')) return 'Hybrid';
  return raw || '—';
}
function inverterMppt(row) {
  const s = specOf(row);
  const n = specNum(s.mppt) ?? specNum(s.mppt_trackers) ?? specNum(s.mppt_strings);
  return n !== null ? fmtNum(n, 0) : '—';
}
function inverterBatteryVoltage(row) {
  const s = specOf(row);
  return s.battery_voltage || s.battery_voltage_range || s.nominal_dc_input_voltage || '—';
}
function batteryCapacity(row) {
  const s = specOf(row);
  const kwh = specNum(s.capacity_kwh);
  if (kwh !== null) return `${fmtNum(kwh, 2)} kWh`;
  const ah = specNum(s.capacity_ah);
  const v = specNum(s.voltage);
  if (ah !== null && v) return `${fmtNum(ah * v / 1000, 2)} kWh`;
  return '—';
}
function batteryVoltage(row) {
  const s = specOf(row);
  const v = specNum(s.voltage);
  if (v !== null) return `${fmtNum(v, 2)} V`;
  return s.operating_voltage || '—';
}
function batteryDischargeRate(row) {
  const s = specOf(row);
  if (s.discharge_rate !== undefined && s.discharge_rate !== null && s.discharge_rate !== '') return String(s.discharge_rate);
  const kwh = specNum(s.capacity_kwh);
  const v = specNum(s.voltage);
  let ah = specNum(s.capacity_ah);
  if (ah === null && kwh !== null && v) ah = kwh * 1000 / v;
  const current = specNum(s.max_current_a) ?? specNum(s.recommended_current_a);
  let rate = null;
  if (ah && current !== null) rate = current / ah;
  else {
    const maxW = specNum(s.max_power_w);
    if (kwh && maxW !== null) rate = maxW / (kwh * 1000);
  }
  if (rate === null) return '—';
  return `${fmtNum(rate, 2)}C`;
}
function modulePower(row) {
  const w = specNum(specOf(row).power_w);
  return w !== null ? `${fmtNum(w, 0)} W` : '—';
}
function moduleVoc(row) {
  const v = specNum(specOf(row).voc_v);
  return v !== null ? `${fmtNum(v, 2)} V` : '—';
}
function moduleIsc(row) {
  const a = specNum(specOf(row).isc_a);
  return a !== null ? `${fmtNum(a, 2)} A` : '—';
}
function moduleGlass(row) {
  const s = specOf(row);
  const hasBackGlass = Boolean(s.back_glass && String(s.back_glass).trim());
  const bifacial = (s.bifaciality !== undefined && s.bifaciality !== null && s.bifaciality !== '')
    || specNum(s.bifacial_power_w) !== null
    || hasBackGlass
    || /bifacial|dual[- ]?glass/i.test(String(row.name || ''));
  return bifacial ? t('双玻') : t('单玻');
}
const MATERIAL_SPEC_COLUMNS = {
  inverter: [
    { key: 'inverter_power', label: '输出功率', value: inverterPower },
    { key: 'grid_type', label: '并离网类型', value: inverterGridType },
    { key: 'mppt', label: 'MPPT 通道数', value: inverterMppt },
    { key: 'battery_voltage', label: '可连电池电压', value: inverterBatteryVoltage },
  ],
  battery: [
    { key: 'battery_capacity', label: '容量', value: batteryCapacity },
    { key: 'output_voltage', label: '输出电压', value: batteryVoltage },
    { key: 'discharge_rate', label: '放电倍率', value: batteryDischargeRate },
  ],
  module: [
    { key: 'module_power', label: '输出功率', value: modulePower },
    { key: 'voc', label: '开路电压', value: moduleVoc },
    { key: 'isc', label: '短路电流', value: moduleIsc },
    { key: 'glass', label: '单双玻', value: moduleGlass },
  ],
};
const specColumns = computed(() => (filters.type === 'material' ? (MATERIAL_SPEC_COLUMNS[filters.category] || []) : []));
const showSpecSummary = computed(() => filters.type === 'material' && !filters.category);
// 逆变器默认按输出功率、电池按容量、光伏板按功率倒序
const defaultSort = computed(() => {
  if (filters.type !== 'material') return {};
  if (filters.category === 'inverter') return { prop: 'inverter_power', order: 'descending' };
  if (filters.category === 'battery') return { prop: 'battery_capacity', order: 'descending' };
  if (filters.category === 'module') return { prop: 'module_power', order: 'descending' };
  return {};
});
const tableKey = computed(() => `${filters.type}:${filters.category}`);
const dialogWidth = computed(() => {
  if (filters.type !== 'material') return '860px';
  if (filters.category === 'inverter') return '1280px';
  if (filters.category === 'battery') return '1140px';
  if (filters.category === 'module') return '1240px';
  return '1000px';
});
function specSummary(row) {
  const cols = MATERIAL_SPEC_COLUMNS[row.category];
  if (!cols) return '—';
  return cols.map((col) => `${t(col.label)}: ${col.value(row)}`).join(' · ');
}

function typeParam() {
  return filters.type ? [filters.type] : props.types;
}

// 默认分类按 逆变器 → 光伏板 → 电池 补齐，三类都已选则不加分类条件（与门店开单、报价、套餐共用）
function defaultCategory() {
  return defaultCategoryFor(props.selectedItems);
}

function fetchRows({ page, page_size, sort_by, sort_order }) {
  const query = new URLSearchParams({ page, page_size, types: typeParam().join(',') });
  if (filters.keyword.trim()) query.set('keyword', filters.keyword.trim());
  // 分类仅对产品页签生效
  if (filters.category && filters.type === 'material') query.set('category', filters.category);
  // 物料页签按当前角色过滤分类标签（销售仅主材、电气仅电气辅材、结构仅结构材料）
  if (filters.type === 'material') {
    const tag = materialTagForRole(auth.role);
    if (tag) query.set('material_tag', tag);
  }
  if (filters.status) query.set('status', filters.status);
  if (props.serviceUsage) query.set('service_usage', props.serviceUsage);
  if (sort_by && sort_order) {
    query.set('sort_by', sort_by);
    query.set('sort_order', sort_order);
  }
  return get(`/pdm/products?${query.toString()}`);
}

function reload() {
  if (muted) return;
  selectedRow.value = null;
  tableRef.value?.reload();
}

watch(() => filters.keyword, () => {
  if (muted) return;
  clearTimeout(timer);
  timer = setTimeout(reload, 300);
}, { flush: 'sync' });
watch([() => filters.type, () => filters.category], () => {
  // 切换页签或分类时重建表格，确保按新分类的默认排序重新加载
  selectedRow.value = null;
}, { flush: 'sync' });
watch(() => filters.status, reload, { flush: 'sync' });
watch(() => props.modelValue, (open) => {
  if (!open) return;
  clearTimeout(timer);
  const mounted = Boolean(tableRef.value);
  const prevKey = tableKey.value;
  muted = true;
  filters.keyword = '';
  filters.type = typeOptions.value[0]?.value || 'material';
  // 打开时按已选明细决定默认分类；产品页签才展示分类筛选
  filters.category = filters.type === 'material' ? defaultCategory() : '';
  filters.status = 'active';
  muted = false;
  selectedRow.value = null;
  // 首次打开或分类变化由 ScrollTable 挂载/重建时自动加载；否则按最新筛选条件重新查询
  if (mounted && prevKey === tableKey.value) tableRef.value.reload();
});

function onLoaded({ append }) {
  if (!append) selectedRow.value = null;
}

function rowClass({ row }) {
  return row.id === selectedRow.value?.id ? 'product-picker__row--active' : '';
}
function typeLabel(row) {
  if (row.product_type === 'package') return t('套餐');
  if (row.product_type === 'combination') return t('产品组合');
  if (row.product_type === 'service') return t('服务');
  if (row.product_type === 'service_package') return t('服务组合');
  const matched = categories.value.find((item) => item.value === row.category);
  return matched ? matched.label : t('产品');
}
function confirm() {
  const row = selectedRow.value;
  if (!row) return ElMessage.warning(t('请选择产品'));
  emit('select', row);
  visible.value = false;
}

onMounted(async () => {
  try {
    const data = await get('/master/options');
    categories.value = (data.product_categories || []).filter((item) => !['package', 'combination'].includes(item.value));
  } catch {
    categories.value = [];
  }
});
</script>

<template>
  <el-dialog v-model="visible" :title="title || $t('选择产品')" :width="dialogWidth" append-to-body>
    <el-tabs v-model="filters.type" class="product-picker__tabs">
      <el-tab-pane v-for="item in typeOptions" :key="item.value" :name="item.value" :label="item.label" />
    </el-tabs>
    <div class="product-picker__filters">
      <el-select v-if="filters.type === 'material'" v-model="filters.category" :placeholder="$t('分类')" clearable style="width:150px">
        <el-option v-for="item in categoryOptions" :key="item.value" :value="item.value" :label="$t(item.label)" />
      </el-select>
      <el-select v-model="filters.status" :placeholder="$t('状态')" style="width:120px">
        <el-option :label="$t('启用')" value="active" />
        <el-option :label="$t('停用')" value="inactive" />
        <el-option :label="$t('全部')" value="" />
      </el-select>
      <el-input v-model="filters.keyword" :placeholder="$t('编码 / 名称 / 关键字')" clearable style="width:240px" />
    </div>
    <ScrollTable :key="tableKey" ref="tableRef" :loader="fetchRows" :default-sort="defaultSort"
      height="400px" highlight-current-row :row-class-name="rowClass"
      @row-click="(row) => { selectedRow = row; }" @loaded="onLoaded">
      <el-table-column prop="code" :label="$t('编码')" width="110" sortable="custom" />
      <el-table-column prop="name" :label="$t('名称')" min-width="220" show-overflow-tooltip sortable="custom" />
      <el-table-column prop="category" :label="$t('类型')" width="110" sortable="custom">
        <template #default="{ row }">{{ typeLabel(row) }}</template>
      </el-table-column>
      <el-table-column v-for="col in specColumns" :key="col.key" :prop="col.key" :label="$t(col.label)"
        min-width="105" sortable="custom">
        <template #default="{ row }">{{ col.value(row) }}</template>
      </el-table-column>
      <el-table-column v-if="showSpecSummary" prop="key_params" :label="$t('关键参数')" min-width="300"
        show-overflow-tooltip sortable="custom">
        <template #default="{ row }">{{ specSummary(row) }}</template>
      </el-table-column>
      <el-table-column prop="unit" :label="$t('单位')" width="80" sortable="custom" />
      <el-table-column prop="sale_price" :label="$t('售价')" width="110" align="right" sortable="custom">
        <template #default="{ row }">{{ money(row.sale_price) }}</template>
      </el-table-column>
      <el-table-column prop="status" :label="$t('状态')" width="90" sortable="custom">
        <template #default="{ row }">
          <el-tag size="small" :type="row.status === 'active' ? 'success' : 'info'">
            {{ row.status === 'active' ? $t('启用') : $t('停用') }}
          </el-tag>
        </template>
      </el-table-column>
    </ScrollTable>
    <div class="product-picker__footer">
      <div>
        <el-button @click="visible = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :disabled="!selectedRow" @click="confirm">{{ $t('确认选择') }}</el-button>
      </div>
    </div>
  </el-dialog>
</template>

<style scoped>
.product-picker__tabs {
  margin-bottom: 4px;
}

.product-picker__filters {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
  margin-bottom: 10px;
}

.product-picker__footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  margin-top: 10px;
}

:deep(.product-picker__row--active) {
  --el-table-tr-bg-color: var(--el-color-primary-light-9);
}
</style>
