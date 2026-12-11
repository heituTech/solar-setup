<script setup>
import { computed, reactive, ref, watch, onMounted } from 'vue';
import { useRoute } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { get, post, patch, del } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { state, t } from '@/i18n';
import {
  money, ORDER_STATUS, LEAD_STATUS, CUSTOMER_STATUS, CUSTOMER_STATUS_TYPE,
} from '@/utils/format';
import ScrollTable from '@/components/ScrollTable.vue';
import PhoneInput from '@/components/PhoneInput.vue';
import MarqueeButton from '@/components/MarqueeButton.vue';

const auth = useAuthStore();
const route = useRoute();
const options = ref({ stores: [], levels: [] });
const owners = ref([]);
const ownersLoading = ref(false);

const tableRef = ref(null);
const filters = reactive({ keyword: '', status: '', level: '' });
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
const levelApprovalDialog = ref(false);
const levelApprovalTableRef = ref(null);
const levelApprovalFilters = reactive({ status: 'pending_manager', keyword: '' });
const ownerApprovalDialog = ref(false);
const ownerApprovalTableRef = ref(null);
const ownerApprovalFilters = reactive({ status: 'pending_admin', keyword: '' });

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
  { value: 'lead', label: '线索转化' },
  { value: 'other', label: '其他' },
];

const CUSTOMER_TYPE_OPTIONS = [
  { value: 'residential', label: '户用' },
  { value: 'commercial', label: '工商业' },
];
const GRID_TYPE_OPTIONS = [
  { value: 'on_grid', label: '并网' },
  { value: 'off_grid', label: '离网' },
  { value: 'hybrid', label: '混网' },
];
const RISK_LEVEL_OPTIONS = [
  { value: 'low', label: '低风险' },
  { value: 'medium', label: '中风险' },
  { value: 'high', label: '高风险' },
];
const SCORE_ITEMS = [
  { key: 'score_urgency', label: '紧迫度', max: 25 },
  { key: 'score_budget', label: '预算', max: 25 },
  { key: 'score_payment', label: '回款', max: 20 },
  { key: 'score_site', label: '场地', max: 20 },
  { key: 'score_scale', label: '规模', max: 10 },
];
const LEVEL_CODES = { A: 'LV0001', B: 'LV0002', C: 'LV0003', D: 'LV0004' };
const LEVEL_OPTIONS = ['A', 'B', 'C', 'D'];
const gradeHelp = ref(false);

const scoringActive = computed(() => SCORE_ITEMS.some((item) => form.value[item.key] !== null
  && form.value[item.key] !== undefined && form.value[item.key] !== ''));

const scoreTotal = computed(() => {
  if (!scoringActive.value) return null;
  return SCORE_ITEMS.reduce((sum, item) => sum + (Number(form.value[item.key]) || 0), 0);
});

// 等级阈值：>=80 A；55-79 B；30-54 C；<30 D
const scoreLevel = computed(() => {
  const total = scoreTotal.value;
  if (total === null) return null;
  if (total >= 80) return 'A';
  if (total >= 55) return 'B';
  if (total >= 30) return 'C';
  return 'D';
});

// 评分变化时自动绑定 A/B/C/D 分级
watch(scoreLevel, (level) => {
  if (!level) return;
  const target = options.value.levels.find((item) => item.code === LEVEL_CODES[level]);
  if (target) form.value.customer_level_id = target.id;
});

function parseTags(value) {
  if (!value) return [];
  if (Array.isArray(value)) return value;
  try {
    const parsed = JSON.parse(value);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function levelTagType(level) {
  return { A: 'success', B: 'primary', C: 'warning', D: 'info' }[level] || 'info';
}

function sourceLabel(value) {
  const item = SOURCE_OPTIONS.find((option) => option.value === value);
  return item ? t(item.label) : (value || '-');
}

function optionLabel(list, value) {
  const item = list.find((option) => option.value === value);
  return item ? t(item.label) : (value || '-');
}

// 分级名称随界面语言切换
function levelOptionLabel(level) {
  if (String(state.locale).startsWith('km')) return level.name_km || level.name;
  if (String(state.locale).startsWith('en')) return level.name_en || level.name;
  return level.name;
}

function levelName(row) {
  const level = options.value.levels.find((item) => Number(item.id) === Number(row.customer_level_id));
  return level ? levelOptionLabel(level) : (row.customer_level_name || '-');
}

// 等级对应的勘测资源配置（响应时效、排期策略、推荐套餐）
function levelPolicy(row) {
  if (!row || !row.level) return null;
  return options.value.levels.find((item) => item.code === LEVEL_CODES[row.level]) || null;
}

async function loadOwners(storeId) {
  owners.value = [];
  if (!storeId || (!auth.isAdmin && !auth.isManager)) return;
  ownersLoading.value = true;
  try {
    const result = await get(`/project/customer-owners?store_id=${storeId}`);
    owners.value = result.items || [];
  } catch {
    owners.value = [];
  } finally {
    ownersLoading.value = false;
  }
}

function onStoreChange(storeId) {
  form.value.owner_user_id = null;
  loadOwners(storeId);
}

function fetchPage({ page, page_size, sort_by, sort_order }) {
  const params = new URLSearchParams({ page, page_size, keyword: filters.keyword });
  if (filters.status) params.set('status', filters.status);
  if (filters.level) params.set('level', filters.level);
  if (sort_by && sort_order) { params.set('sort_by', sort_by); params.set('sort_order', sort_order); }
  return get(`/project/customers?${params.toString()}`);
}

function load() { tableRef.value?.reload(); }

function resetForm(row) {
  form.value = {
    name: row?.name || '',
    store_id: auth.isAdmin ? (row?.store_id || null) : (auth.user?.store_id || null),
    owner_user_id: row?.owner_user_id || (auth.isAdmin ? null : auth.user?.id || null),
    phone: row?.phone || '',
    email: row?.email || '',
    telegram: row?.telegram || '',
    whatsapp: row?.whatsapp || '',
    wechat: row?.wechat || '',
    address: row?.address || '',
    source: row?.source || 'store',
    customer_level_id: row?.customer_level_id || null,
    level: row?.level || '',
    score_scale: row?.score_scale ?? null,
    score_urgency: row?.score_urgency ?? null,
    score_payment: row?.score_payment ?? null,
    score_budget: row?.score_budget ?? null,
    score_site: row?.score_site ?? null,
    total_score: row?.total_score ?? null,
    score: row?.score ?? null,
    tags: parseTags(row?.tags),
    customer_type: row?.customer_type || '',
    grid_type: row?.grid_type || '',
    risk_level: row?.risk_level || '',
    remark: row?.remark || '',
  };
}

function openCreate() {
  editingId.value = null;
  resetForm(null);
  loadOwners(form.value.store_id);
  dialog.value = true;
}

function openEdit(row) {
  editingId.value = row.id;
  resetForm(row);
  loadOwners(row.store_id);
  dialog.value = true;
}

async function save() {
  if (!String(form.value.name || '').trim()) return ElMessage.warning(t('请填写客户姓名'));
  if (auth.isAdmin && !form.value.store_id) return ElMessage.warning(t('请选择门店'));
  if (auth.isAdmin && !form.value.owner_user_id) return ElMessage.warning(t('请选择所属销售'));
  saving.value = true;
  try {
    let result;
    if (editingId.value) result = await patch(`/project/customers/${editingId.value}`, form.value);
    else result = await post('/project/customers', form.value);
    if (result?.level_change_requested) {
      ElMessage.warning(t('分级变更已提交店长审批'));
    } else if (result?.owner_change_requested) {
      ElMessage.warning(t('所属销售变更已提交管理员审批'));
    } else {
      ElMessage.success(t('已保存'));
    }
    dialog.value = false;
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('保存失败'));
  } finally {
    saving.value = false;
  }
}
function isOwnCustomer(row) {
  return Number(row.owner_user_id) === Number(auth.user?.id);
}

// 店员申请硬删除所属销售为本人的客户档案
async function requestDelete(row) {
  let reason;
  try {
    ({ value: reason } = await ElMessageBox.prompt(
      auth.isManager
        ? t('申请删除客户「{name}」？需系统管理员审批通过后才会删除。', { name: row.name })
        : t('申请删除客户「{name}」？需店长和系统管理员两级审批通过后才会删除。', { name: row.name }),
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

// 客户分级变更审批
function fetchLevelRequests({ page, page_size, sort_by, sort_order }) {
  const params = new URLSearchParams({
    page, page_size, status: levelApprovalFilters.status, keyword: levelApprovalFilters.keyword,
  });
  if (sort_by && sort_order) { params.set('sort_by', sort_by); params.set('sort_order', sort_order); }
  return get(`/project/customer-level-change-requests?${params.toString()}`);
}
function openLevelApprovals() { levelApprovalDialog.value = true; }
function loadLevelApprovals() { levelApprovalTableRef.value?.reload(); }

// 客户所属销售变更审批
function fetchOwnerRequests({ page, page_size, sort_by, sort_order }) {
  const params = new URLSearchParams({
    page, page_size, status: ownerApprovalFilters.status, keyword: ownerApprovalFilters.keyword,
  });
  if (sort_by && sort_order) { params.set('sort_by', sort_by); params.set('sort_order', sort_order); }
  return get(`/project/customer-owner-change-requests?${params.toString()}`);
}
function openOwnerApprovals() { ownerApprovalDialog.value = true; }
function loadOwnerApprovals() { ownerApprovalTableRef.value?.reload(); }

async function reviewChangeRequest(type, row, approve) {
  const isLevel = type === 'level';
  const base = `/project/customer-${isLevel ? 'level' : 'owner'}-change-requests`;
  const target = isLevel ? row.new_level_name : row.new_owner_name;
  let remark;
  if (!approve) {
    try {
      ({ value: remark } = await ElMessageBox.prompt(
        t(isLevel ? '驳回客户「{name}」的分级变更申请' : '驳回客户「{name}」的所属销售变更申请', { name: row.customer_name }),
        t('驳回申请'),
        {
          confirmButtonText: t('确认驳回'),
          cancelButtonText: t('取消'),
          inputPlaceholder: t('请填写驳回原因'),
          inputValidator: (value) => Boolean(String(value || '').trim()) || t('请填写驳回原因'),
        },
      ));
    } catch { return; }
  } else {
    try {
      await ElMessageBox.confirm(
        t(isLevel ? '确认将客户「{name}」的分级调整为 {target}？' : '确认将客户「{name}」的所属销售调整为 {target}？',
          { name: row.customer_name, target }),
        t(isLevel ? '分级变更审批' : '所属销售变更审批'),
        { confirmButtonText: t('通过'), cancelButtonText: t('取消'), type: 'warning' },
      );
    } catch { return; }
  }
  reviewing.value = true;
  try {
    await post(`${base}/${row.id}/${approve ? 'approve' : 'reject'}`, approve ? {} : { remark });
    ElMessage.success(t(approve ? '已通过' : '已驳回'));
    if (isLevel) loadLevelApprovals(); else loadOwnerApprovals();
    await load();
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

// 客户状态变更（仅店长/管理员）
const statusDialog = ref(false);
const statusSaving = ref(false);
const statusTarget = ref(null);
const statusForm = reactive({ status: '' });
const MANUAL_STATUS_OPTIONS = [
  { value: 'pending_installation', label: '待安装' },
  { value: 'installed', label: '已安装' },
  { value: 'active', label: '活跃' },
  { value: 'suspended', label: '暂停' },
  { value: 'closed', label: '已关闭' },
];
const customerStatusLabel = (value) => t(CUSTOMER_STATUS[value] || value || '-');
const customerStatusType = (value) => CUSTOMER_STATUS_TYPE[value] || 'info';

function openStatus(row) {
  statusTarget.value = row;
  statusForm.status = MANUAL_STATUS_OPTIONS.some((item) => item.value === row.status) ? row.status : 'active';
  statusDialog.value = true;
}

async function saveStatus() {
  if (!statusForm.status) return ElMessage.warning(t('请选择状态'));
  statusSaving.value = true;
  try {
    await patch(`/project/customers/${statusTarget.value.id}/status`, { status: statusForm.status });
    ElMessage.success(t('已保存'));
    statusDialog.value = false;
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('保存失败'));
  } finally {
    statusSaving.value = false;
  }
}

// 客户退款
const REFUND_STATUS = {
  pending_manager: '待店长审批',
  pending_admin: '待管理员审批',
  completed: '已完成',
  rejected: '已驳回',
};
const refundDialog = ref(false);
const refundLoading = ref(false);
const refundSaving = ref(false);
const refundTarget = ref(null);
const refundOrders = ref([]);
const refundList = ref([]);
const refundForm = reactive({ order_id: null, refund_type: 'partial', amount: 0, reason: '' });

function onRefundOrderChange(orderId) {
  const order = refundOrders.value.find((item) => Number(item.id) === Number(orderId));
  if (order) {
    refundForm.amount = Number(order.total_amount) || 0;
    refundForm.refund_type = 'full';
  }
}

async function openRefunds(row) {
  refundTarget.value = row;
  refundDialog.value = true;
  refundLoading.value = true;
  Object.assign(refundForm, { order_id: null, refund_type: 'partial', amount: 0, reason: '' });
  try {
    const [detailData, refundData] = await Promise.all([
      get(`/project/customers/${row.id}/orders`),
      get(`/project/customer-refunds?page=1&page_size=50&customer_id=${row.id}`),
    ]);
    refundOrders.value = (detailData.orders || []).filter((order) => order.status === 'confirmed');
    refundList.value = refundData.items || [];
  } catch (error) {
    ElMessage.error(error.message || t('加载失败'));
  } finally {
    refundLoading.value = false;
  }
}

async function submitRefund() {
  if (!refundForm.order_id) return ElMessage.warning(t('请选择订单'));
  if (!(Number(refundForm.amount) > 0)) return ElMessage.warning(t('请填写退款金额'));
  refundSaving.value = true;
  try {
    await post('/project/customer-refunds', {
      customer_id: refundTarget.value.id,
      ...refundForm,
    });
    ElMessage.success(t('退款申请已提交'));
    Object.assign(refundForm, { order_id: null, refund_type: 'partial', amount: 0, reason: '' });
    await openRefunds(refundTarget.value);
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('操作失败'));
  } finally {
    refundSaving.value = false;
  }
}

async function reviewRefund(row, action) {
  try {
    if (action === 'reject') {
      await ElMessageBox.confirm(t('确认驳回该退款申请？'), t('驳回退款'), {
        confirmButtonText: t('确认驳回'), cancelButtonText: t('取消'), type: 'warning',
      });
    } else {
      await ElMessageBox.confirm(t('确认通过该退款申请？'), t('审批退款'), {
        confirmButtonText: t('确认通过'), cancelButtonText: t('取消'), type: 'warning',
      });
    }
  } catch { return; }
  try {
    const path = action === 'reject'
      ? `/project/customer-refunds/${row.id}/reject`
      : (row.status === 'pending_admin'
        ? `/project/customer-refunds/${row.id}/complete`
        : `/project/customer-refunds/${row.id}/approve`);
    await post(path, {});
    ElMessage.success(t('已处理'));
    await openRefunds(refundTarget.value);
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('操作失败'));
  }
}

onMounted(async () => {
  const [master, levels] = await Promise.all([
    get('/master/options'),
    get('/project/customer-levels/options'),
  ]);
  options.value = { ...master, levels: levels.items || [] };
  // 从审批管理等页面跳转时直接打开客户详情
  if (route.query.customer_id) openDetail({ id: Number(route.query.customer_id) });
});
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div class="page-title">{{ $t('客户档案') }}</div>
      <div class="header-actions">
        <MarqueeButton v-if="auth.isManager" @click="openApprovals">{{ $t('删除审批') }}</MarqueeButton>
        <MarqueeButton v-if="auth.isManager" @click="openLevelApprovals">{{ $t('分级审批') }}</MarqueeButton>
        <MarqueeButton v-if="auth.isAdmin" @click="openOwnerApprovals">{{ $t('销售变更审批') }}</MarqueeButton>
        <MarqueeButton type="primary" @click="openCreate">+ {{ $t('新增客户') }}</MarqueeButton>
      </div>
    </div>
    <div class="filters">
      <el-input v-model="filters.keyword" :placeholder="$t('姓名 / 电话 / 编码')" clearable style="width:240px" @keyup.enter="load" />
      <el-select v-model="filters.status" clearable style="width:150px" :placeholder="$t('客户状态')" @change="load">
        <el-option v-for="(label, code) in CUSTOMER_STATUS" :key="code" :value="code" :label="$t(label)" />
      </el-select>
      <el-select v-model="filters.level" clearable style="width:120px" :placeholder="$t('等级')" @change="load">
        <el-option v-for="level in LEVEL_OPTIONS" :key="level" :value="level" :label="`${level} ${$t('级')}`" />
      </el-select>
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
      <el-table-column prop="status" :label="$t('客户状态')" width="120" sortable="custom">
        <template #default="{ row }">
          <el-tag size="small" :type="customerStatusType(row.status)">{{ customerStatusLabel(row.status) }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="level" :label="$t('等级')" width="90" sortable="custom">
        <template #default="{ row }">
          <el-tag v-if="row.level" size="small" :type="levelTagType(row.level)">{{ row.level }}</el-tag>
          <span v-else class="muted">-</span>
        </template>
      </el-table-column>
      <el-table-column prop="customer_level_name" :label="$t('客户分级')" width="190" sortable="custom">
        <template #default="{ row }">
          <span>{{ levelName(row) }}</span>
          <el-tag v-if="row.level_request_status === 'pending_manager'" size="small" type="warning">
            {{ $t('分级审批中') }}
          </el-tag>
          <el-tag v-if="row.owner_request_status === 'pending_admin'" size="small" type="warning">
            {{ $t('销售审批中') }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="owner_user_name" :label="$t('所属销售')" min-width="110" sortable="custom">
        <template #default="{ row }">{{ row.owner_user_name || '-' }}</template>
      </el-table-column>
      <el-table-column prop="score" :label="$t('评分')" width="80" align="right" sortable="custom">
        <template #default="{ row }">{{ row.score ?? row.total_score ?? '-' }}</template>
      </el-table-column>
      <el-table-column :label="$t('标签')" min-width="200">
        <template #default="{ row }">
          <div class="tags-cell">
            <el-tag v-for="tag in parseTags(row.tags)" :key="tag" size="small" effect="plain">{{ tag }}</el-tag>
            <el-tag v-if="row.customer_type" size="small" type="info">{{ optionLabel(CUSTOMER_TYPE_OPTIONS, row.customer_type) }}</el-tag>
            <el-tag v-if="row.grid_type" size="small" type="info">{{ optionLabel(GRID_TYPE_OPTIONS, row.grid_type) }}</el-tag>
            <el-tag v-if="row.risk_level" size="small" :type="row.risk_level === 'high' ? 'danger' : row.risk_level === 'medium' ? 'warning' : 'success'">
              {{ optionLabel(RISK_LEVEL_OPTIONS, row.risk_level) }}
            </el-tag>
            <el-tag v-if="row.source" size="small" type="info">{{ sourceLabel(row.source) }}</el-tag>
            <span v-if="!row.customer_type && !row.grid_type && !row.risk_level && !row.source
              && !parseTags(row.tags).length" class="muted">-</span>
          </div>
        </template>
      </el-table-column>
      <el-table-column prop="email" :label="$t('邮箱')" min-width="180" sortable="custom" />
      <el-table-column prop="telegram" :label="$t('Telegram')" min-width="140" sortable="custom" />
      <el-table-column prop="whatsapp" :label="$t('WhatsApp')" min-width="140" sortable="custom" />
      <el-table-column prop="wechat" :label="$t('WeChat')" min-width="140" sortable="custom" />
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
          <el-button v-if="!row.masked && auth.isManager" size="small" text type="warning"
            @click="openStatus(row)">{{ $t('状态') }}</el-button>
          <el-button v-if="!row.masked" size="small" text type="danger"
            @click="openRefunds(row)">{{ $t('退款') }}</el-button>
          <el-tag v-if="String(row.delete_request_status || '').startsWith('pending')" size="small" type="warning">{{ $t('删除审批中') }}</el-tag>
          <el-button
            v-else-if="!auth.isAdmin && (auth.isManager || (auth.role === 'store_clerk' && isOwnCustomer(row)))"
            size="small" text type="danger" @click="requestDelete(row)"
          >{{ $t('申请删除') }}</el-button>
          <el-button v-if="auth.isAdmin" size="small" text type="danger" @click="removeCustomer(row)">{{ $t('删除客户') }}</el-button>
          <span v-if="row.masked && !auth.isAdmin" class="muted">{{ $t('仅本人可查看') }}</span>
        </template>
      </el-table-column>
    </ScrollTable>

    <el-dialog v-model="dialog" :title="$t(editingId ? '编辑客户' : '新增客户')" width="620px">
      <el-form label-position="top">
        <el-form-item v-if="auth.isAdmin" :label="$t('门店')" required>
          <el-select v-model="form.store_id" style="width:100%" :disabled="Boolean(editingId)" @change="onStoreChange">
            <el-option v-for="store in options.stores" :key="store.id" :value="store.id" :label="store.name" />
          </el-select>
        </el-form-item>
        <el-form-item
          v-if="auth.isManager"
          :label="$t('所属销售')"
          :required="auth.isAdmin"
        >
          <el-select
            v-model="form.owner_user_id" filterable :loading="ownersLoading"
            style="width:100%" :placeholder="$t('请选择所属销售')"
          >
            <el-option
              v-for="owner in owners" :key="owner.id" :value="owner.id"
              :label="`${owner.name} (${$t(owner.role === 'store_manager' ? '店长' : '店员')})`"
            />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('姓名')" required>
          <el-input v-model="form.name" />
        </el-form-item>
        <el-form-item :label="$t('电话')">
          <PhoneInput v-model="form.phone" :placeholder="$t('请输入手机号')" />
        </el-form-item>
        <el-form-item :label="$t('客户分级')">
          <div class="level-row">
            <el-select
              v-model="form.customer_level_id"
              clearable style="flex:1"
              :disabled="scoringActive"
              :placeholder="$t('请选择客户分级')"
            >
              <el-option v-for="level in options.levels" :key="level.id" :value="level.id" :label="levelOptionLabel(level)" />
            </el-select>
            <el-button circle plain :title="$t('分级说明（英文）')" @click="gradeHelp = true">?</el-button>
          </div>
          <div v-if="scoringActive" class="score-hint muted">{{ $t('分级根据评分自动计算') }}</div>
          <div v-else class="score-hint muted">{{ $t('未录入评分时可手动选择分级') }}</div>
          <div v-if="auth.role === 'store_clerk'" class="score-hint muted">
            {{ $t('修改客户分级需店长审批') }}
          </div>
        </el-form-item>
        <el-form-item :label="$t('客户评分')">
          <div class="score-grid">
            <div v-for="item in SCORE_ITEMS" :key="item.key" class="score-item">
              <span>{{ $t(item.label) }}（0-{{ item.max }}）</span>
              <el-input-number v-model="form[item.key]" :min="0" :max="item.max" :precision="0" size="small" />
            </div>
          </div>
          <div class="score-total">
            {{ $t('总分') }}：<strong>{{ scoreTotal === null ? '-' : scoreTotal }}</strong> / 100
            <el-tag v-if="scoreLevel" size="small" :type="levelTagType(scoreLevel)">{{ scoreLevel }} {{ $t('级') }}</el-tag>
            <span class="muted">（{{ $t('紧迫度25 + 预算25 + 回款20 + 场地20 + 规模10；≥80 A，55-79 B，30-54 C，低于30为 D') }}）</span>
          </div>
        </el-form-item>
        <el-form-item :label="$t('客户标签')">
          <div class="tag-selects">
            <el-select v-model="form.customer_type" clearable :placeholder="$t('户用 / 工商业')">
              <el-option v-for="item in CUSTOMER_TYPE_OPTIONS" :key="item.value" :value="item.value" :label="$t(item.label)" />
            </el-select>
            <el-select v-model="form.grid_type" clearable :placeholder="$t('并网 / 离网 / 混网')">
              <el-option v-for="item in GRID_TYPE_OPTIONS" :key="item.value" :value="item.value" :label="$t(item.label)" />
            </el-select>
            <el-select v-model="form.risk_level" clearable :placeholder="$t('风险等级')">
              <el-option v-for="item in RISK_LEVEL_OPTIONS" :key="item.value" :value="item.value" :label="$t(item.label)" />
            </el-select>
          </div>
          <el-select
            v-model="form.tags" multiple filterable allow-create default-first-option
            style="width:100%; margin-top:8px" :placeholder="$t('自定义客户标签，输入后回车创建')"
          />
        </el-form-item>
        <el-form-item :label="$t('邮箱')">
          <el-input v-model="form.email" />
        </el-form-item>
        <el-form-item :label="$t('Telegram')">
          <el-input v-model="form.telegram" />
        </el-form-item>
        <el-form-item :label="$t('WhatsApp')">
          <el-input v-model="form.whatsapp" />
        </el-form-item>
        <el-form-item :label="$t('WeChat')">
          <el-input v-model="form.wechat" />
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
    <el-drawer v-model="detailDrawer" :title="$t('客户详情')" size="640px">
      <div v-loading="detailLoading">
        <template v-if="detail">
          <el-descriptions :column="1" border size="small">
            <el-descriptions-item :label="$t('编码')">{{ detail.customer.code }}</el-descriptions-item>
            <el-descriptions-item :label="$t('姓名')">{{ detail.customer.name }}</el-descriptions-item>
            <el-descriptions-item :label="$t('电话')">{{ detail.customer.phone || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('邮箱')">{{ detail.customer.email || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('Telegram')">{{ detail.customer.telegram || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('WhatsApp')">{{ detail.customer.whatsapp || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('WeChat')">{{ detail.customer.wechat || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('地址')">{{ detail.customer.address || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('客户分级')">
              <el-tag v-if="detail.customer.level" size="small" :type="levelTagType(detail.customer.level)">
                {{ detail.customer.level }}
              </el-tag>
              {{ levelName(detail.customer) }}
            </el-descriptions-item>
            <el-descriptions-item :label="$t('勘测服务策略')">
              <template v-if="levelPolicy(detail.customer)">
                <span v-if="levelPolicy(detail.customer).response_hours">
                  {{ $t('响应') }} {{ levelPolicy(detail.customer).response_hours }}h
                </span>
                <span v-if="levelPolicy(detail.customer).schedule_policy">
                  · {{ levelPolicy(detail.customer).schedule_policy }}
                </span>
                <span v-if="levelPolicy(detail.customer).recommended_package">
                  · {{ $t('推荐套餐') }} {{ levelPolicy(detail.customer).recommended_package }}
                </span>
              </template>
              <span v-else>-</span>
            </el-descriptions-item>
            <el-descriptions-item :label="$t('所属销售')">{{ detail.customer.owner_user_name || '-' }}</el-descriptions-item>
            <el-descriptions-item :label="$t('评分')">
              <template v-if="(detail.customer.score ?? detail.customer.total_score) !== null
                && (detail.customer.score ?? detail.customer.total_score) !== undefined">
                {{ detail.customer.score ?? detail.customer.total_score }} / 100
                <span class="muted">
                  （{{ $t('紧迫度') }} {{ detail.customer.score_urgency || 0 }} ·
                  {{ $t('预算') }} {{ detail.customer.score_budget || 0 }} ·
                  {{ $t('回款') }} {{ detail.customer.score_payment || 0 }} ·
                  {{ $t('场地') }} {{ detail.customer.score_site || 0 }} ·
                  {{ $t('规模') }} {{ detail.customer.score_scale || 0 }}）
                </span>
              </template>
              <span v-else>-</span>
            </el-descriptions-item>
            <el-descriptions-item :label="$t('标签')">
              <div class="tags-cell">
                <el-tag v-for="tag in parseTags(detail.customer.tags)" :key="tag" size="small" effect="plain">{{ tag }}</el-tag>
                <el-tag v-if="detail.customer.customer_type" size="small" type="info">
                  {{ optionLabel(CUSTOMER_TYPE_OPTIONS, detail.customer.customer_type) }}
                </el-tag>
                <el-tag v-if="detail.customer.grid_type" size="small" type="info">
                  {{ optionLabel(GRID_TYPE_OPTIONS, detail.customer.grid_type) }}
                </el-tag>
                <el-tag v-if="detail.customer.risk_level" size="small"
                  :type="detail.customer.risk_level === 'high' ? 'danger' : detail.customer.risk_level === 'medium' ? 'warning' : 'success'">
                  {{ optionLabel(RISK_LEVEL_OPTIONS, detail.customer.risk_level) }}
                </el-tag>
                <el-tag v-if="detail.customer.source" size="small" type="info">{{ sourceLabel(detail.customer.source) }}</el-tag>
                <span v-if="!detail.customer.customer_type && !detail.customer.grid_type
                  && !detail.customer.risk_level && !detail.customer.source
                  && !parseTags(detail.customer.tags).length" class="muted">-</span>
              </div>
            </el-descriptions-item>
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

          <div class="detail-title">
            {{ $t('关联线索') }}<span class="muted">（{{ (detail.leads || []).length }}）</span>
          </div>
          <el-table :data="detail.leads || []" size="small" border max-height="32vh">
            <el-table-column prop="lead_no" :label="$t('线索号')" width="145" />
            <el-table-column prop="contact_name" :label="$t('联系人')" width="100" />
            <el-table-column prop="phone" :label="$t('电话')" width="130" />
            <el-table-column prop="intent" :label="$t('意向描述')" min-width="160" show-overflow-tooltip />
            <el-table-column :label="$t('状态')" width="95">
              <template #default="{ row }">{{ $t(LEAD_STATUS[row.status] || row.status) }}</template>
            </el-table-column>
            <el-table-column prop="owner_user_name" :label="$t('负责人')" width="100" />
          </el-table>
          <div v-if="!(detail.leads || []).length" class="muted" style="margin-top:10px">{{ $t('暂无线索') }}</div>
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

    <!-- 客户分级变更审批 -->
    <el-dialog v-model="levelApprovalDialog" :title="$t('客户分级变更审批')" width="920px">
      <div class="filters">
        <el-select v-model="levelApprovalFilters.status" style="width:160px" @change="loadLevelApprovals">
          <el-option :label="$t('待店长审批')" value="pending_manager" />
          <el-option :label="$t('已通过')" value="approved" />
          <el-option :label="$t('已驳回')" value="rejected" />
        </el-select>
        <el-input
          v-model="levelApprovalFilters.keyword" :placeholder="$t('客户编码 / 名称 / 申请人')"
          clearable style="width:240px" @keyup.enter="loadLevelApprovals"
        />
        <el-button @click="loadLevelApprovals">{{ $t('查询') }}</el-button>
      </div>
      <ScrollTable ref="levelApprovalTableRef" :loader="fetchLevelRequests" height="52vh">
        <el-table-column prop="customer_code" :label="$t('客户编码')" min-width="120" sortable="custom" />
        <el-table-column prop="customer_name" :label="$t('客户')" min-width="120" sortable="custom" />
        <el-table-column prop="store_name" :label="$t('门店')" min-width="110" />
        <el-table-column prop="old_level_name" :label="$t('原分级')" min-width="130" />
        <el-table-column prop="new_level_name" :label="$t('目标分级')" min-width="130" />
        <el-table-column prop="new_level" :label="$t('新等级')" width="90">
          <template #default="{ row }">
            <el-tag v-if="row.new_level" size="small" :type="levelTagType(row.new_level)">{{ row.new_level }}</el-tag>
            <span v-else class="muted">-</span>
          </template>
        </el-table-column>
        <el-table-column prop="new_score" :label="$t('新评分')" width="90" align="right">
          <template #default="{ row }">{{ row.new_score ?? '-' }}</template>
        </el-table-column>
        <el-table-column prop="requested_by_name" :label="$t('申请人')" min-width="100" sortable="custom" />
        <el-table-column prop="created_at" :label="$t('申请时间')" min-width="155" sortable="custom" />
        <el-table-column prop="status" :label="$t('状态')" width="110">
          <template #default="{ row }">
            <el-tag size="small" :type="row.status === 'approved' ? 'success' : row.status === 'rejected' ? 'danger' : 'warning'">
              {{ $t(REQUEST_STATUS[row.status] || row.status) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="$t('操作')" width="160" class-name="col-actions" fixed="right">
          <template #default="{ row }">
            <template v-if="row.status === 'pending_manager'">
              <el-button size="small" text type="success" :loading="reviewing" @click="reviewChangeRequest('level', row, true)">{{ $t('通过') }}</el-button>
              <el-button size="small" text type="danger" :loading="reviewing" @click="reviewChangeRequest('level', row, false)">{{ $t('驳回') }}</el-button>
            </template>
            <span v-else class="muted">{{ row.reviewed_by_name || '-' }}</span>
          </template>
        </el-table-column>
      </ScrollTable>
    </el-dialog>

    <!-- 客户所属销售变更审批 -->
    <el-dialog v-model="ownerApprovalDialog" :title="$t('客户所属销售变更审批')" width="920px">
      <div class="filters">
        <el-select v-model="ownerApprovalFilters.status" style="width:160px" @change="loadOwnerApprovals">
          <el-option :label="$t('待管理员审批')" value="pending_admin" />
          <el-option :label="$t('已通过')" value="approved" />
          <el-option :label="$t('已驳回')" value="rejected" />
        </el-select>
        <el-input
          v-model="ownerApprovalFilters.keyword" :placeholder="$t('客户编码 / 名称 / 申请人')"
          clearable style="width:240px" @keyup.enter="loadOwnerApprovals"
        />
        <el-button @click="loadOwnerApprovals">{{ $t('查询') }}</el-button>
      </div>
      <ScrollTable ref="ownerApprovalTableRef" :loader="fetchOwnerRequests" height="52vh">
        <el-table-column prop="customer_code" :label="$t('客户编码')" min-width="120" sortable="custom" />
        <el-table-column prop="customer_name" :label="$t('客户')" min-width="120" sortable="custom" />
        <el-table-column prop="store_name" :label="$t('门店')" min-width="110" />
        <el-table-column prop="old_owner_name" :label="$t('原所属销售')" min-width="120" />
        <el-table-column prop="new_owner_name" :label="$t('目标所属销售')" min-width="120" />
        <el-table-column prop="requested_by_name" :label="$t('申请人')" min-width="100" sortable="custom" />
        <el-table-column prop="created_at" :label="$t('申请时间')" min-width="155" sortable="custom" />
        <el-table-column prop="status" :label="$t('状态')" width="110">
          <template #default="{ row }">
            <el-tag size="small" :type="row.status === 'approved' ? 'success' : row.status === 'rejected' ? 'danger' : 'warning'">
              {{ $t(REQUEST_STATUS[row.status] || row.status) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="$t('操作')" width="160" class-name="col-actions" fixed="right">
          <template #default="{ row }">
            <template v-if="row.status === 'pending_admin'">
              <el-button size="small" text type="success" :loading="reviewing" @click="reviewChangeRequest('owner', row, true)">{{ $t('通过') }}</el-button>
              <el-button size="small" text type="danger" :loading="reviewing" @click="reviewChangeRequest('owner', row, false)">{{ $t('驳回') }}</el-button>
            </template>
            <span v-else class="muted">{{ row.reviewed_by_name || '-' }}</span>
          </template>
        </el-table-column>
      </ScrollTable>
    </el-dialog>

    <!-- 分级说明（英文） -->
    <el-dialog v-model="gradeHelp" title="Customer Grading Guide" width="900px">
      <div class="grade-help">
        <p>
          <strong>Total score: 100 points</strong> —
          Scale (25) + Urgency (25) + Payment Reliability (25) + Construction Feasibility (25).
        </p>
        <p class="muted">
          Construction Feasibility: 25 = easiest to build, 0 = most difficult.
          The grade is recalculated automatically whenever a score changes.
        </p>
        <el-table :data="options.levels" size="small" border>
          <el-table-column label="Grade" min-width="190">
            <template #default="{ row }">{{ row.name_en || row.name }}</template>
          </el-table-column>
          <el-table-column label="Score" width="90" align="center">
            <template #default="{ row }">
              {{ row.min_score !== null && row.min_score !== undefined ? `${row.min_score}–${row.max_score}` : '—' }}
            </template>
          </el-table-column>
          <el-table-column label="Positioning & Service Policy" min-width="280">
            <template #default="{ row }">{{ row.description || '—' }}</template>
          </el-table-column>
          <el-table-column label="Recommended Package" width="150">
            <template #default="{ row }">{{ row.recommended_package || '—' }}</template>
          </el-table-column>
          <el-table-column label="Response" width="100" align="center">
            <template #default="{ row }">{{ row.response_hours ? `${row.response_hours} h` : '—' }}</template>
          </el-table-column>
          <el-table-column label="Scheduling" min-width="170">
            <template #default="{ row }">{{ row.schedule_policy || '—' }}</template>
          </el-table-column>
        </el-table>
        <p class="muted grade-note">
          Grade A (80-100): priority survey and installation, Pro package, 24-hour response, priority after-sales.
          Grade B (60-79): regular scheduling, Smart package, 48-hour response.
          Grade C (40-59): schedule in idle slots, Economic package, arranged within 3-7 days.
          Grade D (0-39): no proactive on-site scheduling, online support only.
        </p>
      </div>
    </el-dialog>

    <!-- 客户状态变更 -->
    <el-dialog v-model="statusDialog" :title="$t('客户状态变更')" width="420px">
      <el-form label-position="top">
        <el-form-item :label="$t('客户状态')">
          <el-select v-model="statusForm.status" style="width:100%">
            <el-option v-for="item in MANUAL_STATUS_OPTIONS" :key="item.value"
              :value="item.value" :label="$t(item.label)" />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="statusDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="statusSaving" @click="saveStatus">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>

    <!-- 客户退款 -->
    <el-dialog v-model="refundDialog" :title="$t('客户退款')" width="760px">
      <div v-loading="refundLoading">
        <div class="detail-title">{{ $t('申请退款') }}</div>
        <el-form label-position="top">
          <div class="refund-row">
            <el-form-item :label="$t('订单')">
              <el-select v-model="refundForm.order_id" style="width:100%" @change="onRefundOrderChange">
                <el-option v-for="order in refundOrders" :key="order.id" :value="order.id"
                  :label="`${order.order_no} · ${Number(order.total_amount || 0).toFixed(2)}`" />
              </el-select>
            </el-form-item>
            <el-form-item :label="$t('退款类型')">
              <el-select v-model="refundForm.refund_type" style="width:100%">
                <el-option :label="$t('全额退款')" value="full" />
                <el-option :label="$t('部分退款')" value="partial" />
              </el-select>
            </el-form-item>
            <el-form-item :label="$t('退款金额')">
              <el-input-number v-model="refundForm.amount" :min="0" :precision="2" style="width:100%" />
            </el-form-item>
          </div>
          <el-form-item :label="$t('退款原因')">
            <el-input v-model="refundForm.reason" type="textarea" :rows="2" maxlength="500" />
          </el-form-item>
          <el-button type="primary" :loading="refundSaving" @click="submitRefund">{{ $t('提交申请') }}</el-button>
        </el-form>

        <div class="detail-title">{{ $t('退款记录') }}</div>
        <el-table :data="refundList" size="small" border>
          <el-table-column prop="refund_no" :label="$t('退款单号')" width="140" />
          <el-table-column prop="order_no" :label="$t('订单号')" width="150" />
          <el-table-column :label="$t('类型')" width="100">
            <template #default="{ row }">
              {{ row.refund_type === 'full' ? $t('全额退款') : $t('部分退款') }}
            </template>
          </el-table-column>
          <el-table-column :label="$t('退款金额')" width="110" align="right">
            <template #default="{ row }">{{ Number(row.amount || 0).toFixed(2) }}</template>
          </el-table-column>
          <el-table-column :label="$t('状态')" width="120">
            <template #default="{ row }">{{ $t(REFUND_STATUS[row.status] || row.status) }}</template>
          </el-table-column>
          <el-table-column prop="requested_by_name" :label="$t('申请人')" width="110" />
          <el-table-column prop="created_at" :label="$t('申请时间')" width="160" />
          <el-table-column :label="$t('操作')" width="150">
            <template #default="{ row }">
              <template v-if="row.status === 'pending_manager' && auth.isManager">
                <el-button size="small" text type="success" @click="reviewRefund(row, 'approve')">{{ $t('通过') }}</el-button>
                <el-button size="small" text type="danger" @click="reviewRefund(row, 'reject')">{{ $t('驳回') }}</el-button>
              </template>
              <template v-else-if="row.status === 'pending_admin'">
                <el-button v-if="auth.isAdmin" size="small" text type="success"
                  @click="reviewRefund(row, 'approve')">{{ $t('通过') }}</el-button>
                <el-button v-if="auth.isManager" size="small" text type="danger"
                  @click="reviewRefund(row, 'reject')">{{ $t('驳回') }}</el-button>
              </template>
              <span v-else class="muted">-</span>
            </template>
          </el-table-column>
        </el-table>
      </div>
      <template #footer>
        <el-button @click="refundDialog = false">{{ $t('关闭') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.detail-title { margin: 16px 0 8px; font-weight: 600; }
.level-row { display: flex; align-items: center; gap: 8px; width: 100%; }
.refund-row { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 0 12px; }
.score-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px 16px; width: 100%; }
.score-item { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 13px; }
.score-item :deep(.el-input-number) { width: 110px; }
.score-total { margin-top: 8px; font-size: 13px; }
.score-total .muted { font-size: 12px; }
.score-hint { margin-top: 4px; font-size: 12px; }
.tag-selects { display: flex; flex-wrap: wrap; gap: 8px; width: 100%; }
.tag-selects :deep(.el-select) { flex: 1 1 140px; }
.tags-cell { display: flex; flex-wrap: wrap; gap: 4px; }
.grade-help p { margin: 0 0 10px; font-size: 13px; }
.grade-note { line-height: 1.6; }
</style>
