<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { get } from '@/api/client';
import { t } from '@/i18n';
import { money } from '@/utils/format';

// 通用产品/服务/套餐选择器：按类型分页签展示，分类、状态与关键字筛选，服务端分页查询
const props = defineProps({
  modelValue: { type: Boolean, default: false },
  title: { type: String, default: '' },
  types: { type: Array, default: () => ['material', 'service', 'combination', 'package'] },
  // 当前单据已选明细：用于按"逆变器 → 光伏板 → 电池"的补齐顺序给出默认分类筛选
  selectedItems: { type: Array, default: () => [] },
});
const emit = defineEmits(['update:modelValue', 'select']);

const visible = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value),
});

const filters = reactive({ type: 'material', keyword: '', category: '', status: 'active' });
const rows = ref([]);
const total = ref(0);
const page = ref(1);
const pageSize = 10;
const loading = ref(false);
const selectedId = ref(null);
const categories = ref([]);
let timer = null;
let muted = false;

const typeOptions = computed(() => {
  const allowed = new Set(props.types);
  return [
    { value: 'material', label: t('产品') },
    { value: 'service', label: t('服务') },
    { value: 'combination', label: t('产品组合') },
    { value: 'package', label: t('套餐') },
  ].filter((item) => allowed.has(item.value));
});
const categoryOptions = computed(() => categories.value.filter((item) => props.types.includes(item.value)
  || !['package', 'combination'].includes(item.value)));

function typeParam() {
  return filters.type ? [filters.type] : props.types;
}

// 默认分类补齐顺序：逆变器 → 光伏板 → 电池；三类都已选则不加分类条件
const DEFAULT_CATEGORY_ORDER = ['inverter', 'module', 'battery'];
// 单据行本身可能是组合/套餐，展开后的组件分类同样计入已选
function categoriesOf(item) {
  if (!item) return [];
  const list = [item.category || item.product_category];
  if (Array.isArray(item.components)) {
    for (const line of item.components) list.push(line.component_category || line.category);
  }
  return list.filter(Boolean);
}
const pickedCategories = computed(() => new Set(
  (props.selectedItems || []).flatMap(categoriesOf)
));
function defaultCategory() {
  return DEFAULT_CATEGORY_ORDER.find((category) => !pickedCategories.value.has(category)) || '';
}

async function fetchRows() {
  loading.value = true;
  try {
    const query = new URLSearchParams({ page: page.value, page_size: pageSize, types: typeParam().join(',') });
    if (filters.keyword.trim()) query.set('keyword', filters.keyword.trim());
    // 分类仅对产品页签生效
    if (filters.category && filters.type === 'material') query.set('category', filters.category);
    if (filters.status) query.set('status', filters.status);
    const data = await get(`/pdm/products?${query.toString()}`);
    rows.value = data.items || [];
    total.value = Number(data.total || 0);
    selectedId.value = null;
  } catch {
    rows.value = [];
    total.value = 0;
  } finally {
    loading.value = false;
  }
}

function reload() {
  if (muted) return;
  page.value = 1;
  fetchRows();
}

watch(() => filters.keyword, () => {
  if (muted) return;
  clearTimeout(timer);
  timer = setTimeout(reload, 300);
});
watch([() => filters.type, () => filters.category, () => filters.status], reload, { flush: 'sync' });
watch(() => props.modelValue, (open) => {
  if (!open) return;
  clearTimeout(timer);
  muted = true;
  filters.keyword = '';
  filters.type = typeOptions.value[0]?.value || 'material';
  // 打开时按已选明细决定默认分类；产品页签才展示分类筛选
  filters.category = filters.type === 'material' ? defaultCategory() : '';
  filters.status = 'active';
  muted = false;
  page.value = 1;
  fetchRows();
});

function rowClass({ row }) {
  return row.id === selectedId.value ? 'product-picker__row--active' : '';
}
function typeLabel(row) {
  if (row.product_type === 'package') return t('套餐');
  if (row.product_type === 'combination') return t('产品组合');
  if (row.product_type === 'service') return t('服务');
  const matched = categories.value.find((item) => item.value === row.category);
  return matched ? matched.label : t('产品');
}
function confirm() {
  const row = rows.value.find((item) => item.id === selectedId.value);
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
  <el-dialog v-model="visible" :title="title || $t('选择产品')" width="860px" append-to-body>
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
    <el-table v-loading="loading" :data="rows" height="360" highlight-current-row
      :row-class-name="rowClass" @row-click="(row) => { selectedId = row.id; }">
      <el-table-column prop="code" :label="$t('编码')" width="110" />
      <el-table-column prop="name" :label="$t('名称')" min-width="220" show-overflow-tooltip />
      <el-table-column :label="$t('类型')" width="110">
        <template #default="{ row }">{{ typeLabel(row) }}</template>
      </el-table-column>
      <el-table-column prop="unit" :label="$t('单位')" width="80" />
      <el-table-column :label="$t('售价')" width="110" align="right">
        <template #default="{ row }">{{ money(row.sale_price) }}</template>
      </el-table-column>
      <el-table-column :label="$t('状态')" width="90">
        <template #default="{ row }">
          <el-tag size="small" :type="row.status === 'active' ? 'success' : 'info'">
            {{ row.status === 'active' ? $t('启用') : $t('停用') }}
          </el-tag>
        </template>
      </el-table-column>
    </el-table>
    <div class="product-picker__footer">
      <el-pagination v-model:current-page="page" :page-size="pageSize" :total="total"
        layout="total, prev, pager, next" small @current-change="fetchRows" />
      <div>
        <el-button @click="visible = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :disabled="!selectedId" @click="confirm">{{ $t('确认选择') }}</el-button>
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
  justify-content: space-between;
  margin-top: 10px;
}

:deep(.product-picker__row--active) {
  --el-table-tr-bg-color: var(--el-color-primary-light-9);
}
</style>
