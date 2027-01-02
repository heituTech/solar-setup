<script setup>
import { computed, onMounted, reactive, ref, watch } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { get, post, put, del } from '@/api/client';
import { t } from '@/i18n';
import { money } from '@/utils/format';
import ScrollTable from '@/components/ScrollTable.vue';
import ProductPicker from '@/components/ProductPicker.vue';
import SelectPopupButton from '@/components/SelectPopupButton.vue';
import ProductSelectionPanel from '@/components/ProductSelectionPanel.vue';
import ProductSelectionGroups from '@/components/ProductSelectionGroups.vue';
import {
  formatProductSelectionLabel, productSelectionTypeLabel, productSelectionTypeTagType,
} from '@/utils/productSelection';
import { downloadOrderSimulationPdf } from '@/utils/orderSimulatorPdf';
import { useAuthStore } from '@/stores/auth';

const auth = useAuthStore();
const activeTab = ref('builder');
const options = ref({ stores: [], products: [], promotion_types: [] });

const typeLabel = (value) => {
  const item = (options.value.promotion_types || []).find((row) => row.value === value);
  return item ? t(item.label) : value;
};
const productOf = (id) => (options.value.products || []).find((row) => Number(row.id) === Number(id));
const PICKER_TYPES = ['material', 'combination', 'service', 'service_package', 'package'];
const CREATE_ROLES = ['admin', 'store_manager', 'store_clerk', 'electrical_engineer', 'structural_engineer'];
const canCreate = computed(() => CREATE_ROLES.includes(auth.user?.role));
const isAdmin = computed(() => auth.user?.role === 'admin');

function canManageRow(row) {
  if (!row) return false;
  if (isAdmin.value) return true;
  if (auth.user?.role === 'store_manager') return Number(row.store_id) === Number(auth.user?.store_id);
  if (['electrical_engineer', 'structural_engineer', 'store_clerk'].includes(auth.user?.role)) {
    return Number(row.created_by) === Number(auth.user?.id);
  }
  return false;
}

function canExtendRow(row) {
  if (!row) return false;
  if (canManageRow(row)) return true;
  return Number(row.created_by) === Number(auth.user?.id);
}

function lifecycleTagType(status) {
  if (status === 'pending_deletion') return 'warning';
  if (status === 'deleted') return 'danger';
  return 'success';
}

function lifecycleLabel(row) {
  if (row.status === 'pending_deletion') return t('待删除');
  if (row.status === 'deleted') return t('已删除');
  return t('有效');
}
const localDateTime = () => {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
};

// ---------------- 模拟计算 ----------------
const form = reactive({
  name: '',
  store_id: null,
  customer_id: null,
  customer_name: '',
  customer_phone: '',
  at: null,
  remark: '',
  items: [],
});
const calcResult = ref(null);
const calculating = ref(false);
const saving = ref(false);
const editingId = ref(null);
const customerOptions = ref([]);
const customerLoading = ref(false);
const pickerVisible = ref(false);
const pickerIndex = ref(-1);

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

const round2 = (value) => Math.round((Number(value) || 0) * 100) / 100;

// 产品选择器返回的主数据行 -> 订单模拟器商品行格式
// 注意：历史模拟单恢复时 row 是 order_simulation_items 行，row.id 是 items 表主键而非 products.id，
// 必须优先取 product_id，仅当无 product_id 时才回退到 id（ProductPicker 场景）。
function adaptProductRow(row, qty = 1) {
  const productId = Number(row?.product_id ?? row?.id);
  if (!Number.isInteger(productId) || productId <= 0) return null;
  const meta = productOf(productId);
  const productType = row.product_type || row.item_type || 'material';
  const code = row.code ?? row.product_code ?? '';
  const name = row.name ?? row.product_name ?? '';
  const unit = row.unit || '';
  const pricingMode = row.service_pricing_mode ?? meta?.service_pricing_mode ?? 'fixed';
  return {
    product_id: productId,
    product_type: productType,
    product_code: code,
    product_name: name,
    product_label: formatProductSelectionLabel({ code, name, unit, product_type: productType }),
    unit,
    category: row.category || meta?.category || '',
    sale_price: Number(row.sale_price ?? row.unit_price ?? 0),
    service_pricing_mode: pricingMode === 'ratio' ? 'ratio' : 'fixed',
    service_ratio_module: Number(row.service_ratio_module ?? meta?.service_ratio_module ?? 0),
    service_ratio_inverter: Number(row.service_ratio_inverter ?? meta?.service_ratio_inverter ?? 0),
    service_ratio_battery: Number(row.service_ratio_battery ?? meta?.service_ratio_battery ?? 0),
    qty: Math.max(1, Number(qty) || 1),
  };
}
function itemLabel(item) {
  if (item.product_label) return item.product_label;
  const product = productOf(item.product_id);
  if (product) return formatProductSelectionLabel(product);
  return formatProductSelectionLabel({
    code: item.product_code, name: item.product_name, unit: item.unit, product_type: item.product_type,
  });
}
function isRatioService(item) {
  const product = productOf(item.product_id);
  const productType = product?.product_type || item.product_type;
  const pricingMode = product?.service_pricing_mode || item.service_pricing_mode;
  return productType === 'service' && pricingMode === 'ratio';
}
// 比例服务计价基数：当前模拟单内光伏板/逆变器/电池金额
const ratioBases = computed(() => {
  const bases = { module: 0, inverter: 0, battery: 0 };
  for (const item of form.items) {
    const product = productOf(item.product_id);
    const productType = product?.product_type || item.product_type;
    const category = product?.category || item.category;
    if (productType !== 'material' || !['module', 'inverter', 'battery'].includes(category)) continue;
    const price = Number(product ? product.sale_price : (item.sale_price || 0));
    bases[category] += price * Number(item.qty || 0);
  }
  return bases;
});
function ratioUnitPrice(item) {
  const meta = productOf(item.product_id) || item;
  const bases = ratioBases.value;
  const ratio = (key) => Number(meta[`service_ratio_${key}`] ?? item[`service_ratio_${key}`] ?? 0);
  return round2(
    bases.module * ratio('module') / 100
    + bases.inverter * ratio('inverter') / 100
    + bases.battery * ratio('battery') / 100
  );
}
function itemPrice(item) {
  if (isRatioService(item)) return ratioUnitPrice(item);
  const product = productOf(item.product_id);
  return Number(product ? product.sale_price : (item.sale_price || 0));
}
function itemPriceText(item) {
  if (isRatioService(item)) {
    const price = ratioUnitPrice(item);
    return price > 0 ? `${t('按比例单价')}：${money(price)}` : t('按比例计算');
  }
  return `${t('项目单价')}：${money(itemPrice(item))}`;
}

function openProductPicker(index = -1) {
  pickerIndex.value = index;
  pickerVisible.value = true;
}
function onProductPicked(row) {
  const adapted = adaptProductRow(row);
  if (!adapted) {
    ElMessage.warning(t('请选择商品'));
    return;
  }
  const duplicate = form.items.some((item, index) => Number(item.product_id) === adapted.product_id
    && index !== pickerIndex.value);
  if (duplicate) {
    ElMessage.warning(t('该商品已在商品明细中，请直接调整数量'));
    return;
  }
  if (pickerIndex.value >= 0 && form.items[pickerIndex.value]) {
    const current = form.items[pickerIndex.value];
    form.items.splice(pickerIndex.value, 1, { ...adapted, qty: Number(current.qty) || 1 });
  } else {
    form.items.push(adapted);
  }
}
function removeItem(index) { form.items.splice(index, 1); }

function buildPayload() {
  const items = form.items
    .filter((item) => item.product_id && Number(item.qty) > 0)
    .map((item) => ({ product_id: item.product_id, qty: Number(item.qty) }));
  return {
    name: form.name.trim(),
    store_id: form.store_id,
    customer_id: form.customer_id || null,
    customer_name: form.customer_id ? undefined : form.customer_name.trim(),
    customer_phone: form.customer_id ? undefined : form.customer_phone.trim(),
    at: form.at || null,
    remark: form.remark.trim(),
    items,
  };
}
function validatePayload(payload) {
  if (!payload.store_id) { ElMessage.warning(t('请选择门店')); return false; }
  if (!payload.items.length) { ElMessage.warning(t('请至少添加一项商品')); return false; }
  return true;
}

async function calculateOrder() {
  const payload = buildPayload();
  if (!validatePayload(payload)) return;
  calculating.value = true;
  try {
    calcResult.value = await post('/order-simulator/calculate', payload);
  } catch (error) {
    ElMessage.error(t(error.message) || error.message || t('模拟计算失败'));
  } finally { calculating.value = false; }
}

async function saveSimulation() {
  const payload = buildPayload();
  if (!validatePayload(payload)) return;
  saving.value = true;
  const wasEditing = Boolean(editingId.value);
  try {
    const saved = wasEditing
      ? await put(`/order-simulator/simulations/${editingId.value}`, payload)
      : await post('/order-simulator/simulations', payload);
    calcResult.value = saved;
    editingId.value = Number(saved.id || editingId.value || null);
    ElMessage.success(wasEditing ? t('模拟单已更新') : t('模拟单已生成'));
    tableRef.value?.reload();
  } catch (error) {
    ElMessage.error(t(error.message) || error.message || t('生成模拟单失败'));
  } finally { saving.value = false; }
}

function resetBuilder() {
  Object.assign(form, {
    name: '', store_id: options.value.stores[0]?.id || null,
    customer_id: null, customer_name: '', customer_phone: '',
    at: null, remark: '', items: [],
  });
  calcResult.value = null;
  editingId.value = null;
  pickerVisible.value = false;
  pickerIndex.value = -1;
}

async function exportPdf(row) {
  if (!row || !row.id) return;
  try {
    await downloadOrderSimulationPdf(row);
  } catch (error) {
    ElMessage.error(error.message || t('导出PDF失败'));
  }
}

// ---------------- 模拟记录查询列表 ----------------
const tableRef = ref(null);
const creatorOptions = ref([]);
const listFilters = reactive({
  keyword: '',
  store_id: null,
  created_by: null,
  lifecycle_status: 'active',
  dateRange: [],
});

function fetchPage({ page, page_size, sort_by, sort_order }) {
  const params = new URLSearchParams({ page, page_size });
  if (listFilters.keyword.trim()) params.set('keyword', listFilters.keyword.trim());
  if (listFilters.store_id) params.set('store_id', listFilters.store_id);
  if (listFilters.created_by) params.set('created_by', listFilters.created_by);
  if (listFilters.lifecycle_status && listFilters.lifecycle_status !== 'active') {
    params.set('lifecycle_status', listFilters.lifecycle_status);
  }
  if (Array.isArray(listFilters.dateRange) && listFilters.dateRange.length === 2) {
    params.set('start_date', listFilters.dateRange[0]);
    params.set('end_date', listFilters.dateRange[1]);
  }
  if (sort_by && sort_order) {
    params.set('sort_by', sort_by);
    params.set('sort_order', sort_order);
  }
  return get(`/order-simulator/simulations?${params.toString()}`);
}
function searchList() { tableRef.value?.reload(); }

async function loadCreatorOptions() {
  try {
    const data = await get('/order-simulator/simulations/creator-options');
    creatorOptions.value = data.items || [];
  } catch {
    creatorOptions.value = [];
  }
}

const detailDialog = ref(false);
const detail = ref(null);
const detailLoading = ref(false);

async function openDetail(row) {
  detailDialog.value = true;
  detailLoading.value = true;
  detail.value = null;
  try {
    detail.value = await get(`/order-simulator/simulations/${row.id}`);
  } catch (error) {
    ElMessage.error(error.message || t('加载模拟单失败'));
  } finally { detailLoading.value = false; }
}

async function reuseSimulation(row) {
  try {
    const data = row.items ? row : await get(`/order-simulator/simulations/${row.id}`);
    Object.assign(form, {
      name: data.name ? `${data.name}-Reuse` : '',
      store_id: data.store_id || options.value.stores[0]?.id || null,
      customer_id: data.customer_id || null,
      customer_name: data.customer_name || '',
      customer_phone: data.customer_phone || '',
      at: data.simulated_at || null,
      remark: data.remark || '',
      items: (data.items || []).map((item) => adaptProductRow(item, item.qty)).filter(Boolean),
    });
    calcResult.value = null;
    editingId.value = null;
    activeTab.value = 'builder';
    ElMessage.success(t('已载入模拟单，可重新试算并另存为新单'));
  } catch (error) {
    ElMessage.error(t(error.message) || error.message || t('加载模拟单失败'));
  }
}

async function editSimulation(row) {
  try {
    const data = row.items ? row : await get(`/order-simulator/simulations/${row.id}`);
    Object.assign(form, {
      name: data.name || '',
      store_id: data.store_id || options.value.stores[0]?.id || null,
      customer_id: data.customer_id || null,
      customer_name: data.customer_name || '',
      customer_phone: data.customer_phone || '',
      at: data.simulated_at || null,
      remark: data.remark || '',
      items: (data.items || []).map((item) => adaptProductRow(item, item.qty)).filter(Boolean),
    });
    calcResult.value = data;
    editingId.value = Number(data.id);
    activeTab.value = 'builder';
    ElMessage.success(t('已载入模拟单，保存将更新原记录'));
  } catch (error) {
    ElMessage.error(t(error.message) || error.message || t('加载模拟单失败'));
  }
}

async function extendSimulation(row, options = {}) {
  if (!options.fromNotification) {
    try {
      await ElMessageBox.confirm(
        t('确认将模拟单「{name}」的保存期限延长 7 天？', { name: row.name || row.sim_no }),
        t('延长保存期限'),
        { confirmButtonText: t('延长 7 天'), cancelButtonText: t('取消'), type: 'info' }
      );
    } catch { return null; }
  }
  try {
    const payload = options.notificationId ? { notification_id: options.notificationId } : {};
    const updated = await post(`/order-simulator/simulations/${row.id}/extend`, payload);
    ElMessage.success(t('已延长保存期限 7 天'));
    tableRef.value?.reload();
    return updated;
  } catch (error) {
    ElMessage.error(t(error.message) || error.message || t('操作失败'));
    return null;
  }
}

async function restoreSimulation(row) {
  try {
    await ElMessageBox.confirm(
      t('确认恢复模拟单「{name}」？恢复后将重新获得 7 天有效期。', { name: row.name || row.sim_no }),
      t('恢复模拟单'),
      { confirmButtonText: t('恢复'), cancelButtonText: t('取消'), type: 'warning' }
    );
  } catch { return; }
  try {
    await post(`/order-simulator/simulations/${row.id}/restore`);
    ElMessage.success(t('模拟单已恢复'));
    tableRef.value?.reload();
  } catch (error) {
    ElMessage.error(t(error.message) || error.message || t('操作失败'));
  }
}

async function removeSimulation(row) {
  try {
    await ElMessageBox.confirm(t('确认删除模拟单「{name}」？', { name: row.name || row.sim_no }), t('提示'), {
      confirmButtonText: t('删除'), cancelButtonText: t('取消'), type: 'warning',
    });
  } catch { return; }
  try {
    await del(`/order-simulator/simulations/${row.id}`);
    ElMessage.success(t('已删除，可在回收站 7 天内恢复'));
    tableRef.value?.reload();
  } catch (error) {
    ElMessage.error(t(error.message) || error.message || t('操作失败'));
  }
}

function resultSummary(data) {
  if (!data) return [];
  return [
    [t('模拟单号'), data.sim_no || '-'],
    [t('模拟名称'), data.name || '-'],
    [t('门店'), data.store_name || (options.value.stores || []).find((s) => Number(s.id) === Number(data.store_id))?.name || '-'],
    [t('客户'), data.customer_name || data.customer?.name || '-'],
    [t('联系电话'), data.customer_phone || data.customer?.phone || '-'],
    [t('模拟时间'), data.simulated_at || data.created_at || '-'],
  ];
}

watch(activeTab, (tab) => {
  if (tab === 'builder' && !customerOptions.value.length) searchCustomers('');
});

onMounted(async () => {
  try {
    options.value = await get('/order-simulator/options');
    form.store_id = options.value.stores?.[0]?.id || null;
  } catch (error) {
    ElMessage.error(t(error.message) || error.message || t('加载选项失败'));
  }
  searchCustomers('');
  loadCreatorOptions();
});
</script>

<template>
  <div class="page order-simulator-page">
    <div class="page-header">
      <div class="page-title">{{ $t('项目订单模拟器') }}</div>
      <div class="page-actions">
        <el-button v-if="canCreate" type="primary" @click="resetBuilder">{{ $t('新建模拟') }}</el-button>
      </div>
    </div>

    <el-tabs v-model="activeTab" class="simulator-tabs">
      <el-tab-pane :label="$t('模拟计算')" name="builder">
        <div class="sim-card">
          <el-alert
            v-if="!canCreate"
            type="info"
            :closable="false"
            show-icon
            class="readonly-alert"
            :title="$t('当前角色仅可查询、查看和导出订单模拟记录；新增、试算、编辑和删除需要店长、工程师或管理员权限。')"
          />
          <el-form label-width="100px" class="sim-form">
           <fieldset :disabled="!canCreate" class="sim-form-fieldset">
            <el-row :gutter="12">
              <el-col :xs="24" :sm="12" :lg="8">
                <el-form-item :label="$t('模拟名称')">
                  <el-input v-model="form.name" :placeholder="$t('可选，默认按日期生成')" maxlength="160" />
                </el-form-item>
              </el-col>
              <el-col :xs="24" :sm="12" :lg="8">
                <el-form-item :label="$t('门店')" required>
                  <el-select v-model="form.store_id" style="width:100%" :placeholder="$t('请选择门店')">
                    <el-option v-for="store in options.stores" :key="store.id" :label="store.name" :value="store.id" />
                  </el-select>
                </el-form-item>
              </el-col>
              <el-col :xs="24" :sm="12" :lg="8">
                <el-form-item :label="$t('模拟时间')">
                  <el-date-picker v-model="form.at" type="datetime" value-format="YYYY-MM-DD HH:mm:ss"
                    style="width:100%" :placeholder="$t('默认当前时间')" />
                </el-form-item>
              </el-col>
            </el-row>
            <el-row :gutter="12">
              <el-col :xs="24" :sm="12" :lg="8">
                <el-form-item :label="$t('客户')">
                  <el-select v-model="form.customer_id" filterable remote clearable :remote-method="searchCustomers"
                    :loading="customerLoading" style="width:100%" :placeholder="$t('可选：匹配客户标签促销')"
                    @focus="searchCustomers('')">
                    <el-option v-for="customer in customerOptions" :key="customer.id"
                      :label="`${customer.code || ''} ${customer.name || ''}${customer.phone ? `（${customer.phone}）` : ''}`"
                      :value="customer.id" />
                  </el-select>
                </el-form-item>
              </el-col>
              <template v-if="!form.customer_id">
                <el-col :xs="24" :sm="12" :lg="8">
                  <el-form-item :label="$t('客户名称')">
                    <el-input v-model="form.customer_name" :disabled="Boolean(form.customer_id)" />
                  </el-form-item>
                </el-col>
                <el-col :xs="24" :sm="12" :lg="8">
                  <el-form-item :label="$t('联系电话')">
                    <el-input v-model="form.customer_phone" :disabled="Boolean(form.customer_id)" />
                  </el-form-item>
                </el-col>
              </template>
              <el-col :xs="24" :sm="24" :lg="24">
                <el-form-item :label="$t('备注')">
                  <el-input v-model="form.remark" maxlength="500" show-word-limit :placeholder="$t('可选')" />
                </el-form-item>
              </el-col>
            </el-row>

            <el-form-item :label="$t('商品明细')" required>
              <ProductSelectionPanel @add="openProductPicker(-1)">
                <ProductSelectionGroups :items="form.items">
                  <template #item="{ item, index }">
                    <div class="sim-item-row product-selection-row">
                      <el-tag v-if="item.product_type" class="sim-type-tag product-selection-type-tag" size="small"
                        :type="productSelectionTypeTagType(item.product_type)">
                        {{ productSelectionTypeLabel(item.product_type) }}
                      </el-tag>
                      <SelectPopupButton class="sim-product-picker" :model-value="itemLabel(item)"
                        :placeholder="$t('选择产品 / 服务')" @click="openProductPicker(index)" />
                      <span class="sim-price" :title="itemPriceText(item)">{{ itemPriceText(item) }}</span>
                      <el-input-number v-model="item.qty" :min="1" :precision="0" style="width:120px" />
                      <el-button text type="danger" @click="removeItem(index)">{{ $t('删除') }}</el-button>
                    </div>
                  </template>
                </ProductSelectionGroups>
              </ProductSelectionPanel>
            </el-form-item>
            <el-form-item>
              <el-button type="primary" :loading="calculating" @click="calculateOrder">{{ $t('试算') }}</el-button>
              <el-button type="success" :loading="saving" @click="saveSimulation">
                {{ editingId ? $t('保存修改') : $t('生成订单模拟单') }}
              </el-button>
              <el-button v-if="editingId" @click="resetBuilder">{{ $t('取消编辑 / 新建') }}</el-button>
              <span class="muted sim-tip">{{ $t('按项目订单毛利率计算物料单价，并自动匹配生效促销政策；模拟不改变库存、订单与促销额度。') }}</span>
            </el-form-item>
           </fieldset>
          </el-form>
        </div>

        <div v-if="calcResult" class="sim-result-card">
          <div class="sim-result-header">
            <div class="sim-result-title">
              {{ $t('模拟计算结果') }}
              <el-tag v-if="calcResult.id" size="small" type="success">{{ calcResult.sim_no }}</el-tag>
            </div>
            <el-button v-if="calcResult.id" type="primary" plain @click="exportPdf(calcResult)">{{ $t('导出PDF') }}</el-button>
          </div>
          <el-descriptions :column="3" border size="small" class="sim-summary">
            <el-descriptions-item v-for="[label, value] in resultSummary(calcResult)" :key="label" :label="label">
              {{ value }}
            </el-descriptions-item>
            <el-descriptions-item :label="$t('促销前金额')">{{ money(calcResult.total_before) }}</el-descriptions-item>
            <el-descriptions-item :label="$t('优惠金额')">{{ money(calcResult.total_discount) }}</el-descriptions-item>
            <el-descriptions-item :label="$t('应付金额')"><b>{{ money(calcResult.total_after) }}</b></el-descriptions-item>
            <el-descriptions-item v-if="isAdmin" :label="$t('模拟毛利率')">{{ Number(calcResult.gross_margin_rate || 0) }}%</el-descriptions-item>
          </el-descriptions>
          <el-table :data="calcResult.items || []" border stripe size="small" style="margin-top:12px">
            <el-table-column prop="product_code" :label="$t('编码')" width="120" />
            <el-table-column prop="product_name" :label="$t('名称')" min-width="180" />
            <el-table-column prop="qty" :label="$t('数量')" width="80" align="right" />
            <el-table-column :label="$t('项目单价')" width="120" align="right">
              <template #default="{ row }">{{ money(row.unit_price) }}</template>
            </el-table-column>
            <el-table-column :label="$t('原金额')" width="120" align="right">
              <template #default="{ row }">{{ money(row.original_amount) }}</template>
            </el-table-column>
            <el-table-column :label="$t('优惠金额')" width="120" align="right">
              <template #default="{ row }">{{ money(row.discount_amount) }}</template>
            </el-table-column>
            <el-table-column :label="$t('应付金额')" width="120" align="right">
              <template #default="{ row }"><b>{{ money(row.final_amount) }}</b></template>
            </el-table-column>
            <el-table-column prop="promotion_names" :label="$t('命中促销')" min-width="160">
              <template #default="{ row }">{{ row.promotion_names || '-' }}</template>
            </el-table-column>
          </el-table>
          <el-table :data="calcResult.promotions || []" border stripe size="small" style="margin-top:12px">
            <el-table-column prop="promotion_code" :label="$t('促销编码')" width="130" />
            <el-table-column prop="promotion_name" :label="$t('促销名称')" min-width="180" />
            <el-table-column :label="$t('类型')" width="130">
              <template #default="{ row }">{{ typeLabel(row.promotion_type) }}</template>
            </el-table-column>
            <el-table-column :label="$t('计算基数')" width="120" align="right">
              <template #default="{ row }">{{ money(row.base_amount) }}</template>
            </el-table-column>
            <el-table-column :label="$t('优惠金额')" width="120" align="right">
              <template #default="{ row }">{{ money(row.discount_amount) }}</template>
            </el-table-column>
            <el-table-column prop="gift_qty" :label="$t('赠品数量')" width="100" align="right" />
          </el-table>
        </div>
      </el-tab-pane>

      <el-tab-pane :label="$t('模拟记录')" name="list">
        <div class="filters simulator-filters">
          <el-input v-model="listFilters.keyword" :placeholder="$t('模拟名称 / 单号 / 客户')" clearable class="filter-keyword"
            @keyup.enter="searchList" />
          <el-select v-model="listFilters.store_id" :placeholder="$t('全部门店')" clearable class="filter-store" @change="searchList">
            <el-option v-for="store in options.stores" :key="store.id" :label="store.name" :value="store.id" />
          </el-select>
          <el-select v-model="listFilters.created_by" :placeholder="$t('全部创建人')" clearable filterable class="filter-creator" @change="searchList">
            <el-option v-for="creator in creatorOptions" :key="creator.id" :label="creator.name" :value="creator.id" />
          </el-select>
          <el-select v-if="isAdmin" v-model="listFilters.lifecycle_status" :placeholder="$t('生命周期状态')" class="filter-lifecycle" @change="searchList">
            <el-option :label="$t('有效记录')" value="active" />
            <el-option :label="$t('待删除')" value="pending_deletion" />
            <el-option :label="$t('用户删除')" value="user_deleted" />
            <el-option :label="$t('全部回收站')" value="deleted" />
            <el-option :label="$t('全部状态')" value="all" />
          </el-select>
          <el-date-picker v-model="listFilters.dateRange" type="daterange" value-format="YYYY-MM-DD"
            :start-placeholder="$t('开始日期')" :end-placeholder="$t('结束日期')" class="filter-date" @change="searchList" />
          <el-button type="primary" plain @click="searchList">{{ $t('查询') }}</el-button>
        </div>
        <ScrollTable ref="tableRef" :loader="fetchPage" height="calc(100vh - 320px)">
          <el-table-column prop="sim_no" :label="$t('模拟单号')" width="160" sortable="custom" />
          <el-table-column prop="name" :label="$t('模拟名称')" min-width="170" sortable="custom" />
          <el-table-column prop="store_id" :label="$t('门店')" width="130" sortable="custom">
            <template #default="{ row }">{{ row.store_name || '-' }}</template>
          </el-table-column>
          <el-table-column prop="customer_name" :label="$t('客户')" min-width="150" sortable="custom">
            <template #default="{ row }">
              <div>{{ row.customer_name || '-' }}</div>
              <div v-if="row.customer_phone" class="muted">{{ row.customer_phone }}</div>
            </template>
          </el-table-column>
          <el-table-column prop="total_before" :label="$t('促销前金额')" width="125" align="right" sortable="custom">
            <template #default="{ row }">{{ money(row.total_before) }}</template>
          </el-table-column>
          <el-table-column prop="total_discount" :label="$t('优惠金额')" width="115" align="right" sortable="custom">
            <template #default="{ row }">{{ money(row.total_discount) }}</template>
          </el-table-column>
          <el-table-column prop="total_after" :label="$t('应付金额')" width="125" align="right" sortable="custom">
            <template #default="{ row }"><b>{{ money(row.total_after) }}</b></template>
          </el-table-column>
          <el-table-column prop="promotion_count" :label="$t('命中促销')" width="100" align="center" sortable="custom" />
          <el-table-column prop="created_by_name" :label="$t('创建人')" width="110" sortable="custom">
            <template #default="{ row }">{{ row.created_by_name || '-' }}</template>
          </el-table-column>
          <el-table-column prop="created_at" :label="$t('创建时间')" width="170" sortable="custom" />
          <el-table-column prop="expires_at" :label="$t('有效期至')" width="170" sortable="custom">
            <template #default="{ row }">{{ row.expires_at || '-' }}</template>
          </el-table-column>
          <el-table-column :label="$t('生命周期状态')" width="150" sortable="custom" prop="status">
            <template #default="{ row }">
              <el-tag :type="lifecycleTagType(row.status)" size="small">{{ lifecycleLabel(row) }}</el-tag>
              <div v-if="row.restore_deadline && row.status !== 'active'" class="muted lifecycle-deadline">
                {{ $t('恢复截止') }}：{{ row.restore_deadline }}
              </div>
            </template>
          </el-table-column>
          <el-table-column :label="$t('操作')" width="300" class-name="col-actions" fixed="right">
            <template #default="{ row }">
              <div class="row-actions simulator-row-actions">
                <el-button size="small" text type="primary" @click="openDetail(row)">{{ $t('查看') }}</el-button>
                <el-button v-if="canCreate && row.status === 'active'" size="small" text type="primary" @click="editSimulation(row)">{{ $t('编辑') }}</el-button>
                <el-button v-if="canCreate" size="small" text type="success" @click="reuseSimulation(row)">{{ $t('复用') }}</el-button>
                <el-button size="small" text type="warning" @click="exportPdf(row)">{{ $t('导出PDF') }}</el-button>
                <el-button
                  v-if="canExtendRow(row) && row.status !== 'deleted'"
                  size="small" text type="success"
                  @click="extendSimulation(row)"
                >{{ $t('延长 7 天') }}</el-button>
                <el-button
                  v-if="isAdmin && row.status !== 'active'"
                  size="small" text type="primary"
                  @click="restoreSimulation(row)"
                >{{ $t('恢复') }}</el-button>
                <el-button
                  v-if="canManageRow(row) && row.status === 'active'"
                  size="small" text type="danger"
                  @click="removeSimulation(row)"
                >{{ $t('删除') }}</el-button>
              </div>
            </template>
          </el-table-column>
        </ScrollTable>
      </el-tab-pane>
    </el-tabs>

    <ProductPicker v-model="pickerVisible" :title="$t('选择产品和服务')" :types="PICKER_TYPES"
      :selected-items="form.items" disable-material-tag-filter @select="onProductPicked" />

    <el-dialog v-model="detailDialog" :title="$t('订单模拟单详情')" width="860px" top="5vh">
      <div v-loading="detailLoading">
        <template v-if="detail">
          <el-descriptions :column="3" border size="small">
            <el-descriptions-item v-for="[label, value] in resultSummary(detail)" :key="label" :label="label">
              {{ value }}
            </el-descriptions-item>
            <el-descriptions-item :label="$t('促销前金额')">{{ money(detail.total_before) }}</el-descriptions-item>
            <el-descriptions-item :label="$t('优惠金额')">{{ money(detail.total_discount) }}</el-descriptions-item>
            <el-descriptions-item :label="$t('应付金额')"><b>{{ money(detail.total_after) }}</b></el-descriptions-item>
            <el-descriptions-item v-if="isAdmin" :label="$t('模拟毛利率')">{{ Number(detail.gross_margin_rate || 0) }}%</el-descriptions-item>
            <el-descriptions-item :label="$t('备注')" :span="3">{{ detail.remark || '-' }}</el-descriptions-item>
          </el-descriptions>
          <el-table :data="detail.items || []" border stripe size="small" style="margin-top:12px">
            <el-table-column prop="product_code" :label="$t('编码')" width="120" />
            <el-table-column prop="product_name" :label="$t('名称')" min-width="180" />
            <el-table-column prop="qty" :label="$t('数量')" width="80" align="right" />
            <el-table-column :label="$t('项目单价')" width="120" align="right">
              <template #default="{ row }">{{ money(row.unit_price) }}</template>
            </el-table-column>
            <el-table-column :label="$t('原金额')" width="120" align="right">
              <template #default="{ row }">{{ money(row.original_amount) }}</template>
            </el-table-column>
            <el-table-column :label="$t('优惠金额')" width="120" align="right">
              <template #default="{ row }">{{ money(row.discount_amount) }}</template>
            </el-table-column>
            <el-table-column :label="$t('应付金额')" width="120" align="right">
              <template #default="{ row }"><b>{{ money(row.final_amount) }}</b></template>
            </el-table-column>
            <el-table-column prop="promotion_names" :label="$t('命中促销')" min-width="160">
              <template #default="{ row }">{{ row.promotion_names || '-' }}</template>
            </el-table-column>
          </el-table>
          <el-table :data="detail.promotions || []" border stripe size="small" style="margin-top:12px">
            <el-table-column prop="promotion_code" :label="$t('促销编码')" width="130" />
            <el-table-column prop="promotion_name" :label="$t('促销名称')" min-width="180" />
            <el-table-column :label="$t('类型')" width="130">
              <template #default="{ row }">{{ typeLabel(row.promotion_type) }}</template>
            </el-table-column>
            <el-table-column :label="$t('优惠金额')" width="120" align="right">
              <template #default="{ row }">{{ money(row.discount_amount) }}</template>
            </el-table-column>
          </el-table>
        </template>
      </div>
      <template #footer>
        <el-button @click="detailDialog = false">{{ $t('关闭') }}</el-button>
        <el-button v-if="detail" type="primary" @click="exportPdf(detail)">{{ $t('导出PDF') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.order-simulator-page :deep(.el-tabs__header) { margin-bottom: 12px; }
.sim-card, .sim-result-card {
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  padding: 14px;
  background: #fff;
}
.sim-result-card { margin-top: 12px; }
.sim-result-header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 10px; }
.sim-result-title { font-weight: 600; display: flex; align-items: center; gap: 8px; }
.sim-form { max-width: 1200px; }
.sim-item-row {
  display: grid;
  grid-template-columns: 72px minmax(240px, 1fr) 190px 120px 52px;
  gap: 8px;
  align-items: center;
  margin-bottom: 0;
}
.sim-type-tag { justify-self: start; margin: 0; }
.sim-product-picker { width: 100%; min-width: 0; }
.sim-price {
  color: var(--el-text-color-secondary);
  font-size: 13px;
  text-align: right;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  min-width: 0;
}
.sim-item-row :deep(.el-input-number) { width: 120px; height: 32px; }
.sim-item-row > .el-button { height: 32px; padding: 0 4px; justify-self: center; }
.sim-tip { margin-left: 10px; font-size: 13px; }
.sim-summary { margin-top: 4px; }
.readonly-alert { margin-bottom: 12px; }
.sim-form-fieldset {
  border: 0;
  padding: 0;
  margin: 0;
  min-width: 0;
}
.simulator-filters {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
}
.simulator-filters .filter-keyword { width: 220px; }
.simulator-filters .filter-store,
.simulator-filters .filter-creator { width: 150px; }
.simulator-filters .filter-lifecycle { width: 150px; }
.simulator-filters .filter-date { width: 250px; }
.lifecycle-deadline {
  margin-top: 4px;
  font-size: 12px;
  line-height: 1.35;
  white-space: normal;
}
.simulator-row-actions {
  flex-wrap: wrap;
  row-gap: 2px;
}

@media (max-width: 1024px) {
  .sim-item-row {
    grid-template-columns: minmax(0, 1fr) 120px 72px;
    grid-template-areas:
      'picker picker picker'
      'tag qty actions'
      'price price price';
    row-gap: 8px;
  }
  .sim-type-tag { grid-area: tag; justify-self: start; }
  .sim-product-picker { grid-area: picker; grid-column: 1 / -1; }
  .sim-price { grid-area: price; text-align: left; white-space: normal; }
  .sim-item-row :deep(.el-input-number) { grid-area: qty; width: 120px !important; justify-self: end; }
  .sim-item-row > .el-button { grid-area: actions; justify-self: end; }
}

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
  .order-simulator-page .filters {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px;
  }
  .order-simulator-page .filters > .el-input,
  .order-simulator-page .filters > .el-date-editor { grid-column: 1 / -1; width: 100% !important; }
  .order-simulator-page .filters > .el-select { width: 100% !important; }
  .order-simulator-page .filters > .el-button {
    grid-column: 1 / -1;
    width: 100%;
    margin-left: 0;
    min-height: 44px;
  }
  .order-simulator-page .sim-card,
  .order-simulator-page .sim-result-card { padding: 10px; }
  .order-simulator-page .sim-form :deep(.el-form-item__label) {
    width: auto !important;
    min-width: 84px;
  }
  .sim-product-picker :deep(.select-popup-button__field) { min-height: 42px; }
  .sim-tip { display: block; margin: 8px 0 0; }
  .order-simulator-page .el-button + .el-button { margin-left: 8px; }
}
</style>
