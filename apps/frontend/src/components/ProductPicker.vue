<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { Document } from '@element-plus/icons-vue';
import { get } from '@/api/client';
import { defaultCategoryFor } from '@/utils/pickerCategory';
import { materialTagForRole } from '@/utils/materialCategory';
import { useAuthStore } from '@/stores/auth';
import { t } from '@/i18n';
import { money } from '@/utils/format';
import { MATERIAL_SPEC_COLUMNS, specSummary } from '@/utils/productSpecColumns';
import { validateCombinationDetail, formatComboErrorSummary } from '@/utils/comboValidation';
import ScrollTable from '@/components/ScrollTable.vue';

// 点击后在右侧滑出详情面板的组合/套餐类型
const DETAIL_TYPES = ['combination', 'service_package', 'package'];

// 通用产品/服务/套餐选择器：按类型分页签展示，分类、状态与关键字筛选，服务端分页查询
const props = defineProps({
  modelValue: { type: Boolean, default: false },
  title: { type: String, default: '' },
  types: { type: Array, default: () => ['material', 'combination', 'service', 'service_package', 'package'] },
  // 服务使用场景：retail=仅可零售服务，package=仅套餐服务；不传则不限制
  serviceUsage: { type: String, default: '' },
  // 当前单据已选明细：用于按"逆变器 → 光伏板 → 电池"的补齐顺序给出默认分类筛选
  selectedItems: { type: Array, default: () => [] },
  // 订单创建场景：选中产品组合前，在前端逐子项校验在售/停用/可采购，不通过则阻止选中
  validateComboComponents: { type: Boolean, default: false },
  // 全品类试算/开单场景（如订单模拟器）：关闭按角色强制 material_tag 过滤，
  // 让销售/店长也能选择电气辅材等非 main_material 分类（如线缆 cable）
  disableMaterialTagFilter: { type: Boolean, default: false },
  // 固定 material_tag（结构勘测=structural_material、电气勘测=electrical_auxiliary）：
  // 后端按该标签强制过滤，前端隐藏分类下拉，避免用户切到其他分类
  fixedMaterialTag: { type: String, default: '' },
});
const emit = defineEmits(['update:modelValue', 'select']);
const auth = useAuthStore();

const visible = computed({
  get: () => props.modelValue,
  set: (value) => emit('update:modelValue', value),
});

const filters = reactive({ type: 'material', keyword: '', category: '', sale_status: '' });
// 管理员例外开关：勾选后显示已下架产品（用于特殊场景手动选用，后端留痕）。停用产品任何角色均不可见。
const showOffSale = ref(false);
const canShowOffSale = computed(() => auth.isAdmin);
const tableRef = ref(null);
const selectedRow = ref(null);
const categories = ref([]);
let timer = null;
let muted = false;

// ---- 右侧组合/套餐详情面板（含产品组合选中前校验）----
const detailVisible = ref(false);
const detailLoading = ref(false);
const detailRow = ref(null);
const detailData = ref(null);
const detailValidation = ref(null);
const detailLoadError = ref('');
const detailCache = new Map();

const detailTypeLabel = computed(() => (detailRow.value ? typeLabel(detailRow.value) : ''));
const detailInvalid = computed(() => Boolean(
  props.validateComboComponents
  && detailRow.value?.product_type === 'combination'
  && detailValidation.value
  && !detailValidation.value.valid,
));

function componentIssue(component) {
  if (!props.validateComboComponents || detailRow.value?.product_type !== 'combination') return [];
  const result = validateCombinationDetail({ product_type: 'combination', components: [component] }, t);
  return result.valid ? [] : result.errors[0]?.reasons?.map((item) => item.message) || [];
}

async function openDetail(row) {
  if (!row || !DETAIL_TYPES.includes(row.product_type)) return null;
  detailRow.value = row;
  detailVisible.value = true;
  detailLoadError.value = '';
  detailValidation.value = null;
  const cached = detailCache.get(row.id);
  if (cached) {
    detailData.value = cached;
    if (props.validateComboComponents && row.product_type === 'combination') {
      detailValidation.value = cached.__validation || validateCombinationDetail(cached, t);
      cached.__validation = detailValidation.value;
    }
    return cached;
  }
  detailLoading.value = true;
  try {
    const detail = await get(`/pdm/products/${row.id}`);
    if (!detail || Number(detail.id) !== Number(row.id)) {
      throw new Error(t('详情数据为空'));
    }
    if (props.validateComboComponents && row.product_type === 'combination') {
      detail.__validation = validateCombinationDetail(detail, t);
      detailValidation.value = detail.__validation;
      if (!detail.__validation.valid) {
        // 明确标注不符合条件的子产品名称及原因，并阻止选中
        ElMessage.error(t('组合校验未通过：{summary}', {
          summary: formatComboErrorSummary(detail.__validation),
        }));
      }
    }
    detailData.value = detail;
    detailCache.set(row.id, detail);
    return detail;
  } catch (error) {
    detailLoadError.value = error?.message || t('详情加载失败，请稍后重试');
    ElMessage.error(detailLoadError.value);
    return null;
  } finally {
    detailLoading.value = false;
  }
}

async function onRowClick(row) {
  if (!row) return;
  if (DETAIL_TYPES.includes(row.product_type)) {
    const detail = await openDetail(row);
    if (props.validateComboComponents && row.product_type === 'combination') {
      const validation = detail?.__validation || detailValidation.value;
      if (validation && !validation.valid) {
        // 校验不通过：阻止该组合成为选中行，确认按钮保持禁用
        selectedRow.value = null;
        return;
      }
    }
  }
  selectedRow.value = row;
}

// 详情面板底部的选择按钮：校验通过后与主弹窗「确认选择」走同一出口
function selectFromDrawer() {
  const row = detailRow.value;
  if (!row || detailInvalid.value || detailLoading.value) return;
  selectedRow.value = row;
  confirm();
  detailVisible.value = false;
}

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
// 详情按钮列仅对组合/套餐类页签有意义；物料/服务页签隐藏，避免手机端空固定列遮挡名称
const detailColumnVisible = computed(() => DETAIL_TYPES.includes(filters.type));
const dialogWidth = computed(() => {
  if (filters.type !== 'material') return '860px';
  if (filters.category === 'inverter') return '1280px';
  if (filters.category === 'battery') return '1140px';
  if (filters.category === 'module') return '1240px';
  return '1000px';
});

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
  // 物料页签按当前角色过滤分类标签（销售仅主材、电气仅电气辅材、结构仅结构材料）；
  // 订单模拟器等全品类场景通过 disableMaterialTagFilter 关闭该限制（线缆等电气辅材可选）
  if (filters.type === 'material') {
    if (props.fixedMaterialTag) {
      // 勘测等场景：强制固定标签，忽略角色过滤
      query.set('material_tag', props.fixedMaterialTag);
    } else if (!props.disableMaterialTagFilter) {
      const tag = materialTagForRole(auth.role);
      if (tag) query.set('material_tag', tag);
    }
  }
  // 产品选择列表默认仅见「在售且启用」产品；停用产品任何角色均不可见
  query.set('active_only', '1');
  // 管理员勾选「显示已下架产品」时，覆盖在售状态筛选为已下架（后端接口拦截 + 留痕）
  if (showOffSale.value && canShowOffSale.value) {
    query.set('sale_status', 'off_sale');
  } else if (filters.sale_status) {
    query.set('sale_status', filters.sale_status);
  }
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
watch(() => filters.sale_status, reload, { flush: 'sync' });
watch(showOffSale, reload, { flush: 'sync' });
watch(() => props.modelValue, (open) => {
  if (!open) return;
  clearTimeout(timer);
  const mounted = Boolean(tableRef.value);
  const prevKey = tableKey.value;
  muted = true;
  filters.keyword = '';
  filters.type = typeOptions.value[0]?.value || 'material';
  // 打开时按已选明细决定默认分类；固定 material_tag 模式（勘测）不按已选补分类
  filters.category = filters.type === 'material' && !props.fixedMaterialTag ? defaultCategory() : '';
  filters.sale_status = '';
  showOffSale.value = false;
  muted = false;
  selectedRow.value = null;
  detailVisible.value = false;
  detailRow.value = null;
  detailData.value = null;
  detailValidation.value = null;
  detailLoadError.value = '';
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
  // matched.label 是 /master/options 返回的中文原始值（如「逆变器」），需走 t() 按当前语言翻译，
  // 与分类筛选项（$t(item.label)）保持同一套翻译逻辑，避免列表列显示中文而筛选项显示英文
  return matched ? t(matched.label) : t('产品');
}
function confirm() {
  const row = selectedRow.value;
  if (!row) return ElMessage.warning(t('请选择产品'));
  // 兜底：订单创建场景下，产品组合若校验不通过禁止确认
  if (props.validateComboComponents && row.product_type === 'combination') {
    const cached = detailCache.get(row.id);
    const validation = cached?.__validation || validateCombinationDetail(cached, t);
    if (!cached || !validation.valid) {
      detailRow.value = row;
      detailData.value = cached || null;
      detailValidation.value = validation;
      detailVisible.value = true;
      return ElMessage.error(t('组合校验未通过：{summary}', {
        summary: formatComboErrorSummary(validation) || t('子产品状态异常'),
      }));
    }
    // 复用已加载的组合详情，父组件无需再次请求 /pdm/products/:id
    row.__detail = cached;
  } else if (detailCache.has(row.id)) {
    row.__detail = detailCache.get(row.id);
  }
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
      <el-select v-if="filters.type === 'material' && !fixedMaterialTag" v-model="filters.category" :placeholder="$t('分类')" clearable style="width:150px">
        <el-option v-for="item in categoryOptions" :key="item.value" :value="item.value" :label="$t(item.label)" />
      </el-select>
      <el-select v-model="filters.sale_status" :placeholder="$t('在售状态')" style="width:130px">
        <el-option :label="$t('上架在售')" value="on_sale" />
        <el-option :label="$t('已下架')" value="off_sale" />
        <el-option :label="$t('全部')" value="" />
      </el-select>
      <el-checkbox v-if="canShowOffSale" v-model="showOffSale" style="margin-left:4px">
        {{ $t('显示已下架产品') }}
      </el-checkbox>
      <el-input v-model="filters.keyword" :placeholder="$t('编码 / 名称 / 关键字')" clearable style="width:240px" />
    </div>
    <ScrollTable :key="tableKey" ref="tableRef" :loader="fetchRows" :default-sort="defaultSort"
      height="400px" highlight-current-row :row-class-name="rowClass"
      @row-click="onRowClick" @loaded="onLoaded">
      <el-table-column prop="code" :label="$t('编码')" width="110" sortable="custom" />
      <el-table-column prop="name" :label="$t('名称')" min-width="220" show-overflow-tooltip sortable="custom" />
      <el-table-column prop="category" :label="$t('分类')" width="110" sortable="custom">
        <template #default="{ row }">{{ typeLabel(row) }}</template>
      </el-table-column>
      <el-table-column v-for="col in specColumns" :key="col.key" :prop="col.key" :label="$t(col.label)"
        :min-width="col.minWidth || 105" sortable="custom">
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
      <el-table-column prop="sale_status" :label="$t('状态')" width="100" sortable="custom">
        <template #default="{ row }">
          <el-tag size="small" :type="row.sale_status === 'on_sale' ? 'success' : 'warning'">
            {{ row.sale_status === 'on_sale' ? $t('上架在售') : $t('已下架') }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column v-if="detailColumnVisible" :label="$t('详情')" width="78" fixed="right">
        <template #default="{ row }">
          <el-button v-if="DETAIL_TYPES.includes(row.product_type)" size="small" text type="primary"
            @click.stop="onRowClick(row)">{{ $t('详情') }}</el-button>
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

  <!-- 组合/服务组合/套餐详情：右侧 250ms 滑出，主体内部滚动，底部操作条常驻不遮挡 -->
  <el-drawer
    v-model="detailVisible"
    direction="rtl"
    size="min(560px, 94vw)"
    append-to-body
    class="product-detail-drawer"
    :title="detailRow ? `${detailTypeLabel} · ${detailRow.name || ''}` : $t('组合详情')"
  >
    <div v-loading="detailLoading" class="product-detail">
      <el-alert v-if="detailLoadError" type="error" show-icon :closable="false" class="product-detail__alert"
        :title="detailLoadError" />

      <template v-if="detailData">
        <!-- 组合子项校验结果（仅订单创建场景启用） -->
        <el-alert v-if="detailInvalid" type="error" show-icon :closable="false" class="product-detail__alert"
          :title="$t('该产品组合存在不可用子产品，已阻止选中')">
          <div class="product-detail__issues">
            <div v-for="(err, idx) in detailValidation.errors" :key="`${err.code}-${idx}`" class="product-detail__issue">
              <span class="product-detail__issue-name">
                {{ err.code ? `${err.code} ` : '' }}{{ err.name }}
              </span>
              <el-tag v-for="(reason, rIdx) in err.reasons" :key="rIdx" size="small" type="danger"
                class="product-detail__issue-tag">{{ reason.message }}</el-tag>
            </div>
          </div>
        </el-alert>
        <el-alert v-else-if="detailValidation?.valid" type="success" show-icon :closable="false"
          class="product-detail__alert"
          :title="$t('全部 {n} 个子产品均处于在售可采购状态', { n: detailValidation.checked })" />

        <!-- 基础信息 -->
        <div class="product-detail__section-title">{{ $t('基础信息') }}</div>
        <el-descriptions :column="1" border size="small" class="product-detail__desc">
          <el-descriptions-item :label="$t('编码')">{{ detailData.code || '-' }}</el-descriptions-item>
          <el-descriptions-item :label="$t('产品名称')">
            {{ detailData.name || '-' }}
            <span v-if="detailData.name_en" class="muted"> / {{ detailData.name_en }}</span>
          </el-descriptions-item>
          <el-descriptions-item :label="$t('类型')">{{ detailTypeLabel }}</el-descriptions-item>
          <el-descriptions-item v-if="detailData.brand || detailData.model" :label="$t('品牌 / 型号')">
            {{ [detailData.brand, detailData.model].filter(Boolean).join(' / ') || '-' }}
          </el-descriptions-item>
          <el-descriptions-item :label="$t('单位')">{{ detailData.unit || '-' }}</el-descriptions-item>
          <el-descriptions-item :label="$t('状态')">
            <el-tag size="small" :type="detailData.status === 'active' ? 'success' : 'danger'">
              {{ detailData.status === 'active' ? $t('启用') : $t('停用') }}
            </el-tag>
            <el-tag size="small" class="product-detail__inline-tag"
              :type="detailData.sale_status === 'on_sale' ? 'success' : 'warning'">
              {{ detailData.sale_status === 'on_sale' ? $t('上架在售') : $t('已下架') }}
            </el-tag>
          </el-descriptions-item>
        </el-descriptions>

        <!-- 价格配置 -->
        <div class="product-detail__section-title">{{ $t('价格配置') }}</div>
        <el-descriptions :column="1" border size="small" class="product-detail__desc">
          <el-descriptions-item :label="$t('销售价')">
            <b>{{ money(detailData.sale_price) }}</b>
          </el-descriptions-item>
          <el-descriptions-item :label="$t('包含子项')">
            {{ detailData.component_count ?? (detailData.components || []).length }}
          </el-descriptions-item>
          <el-descriptions-item v-if="detailData.service_pricing_mode" :label="$t('服务定价方式')">
            {{ detailData.service_pricing_mode === 'ratio' ? $t('按套餐比例计价') : $t('固定价格') }}
          </el-descriptions-item>
          <el-descriptions-item v-if="detailData.service_package_pricing_mode" :label="$t('服务组合计价')">
            {{ detailData.service_package_pricing_mode === 'manual' ? $t('手动定价') : $t('按子项自动汇总') }}
          </el-descriptions-item>
        </el-descriptions>

        <!-- 生效规则 -->
        <div class="product-detail__section-title">{{ $t('生效规则') }}</div>
        <div class="product-detail__rules">
          <el-tag size="small" :type="detailData.status === 'active' ? 'success' : 'danger'">
            {{ $t('档案状态') }}：{{ detailData.status === 'active' ? $t('启用') : $t('停用') }}
          </el-tag>
          <el-tag size="small" :type="detailData.sale_status === 'on_sale' ? 'success' : 'warning'">
            {{ $t('在售状态') }}：{{ detailData.sale_status === 'on_sale' ? $t('上架在售') : $t('已下架') }}
          </el-tag>
          <el-tag v-if="detailData.package_status" size="small"
            :type="detailData.package_status === 'on_sale' ? 'success' : 'info'">
            {{ $t('套餐生命周期') }}：{{
              detailData.package_status === 'on_sale' ? $t('在售')
                : detailData.package_status === 'draft' ? $t('模拟草稿') : $t('作废') }}
          </el-tag>
          <el-tag v-if="detailData.service_retail_enabled !== undefined" size="small"
            :type="Number(detailData.service_retail_enabled) === 1 ? 'success' : 'info'">
            {{ $t('可用于零售开单') }}：{{ Number(detailData.service_retail_enabled) === 1 ? $t('是') : $t('否') }}
          </el-tag>
          <el-tag v-if="detailData.service_package_enabled !== undefined" size="small"
            :type="Number(detailData.service_package_enabled) === 1 ? 'success' : 'info'">
            {{ $t('可用于服务组合') }}：{{ Number(detailData.service_package_enabled) === 1 ? $t('是') : $t('否') }}
          </el-tag>
        </div>

        <!-- 子项明细 -->
        <div class="product-detail__section-title">{{ $t('包含子项明细') }}</div>
        <el-table :data="detailData.components || []" size="small" border max-height="340"
          class="product-detail__components">
          <el-table-column :label="$t('子产品')" min-width="180" show-overflow-tooltip>
            <template #default="{ row }">
              <div>{{ row.component_name || row.product_name || '-' }}</div>
              <div class="muted">{{ row.component_code || row.product_code || '' }}</div>
            </template>
          </el-table-column>
          <el-table-column :label="$t('数量')" width="86" align="center">
            <template #default="{ row }">{{ row.qty ?? 1 }} {{ row.component_unit || row.unit || '' }}</template>
          </el-table-column>
          <el-table-column :label="$t('状态')" width="120">
            <template #default="{ row }">
              <el-tag v-if="row.component_status" size="small"
                :type="row.component_status === 'active' ? 'success' : 'danger'">
                {{ row.component_status === 'active' ? $t('启用') : $t('停用') }}
              </el-tag>
              <el-tag v-if="row.component_sale_status" size="small" class="product-detail__inline-tag"
                :type="row.component_sale_status === 'on_sale' ? 'success' : 'warning'">
                {{ row.component_sale_status === 'on_sale' ? $t('在售') : $t('下架') }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column v-if="validateComboComponents && detailRow?.product_type === 'combination'"
            :label="$t('校验')" min-width="150">
            <template #default="{ row }">
              <span v-if="!componentIssue(row).length" class="product-detail__ok">{{ $t('子项校验通过') }}</span>
              <el-tag v-for="(msg, i) in componentIssue(row)" :key="i" size="small" type="danger"
                class="product-detail__issue-tag">{{ msg }}</el-tag>
            </template>
          </el-table-column>
        </el-table>

        <!-- 附件资料（存在时展示） -->
        <template v-if="detailData.documents?.length">
          <div class="product-detail__section-title">{{ $t('附件资料') }}</div>
          <div class="product-detail__docs">
            <div v-for="doc in detailData.documents" :key="doc.id" class="product-detail__doc">
              <el-icon><Document /></el-icon>
              <a v-if="doc.file_url || doc.url || doc.file_path"
                :href="doc.file_url || doc.url || doc.file_path" target="_blank" rel="noopener">
                {{ doc.original_name || doc.file_name || doc.name || `#${doc.id}` }}
              </a>
              <span v-else>{{ doc.original_name || doc.file_name || doc.name || `#${doc.id}` }}</span>
            </div>
          </div>
        </template>
      </template>

      <!-- 常驻底部操作条：内部滚动时仍可直接选择，不被遮挡 -->
      <div class="product-detail__footer">
        <el-button @click="detailVisible = false">{{ $t('关闭') }}</el-button>
        <el-button type="primary" :disabled="detailInvalid || detailLoading || !detailData"
          @click="selectFromDrawer">
          {{ $t('选择此{type}', { type: detailTypeLabel }) }}
        </el-button>
      </div>
    </div>
  </el-drawer>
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

/* ---- 右侧详情面板 ---- */
.product-detail__alert { margin-bottom: 12px; }
.product-detail__section-title {
  margin: 16px 0 8px;
  font-size: 13px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}
.product-detail__section-title:first-child { margin-top: 0; }
.product-detail__desc { margin-bottom: 4px; }
.product-detail__inline-tag { margin-left: 6px; }
.product-detail__rules {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
.product-detail__components { width: 100%; }
.product-detail__ok { color: var(--el-color-success); font-size: 12px; }
.product-detail__issue-tag { margin: 2px 4px 2px 0; }
.product-detail__issues { display: flex; flex-direction: column; gap: 6px; margin-top: 6px; }
.product-detail__issue {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  font-size: 12px;
}
.product-detail__issue-name { font-weight: 600; }
.product-detail__docs { display: flex; flex-direction: column; gap: 6px; }
.product-detail__doc {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--el-text-color-regular);
}
.product-detail__footer {
  position: sticky;
  bottom: -16px;
  z-index: 2;
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin: 16px -16px 0;
  padding: 12px 16px;
  background: var(--el-bg-color, #fff);
  border-top: 1px solid var(--el-border-color-lighter);
}

@media (max-width: 768px) {
  .product-detail__footer {
    bottom: -12px;
    margin: 14px -12px 0;
    padding: 10px 12px;
  }
  .product-detail__footer .el-button { flex: 1; min-height: 42px; }
}
</style>

<!-- 抽屉被 teleport 到 body，需用非 scoped 样式控制滑入时长与内部滚动（250ms，符合 200-300ms 规范） -->
<style>
.product-detail-drawer.el-drawer {
  --el-drawer-padding-primary: 16px;
  transition-duration: 0.25s;
}
.product-detail-drawer .el-drawer__body {
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
}
@media (max-width: 768px) {
  .product-detail-drawer.el-drawer { --el-drawer-padding-primary: 12px; }
}
</style>
