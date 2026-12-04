<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { get, post } from '@/api/client';
import { t } from '@/i18n';
import { useAuthStore } from '@/stores/auth';
import { money, ORDER_STATUS } from '@/utils/format';
import ScrollTable from '@/components/ScrollTable.vue';
import PhoneInput from '@/components/PhoneInput.vue';

const auth = useAuthStore();
const tableRef = ref(null);
const options = ref({ products: [], packages: [], payment_methods: [] });
// 门店开单仅支持银行转账/二维码
const PAYMENT_METHODS = [
  { value: 'bank', label: '银行转账/二维码' },
];
const filters = reactive({ keyword: '', status: '' });
const dialog = ref(false);
const detailDialog = ref(false);
const detail = ref(null);
const saving = ref(false);
const packageDialog = ref(false);
const packagePick = reactive({ id: null, qty: 1, unit_price: 0 });
const form = reactive({
  customer_id: null, store_id: null, customer_name: '', customer_phone: '', customer_address: '', capacity_kw: 0,
  items: [], deposit_amount: 0, deposit_method: 'bank', remark: '',
});
const customers = ref([]);

const orderTotal = computed(() => form.items.reduce((sum, item) => sum + Number(item.qty || 0) * Number(item.unit_price || 0), 0));
const materialProducts = computed(() => (options.value.products || []).filter((product) => product.product_type !== 'package'));

function productOf(id) { return materialProducts.value.find((product) => product.id === id); }
function parseComponents(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  try { return JSON.parse(value); } catch { return []; }
}

function fetchPage({ page, page_size }) {
  return get(`/sales/orders?page=${page}&page_size=${page_size}&keyword=${encodeURIComponent(filters.keyword)}&status=${filters.status}`);
}

function load() { tableRef.value?.reload(); }

async function loadOptions() {
  options.value = await get('/master/options');
}

async function openCreate() {
  Object.assign(form, {
    customer_id: null, store_id: options.value.stores[0]?.id || null,
    customer_name: '', customer_phone: '', customer_address: '', capacity_kw: 0,
    items: [{ product_id: null, qty: 1, unit_price: 0 }],
    deposit_amount: 0, deposit_method: 'bank', remark: '',
  });
  dialog.value = true;
  try {
    const data = await get('/project/customers?page=1&page_size=200');
    customers.value = data.items || [];
  } catch (error) {
    customers.value = [];
  }
}
function onCustomerChange(id) {
  if (!id) {
    Object.assign(form, { customer_name: '', customer_phone: '', customer_address: '' });
    return;
  }
  const customer = customers.value.find((item) => item.id === id);
  if (!customer) return;
  form.customer_name = customer.name || '';
  form.customer_phone = customer.phone || '';
  form.customer_address = customer.address || '';
}

function addLine() { form.items.push({ product_id: null, qty: 1, unit_price: 0 }); }
function removeLine(index) { form.items.splice(index, 1); }
function onProductChange(line) {
  const product = productOf(line.product_id);
  if (product) line.unit_price = Number(product.sale_price);
}

function openPackagePicker() {
  packagePick.id = null;
  packagePick.qty = 1;
  packagePick.unit_price = 0;
  packageDialog.value = true;
}
function onPackageChange() {
  const pkg = options.value.packages.find((item) => item.id === packagePick.id);
  if (pkg) packagePick.unit_price = Number(pkg.sale_price);
}
async function confirmPackage() {
  if (!packagePick.id) return ElMessage.warning(t('请选择套餐'));
  try {
    const expanded = await get(`/pdm/packages/${packagePick.id}/expand?qty=1`);
    form.items.push({
      product_id: packagePick.id,
      qty: Number(packagePick.qty) || 1,
      unit_price: Number(packagePick.unit_price) || Number(expanded.unit_price),
      is_package: true,
      package_name: expanded.name,
      components: expanded.components,
    });
    packageDialog.value = false;
  } catch (error) { ElMessage.error(error.message || t('加载失败')); }
}

async function submit() {
  const items = form.items.filter((item) => item.product_id && Number(item.qty) > 0)
    .map((item) => ({ product_id: item.product_id, qty: item.qty, unit_price: item.unit_price }));
  if (!items.length) return ElMessage.warning(t('请至少添加一项产品'));
  saving.value = true;
  try {
    const data = await post('/sales/orders', { ...form, items });
    dialog.value = false;
    await load();
    ElMessageBox.alert(t('销售单 {orderNo} 已创建，已生成项目工单 {projectNo}', { orderNo: data.order_no, projectNo: data.project_no }), t('开单成功'), { type: 'success' });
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
      <el-button @click="load">{{ $t('查询') }}</el-button>
    </div>

    <ScrollTable ref="tableRef" :loader="fetchPage" height="calc(100vh - 300px)">
      <el-table-column prop="order_no" :label="$t('销售单号')" width="170" />
      <el-table-column prop="customer_name" :label="$t('客户')" min-width="130" />
      <el-table-column prop="customer_phone" :label="$t('电话')" width="130" />
      <el-table-column :label="$t('金额')" width="130" align="right">
        <template #default="{ row }">{{ money(row.total_amount) }}</template>
      </el-table-column>
      <el-table-column :label="$t('定金')" width="110" align="right">
        <template #default="{ row }">{{ money(row.deposit_amount) }}</template>
      </el-table-column>
      <el-table-column :label="$t('状态')" width="90">
        <template #default="{ row }">
          <el-tag size="small" :type="row.status === 'cancelled' ? 'danger' : row.status === 'confirmed' ? 'success' : 'info'">
            {{ $t(ORDER_STATUS[row.status] || row.status) }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="project_no" :label="$t('项目工单')" width="160" />
      <el-table-column prop="store_name" :label="$t('门店')" width="130" />
      <el-table-column prop="created_by_name" :label="$t('开单人')" width="100" />
      <el-table-column :label="$t('操作')" min-width="60" class-name="col-actions" fixed="right">
        <template #default="{ row }">
          <div class="row-actions">
            <el-button size="small" text type="primary" @click="openDetail(row)">{{ $t('详情') }}</el-button>
            <el-button v-if="auth.isManager && row.status === 'draft'" size="small" text type="success" @click="confirmOrder(row)">{{ $t('确认') }}</el-button>
            <el-button v-if="auth.isManager && row.status === 'draft'" size="small" text type="danger" @click="cancelOrder(row)">{{ $t('作废') }}</el-button>
          </div>
        </template>
      </el-table-column>
    </ScrollTable>

    <el-dialog v-model="dialog" :title="$t('门店开单（POS）')" width="860px">
      <el-form label-position="top">
        <el-form-item v-if="auth.isAdmin" :label="$t('门店')" required>
          <el-select v-model="form.store_id" style="width:100%">
            <el-option v-for="store in options.stores" :key="store.id" :value="store.id" :label="store.name" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('客户档案')">
          <el-select v-model="form.customer_id" filterable clearable style="width:100%" @change="onCustomerChange"
            :placeholder="$t('选择已有客户档案（也可留空手动填写）')">
            <el-option v-for="customer in customers" :key="customer.id" :value="customer.id"
              :label="`${customer.code} ${customer.name}${customer.phone ? `（${customer.phone}）` : ''}`" />
          </el-select>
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
          <el-col :xs="24" :sm="12" :lg="8"><el-form-item :label="$t('装机容量')"><el-input-number v-model="form.capacity_kw" :min="0" :precision="2" style="width:100%" /></el-form-item></el-col>
        </el-row>
        <el-form-item :label="$t('安装地址')"><el-input v-model="form.customer_address" /></el-form-item>
        <el-form-item :label="$t('产品明细')">
          <div style="width:100%">
            <div v-for="(line, index) in form.items" :key="index" style="margin-bottom:8px">
              <div class="line-row" style="display:flex;gap:8px;align-items:center">
                <template v-if="line.is_package">
                  <el-tag size="small" type="warning" style="flex:none">{{ $t('套餐') }}</el-tag>
                  <span style="flex:1">{{ line.package_name }}</span>
                </template>
                <el-select v-else v-model="line.product_id" :placeholder="$t('选择产品')" style="flex:1" @change="onProductChange(line)">
                  <el-option v-for="product in materialProducts" :key="product.id" :value="product.id"
                    :label="`${product.code} ${product.name}（${product.unit}）`" />
                </el-select>
                <el-input-number v-model="line.qty" :min="1" :precision="0" :step="1" style="width:120px" />
                <span style="width:140px;text-align:right">{{ money(line.unit_price) }}</span>
                <span style="width:110px;text-align:right">{{ money(Number(line.qty) * Number(line.unit_price)) }}</span>
                <el-button text type="danger" @click="removeLine(index)">{{ $t('删除') }}</el-button>
              </div>
              <div v-if="line.is_package" class="muted" style="margin-top:4px">
                {{ $t('包含组件') }}：{{ (line.components || []).map((c) => `${c.product_name}×${Math.round(Number(c.qty) * Number(line.qty))}`).join(' / ') }}
              </div>
            </div>
            <el-button text type="primary" @click="addLine">+ {{ $t('添加一行') }}</el-button>
            <el-button text type="warning" @click="openPackagePicker">+ {{ $t('添加套餐') }}</el-button>
          </div>
        </el-form-item>
        <el-row :gutter="12">
          <el-col :xs="24" :sm="12" :lg="8"><el-form-item :label="$t('定金')"><el-input-number v-model="form.deposit_amount" :min="0" :precision="2" style="width:100%" /></el-form-item></el-col>
          <el-col :xs="24" :sm="12" :lg="8">
            <el-form-item :label="$t('收款方式')">
              <el-select v-model="form.deposit_method" style="width:100%">
                <el-option v-for="item in PAYMENT_METHODS" :key="item.value" :label="$t(item.label)" :value="item.value" />
              </el-select>
            </el-form-item>
          </el-col>
          <el-col :xs="24" :sm="12" :lg="8"><el-form-item :label="$t('订单合计')"><b>{{ money(orderTotal) }}</b></el-form-item></el-col>
        </el-row>
        <el-form-item :label="$t('备注')"><el-input v-model="form.remark" type="textarea" :rows="2" /></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="saving" @click="submit">{{ $t('提交并生成项目工单') }}</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="packageDialog" :title="$t('添加套餐')" width="520px">
      <el-form label-width="90px">
        <el-form-item :label="$t('套餐')">
          <el-select v-model="packagePick.id" filterable style="width:100%" @change="onPackageChange">
            <el-option v-for="item in options.packages" :key="item.id" :value="item.id"
              :label="`${item.code} ${item.name}`" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('数量')"><el-input-number v-model="packagePick.qty" :min="1" :precision="0" style="width:100%" /></el-form-item>
        <el-form-item :label="$t('单价')"><span>{{ money(packagePick.unit_price) }}</span></el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="packageDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" @click="confirmPackage">{{ $t('确认') }}</el-button>
      </template>
    </el-dialog>

    <el-dialog v-model="detailDialog" :title="$t('销售单详情')" width="700px">
      <template v-if="detail">
        <el-descriptions :column="2" border>
          <el-descriptions-item :label="$t('单号')">{{ detail.order_no }}</el-descriptions-item>
          <el-descriptions-item :label="$t('状态')">{{ $t(ORDER_STATUS[detail.status] || detail.status) }}</el-descriptions-item>
          <el-descriptions-item :label="$t('客户')">{{ detail.customer_name }}</el-descriptions-item>
          <el-descriptions-item :label="$t('电话')">{{ detail.customer_phone }}</el-descriptions-item>
          <el-descriptions-item :label="$t('地址')" :span="2">{{ detail.customer_address }}</el-descriptions-item>
          <el-descriptions-item :label="$t('合计')">{{ money(detail.total_amount) }}</el-descriptions-item>
          <el-descriptions-item :label="$t('已收')">{{ money(detail.paid_amount) }}</el-descriptions-item>
          <el-descriptions-item :label="$t('关联项目')">{{ detail.project?.project_no || '-' }}</el-descriptions-item>
          <el-descriptions-item :label="$t('备注')">{{ detail.remark }}</el-descriptions-item>
        </el-descriptions>
        <el-table :data="detail.items" class="mt12" border size="small">
          <el-table-column prop="product_code" :label="$t('编码')" width="100" />
          <el-table-column :label="$t('产品')" min-width="220">
            <template #default="{ row }">
              <div>
                <el-tag v-if="row.item_type === 'package'" size="small" type="warning" style="margin-right:6px">{{ $t('套餐') }}</el-tag>
                {{ row.product_name }}
              </div>
              <div v-if="row.item_type === 'package'" class="muted">
                {{ $t('包含组件') }}：{{ parseComponents(row.package_components).map((c) => `${c.product_name}×${c.qty}`).join(' / ') }}
              </div>
            </template>
          </el-table-column>
          <el-table-column prop="qty" :label="$t('数量')" width="90" />
          <el-table-column prop="unit_price" :label="$t('单价')" width="100" />
          <el-table-column prop="amount" :label="$t('金额')" width="110" />
        </el-table>
      </template>
    </el-dialog>
  </div>
</template>
