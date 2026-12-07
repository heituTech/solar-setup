<script setup>
import { reactive, ref, onMounted } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { get, post, patch, del } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { t } from '@/i18n';
import { money, ORDER_STATUS } from '@/utils/format';
import ScrollTable from '@/components/ScrollTable.vue';
import PhoneInput from '@/components/PhoneInput.vue';

const auth = useAuthStore();
const options = ref({ stores: [] });

const tableRef = ref(null);
const filters = reactive({ keyword: '' });
const dialog = ref(false);
const editingId = ref(null);
const saving = ref(false);
const form = ref({});
const detailDrawer = ref(false);
const detailLoading = ref(false);
const detail = ref(null);
const approvalDialog = ref(false);
const approvalTableRef = ref(null);
const approvalFilters = reactive({
  status: auth.isAdmin ? 'pending_admin' : 'pending_manager',
  keyword: '',
});
const reviewing = ref(false);

const REQUEST_STATUS = {
  pending_manager: '待店长审批',
  pending_admin: '待管理员审批',
  approved: '已通过',
  rejected: '已驳回',
};

const SOURCE_OPTIONS = [
  { value: 'store', label: '门店' },
  { value: 'referral', label: '转介绍' },
  { value: 'online', label: '线上' },
  { value: 'other', label: '其他' },
];

function sourceLabel(value) {
  const item = SOURCE_OPTIONS.find((option) => option.value === value);
  return item ? t(item.label) : (value || '-');
}

function fetchPage({ page, page_size, sort_by, sort_order }) {
  const params = new URLSearchParams({ page, page_size, keyword: filters.keyword });
  if (sort_by && sort_order) { params.set('sort_by', sort_by); params.set('sort_order', sort_order); }
  return get(`/project/customers?${params.toString()}`);
}

function load() { tableRef.value?.reload(); }

function resetForm(row) {
  form.value = {
    name: row?.name || '',
    store_id: row?.store_id || options.value.stores[0]?.id || null,
    phone: row?.phone || '',
    email: row?.email || '',
    address: row?.address || '',
    source: row?.source || 'store',
    remark: row?.remark || '',
  };
}

function openCreate() {
  editingId.value = null;
  resetForm(null);
  dialog.value = true;
}

function openEdit(row) {
  editingId.value = row.id;
  resetForm(row);
  dialog.value = true;
}

async function save() {
  if (!String(form.value.name || '').trim()) return ElMessage.warning(t('请填写客户姓名'));
  saving.value = true;
  try {
    if (editingId.value) await patch(`/project/customers/${editingId.value}`, form.value);
    else await post('/project/customers', form.value);
    ElMessage.success(t('已保存'));
    dialog.value = false;
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('保存失败'));
  } finally {
    saving.value = false;
  }
}
function isOwnCustomer(row) {
  return Number(row.created_by) === Number(auth.user?.id);
}

// 店员申请硬删除本人创建的客户档案
async function requestDelete(row) {
  let reason;
  try {
    ({ value: reason } = await ElMessageBox.prompt(
      t('申请删除客户「{name}」？需店长和系统管理员两级审批通过后才会删除。', { name: row.name }),
      t('申请删除客户'),
      {
        confirmButtonText: t('提交申请'),
        cancelButtonText: t('取消'),
        inputPlaceholder: t('请填写删除原因'),
        inputValidator: (value) => Boolean(String(value || '').trim()) || t('请填写删除原因'),
        type: 'warning',
      },
    ));
  } catch { return; }
  try {
    await post(`/project/customers/${row.id}/delete-request`, { reason });
    ElMessage.success(t('删除申请已提交'));
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('提交失败'));
  }
}

function fetchDeleteRequests({ page, page_size, sort_by, sort_order }) {
  const params = new URLSearchParams({
    page, page_size, status: approvalFilters.status, keyword: approvalFilters.keyword,
  });
  if (sort_by && sort_order) { params.set('sort_by', sort_by); params.set('sort_order', sort_order); }
  return get(`/project/customer-delete-requests?${params.toString()}`);
}

function openApprovals() {
  approvalDialog.value = true;
}

function loadApprovals() { approvalTableRef.value?.reload(); }

async function approveRequest(row) {
  const adminStage = row.status === 'pending_admin';
  try {
    await ElMessageBox.confirm(
      adminStage
        ? t('确认通过删除客户「{name}」？终审通过后将永久删除且不可恢复。', { name: row.customer_name })
        : t('确认通过客户「{name}」的删除申请？通过后将转交系统管理员终审。', { name: row.customer_name }),
      t(adminStage ? '管理员终审' : '店长审批'),
      { confirmButtonText: t(adminStage ? '通过并删除' : '通过并转交'), cancelButtonText: t('取消'), type: 'warning' },
    );
  } catch { return; }
  reviewing.value = true;
  try {
    const result = await post(`/project/customer-delete-requests/${row.id}/approve`);
    ElMessage.success(t(result.status === 'pending_admin' ? '已通过，待管理员终审' : '已通过并删除'));
    loadApprovals();
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('操作失败'));
  } finally {
    reviewing.value = false;
  }
}

async function rejectRequest(row) {
  let remark;
  try {
    ({ value: remark } = await ElMessageBox.prompt(
      t('驳回客户「{name}」的删除申请', { name: row.customer_name }),
      t('驳回申请'),
      {
        confirmButtonText: t('确认驳回'),
        cancelButtonText: t('取消'),
        inputPlaceholder: t('请填写驳回原因'),
        inputValidator: (value) => Boolean(String(value || '').trim()) || t('请填写驳回原因'),
      },
    ));
  } catch { return; }
  reviewing.value = true;
  try {
    await post(`/project/customer-delete-requests/${row.id}/reject`, { remark });
    ElMessage.success(t('已驳回'));
    loadApprovals();
  } catch (error) {
    ElMessage.error(error.message || t('操作失败'));
  } finally {
    reviewing.value = false;
  }
}

async function removeCustomer(row) {
  try {
    await ElMessageBox.confirm(
      t('确认删除客户「{name}」？该操作不可恢复。', { name: row.name }),
      t('删除客户'),
      { confirmButtonText: t('确认删除'), cancelButtonText: t('取消'), type: 'warning' },
    );
  } catch { return; }
  try {
    await del(`/project/customers/${row.id}`);
    ElMessage.success(t('已删除'));
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('删除失败'));
  }
}
async function openDetail(row) {
  if (row.masked) return ElMessage.warning(t('仅本人可查看该客户'));
  detailDrawer.value = true;
  detailLoading.value = true;
  detail.value = null;
  try {
    detail.value = await get(`/project/customers/${row.id}/orders`);
  } catch (error) {
    if (error.code === 'customer_forbidden') {
      detailDrawer.value = false;
      ElMessage.error(t('仅本人可查看该客户'));
    } else {
      ElMessage.error(error.message || t('加载失败'));
    }
  } finally {
    detailLoading.value = false;
  }
}

onMounted(async () => { options.value = await get('/master/options'); });
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div class="page-title">{{ $t('客户档案') }}</div>
      <div>
        <el-button v-if="auth.isManager" @click="openApprovals">{{ $t('删除审批') }}</el-button>
        <el-button type="primary" @click="openCreate">+ {{ $t('新增客户') }}</el-button>
      </div>
    </div>
    <div class="filters">
      <el-input v-model="filters.keyword" :placeholder="$t('姓名 / 电话 / 编码')" clearable style="width:240px" @keyup.enter="load" />
      <el-button @click="load">{{ $t('查询') }}</el-button>
    </div>

    <ScrollTable ref="tableRef" :loader="fetchPage" height="calc(100vh - 300px)">
      <el-table-column prop="code" :label="$t('编码')" min-width="120" sortable="custom" />
      <el-table-column prop="name" :label="$t('姓名')" min-width="120" sortable="custom">
        <template #default="{ row }">
          <el-button v-if="!row.masked" link type="primary" @click="openDetail(row)">{{ row.name }}</el-button>
          <span v-else class="muted">{{ row.name }}</span>
        </template>
      </el-table-column>
      <el-table-column prop="phone" :label="$t('电话')" min-width="150" sortable="custom" />
      <el-table-column prop="email" :label="$t('邮箱')" min-width="180" sortable="custom" />
      <el-table-column prop="address" :label="$t('地址')" min-width="200" sortable="custom" />
      <el-table-column prop="source" :label="$t('来源')" width="110" sortable="custom">
        <template #default="{ row }">{{ sourceLabel(row.source) }}</template>
      </el-table-column>
      <el-table-column prop="created_by_name" :label="$t('创建人')" min-width="110" sortable="custom">
        <template #default="{ row }">{{ row.created_by_name || '-' }}</template>
      </el-table-column>
      <el-table-column prop="remark" :label="$t('备注')" min-width="160" />
      <el-table-column prop="created_at" :label="$t('创建时间')" min-width="160" sortable="custom" />
      <el-table-column :label="$t('操作')" width="190" class-name="col-actions" fixed="right">
        <template #default="{ row }">
          <el-button v-if="!row.masked" size="small" text type="primary" @click="openDetail(row)">{{ $t('查看') }}</el-button>
          <el-button v-if="!row.masked" size="small" text type="primary" @click="openEdit(row)">{{ $t('编辑') }}</el-button>
          <el-tag v-if="String(row.delete_request_status || '').startsWith('pending')" size="small" type="warning">{{ $t('删除审批中') }}</el-tag>
          <el-button
            v-else-if="auth.role === 'store_clerk' && isOwnCustomer(row)"
            size="small" text type="danger" @click="requestDelete(row)"
          >{{ $t('申请删除') }}</el-button>
          <el-button v-if="auth.isAdmin" size="small" text type="danger" @click="removeCustomer(row)">{{ $t('删除客户') }}</el-button>
          <span v-if="row.masked && !auth.isAdmin" class="muted">{{ $t('仅本人可查看') }}</span>
        </template>
      </el-table-column>
    </ScrollTable>

    <el-dialog v-model="dialog" :title="$t(editingId ? '编辑客户' : '新增客户')" width="560px">
      <el-form label-position="top">
        <el-form-item v-if="auth.isAdmin" :label="$t('门店')" required>
          <el-select v-model="form.store_id" style="width:100%">
            <el-option v-for="store in options.stores" :key="store.id" :value="store.id" :label="store.name" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('姓名')" required>
          <el-input v-model="form.name" />
        </el-form-item>
        <el-form-item :label="$t('电话')">
          <PhoneInput v-model="form.phone" :placeholder="$t('请输入手机号')" />
        </el-form-item>
        <el-form-item :label="$t('邮箱')">
          <el-input v-model="form.email" />
        </el-form-item>
        <el-form-item :label="$t('地址')">
          <el-input v-model="form.address" />
        </el-form-item>
        <el-form-item :label="$t('来源')">
          <el-select v-model="form.source" style="width:100%">
            <el-option v-for="item in SOURCE_OPTIONS" :key="item.value" :value="item.value" :label="$t(item.label)" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('备注')">
          <el-input v-model="form.remark" type="textarea" :rows="3" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="saving" @click="save">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>

    <!-- 客户详情 + 订单记录 -->
    <el-drawer v-model="detailDrawer" :title="$t('客户详情')" size="560px">
      <div v-loading="detailLoading">
        <template v-if="detail">
          <el-descriptions :column="1" border size="small">
            <el-descriptions-item :label="$t('编码')">{{ detail.customer.code }}</el-descriptions-item>
            <el-descriptions-item :label="$t('姓名')">{{ detail.customer.name }}</el-descriptions-item>
            <el-descriptions-item :label="$t('电话')">{{ detail.customer.phone || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('邮箱')">{{ detail.customer.email || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('地址')">{{ detail.customer.address || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('创建人')">{{ detail.customer.created_by_name || '-' }}</el-descriptions-item>
          </el-descriptions>

          <div class="detail-title">
            {{ $t('订单记录') }}<span class="muted">（{{ detail.orders.length }}）</span>
          </div>
          <el-table :data="detail.orders" size="small" border max-height="48vh">
            <el-table-column prop="order_no" :label="$t('订单号')" width="155" />
            <el-table-column prop="project_no" :label="$t('项目编号')" width="135" />
            <el-table-column :label="$t('金额')" width="105" align="right">
              <template #default="{ row }">{{ money(row.total_amount) }}</template>
            </el-table-column>
            <el-table-column :label="$t('状态')" width="95">
              <template #default="{ row }">{{ $t(ORDER_STATUS[row.status] || row.status) }}</template>
            </el-table-column>
            <el-table-column prop="created_at" :label="$t('下单时间')" min-width="150" />
          </el-table>
          <div v-if="!detail.orders.length" class="muted" style="margin-top:10px">{{ $t('暂无订单') }}</div>
        </template>
      </div>
    </el-drawer>

    <!-- 客户删除审批 -->
    <el-dialog v-model="approvalDialog" :title="$t('客户删除审批')" width="920px">
      <div class="filters">
        <el-select v-model="approvalFilters.status" style="width:160px" @change="loadApprovals">
          <el-option :label="$t('待店长审批')" value="pending_manager" />
          <el-option :label="$t('待管理员审批')" value="pending_admin" />
          <el-option :label="$t('已通过')" value="approved" />
          <el-option :label="$t('已驳回')" value="rejected" />
        </el-select>
        <el-input
          v-model="approvalFilters.keyword"
          :placeholder="$t('客户编码 / 名称 / 申请人')"
          clearable style="width:240px" @keyup.enter="loadApprovals"
        />
        <el-button @click="loadApprovals">{{ $t('查询') }}</el-button>
      </div>
      <ScrollTable ref="approvalTableRef" :loader="fetchDeleteRequests" height="52vh">
        <el-table-column prop="customer_code" :label="$t('客户编码')" min-width="120" sortable="custom" />
        <el-table-column prop="customer_name" :label="$t('客户')" min-width="120" sortable="custom" />
        <el-table-column prop="store_name" :label="$t('门店')" min-width="120" />
        <el-table-column prop="reason" :label="$t('申请原因')" min-width="180" show-overflow-tooltip />
        <el-table-column prop="requested_by_name" :label="$t('申请人')" min-width="110" sortable="custom" />
        <el-table-column prop="created_at" :label="$t('申请时间')" min-width="160" sortable="custom" />
        <el-table-column prop="status" :label="$t('状态')" width="110">
          <template #default="{ row }">
            <el-tag size="small" :type="row.status === 'approved' ? 'success' : row.status === 'rejected' ? 'danger' : 'warning'">
              {{ $t(REQUEST_STATUS[row.status] || row.status) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="manager_reviewed_by_name" :label="$t('店长审批人')" min-width="110" />
        <el-table-column :label="$t('操作')" width="160" class-name="col-actions" fixed="right">
          <template #default="{ row }">
            <template v-if="(auth.isAdmin && row.status === 'pending_admin') || (!auth.isAdmin && row.status === 'pending_manager')">
              <el-button size="small" text type="success" :loading="reviewing" @click="approveRequest(row)">{{ $t('通过') }}</el-button>
              <el-button size="small" text type="danger" :loading="reviewing" @click="rejectRequest(row)">{{ $t('驳回') }}</el-button>
            </template>
            <span v-else class="muted">{{ row.reviewed_by_name || row.manager_reviewed_by_name || '-' }}</span>
          </template>
        </el-table-column>
      </ScrollTable>
    </el-dialog>
  </div>
</template>

<style scoped>
.detail-title { margin: 16px 0 8px; font-weight: 600; }
</style>
