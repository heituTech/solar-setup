<script setup>
import { computed, nextTick, onMounted, reactive, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { get, post, del } from '@/api/client';
import { t } from '@/i18n';
import { useAuthStore } from '@/stores/auth';
import { money, ORDER_STATUS } from '@/utils/format';
import ScrollTable from '@/components/ScrollTable.vue';
import PhoneInput from '@/components/PhoneInput.vue';
import ProductPicker from '@/components/ProductPicker.vue';
import SelectPopupButton from '@/components/SelectPopupButton.vue';
import ProductSelectionPanel from '@/components/ProductSelectionPanel.vue';
import ProductSelectionGroups from '@/components/ProductSelectionGroups.vue';
import {
  formatProductSelectionLabel, productSelectionTypeLabel, productSelectionTypeTagType,
} from '@/utils/productSelection';

const auth = useAuthStore();
const tableRef = ref(null);
const options = ref({ stores: [] });
// 门店开单仅支持银行转账/二维码
const PAYMENT_METHODS = [
  { value: 'bank', label: '银行转账/二维码' },
];
const filters = reactive({ keyword: '', status: '', include_cancelled: false });
const dialog = ref(false);
const detailDialog = ref(false);
const detail = ref(null);
const saving = ref(false);
const itemPickerVisible = ref(false);
const itemPickerIndex = ref(-1);
const form = reactive({
  prospect_id: null, customer_id: null, store_id: null, customer_name: '', customer_phone: '', customer_address: '',
  items: [], deposit_method: 'bank', remark: '', include_minor_items: false,
});
const prospectOptions = ref([]);
const selectedCustomer = ref(null);
const customerDialog = ref(false);
const customerTableRef = ref(null);
const customerFilters = reactive({ keyword: '' });

const selectedCustomerLabel = computed(() => {
  const customer = selectedCustomer.value;
  if (!customer) return '';
  return `${customer.code || ''} ${customer.name || ''}${customer.phone ? `（${customer.phone}）` : ''}`.trim();
});

function fetchCustomers({ page, page_size }) {
  return get(`/project/customers?page=${page}&page_size=${page_size}&keyword=${encodeURIComponent(customerFilters.keyword)}`);
}

function openCustomerPicker() {
  customerDialog.value = true;
  nextTick(() => customerTableRef.value?.reload());
}

function searchCustomers() { customerTableRef.value?.reload(); }

function bindExistingCustomer(customer) {
  selectedCustomer.value = {
    id: customer.id,
    code: customer.code || '',
    name: customer.name || '',
    phone: customer.phone || '',
    address: customer.address || '',
  };
  form.customer_id = customer.id;
  form.customer_name = customer.name || '';
  form.customer_phone = customer.phone || '';
  if (customer.address) form.customer_address = customer.address;
}

function pickCustomer(row) {
  if (form.prospect_id) return;
  bindExistingCustomer(row);
  customerDialog.value = false;
}

async function checkCustomerDuplicate() {
  const params = new URLSearchParams();
  if (String(form.customer_name || '').trim()) params.set('name', String(form.customer_name).trim());
  if (String(form.customer_phone || '').trim()) params.set('phone', String(form.customer_phone).trim());
  if (form.store_id) params.set('store_id', form.store_id);
  return get(`/project/customers/check-duplicate?${params.toString()}`);
}

function clearCustomer() {
  if (form.prospect_id) return;
  selectedCustomer.value = null;
  form.customer_id = null;
  Object.assign(form, { customer_name: '', customer_phone: '', customer_address: '' });
}

async function loadProspects() {
  try {
    const params = new URLSearchParams({ page: 1, page_size: 100 });
    if (form.store_id) params.set('store_id', form.store_id);
    const data = await get(`/project/prospects?${params.toString()}`);
    prospectOptions.value = (data.items || []).filter((item) => item.status !== 'lost');
  } catch {
    prospectOptions.value = [];
  }
}

function onProspectChange(prospectId) {
  if (!prospectId) return;
  const prospect = prospectOptions.value.find((item) => item.id === prospectId);
  if (!prospect) return;
  if (prospect.customer_id) {
    selectedCustomer.value = {
      id: prospect.customer_id,
      code: prospect.customer_code || '',
      name: prospect.name || '',
      phone: prospect.phone || '',
    };
    form.customer_id = prospect.customer_id;
    form.customer_name = prospect.name || '';
    form.customer_phone = prospect.phone || '';
  } else {
    selectedCustomer.value = null;
    form.customer_id = null;
    form.customer_name = prospect.name || '';
    form.customer_phone = prospect.phone || '';
  }
  if (!form.customer_address) form.customer_address = prospect.customer_address || '';
}

function onStoreChange() {
  if (form.prospect_id) {
    form.prospect_id = null;
    selectedCustomer.value = null;
    Object.assign(form, { customer_id: null, customer_name: '', customer_phone: '', customer_address: '' });
  }
  loadProspects();
}

const orderTotal = computed(() => form.items.reduce((sum, item) => sum + Number(item.qty || 0) * Number(item.unit_price || 0), 0));

function lineTypeLabel(type) { return productSelectionTypeLabel(type); }

function parseComponents(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  try { return JSON.parse(value); } catch { return []; }
}

function fetchPage({ page, page_size, sort_by, sort_order }) {
  const params = new URLSearchParams({ page, page_size, keyword: filters.keyword, status: filters.status });
  if (filters.include_cancelled) params.set('include_cancelled', '1');
  if (sort_by && sort_order) { params.set('sort_by', sort_by); params.set('sort_order', sort_order); }
  return get(`/sales/orders?${params.toString()}`);
}

function load() { tableRef.value?.reload(); }

async function loadOptions() {
  options.value = await get('/master/options');
}

async function openCreate() {
  Object.assign(form, {
    prospect_id: null, customer_id: null, store_id: options.value.stores[0]?.id || null,
    customer_name: '', customer_phone: '', customer_address: '', capacity_kw: 0,
    items: [],
    deposit_method: 'bank', remark: '', include_minor_items: false,
  });
  selectedCustomer.value = null;
  dialog.value = true;
  await loadProspects();
}

function removeLine(index) { form.items.splice(index, 1); }

function openItemPicker(index = -1) {
  itemPickerIndex.value = index;
  itemPickerVisible.value = true;
}

// 选中产品/服务/产品组合/套餐：组合与套餐展开组件用于明细展示，价格与后端一致取产品售价
async function chooseProduct(row) {
  let index = itemPickerIndex.value;
  if (index < 0 || !form.items[index]) {
    form.items.push({ product_id: null, qty: 1, unit_price: 0, product_label: '', product_type: '' });
    index = form.items.length - 1;
  }
  const line = form.items[index];
  line.product_id = row.id;
  line.product_type = row.product_type || 'material';
  line.category = row.category || '';
  line.unit_price = Number(row.sale_price || 0);
  line.product_label = formatProductSelectionLabel({
    code: row.code, name: row.name, unit: row.unit, product_type: line.product_type,
  });
  line.show_components = ['package', 'combination'].includes(line.product_type);
  line.components = [];
  if (!line.show_components) return;
  try {
    if (line.product_type === 'package') {
      const expanded = await get(`/pdm/packages/${row.id}/expand?qty=1`);
      line.components = expanded.components || [];
      line.product_label = formatProductSelectionLabel({
        code: row.code, name: expanded.name || row.name, unit: row.unit, product_type: line.product_type,
      });
    } else {
      const detail = await get(`/pdm/products/${row.id}`);
      line.components = (detail.components || []).map((item) => ({
        product_id: item.component_product_id,
        product_name: item.component_name,
        component_category: item.component_category,
        unit: item.component_unit,
        qty: item.qty,
      }));
    }
  } catch (error) {
    line.components = [];
  }
}

async function submit() {
  const items = form.items.filter((item) => item.product_id && Number(item.qty) > 0)
    .map((item) => ({ product_id: item.product_id, qty: item.qty, unit_price: item.unit_price }));
  if (!items.length) return ElMessage.warning(t('请至少选择一项产品或产品组合'));
  // 零售单必须关联客户档案：未选择时先做客户档案查重，重复则绑定已有客户，未重复再确认是否新建客户（已绑定商机时由商机客户档案兜底）
  if (!form.customer_id && !form.prospect_id) {
    const customerName = String(form.customer_name || '').trim();
    if (!customerName) {
      ElMessage.warning(t('请先关联客户档案，或填写客户姓名以便新建客户'));
      return;
    }
    let duplicate = null;
    try {
      const result = await checkCustomerDuplicate();
      duplicate = result?.matched ? result.customer : null;
    } catch {
      duplicate = null;
    }
    if (duplicate) {
      const duplicateLabel = `${duplicate.code || ''} ${duplicate.name || ''}${duplicate.phone ? `（${duplicate.phone}）` : ''}`.trim();
      try {
        await ElMessageBox.confirm(
          t('发现已存在客户档案「{customer}」，是否将该订单直接绑定到已有客户？', { customer: duplicateLabel }),
          t('客户档案重复'),
          {
            confirmButtonText: t('绑定已有客户'),
            cancelButtonText: t('返回修改'),
            distinguishCancelAndClose: true,
            type: 'warning',
          },
        );
      } catch {
        return;
      }
      bindExistingCustomer(duplicate);
    } else {
      try {
        await ElMessageBox.confirm(
          t('该零售订单尚未关联客户档案，且未查到重复客户。是否用「{name}」新建客户档案并关联到订单？', { name: customerName }),
          t('请关联客户'),
          {
            confirmButtonText: t('新建客户并关联'),
            cancelButtonText: t('返回修改'),
            distinguishCancelAndClose: true,
            type: 'warning',
          },
        );
      } catch {
        return;
      }
    }
  }
  saving.value = true;
  try {
    const data = await post('/sales/orders', { ...form, items });
    dialog.value = false;
    await load();
    ElMessageBox.alert(t('销售单 {orderNo} 已创建，已全额收款', { orderNo: data.order_no }), t('开单成功'), { type: 'success' });
  } catch (error) {
    ElMessage.error(error.message || t('开单失败'));
  } finally { saving.value = false; }
}

async function openDetail(row) {
  detail.value = await get(`/sales/orders/${row.id}`);
  detailDialog.value = true;
}

async function confirmOrder(row) {
  try {
    await post(`/sales/orders/${row.id}/confirm`);
    ElMessage.success(t('已确认'));
    load();
  } catch (error) { ElMessage.error(error.message); }
}
async function cancelOrder(row) {
  try {
    await ElMessageBox.confirm(t('确认作废该销售单？'), t('提示'), { confirmButtonText: t('确认'), cancelButtonText: t('取消'), type: 'warning' });
    await post(`/sales/orders/${row.id}/cancel`);
    ElMessage.success(t('已作废'));
    load();
  } catch (error) { if (error !== 'cancel') ElMessage.error(error.message); }
}

async function deleteOrder(row) {
  try {
    await ElMessageBox.confirm(
      t('确认删除该销售单？仅已作废且未发生退款的订单可删除，删除后不可恢复。'),
      t('提示'),
      { confirmButtonText: t('确认删除'), cancelButtonText: t('取消'), type: 'warning' }
    );
    await del(`/sales/orders/${row.id}`);
    ElMessage.success(t('已删除'));
    load();
  } catch (error) { if (error !== 'cancel') ElMessage.error(error.message); }
}

// 作废（软删除）：店长可作废本店草稿单，店员仅能作废本人开出的草稿单；硬删除仅管理员
const canCancel = (row) => row.status === 'draft'
  && (auth.isManager || (auth.role === 'store_clerk' && Number(row.created_by) === Number(auth.user?.id)));

onMounted(async () => { await loadOptions(); });
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div class="page-title">{{ $t('门店销售') }}</div>
      <el-button type="primary" @click="openCreate">+ {{ $t('开零售单') }}</el-button>
    </div>
    <div class="filters">
      <el-input v-model="filters.keyword" :placeholder="$t('单号 / 客户 / 电话')" clearable style="width:220px" @keyup.enter="load" />
      <el-select v-model="filters.status" :placeholder="$t('状态')" clearable style="width:140px" @change="load">
        <el-option v-for="(label, value) in ORDER_STATUS" :key="value" :label="$t(label)" :value="value" />
      </el-select>
      <el-checkbox v-model="filters.include_cancelled" @change="load">{{ $t('显示已作废') }}</el-checkbox>
      <el-button @click="load">{{ $t('查询') }}</el-button>
    </div>

    <ScrollTable ref="tableRef" :loader="fetchPage" height="calc(100vh - 300px)">
      <el-table-column prop="order_no" :label="$t('销售单号')" min-width="160" sortable="custom" />
      <el-table-column prop="prospect_no" :label="$t('商机号')" width="130" />
      <el-table-column prop="customer_name" :label="$t('客户')" min-width="130" sortable="custom" />
      <el-table-column prop="customer_phone" :label="$t('电话')" min-width="130" sortable="custom" />
      <el-table-column prop="total_amount" :label="$t('金额')" min-width="120" align="right" sortable="custom">
        <template #default="{ row }">{{ money(row.total_amount) }}</template>
      </el-table-column>
      <el-table-column prop="deposit_amount" :label="$t('实收金额')" min-width="110" align="right" sortable="custom">
        <template #default="{ row }">{{ money(row.deposit_amount) }}</template>
      </el-table-column>
      <el-table-column prop="status" :label="$t('状态')" width="100" sortable="custom">
        <template #default="{ row }">
          <el-tag size="small" :type="row.status === 'cancelled' ? 'danger' : row.status === 'confirmed' ? 'success' : 'info'">
            {{ $t(ORDER_STATUS[row.status] || row.status) }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="store_name" :label="$t('门店')" min-width="120" sortable="custom" />
      <el-table-column prop="created_by_name" :label="$t('开单人')" min-width="100" sortable="custom" />
      <el-table-column prop="created_at" :label="$t('开单时间')" min-width="160" sortable="custom" />
      <el-table-column :label="$t('操作')" min-width="60" class-name="col-actions" fixed="right">
        <template #default="{ row }">
          <div class="row-actions">
            <el-button size="small" text type="primary" @click="openDetail(row)">{{ $t('详情') }}</el-button>
            <el-button v-if="auth.isManager && row.status === 'draft'" size="small" text type="success" @click="confirmOrder(row)">{{ $t('确认') }}</el-button>
            <el-button v-if="canCancel(row)" size="small" text type="danger" @click="cancelOrder(row)">{{ $t('作废') }}</el-button>
            <el-button v-if="auth.isAdmin && row.status === 'cancelled'" size="small" text type="danger" @click="deleteOrder(row)">{{ $t('删除') }}</el-button>
          </div>
        </template>
      </el-table-column>
    </ScrollTable>

    <el-dialog v-model="dialog" :title="$t('门店开单（POS）')" width="860px">
      <el-form label-position="top">
        <el-form-item v-if="auth.isAdmin" :label="$t('门店')" required>
          <el-select v-model="form.store_id" style="width:100%" @change="onStoreChange">
            <el-option v-for="store in options.stores" :key="store.id" :value="store.id" :label="store.name" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('绑定商机')">
          <el-select v-model="form.prospect_id" clearable filterable style="width:100%"
            :placeholder="$t('选填：零售可不绑定商机')" @change="onProspectChange">
            <el-option v-for="item in prospectOptions" :key="item.id" :value="item.id"
              :label="`${item.prospect_no} ${item.name}${item.phone ? ' · ' + item.phone : ''}`" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('客户档案')">
          <SelectPopupButton :model-value="selectedCustomerLabel"
            :placeholder="form.prospect_id ? $t('客户档案随商机自动关联') : $t('选择已有客户档案（也可留空手动填写）')"
            :disabled="!!form.prospect_id" clearable @click="openCustomerPicker" @clear="clearCustomer" />
        </el-form-item>
        <el-row :gutter="12">
          <el-col :xs="24" :sm="12" :lg="8">
            <el-form-item :label="$t('客户姓名')">
              <el-input v-if="form.customer_id" :model-value="form.customer_name" readonly />
              <el-input v-else v-model="form.customer_name" :placeholder="$t('选填')" />
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12" :lg="8">
            <el-form-item :label="$t('联系电话')">
              <el-input v-if="form.customer_id" :model-value="form.customer_phone" readonly />
              <PhoneInput v-else v-model="form.customer_phone" :placeholder="$t('选填')" />
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12" :lg="8">
            <el-form-item :label="$t('安装地址')"><el-input v-model="form.customer_address" /></el-form-item>
          </el-col>
        </el-row>
        <el-form-item :label="$t('成交当量')">
          <el-checkbox v-model="form.include_minor_items">{{ $t('零散小件计入成交当量') }}</el-checkbox>
          <span class="muted" style="margin-left:8px">{{ $t('支架、线缆、配电箱等默认不计入折算成交') }}</span>
        </el-form-item>
        <el-form-item :label="$t('产品明细')">
          <ProductSelectionPanel @add="openItemPicker(-1)">
            <ProductSelectionGroups :items="form.items">
              <template #item="{ item: line, index }">
                <div>
                  <div class="line-row order-line-row product-selection-row">
                    <el-tag v-if="line.product_type" class="line-type-tag product-selection-type-tag" size="small"
                      :type="productSelectionTypeTagType(line.product_type)">
                      {{ lineTypeLabel(line.product_type) }}
                    </el-tag>
                    <SelectPopupButton class="line-picker" :model-value="line.product_label || ''"
                      :placeholder="$t('选择产品 / 服务')" @click="openItemPicker(index)" />
                    <el-input-number class="line-qty" v-model="line.qty" :min="1" :precision="0" :step="1" />
                    <span class="line-unit-price">{{ money(line.unit_price) }}</span>
                    <span class="line-amount">{{ money(Number(line.qty) * Number(line.unit_price)) }}</span>
                    <el-button class="line-delete" text type="danger" @click="removeLine(index)">{{ $t('删除') }}</el-button>
                  </div>
                  <div v-if="line.show_components" class="muted order-line-components">
                    {{ $t('包含组件') }}：{{ (line.components || []).map((c) => `${c.product_name}×${Math.round(Number(c.qty) * Number(line.qty))}`).join(' / ') }}
                  </div>
                </div>
              </template>
            </ProductSelectionGroups>
          </ProductSelectionPanel>
        </el-form-item>
        <el-row :gutter="12">
          <el-col :xs="24" :sm="12" :lg="8">
            <el-form-item :label="$t('收款方式')">
              <el-select v-model="form.deposit_method" style="width:100%">
                <el-option v-for="item in PAYMENT_METHODS" :key="item.value" :label="$t(item.label)" :value="item.value" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12" :lg="8"><el-form-item :label="$t('订单合计（全额收款）')"><b>{{ money(orderTotal) }}</b></el-form-item></el-col>
        </el-row>
        <div class="muted" style="margin:-6px 0 14px">{{ $t('零售单不设定金，开单即收取全款。') }}</div>
        <el-form-item :label="$t('备注')"><el-input v-model="form.remark" type="textarea" :rows="2" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="saving" @click="submit">{{ $t('提交') }}</el-button>
      </template>
    </el-dialog>

    <!-- 选择客户档案：带筛选器的查询列表 -->
    <el-dialog v-model="customerDialog" :title="$t('选择客户')" width="860px" append-to-body>
      <div class="filters">
        <el-input v-model="customerFilters.keyword" :placeholder="$t('姓名 / 电话 / 编码')" clearable
          style="width:240px" @keyup.enter="searchCustomers" />
        <el-button @click="searchCustomers">{{ $t('查询') }}</el-button>
      </div>
      <ScrollTable ref="customerTableRef" :loader="fetchCustomers" height="420px" @row-click="pickCustomer">
        <el-table-column prop="code" :label="$t('编码')" width="110" />
        <el-table-column prop="name" :label="$t('姓名')" min-width="120" />
        <el-table-column prop="phone" :label="$t('电话')" width="150" />
        <el-table-column prop="email" :label="$t('邮箱')" min-width="160" />
        <el-table-column prop="address" :label="$t('地址')" min-width="200" show-overflow-tooltip />
        <el-table-column :label="$t('操作')" width="90" class-name="col-actions" fixed="right">
          <template #default="{ row }">
            <el-button size="small" text type="primary" @click.stop="pickCustomer(row)">{{ $t('选择') }}</el-button>
          </template>
        </el-table-column>
      </ScrollTable>
    </el-dialog>

    <ProductPicker v-model="itemPickerVisible" :title="$t('选择产品和服务')"
      :types="['material', 'combination', 'service']" service-usage="retail"
      :selected-items="form.items" @select="chooseProduct" />

    <el-dialog v-model="detailDialog" :title="$t('销售单详情')" width="700px">
      <template v-if="detail">
        <el-descriptions :column="2" border>
          <el-descriptions-item :label="$t('单号')">{{ detail.order_no }}</el-descriptions-item>
          <el-descriptions-item :label="$t('状态')">{{ $t(ORDER_STATUS[detail.status] || detail.status) }}</el-descriptions-item>
          <el-descriptions-item :label="$t('商机号')">{{ detail.prospect_no || '-' }}</el-descriptions-item>
          <el-descriptions-item :label="$t('客户')">{{ detail.customer_name }}</el-descriptions-item>
          <el-descriptions-item :label="$t('电话')">{{ detail.customer_phone }}</el-descriptions-item>
          <el-descriptions-item :label="$t('地址')" :span="2">{{ detail.customer_address }}</el-descriptions-item>
          <el-descriptions-item :label="$t('合计')">{{ money(detail.total_amount) }}</el-descriptions-item>
          <el-descriptions-item :label="$t('已收')">{{ money(detail.paid_amount) }}</el-descriptions-item>
          <el-descriptions-item :label="$t('备注')">{{ detail.remark }}</el-descriptions-item>
        </el-descriptions>
        <el-table :data="detail.items" class="mt12" border size="small">
          <el-table-column prop="product_code" :label="$t('编码')" width="100" />
          <el-table-column :label="$t('产品')" min-width="220">
            <template #default="{ row }">
              <div>
                <el-tag v-if="['package', 'combination'].includes(row.item_type)" size="small"
                  :type="row.item_type === 'package' ? 'warning' : 'info'" style="margin-right:6px">{{ lineTypeLabel(row.item_type) }}</el-tag>
                {{ row.product_name }}
              </div>
              <div v-if="['package', 'combination'].includes(row.item_type)" class="muted">
                {{ $t('包含组件') }}：{{ parseComponents(row.package_components).map((c) => `${c.product_name}×${c.qty}`).join(' / ') }}
              </div>
            </template>
          </el-table-column>
          <el-table-column prop="qty" :label="$t('数量')" width="90" />
          <el-table-column prop="unit_price" :label="$t('单价')" width="100" />
          <el-table-column prop="amount" :label="$t('金额')" width="110" />
          <el-table-column :label="$t('促销优惠')" width="110">
            <template #default="{ row }">
              <span v-if="Number(row.discount_amount || 0) > 0" style="color:#f56c6c">-{{ money(row.discount_amount) }}</span>
              <span v-else>-</span>
            </template>
          </el-table-column>
          <el-table-column prop="promotion_names" :label="$t('促销活动')" min-width="150">
            <template #default="{ row }">{{ row.promotion_names || '-' }}</template>
          </el-table-column>
        </el-table>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.order-line-row { display: flex; gap: 8px; align-items: center; }
.order-line-row .line-type-tag { flex: none; }
.order-line-row .line-picker { flex: 1; min-width: 0; }
.order-line-components { margin: 4px 0 8px; }
.order-line-row .line-qty { width: 120px; flex: none; }
.order-line-row .line-unit-price { width: 140px; text-align: right; flex: none; white-space: nowrap; }
.order-line-row .line-amount { width: 110px; text-align: right; flex: none; white-space: nowrap; }
.order-line-row .line-delete { flex: none; }

@media (max-width: 768px) {
  /* 手机端：选择弹出框按钮独占第一行，第二行放类型标签、数量、金额、删除，避免价格重复与挤压 */
  .order-line-row { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
  .order-line-row .line-picker { order: 1; flex: 0 0 100%; width: 100%; }
  .order-line-row .line-type-tag { order: 2; flex: none; }
  .order-line-row .line-qty { order: 3; width: 96px !important; flex: none; }
  .order-line-row .line-unit-price { display: none; }
  .order-line-row .line-amount { order: 4; flex: 1; min-width: 0; width: auto; text-align: right !important; }
  .order-line-row .line-delete { order: 5; flex: none; margin-left: 0; }
}
</style>
