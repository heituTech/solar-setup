<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { get, post, patch, del } from '@/api/client';
import { t } from '@/i18n';
import { money } from '@/utils/format';
import ScrollTable from '@/components/ScrollTable.vue';
import { useAuthStore } from '@/stores/auth';

const auth = useAuthStore();
// 仅系统管理员可新增/编辑/作废/硬删除；店长与销售只读查看
const canManage = computed(() => auth.isAdmin);

const activeTab = ref('list');
const options = ref({
  stores: [], products: [], promotion_types: [], scope_types: [], promotion_statuses: [],
  customer_tag_dimensions: [],
});

const typeLabel = (value) => {
  const item = (options.value.promotion_types || []).find((row) => row.value === value);
  return item ? t(item.label) : value;
};
const scopeLabel = (value) => {
  const item = (options.value.scope_types || []).find((row) => row.value === value);
  return item ? t(item.label) : value;
};
const statusLabel = (value) => {
  const item = (options.value.promotion_statuses || []).find((row) => row.value === value);
  return item ? t(item.label) : value;
};
const typeTag = (value) => ({
  item_special: 'danger', item_discount: 'warning', order_reduce: 'success',
  order_discount: 'primary', bogo: 'info',
}[value] || 'info');
const statusTag = (value) => ({ draft: 'info', active: 'success', paused: 'warning', ended: 'danger' }[value] || 'info');
const ruleSummary = (row) => {
  const rule = row.rule_json || {};
  switch (row.promotion_type) {
    case 'item_special': return `${t('特价')} ${money(rule.special_price)}`;
    case 'item_discount': return `${t('折扣减免')} ${Number(rule.discount_percent || 0)}%`;
    case 'order_reduce': return `${t('满')} ${money(rule.threshold_amount)} ${t('减')} ${money(rule.reduction_amount)}`;
    case 'order_discount': return `${t('满')} ${money(rule.threshold_amount)} ${t('减免')} ${Number(rule.discount_percent || 0)}%`;
    case 'bogo': return `${t('买')} ${Number(rule.buy_qty || 1)} ${t('赠')} ${Number(rule.gift_qty || 1)}`;
    default: return '-';
  }
};

// ---------------- 列表 ----------------
const tableRef = ref(null);
const listFilters = reactive({ keyword: '', status: '', promotion_type: '' });
const reportPromotions = ref([]);

// ScrollTable 统一负责 PC 分页 / 手机滚动分页 / 排序 / 操作列折叠 / 列宽拖动
function fetchPromotionPage({ page, page_size, sort_by, sort_order }) {
  const params = new URLSearchParams({ page, page_size });
  if (listFilters.keyword.trim()) params.set('keyword', listFilters.keyword.trim());
  if (listFilters.status) params.set('status', listFilters.status);
  if (listFilters.promotion_type) params.set('promotion_type', listFilters.promotion_type);
  if (sort_by && sort_order) {
    params.set('sort_by', sort_by);
    params.set('sort_order', sort_order);
  }
  return get(`/promotions?${params.toString()}`);
}
function loadList() { tableRef.value?.reload(); }
function searchList() { loadList(); }
async function loadPromotionOptions() {
  try {
    const data = await get('/promotions?page=1&page_size=200&sort_by=priority&sort_order=desc');
    reportPromotions.value = data.items || [];
  } catch {
    reportPromotions.value = [];
  }
}

// ---------------- 新建 / 编辑 ----------------
const dialog = ref(false);
const editingId = ref(null);
const saving = ref(false);
const form = reactive({
  name: '', description: '', promotion_type: 'item_discount', status: 'draft',
  scope_types: ['product'], target_product_ids: [], blacklist_product_ids: [],
  rule_json: { special_price: 0, discount_percent: 10, threshold_amount: 0, reduction_amount: 0, buy_qty: 1, gift_qty: 1 },
  store_ids: [], customer_tags: [], start_at: null, end_at: null,
  priority: 100, stackable: false, max_discount_amount: null,
});

const PRODUCT_TYPE_OF_SCOPE = {
  product: 'material', service: 'service', product_combination: 'combination',
  service_combination: 'service_package', package: 'package',
};
const SCOPE_OF_PRODUCT_TYPE = {
  material: 'product', service: 'service', combination: 'product_combination',
  service_package: 'service_combination', package: 'package',
};
const scopedProducts = computed(() => {
  const allowedTypes = new Set((form.scope_types || []).map((scope) => PRODUCT_TYPE_OF_SCOPE[scope]).filter(Boolean));
  return (options.value.products || []).filter((product) => allowedTypes.has(product.product_type));
});
const customerTagOptions = computed(() => {
  const result = [];
  for (const dimension of options.value.customer_tag_dimensions || []) {
    for (const item of dimension.values || []) {
      result.push({
        value: `${dimension.field}:${item.value}`,
        label: `${t(dimension.label)} / ${t(item.label)}`,
      });
    }
  }
  return result;
});

function resetForm() {
  Object.assign(form, {
    name: '', description: '', promotion_type: 'item_discount', status: 'draft',
    scope_types: ['product'], target_product_ids: [], blacklist_product_ids: [],
    rule_json: { special_price: 0, discount_percent: 10, threshold_amount: 0, reduction_amount: 0, buy_qty: 1, gift_qty: 1 },
    store_ids: [], customer_tags: [], start_at: null, end_at: null,
    priority: 100, stackable: false, max_discount_amount: null,
  });
}
function openCreate() {
  editingId.value = null;
  resetForm();
  dialog.value = true;
}
function openEdit(row) {
  editingId.value = row.id;
  Object.assign(form, {
    name: row.name || '', description: row.description || '',
    promotion_type: row.promotion_type || 'item_discount', status: row.status || 'draft',
    scope_types: [...(row.scope_types || [])],
    target_product_ids: [...(row.target_product_ids || [])],
    blacklist_product_ids: [...(row.blacklist_product_ids || [])],
    rule_json: { special_price: 0, discount_percent: 10, threshold_amount: 0, reduction_amount: 0, buy_qty: 1, gift_qty: 1, ...(row.rule_json || {}) },
    store_ids: [...(row.store_ids || [])],
    customer_tags: [...(row.customer_tags || [])],
    start_at: row.start_at || null, end_at: row.end_at || null,
    priority: Number(row.priority === null || row.priority === undefined ? 100 : row.priority),
    stackable: Boolean(Number(row.stackable)),
    max_discount_amount: row.max_discount_amount === null || row.max_discount_amount === undefined
      ? null : Number(row.max_discount_amount),
  });
  dialog.value = true;
}
function onScopeChange() {
  const allowed = new Set(scopedProducts.value.map((item) => Number(item.id)));
  form.target_product_ids = (form.target_product_ids || []).filter((id) => allowed.has(Number(id)));
}

async function savePromotion() {
  if (!form.name.trim()) return ElMessage.warning(t('请填写促销名称'));
  if (!(form.scope_types || []).length) return ElMessage.warning(t('请选择促销范围'));
  saving.value = true;
  try {
    const payload = {
      name: form.name.trim(), description: form.description || '',
      promotion_type: form.promotion_type, status: form.status,
      scope_types: form.scope_types,
      target_product_ids: form.target_product_ids || [],
      blacklist_product_ids: form.blacklist_product_ids || [],
      rule_json: { ...form.rule_json },
      store_ids: form.store_ids || [],
      customer_tags: form.customer_tags || [],
      start_at: form.start_at || null, end_at: form.end_at || null,
      priority: form.priority, stackable: form.stackable,
      max_discount_amount: form.max_discount_amount,
    };
    if (editingId.value) await patch(`/promotions/${editingId.value}`, payload);
    else await post('/promotions', payload);
    ElMessage.success(t('已保存'));
    dialog.value = false;
    loadList();
    await loadPromotionOptions();
    if (activeTab.value === 'reports') await loadReport();
  } catch (error) {
    ElMessage.error(error.message || t('保存失败'));
  } finally { saving.value = false; }
}

async function changeStatus(row, action) {
  const text = { activate: '启用', pause: '暂停', end: '结束' }[action] || action;
  try {
    await ElMessageBox.confirm(t('确认{action}促销「{name}」？', { action: t(text), name: row.name }), t('提示'), {
      confirmButtonText: t('确认'), cancelButtonText: t('取消'), type: 'warning',
    });
  } catch { return; }
  try {
    await post(`/promotions/${row.id}/status`, { action });
    ElMessage.success(t('操作成功'));
    loadList();
    await loadPromotionOptions();
  } catch (error) { ElMessage.error(error.message || t('操作失败')); }
}
async function removePromotion(row) {
  try {
    await ElMessageBox.confirm(t('确认删除促销「{name}」？', { name: row.name }), t('提示'), {
      confirmButtonText: t('删除'), cancelButtonText: t('取消'), type: 'warning',
    });
  } catch { return; }
  try {
    await del(`/promotions/${row.id}`);
    ElMessage.success(t('已删除'));
    loadList();
    await loadPromotionOptions();
  } catch (error) { ElMessage.error(error.message || t('操作失败')); }
}

// ---------------- 模拟预览 ----------------
const sim = reactive({ store_id: null, customer_id: null, at: null, items: [{ product_id: null, qty: 1 }] });
const simResult = ref(null);
const simLoading = ref(false);
const customerOptions = ref([]);
const customerLoading = ref(false);
async function searchCustomers(keyword = '') {
  customerLoading.value = true;
  try {
    const params = new URLSearchParams({ page: 1, page_size: 50 });
    if (keyword) params.set('keyword', keyword);
    const data = await get(`/project/customers?${params.toString()}`);
    customerOptions.value = data.items || [];
  } catch {
    customerOptions.value = [];
  } finally { customerLoading.value = false; }
}
function addSimItem() { sim.items.push({ product_id: null, qty: 1 }); }
function removeSimItem(index) { sim.items.splice(index, 1); }
async function runSimulation() {
  if (!sim.store_id) return ElMessage.warning(t('请选择门店'));
  const items = sim.items.filter((item) => item.product_id && Number(item.qty) > 0)
    .map((item) => ({ product_id: item.product_id, qty: Number(item.qty) }));
  if (!items.length) return ElMessage.warning(t('请至少添加一项商品'));
  simLoading.value = true;
  try {
    simResult.value = await post('/promotions/preview', {
      store_id: sim.store_id,
      customer_id: sim.customer_id || null,
      at: sim.at || null,
      items,
    });
  } catch (error) {
    ElMessage.error(error.message || t('模拟计算失败'));
  } finally { simLoading.value = false; }
}

// ---------------- 报表 ----------------
const reportType = ref('consumption');
const reportRange = ref([]);
const reportPromotionId = ref(null);
const reportLoading = ref(false);
const reportData = ref({ items: [], summary: {} });

function reportQuery() {
  const params = new URLSearchParams();
  if (Array.isArray(reportRange.value) && reportRange.value.length === 2) {
    params.set('start_date', reportRange.value[0]);
    params.set('end_date', reportRange.value[1]);
  }
  if (reportPromotionId.value) params.set('promotion_id', reportPromotionId.value);
  return params.toString();
}
async function loadReport() {
  reportLoading.value = true;
  try {
    const path = reportType.value === 'consumption'
      ? '/promotions/reports/consumption' : '/promotions/reports/gross-margin';
    const query = reportQuery();
    reportData.value = await get(`${path}${query ? `?${query}` : ''}`);
  } catch (error) {
    ElMessage.error(error.message || t('加载报表失败'));
  } finally { reportLoading.value = false; }
}
watch(reportType, () => loadReport());

watch(activeTab, (tab) => {
  if (tab === 'list') loadList();
  if (tab === 'simulate' && !customerOptions.value.length) searchCustomers('');
  if (tab === 'reports') {
    loadPromotionOptions();
    loadReport();
  }
});

onMounted(async () => {
  try {
    options.value = await get('/promotions/options');
  } catch (error) {
    ElMessage.error(error.message || t('加载选项失败'));
  }
  loadPromotionOptions();
});
</script>

<template>
  <div class="page promotions-page">
    <div class="page-header">
      <div class="page-title">{{ $t('促销管理') }}</div>
      <div class="page-actions">
        <el-button v-if="canManage" type="primary" @click="openCreate">+ {{ $t('新建促销') }}</el-button>
      </div>
    </div>

    <el-tabs v-model="activeTab" class="promotion-tabs">
      <!-- 促销列表 -->
      <el-tab-pane :label="$t('促销列表')" name="list">
        <div class="filters">
          <el-input v-model="listFilters.keyword" :placeholder="$t('编码 / 名称')" clearable style="width:250px"
            @keyup.enter="searchList" />
          <el-select v-model="listFilters.promotion_type" :placeholder="$t('促销类型')" clearable style="width:150px"
            @change="searchList">
            <el-option v-for="item in options.promotion_types" :key="item.value" :label="$t(item.label)" :value="item.value" />
          </el-select>
          <el-select v-model="listFilters.status" :placeholder="$t('状态')" clearable style="width:130px" @change="searchList">
            <el-option v-for="item in options.promotion_statuses" :key="item.value" :label="$t(item.label)" :value="item.value" />
          </el-select>
          <el-button @click="searchList">{{ $t('查询') }}</el-button>
        </div>
        <ScrollTable ref="tableRef" :loader="fetchPromotionPage" height="calc(100vh - 320px)">
          <el-table-column prop="code" :label="$t('促销编码')" width="130" sortable="custom" />
          <el-table-column prop="name" :label="$t('促销名称')" min-width="170" sortable="custom" />
          <el-table-column prop="promotion_type" :label="$t('促销类型')" width="130" sortable="custom">
            <template #default="{ row }">
              <el-tag size="small" :type="typeTag(row.promotion_type)">{{ typeLabel(row.promotion_type) }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column :label="$t('促销范围')" min-width="180">
            <template #default="{ row }">
              <el-tag v-for="scope in row.scope_types" :key="scope" size="small" effect="plain" class="scope-tag">
                {{ scopeLabel(scope) }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column :label="$t('规则')" min-width="160">
            <template #default="{ row }">{{ ruleSummary(row) }}</template>
          </el-table-column>
          <el-table-column prop="priority" :label="$t('优先级')" width="90" align="right" sortable="custom" />
          <el-table-column prop="stackable" :label="$t('叠加')" width="90" align="center" sortable="custom">
            <template #default="{ row }">{{ Number(row.stackable) ? $t('允许') : $t('不允许') }}</template>
          </el-table-column>
          <el-table-column prop="start_at" :label="$t('开始时间')" width="170" sortable="custom">
            <template #default="{ row }">{{ row.start_at || '-' }}</template>
          </el-table-column>
          <el-table-column prop="end_at" :label="$t('结束时间')" width="170" sortable="custom">
            <template #default="{ row }">{{ row.end_at || '-' }}</template>
          </el-table-column>
          <el-table-column prop="used_discount_amount" :label="$t('优惠额度')" width="140" align="right" sortable="custom">
            <template #default="{ row }">
              {{ money(row.used_discount_amount) }}<span v-if="row.max_discount_amount !== null"> / {{ money(row.max_discount_amount) }}</span>
            </template>
          </el-table-column>
          <el-table-column prop="status" :label="$t('状态')" width="100" align="center" sortable="custom">
            <template #default="{ row }">
              <el-tag size="small" :type="statusTag(row.status)">{{ statusLabel(row.status) }}</el-tag>
            </template>
          </el-table-column>
          <el-table-column prop="created_at" :label="$t('创建时间')" min-width="170" sortable="custom" />
          <el-table-column v-if="canManage" :label="$t('操作')" width="220" class-name="col-actions" fixed="right">
            <template #default="{ row }">
              <div class="row-actions">
                <el-button size="small" text type="primary" @click="openEdit(row)">{{ $t('编辑') }}</el-button>
                <el-button v-if="['draft', 'paused'].includes(row.status)" size="small" text type="success"
                  @click="changeStatus(row, 'activate')">{{ $t('启用') }}</el-button>
                <el-button v-if="row.status === 'active'" size="small" text type="warning"
                  @click="changeStatus(row, 'pause')">{{ $t('暂停') }}</el-button>
                <el-button v-if="row.status !== 'ended'" size="small" text type="danger"
                  @click="changeStatus(row, 'end')">{{ $t('结束') }}</el-button>
                <el-button v-if="row.status !== 'active' && !Number(row.used_order_count)" size="small" text type="danger"
                  @click="removePromotion(row)">{{ $t('删除') }}</el-button>
              </div>
            </template>
          </el-table-column>
        </ScrollTable>
      </el-tab-pane>

      <!-- 模拟预览 -->
      <el-tab-pane :label="$t('模拟预览')" name="simulate">
        <div class="sim-section">
          <el-form label-width="100px" class="sim-form">
            <el-row :gutter="12">
              <el-col :xs="24" :sm="12" :lg="8">
                <el-form-item :label="$t('门店')" required>
                  <el-select v-model="sim.store_id" style="width:100%" :placeholder="$t('请选择门店')">
                    <el-option v-for="store in options.stores" :key="store.id" :label="store.name" :value="store.id" />
                  </el-select>
                </el-form-item>
              </el-col>
              <el-col :xs="24" :sm="12" :lg="8">
                <el-form-item :label="$t('客户标签匹配')">
                  <el-select v-model="sim.customer_id" filterable remote clearable :remote-method="searchCustomers"
                    :loading="customerLoading" style="width:100%" :placeholder="$t('可选：按客户标签匹配促销')"
                    @focus="searchCustomers('')">
                    <el-option v-for="customer in customerOptions" :key="customer.id"
                      :label="`${customer.code || ''} ${customer.name || ''}${customer.phone ? `（${customer.phone}）` : ''}`"
                      :value="customer.id" />
                  </el-select>
                </el-form-item>
              </el-col>
              <el-col :xs="24" :sm="12" :lg="8">
                <el-form-item :label="$t('模拟时间')">
                  <el-date-picker v-model="sim.at" type="datetime" value-format="YYYY-MM-DD HH:mm:ss"
                    style="width:100%" :placeholder="$t('默认当前时间')" />
                </el-form-item>
              </el-col>
            </el-row>
            <el-form-item :label="$t('商品明细')" required>
              <div style="width:100%">
                <div v-for="(item, index) in sim.items" :key="index" class="sim-item-row">
                  <el-select v-model="item.product_id" filterable style="flex:1;min-width:220px" :placeholder="$t('选择商品')">
                    <el-option v-for="product in options.products" :key="product.id"
                      :label="`${product.code} ${product.name}（${scopeLabel(SCOPE_OF_PRODUCT_TYPE[product.product_type] || product.product_type)}）`"
                      :value="product.id" />
                  </el-select>
                  <el-input-number v-model="item.qty" :min="1" :precision="0" style="width:120px" />
                  <el-button text type="danger" @click="removeSimItem(index)">{{ $t('删除') }}</el-button>
                </div>
                <el-button text type="primary" @click="addSimItem">+ {{ $t('添加一行') }}</el-button>
              </div>
            </el-form-item>
            <el-form-item>
              <el-button type="primary" :loading="simLoading" @click="runSimulation">{{ $t('模拟计算') }}</el-button>
            </el-form-item>
          </el-form>

          <div v-if="simResult" class="sim-result">
            <el-descriptions :column="4" border size="small">
              <el-descriptions-item :label="$t('促销前金额')">{{ money(simResult.total_before) }}</el-descriptions-item>
              <el-descriptions-item :label="$t('优惠金额')">{{ money(simResult.total_discount) }}</el-descriptions-item>
              <el-descriptions-item :label="$t('促销后金额')"><b>{{ money(simResult.total_after) }}</b></el-descriptions-item>
              <el-descriptions-item :label="$t('命中促销')">{{ (simResult.applications || []).length }}</el-descriptions-item>
            </el-descriptions>
            <el-table :data="simResult.applications || []" border stripe size="small" style="margin-top:12px">
              <el-table-column prop="promotion_code" :label="$t('促销编码')" width="110" />
              <el-table-column prop="promotion_name" :label="$t('促销名称')" min-width="160" />
              <el-table-column :label="$t('类型')" width="120">
                <template #default="{ row }">
                  <el-tag size="small" :type="typeTag(row.promotion_type)">{{ typeLabel(row.promotion_type) }}</el-tag>
                </template>
              </el-table-column>
              <el-table-column prop="base_amount" :label="$t('计算基数')" width="120" align="right">
                <template #default="{ row }">{{ money(row.base_amount) }}</template>
              </el-table-column>
              <el-table-column prop="discount_amount" :label="$t('优惠金额')" width="120" align="right">
                <template #default="{ row }">{{ money(row.discount_amount) }}</template>
              </el-table-column>
              <el-table-column prop="gift_qty" :label="$t('赠品数量')" width="100" align="right" />
            </el-table>
            <el-table :data="simResult.lines || []" border stripe size="small" style="margin-top:12px">
              <el-table-column prop="product_code" :label="$t('编码')" width="110" />
              <el-table-column prop="product_name" :label="$t('名称')" min-width="160" />
              <el-table-column prop="qty" :label="$t('数量')" width="80" align="right" />
              <el-table-column :label="$t('原金额')" width="120" align="right">
                <template #default="{ row }">{{ money(row.original_amount) }}</template>
              </el-table-column>
              <el-table-column :label="$t('优惠金额')" width="120" align="right">
                <template #default="{ row }">{{ money(row.discount_amount) }}</template>
              </el-table-column>
              <el-table-column :label="$t('最终金额')" width="120" align="right">
                <template #default="{ row }"><b>{{ money(row.amount) }}</b></template>
              </el-table-column>
              <el-table-column prop="promotion_names" :label="$t('命中促销')" min-width="150" />
            </el-table>
          </div>
        </div>
      </el-tab-pane>

      <!-- 报表 -->
      <el-tab-pane :label="$t('活动消耗与毛利报表')" name="reports">
        <div class="filters">
          <el-radio-group v-model="reportType">
            <el-radio-button value="consumption">{{ $t('活动消耗') }}</el-radio-button>
            <el-radio-button value="gross">{{ $t('毛利报表') }}</el-radio-button>
          </el-radio-group>
          <el-date-picker v-model="reportRange" type="daterange" value-format="YYYY-MM-DD"
            :start-placeholder="$t('开始日期')" :end-placeholder="$t('结束日期')" style="width:250px" />
          <el-select v-model="reportPromotionId" :placeholder="$t('全部促销')" clearable filterable style="width:200px">
            <el-option v-for="row in reportPromotions" :key="row.id" :label="`${row.code} ${row.name}`" :value="row.id" />
          </el-select>
          <el-button type="primary" @click="loadReport">{{ $t('查询') }}</el-button>
        </div>

        <template v-if="reportType === 'consumption'">
          <el-descriptions :column="5" border size="small" class="report-summary">
            <el-descriptions-item :label="$t('活动数')">{{ reportData.summary?.promotion_count || 0 }}</el-descriptions-item>
            <el-descriptions-item :label="$t('使用订单数')">{{ reportData.summary?.order_count || 0 }}</el-descriptions-item>
            <el-descriptions-item :label="$t('累计优惠')">{{ money(reportData.summary?.applied_discount) }}</el-descriptions-item>
            <el-descriptions-item :label="$t('退款回滚')">{{ money(reportData.summary?.rolled_back_discount) }}</el-descriptions-item>
            <el-descriptions-item :label="$t('净优惠')">{{ money(reportData.summary?.net_discount) }}</el-descriptions-item>
          </el-descriptions>
          <el-table v-loading="reportLoading" :data="reportData.items || []" border stripe size="small">
            <el-table-column prop="promotion_code" :label="$t('促销编码')" width="110" />
            <el-table-column prop="promotion_name" :label="$t('促销名称')" min-width="150" />
            <el-table-column :label="$t('类型')" width="110">
              <template #default="{ row }">{{ typeLabel(row.promotion_type) }}</template>
            </el-table-column>
            <el-table-column prop="order_count" :label="$t('使用订单数')" width="100" align="right" />
            <el-table-column :label="$t('累计优惠')" width="110" align="right">
              <template #default="{ row }">{{ money(row.applied_discount) }}</template>
            </el-table-column>
            <el-table-column :label="$t('退款回滚')" width="110" align="right">
              <template #default="{ row }">{{ money(row.rolled_back_discount) }}</template>
            </el-table-column>
            <el-table-column :label="$t('净优惠')" width="110" align="right">
              <template #default="{ row }">{{ money(row.net_discount) }}</template>
            </el-table-column>
            <el-table-column prop="gift_qty" :label="$t('赠品数量')" width="100" align="right" />
            <el-table-column :label="$t('优惠上限')" width="110" align="right">
              <template #default="{ row }">{{ row.budget_limit === null ? $t('不限') : money(row.budget_limit) }}</template>
            </el-table-column>
            <el-table-column :label="$t('已用额度')" width="110" align="right">
              <template #default="{ row }">{{ money(row.current_used_amount) }}</template>
            </el-table-column>
            <el-table-column :label="$t('剩余额度')" width="110" align="right">
              <template #default="{ row }">{{ row.budget_remaining === null ? $t('不限') : money(row.budget_remaining) }}</template>
            </el-table-column>
            <el-table-column prop="last_used_at" :label="$t('最近使用')" min-width="160">
              <template #default="{ row }">{{ row.last_used_at ? row.last_used_at.replace('T', ' ').slice(0, 19) : '-' }}</template>
            </el-table-column>
          </el-table>
        </template>

        <template v-else>
          <el-descriptions :column="5" border size="small" class="report-summary">
            <el-descriptions-item :label="$t('活动数')">{{ reportData.summary?.promotion_count || 0 }}</el-descriptions-item>
            <el-descriptions-item :label="$t('使用订单数')">{{ reportData.summary?.order_count || 0 }}</el-descriptions-item>
            <el-descriptions-item :label="$t('活动收入')">{{ money(reportData.summary?.net_revenue) }}</el-descriptions-item>
            <el-descriptions-item :label="$t('活动成本')">{{ money(reportData.summary?.cost_amount) }}</el-descriptions-item>
            <el-descriptions-item :label="$t('活动毛利')">
              {{ money(reportData.summary?.gross_profit) }}（{{ Number(reportData.summary?.gross_margin_rate || 0) }}%）
            </el-descriptions-item>
          </el-descriptions>
          <el-table v-loading="reportLoading" :data="reportData.items || []" border stripe size="small">
            <el-table-column type="expand">
              <template #default="{ row }">
                <el-table :data="row.products || []" size="small" border>
                  <el-table-column prop="product_code" :label="$t('编码')" width="110" />
                  <el-table-column prop="product_name" :label="$t('名称')" min-width="160" />
                  <el-table-column prop="qty" :label="$t('数量')" width="90" align="right" />
                  <el-table-column :label="$t('原金额')" width="110" align="right">
                    <template #default="{ row: line }">{{ money(line.base_revenue) }}</template>
                  </el-table-column>
                  <el-table-column :label="$t('优惠金额')" width="110" align="right">
                    <template #default="{ row: line }">{{ money(line.discount_amount) }}</template>
                  </el-table-column>
                  <el-table-column :label="$t('净收入')" width="110" align="right">
                    <template #default="{ row: line }">{{ money(line.net_revenue) }}</template>
                  </el-table-column>
                  <el-table-column :label="$t('成本')" width="110" align="right">
                    <template #default="{ row: line }">{{ money(line.cost_amount) }}</template>
                  </el-table-column>
                </el-table>
              </template>
            </el-table-column>
            <el-table-column prop="promotion_code" :label="$t('促销编码')" width="110" />
            <el-table-column prop="promotion_name" :label="$t('促销名称')" min-width="150" />
            <el-table-column :label="$t('类型')" width="110">
              <template #default="{ row }">{{ typeLabel(row.promotion_type) }}</template>
            </el-table-column>
            <el-table-column prop="order_count" :label="$t('使用订单数')" width="100" align="right" />
            <el-table-column :label="$t('原金额')" width="110" align="right">
              <template #default="{ row }">{{ money(row.base_revenue) }}</template>
            </el-table-column>
            <el-table-column :label="$t('优惠金额')" width="110" align="right">
              <template #default="{ row }">{{ money(row.discount_amount) }}</template>
            </el-table-column>
            <el-table-column :label="$t('净收入')" width="110" align="right">
              <template #default="{ row }">{{ money(row.net_revenue) }}</template>
            </el-table-column>
            <el-table-column :label="$t('成本')" width="110" align="right">
              <template #default="{ row }">{{ money(row.cost_amount) }}</template>
            </el-table-column>
            <el-table-column :label="$t('毛利')" width="110" align="right">
              <template #default="{ row }">{{ money(row.gross_profit) }}</template>
            </el-table-column>
            <el-table-column :label="$t('毛利率')" width="90" align="right">
              <template #default="{ row }">{{ Number(row.gross_margin_rate || 0) }}%</template>
            </el-table-column>
          </el-table>
        </template>
      </el-tab-pane>
    </el-tabs>

    <!-- 新建 / 编辑促销 -->
    <el-dialog v-model="dialog" :title="$t(editingId ? '编辑促销' : '新建促销')" width="820px" top="5vh">
      <el-form label-width="120px">
        <el-row :gutter="12">
          <el-col :xs="24" :sm="12">
            <el-form-item :label="$t('促销名称')" required><el-input v-model="form.name" /></el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12">
            <el-form-item :label="$t('促销类型')" required>
              <el-select v-model="form.promotion_type" style="width:100%">
                <el-option v-for="item in options.promotion_types" :key="item.value"
                  :label="t(item.label)" :value="item.value" />
              </el-select>
            </el-form-item>
          </el-col>
        </el-row>
        <el-row :gutter="12">
          <el-col :xs="24" :sm="12">
            <el-form-item :label="$t('状态')">
              <el-select v-model="form.status" style="width:100%">
                <el-option v-for="item in options.promotion_statuses" :key="item.value"
                  :label="t(item.label)" :value="item.value" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12">
            <el-form-item :label="$t('优先级')">
              <el-input-number v-model="form.priority" :min="0" :max="99999" :precision="0" style="width:100%" />
            </el-form-item>
          </el-col>
        </el-row>
        <el-form-item :label="$t('说明')">
          <el-input v-model="form.description" type="textarea" :rows="2" maxlength="500" show-word-limit />
        </el-form-item>
        <el-form-item :label="$t('促销范围')" required>
          <el-select v-model="form.scope_types" multiple style="width:100%" :placeholder="$t('请选择促销范围')"
            @change="onScopeChange">
            <el-option v-for="item in options.scope_types" :key="item.value" :label="t(item.label)" :value="item.value" />
          </el-select>
        </el-form-item>
        <el-row :gutter="12">
          <el-col :xs="24" :sm="12">
            <el-form-item :label="$t('指定商品')">
              <el-select v-model="form.target_product_ids" multiple filterable collapse-tags collapse-tags-tooltip
                style="width:100%" :placeholder="$t('留空表示范围内全部商品')">
                <el-option v-for="product in scopedProducts" :key="product.id"
                  :label="`${product.code} ${product.name}`" :value="product.id" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12">
            <el-form-item :label="$t('黑名单排除')">
              <el-select v-model="form.blacklist_product_ids" multiple filterable collapse-tags collapse-tags-tooltip
                style="width:100%" :placeholder="$t('不参与促销的商品')">
                <el-option v-for="product in scopedProducts" :key="product.id"
                  :label="`${product.code} ${product.name}`" :value="product.id" />
              </el-select>
            </el-form-item>
          </el-col>
        </el-row>

        <!-- 规则配置 -->
        <el-divider content-position="left">{{ $t('优惠规则') }}</el-divider>
        <template v-if="form.promotion_type === 'item_special'">
          <el-form-item :label="$t('特价')" required>
            <el-input-number v-model="form.rule_json.special_price" :min="0.01" :precision="2" style="width:220px" />
            <span class="muted" style="margin-left:8px">{{ $t('单品按特价结算') }}</span>
          </el-form-item>
        </template>
        <template v-else-if="form.promotion_type === 'item_discount'">
          <el-form-item :label="$t('折扣减免比例')" required>
            <el-input-number v-model="form.rule_json.discount_percent" :min="0.01" :max="100" :precision="2" style="width:220px" />
            <span class="muted" style="margin-left:8px">{{ $t('百分比，例如 10 表示减免 10%') }}</span>
          </el-form-item>
        </template>
        <template v-else-if="form.promotion_type === 'order_reduce'">
          <el-form-item :label="$t('满减门槛')" required>
            <el-input-number v-model="form.rule_json.threshold_amount" :min="0.01" :precision="2" style="width:180px" />
            <span class="muted" style="margin:0 8px">{{ $t('满') }}</span>
            <el-input-number v-model="form.rule_json.reduction_amount" :min="0.01" :precision="2" style="width:180px" />
            <span class="muted" style="margin-left:8px">{{ $t('减') }}</span>
          </el-form-item>
        </template>
        <template v-else-if="form.promotion_type === 'order_discount'">
          <el-form-item :label="$t('满折门槛')" required>
            <el-input-number v-model="form.rule_json.threshold_amount" :min="0" :precision="2" style="width:180px" />
            <span class="muted" style="margin:0 8px">{{ $t('满') }}</span>
            <el-input-number v-model="form.rule_json.discount_percent" :min="0.01" :max="100" :precision="2" style="width:180px" />
            <span class="muted" style="margin-left:8px">{{ $t('% 减免') }}</span>
          </el-form-item>
        </template>
        <template v-else-if="form.promotion_type === 'bogo'">
          <el-form-item :label="$t('买赠规则')" required>
            <el-input-number v-model="form.rule_json.buy_qty" :min="1" :precision="0" style="width:150px" />
            <span class="muted" style="margin:0 8px">{{ $t('买') }}</span>
            <el-input-number v-model="form.rule_json.gift_qty" :min="1" :precision="0" style="width:150px" />
            <span class="muted" style="margin-left:8px">{{ $t('赠（同商品）') }}</span>
          </el-form-item>
        </template>

        <el-divider content-position="left">{{ $t('适用范围与限制') }}</el-divider>
        <el-row :gutter="12">
          <el-col :xs="24" :sm="12">
            <el-form-item :label="$t('适用门店')">
              <el-select v-model="form.store_ids" multiple filterable style="width:100%" :placeholder="$t('留空表示全部门店')">
                <el-option v-for="store in options.stores" :key="store.id" :label="store.name" :value="store.id" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12">
            <el-form-item :label="$t('客户标签')">
              <el-select v-model="form.customer_tags" multiple filterable collapse-tags collapse-tags-tooltip
                style="width:100%" :placeholder="$t('留空表示全部客户')">
                <el-option v-for="item in customerTagOptions" :key="item.value" :label="item.label" :value="item.value" />
              </el-select>
            </el-form-item>
          </el-col>
        </el-row>
        <el-row :gutter="12">
          <el-col :xs="24" :sm="12">
            <el-form-item :label="$t('开始时间')">
              <el-date-picker v-model="form.start_at" type="datetime" value-format="YYYY-MM-DD HH:mm:ss" style="width:100%" />
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12">
            <el-form-item :label="$t('结束时间')">
              <el-date-picker v-model="form.end_at" type="datetime" value-format="YYYY-MM-DD HH:mm:ss" style="width:100%" />
            </el-form-item>
          </el-col>
        </el-row>
        <el-row :gutter="12">
          <el-col :xs="24" :sm="12">
            <el-form-item :label="$t('允许叠加')">
              <el-switch v-model="form.stackable" />
              <span class="muted" style="margin-left:8px">{{ $t('关闭后该促销与其他促销互斥') }}</span>
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12">
            <el-form-item :label="$t('优惠总额上限')">
              <el-input-number v-model="form.max_discount_amount" :min="0" :precision="2" :value-on-clear="null"
                style="width:100%" :placeholder="$t('留空表示不限')" />
            </el-form-item>
          </el-col>
        </el-row>
        <div class="muted" style="margin-left:120px">
          {{ $t('促销不改动商品成本价、原价与服务基准价；结算金额不会低于商品最低售价或服务最低服务价。') }}
        </div>
      </el-form>
      <template #footer>
        <el-button @click="dialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="saving" @click="savePromotion">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.promotions-page :deep(.el-tabs__header) { margin-bottom: 12px; }
.scope-tag { margin: 2px 4px 2px 0; }
.sim-section { display: flex; flex-direction: column; gap: 12px; }
.sim-form { max-width: 1100px; }
.sim-item-row { display: flex; gap: 8px; align-items: center; margin-bottom: 8px; flex-wrap: wrap; }
.sim-result { border: 1px solid #ebeef5; border-radius: 6px; padding: 12px; background: #fafafa; }
.report-summary { margin-bottom: 12px; }

@media (max-width: 768px) {
  .page-actions {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 8px;
    width: 100%;
  }
  .page-actions .el-button {
    width: 100%;
    margin: 0 !important;
    min-height: 46px;
    height: auto;
    padding: 8px 10px;
    font-size: 14px;
    white-space: normal;
  }
  .page-actions .el-button:last-child { grid-column: 1 / -1; }
  .promotions-page .filters {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
  }
  .promotions-page .filters > .el-input,
  .promotions-page .filters > .el-radio-group,
  .promotions-page .filters > .el-date-editor { grid-column: 1 / -1; width: 100% !important; }
  .promotions-page .filters > .el-select,
  .promotions-page .filters > .el-input-number { width: 100% !important; }
  .promotions-page .filters > .el-button {
    grid-column: 1 / -1;
    width: 100%;
    margin-left: 0;
    min-height: 44px;
  }
  .promotions-page .sim-item-row { flex-wrap: wrap; }
  .promotions-page .sim-item-row > .el-select { flex: 1 1 100%; min-width: 0 !important; }
  .promotions-page .sim-item-row > .el-input-number { flex: 1; width: auto !important; }
}
</style>
