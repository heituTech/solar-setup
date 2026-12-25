<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { get, post, put } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { t } from '@/i18n';
import TicketDrawer from './TicketDrawer.vue';

const auth = useAuthStore();

/* ------------------------------- 列表状态 ------------------------------ */
const loading = ref(false);
const items = ref([]);
const total = ref(0);
const page = ref(1);
const pageSize = ref(10);

const filters = reactive({ keyword: '', store_id: null, status: '', priority: '' });

const stores = ref([]);
const drawerVisible = ref(false);
const activeId = ref(null);

const PRIORITY_OPTIONS = [
  { value: 'urgent', label: '紧急' },
  { value: 'high', label: '高' },
  { value: 'normal', label: '普通' },
  { value: 'low', label: '低' },
];
const STATUS_OPTIONS = [
  { value: 'open', label: '待处理' },
  { value: 'in_progress', label: '处理中' },
  { value: 'resolved', label: '已解决' },
  { value: 'closed', label: '已关闭' },
];
const CATEGORY_OPTIONS = [
  { value: 'repair', label: '维修' },
  { value: 'maintenance', label: '保养' },
  { value: 'install', label: '安装' },
  { value: 'consult', label: '咨询' },
  { value: 'complaint', label: '投诉' },
  { value: 'other', label: '其他' },
];
const PRIORITY_TAG = { urgent: 'danger', high: 'warning', normal: 'info', low: '' };
const STATUS_TAG = { open: '', in_progress: 'warning', resolved: 'success', closed: 'info' };
const PRIORITY_LABEL = { urgent: '紧急', high: '高', normal: '普通', low: '低' };
const STATUS_LABEL = { open: '待处理', in_progress: '处理中', resolved: '已解决', closed: '已关闭' };

/**
 * 门店筛选可见性：
 * - admin：全部门店
 * - 工程师/队长等带 store_ids 的多店账号：仅其关联门店
 * - 店长/店员等单店账号：不显示筛选（后端自动限本店）
 */
const filterStores = computed(() => {
  if (auth.isAdmin) return stores.value;
  const ids = Array.isArray(auth.user?.store_ids) ? auth.user.store_ids.map(Number) : [];
  if (!ids.length) return [];
  return stores.value.filter((s) => ids.includes(Number(s.id)));
});
const showStoreFilter = computed(() => filterStores.value.length > 0);

/** 建单「直接选择门店」可选项：admin 全部；多店账号取关联店；单店账号取本店。 */
const formStores = computed(() => {
  if (auth.isAdmin) return stores.value;
  const ids = Array.isArray(auth.user?.store_ids) ? auth.user.store_ids.map(Number) : [];
  if (ids.length) return stores.value.filter((s) => ids.includes(Number(s.id)));
  const ownId = Number(auth.user?.store_id);
  return ownId ? stores.value.filter((s) => Number(s.id) === ownId) : [];
});

async function loadStores() {
  try {
    const data = await get('/master/options');
    stores.value = data.stores || [];
  } catch {
    stores.value = [];
  }
}

async function load() {
  loading.value = true;
  try {
    const params = new URLSearchParams({ page: String(page.value), page_size: String(pageSize.value) });
    if (filters.keyword) params.set('keyword', filters.keyword);
    if (filters.store_id) params.set('store_id', String(filters.store_id));
    if (filters.status) params.set('status', filters.status);
    if (filters.priority) params.set('priority', filters.priority);
    const data = await get(`/aftersales/tickets?${params.toString()}`);
    items.value = data.items || [];
    total.value = Number(data.total || 0);
  } catch (error) {
    ElMessage.error(error.message || t('加载失败'));
  } finally {
    loading.value = false;
  }
}

function search() {
  page.value = 1;
  load();
}
function onPageChange(next) {
  page.value = next;
  load();
}
function onSizeChange(size) {
  pageSize.value = size;
  page.value = 1;
  load();
}

function openDetail(row) {
  activeId.value = row.id;
  drawerVisible.value = true;
}

/* ------------------------------ 时间/SLA ------------------------------ */
function toDate(value) {
  if (!value) return null;
  if (value instanceof Date) return value;
  const d = new Date(typeof value === 'string' ? value.replace(' ', 'T') : value);
  return Number.isNaN(d.getTime()) ? null : d;
}
function fmtDateTime(value) {
  const d = toDate(value);
  if (!d) return value ? String(value) : '';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function isOverdue(row) {
  if (!row || !row.resolve_due_at) return false;
  if (['resolved', 'closed'].includes(row.status)) return false;
  const d = toDate(row.resolve_due_at);
  return !!d && d.getTime() < Date.now();
}

/* ------------------------------- 新建工单 ------------------------------ */
const createVisible = ref(false);
const submitting = ref(false);
const bindMode = ref('order');
const orderLoading = ref(false);
const orderOptions = ref([]);
const selectedOrder = ref(null);

function emptyForm() {
  return {
    order_id: null,
    store_id: null,
    owner_user_id: null,
    title: '',
    category: 'repair',
    priority: 'normal',
    customer_name: '',
    customer_phone: '',
    description: '',
  };
}
const form = reactive(emptyForm());

// 建单可选负责人（仅店长）；不选时后端按「创建店长本人 → 最早店长」兜底
const ownerOptions = ref([]);
const createStoreId = computed(() => (
  bindMode.value === 'order'
    ? (selectedOrder.value ? Number(selectedOrder.value.store_id) : null)
    : (form.store_id ? Number(form.store_id) : null)
));
const managerOptions = computed(() => ownerOptions.value
  .filter((u) => u.role === 'store_manager'
    && (!createStoreId.value || Number(u.store_id) === createStoreId.value)));
function applyDefaultOwner() {
  // 当前用户是所选门店店长时默认选中本人，避免测试/自建单落入最早创建的真实店长队列
  if (auth.role === 'store_manager' && Number(auth.user?.store_id) === createStoreId.value) {
    form.owner_user_id = Number(auth.user.id);
  } else if (!managerOptions.value.some((u) => Number(u.id) === Number(form.owner_user_id))) {
    form.owner_user_id = null;
  }
}
async function loadOwnerOptions() {
  try {
    const data = await get('/project/leads/owners');
    ownerOptions.value = (data.items || []).map((u) => ({
      id: Number(u.id), name: u.name, role: u.role, store_id: u.store_id != null ? Number(u.store_id) : null,
    }));
  } catch {
    ownerOptions.value = [];
  }
}

async function searchOrders(keyword) {
  orderLoading.value = true;
  try {
    const data = await get(`/aftersales/tickets/order-search?keyword=${encodeURIComponent(keyword || '')}`);
    orderOptions.value = data.items || [];
  } catch {
    orderOptions.value = [];
  } finally {
    orderLoading.value = false;
  }
}

function openCreate() {
  Object.assign(form, emptyForm());
  bindMode.value = 'order';
  orderOptions.value = [];
  selectedOrder.value = null;
  if (formStores.value.length === 1) form.store_id = formStores.value[0].id;
  createVisible.value = true;
  searchOrders('');
  loadOwnerOptions().then(applyDefaultOwner);
}

function onOrderChange(id) {
  selectedOrder.value = orderOptions.value.find((o) => Number(o.id) === Number(id)) || null;
  applyDefaultOwner();
}

function onStoreChange() {
  applyDefaultOwner();
}

function switchBindMode() {
  if (bindMode.value === 'order') {
    form.store_id = formStores.value.length === 1 ? formStores.value[0].id : null;
  } else {
    form.order_id = null;
    selectedOrder.value = null;
  }
  applyDefaultOwner();
}

async function submitCreate() {
  if (!String(form.title || '').trim()) return ElMessage.warning(t('请填写工单标题'));
  if (bindMode.value === 'order' && !form.order_id) return ElMessage.warning(t('请选择关联订单'));
  if (bindMode.value === 'store' && !form.store_id) return ElMessage.warning(t('请选择门店'));

  submitting.value = true;
  try {
    const body = {
      title: form.title,
      description: form.description || null,
      category: form.category || null,
      priority: form.priority,
      customer_name: form.customer_name || null,
      customer_phone: form.customer_phone || null,
      owner_user_id: form.owner_user_id ? Number(form.owner_user_id) : undefined,
    };
    if (bindMode.value === 'order') body.order_id = form.order_id;
    else body.store_id = form.store_id;

    const ticket = await post('/aftersales/tickets', body);
    ElMessage.success(t('工单 {ticketNo} 已创建', { ticketNo: ticket.ticket_no }));
    createVisible.value = false;
    page.value = 1;
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('创建失败'));
  } finally {
    submitting.value = false;
  }
}

/* ------------------------------- SLA 设置 ----------------------------- */
const slaVisible = ref(false);
const slaSaving = ref(false);
const slaRules = ref([]);

async function openSla() {
  slaVisible.value = true;
  try {
    const data = await get('/aftersales/tickets/sla-rules');
    // 归一化为 el-input-number / el-switch 需要的 number 类型（驱动可能返回字符串/布尔）
    slaRules.value = (data.items || []).map((r) => ({
      ...r,
      response_minutes: Number(r.response_minutes),
      resolve_minutes: Number(r.resolve_minutes),
      enabled: r.enabled ? 1 : 0,
    }));
  } catch (error) {
    ElMessage.error(error.message || t('加载失败'));
  }
}

async function saveSla() {
  for (const row of slaRules.value) {
    if (!String(row.name || '').trim()) return ElMessage.warning(t('请填写 SLA 规则名称'));
    if (!Number.isInteger(Number(row.response_minutes)) || Number(row.response_minutes) <= 0) {
      return ElMessage.warning(t('响应时限必须为正整数（分钟）'));
    }
    if (!Number.isInteger(Number(row.resolve_minutes)) || Number(row.resolve_minutes) <= 0) {
      return ElMessage.warning(t('解决时限必须为正整数（分钟）'));
    }
  }
  slaSaving.value = true;
  try {
    await Promise.all(slaRules.value.map((row) => put(`/aftersales/tickets/sla-rules/${row.id}`, {
      name: row.name,
      response_minutes: Number(row.response_minutes),
      resolve_minutes: Number(row.resolve_minutes),
      enabled: row.enabled ? 1 : 0,
    })));
    ElMessage.success(t('SLA 设置已保存'));
    slaVisible.value = false;
  } catch (error) {
    ElMessage.error(error.message || t('保存失败'));
  } finally {
    slaSaving.value = false;
  }
}

onMounted(() => {
  loadStores();
  load();
});
</script>

<template>
  <div class="tickets-panel">
    <!-- 顶部筛选 -->
    <div class="filters">
      <el-input
        v-model="filters.keyword"
        :placeholder="$t('工单号 / 标题 / 客户 / 订单号')"
        clearable
        style="width: 240px"
        @keyup.enter="search"
      />
      <el-select
        v-if="showStoreFilter"
        v-model="filters.store_id"
        :placeholder="$t('门店')"
        clearable
        filterable
        style="width: 180px"
        @change="search"
      >
        <el-option v-for="s in filterStores" :key="s.id" :label="s.name" :value="s.id" />
      </el-select>
      <el-select
        v-model="filters.status"
        :placeholder="$t('状态')"
        clearable
        style="width: 130px"
        @change="search"
      >
        <el-option v-for="s in STATUS_OPTIONS" :key="s.value" :label="$t(s.label)" :value="s.value" />
      </el-select>
      <el-select
        v-model="filters.priority"
        :placeholder="$t('优先级')"
        clearable
        style="width: 120px"
        @change="search"
      >
        <el-option v-for="p in PRIORITY_OPTIONS" :key="p.value" :label="$t(p.label)" :value="p.value" />
      </el-select>
      <el-button type="primary" @click="search">{{ $t('查询') }}</el-button>
      <div style="flex: 1"></div>
      <el-button v-if="auth.isAdmin" @click="openSla">{{ $t('SLA 设置') }}</el-button>
      <el-button type="primary" @click="openCreate">{{ $t('新建工单') }}</el-button>
    </div>

    <!-- 工单表格 -->
    <el-table v-loading="loading" :data="items" border stripe size="small" style="width: 100%">
      <el-table-column prop="ticket_no" :label="$t('工单号')" min-width="150" />
      <el-table-column prop="title" :label="$t('标题')" min-width="180" show-overflow-tooltip />
      <el-table-column prop="store_name" :label="$t('门店')" min-width="130" show-overflow-tooltip>
        <template #default="{ row }">{{ row.store_name || row.store_id }}</template>
      </el-table-column>
      <el-table-column :label="$t('优先级')" width="92" align="center">
        <template #default="{ row }">
          <el-tag size="small" :type="PRIORITY_TAG[row.priority] || 'info'">
            {{ $t(PRIORITY_LABEL[row.priority] || row.priority) }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column :label="$t('状态')" width="96" align="center">
        <template #default="{ row }">
          <el-tag size="small" :type="STATUS_TAG[row.status] || 'info'">
            {{ $t(STATUS_LABEL[row.status] || row.status) }}
          </el-tag>
        </template>
      </el-table-column>
      <el-table-column :label="$t('负责人')" min-width="100" show-overflow-tooltip>
        <template #default="{ row }">{{ row.owner_name || '-' }}</template>
      </el-table-column>
      <el-table-column :label="$t('任务进度')" width="92" align="center">
        <template #default="{ row }">
          <span :class="{ 'task-open': Number(row.open_task_count) > 0 }">
            {{ row.open_task_count }}/{{ row.task_count }}
          </span>
        </template>
      </el-table-column>
      <el-table-column :label="$t('SLA')" min-width="168">
        <template #default="{ row }">
          <el-tag v-if="isOverdue(row)" type="danger" size="small">{{ $t('已超时') }}</el-tag>
          <span v-else-if="row.resolve_due_at" class="sla-time">{{ fmtDateTime(row.resolve_due_at) }}</span>
          <span v-else class="muted">-</span>
        </template>
      </el-table-column>
      <el-table-column :label="$t('创建时间')" width="148">
        <template #default="{ row }">{{ fmtDateTime(row.created_at) }}</template>
      </el-table-column>
      <el-table-column :label="$t('操作')" width="76" fixed="right" align="center">
        <template #default="{ row }">
          <el-button link type="primary" size="small" @click="openDetail(row)">{{ $t('详情') }}</el-button>
        </template>
      </el-table-column>
    </el-table>

    <div class="pager">
      <el-pagination
        background
        layout="total, sizes, prev, pager, next"
        :total="total"
        :current-page="page"
        :page-size="pageSize"
        :page-sizes="[10, 20, 50]"
        @current-change="onPageChange"
        @size-change="onSizeChange"
      />
    </div>

    <!-- 新建工单 -->
    <el-dialog
      v-model="createVisible"
      :title="$t('新建售后工单')"
      width="min(640px, 94vw)"
      destroy-on-close
    >
      <el-form label-width="104px" class="ticket-form">
        <el-form-item :label="$t('绑定方式')">
          <el-radio-group v-model="bindMode" @change="switchBindMode">
            <el-radio label="order">{{ $t('绑定订单') }}</el-radio>
            <el-radio label="store">{{ $t('直接选择门店') }}</el-radio>
          </el-radio-group>
        </el-form-item>

        <el-form-item v-if="bindMode === 'order'" :label="$t('关联订单')" required>
          <el-select
            v-model="form.order_id"
            filterable
            remote
            reserve-keyword
            :remote-method="searchOrders"
            :loading="orderLoading"
            :placeholder="$t('输入订单号 / 客户姓名 / 电话搜索')"
            style="width: 100%"
            @change="onOrderChange"
          >
            <el-option
              v-for="o in orderOptions"
              :key="o.id"
              :value="o.id"
              :label="`${o.order_no} ${o.customer_name || ''} ${o.customer_phone || ''}`"
            />
          </el-select>
          <div v-if="selectedOrder" class="order-hint">
            <el-tag size="small" type="primary">{{ selectedOrder.store_name || ('#' + selectedOrder.store_id) }}</el-tag>
            <el-tag size="small" type="info">{{ $t('订单状态：{status}', { status: selectedOrder.status }) }}</el-tag>
          </div>
        </el-form-item>

        <el-form-item v-else :label="$t('门店')" required>
          <el-select v-model="form.store_id" filterable :placeholder="$t('请选择门店')" style="width: 100%" @change="onStoreChange">
            <el-option v-for="s in formStores" :key="s.id" :label="s.name" :value="s.id" />
          </el-select>
        </el-form-item>

        <el-form-item :label="$t('标题')" required>
          <el-input v-model="form.title" maxlength="200" :placeholder="$t('请输入工单标题')" />
        </el-form-item>
        <el-form-item :label="$t('分类')">
          <el-select v-model="form.category" style="width: 100%">
            <el-option v-for="c in CATEGORY_OPTIONS" :key="c.value" :label="$t(c.label)" :value="c.value" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('优先级')">
          <el-select v-model="form.priority" style="width: 100%">
            <el-option v-for="p in PRIORITY_OPTIONS" :key="p.value" :label="$t(p.label)" :value="p.value" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('负责人')">
          <el-select v-model="form.owner_user_id" filterable clearable style="width: 100%"
            :placeholder="$t('不选则默认创建店长或门店店长')">
            <el-option v-for="u in managerOptions" :key="u.id" :label="u.name" :value="u.id" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('客户姓名')">
          <el-input v-model="form.customer_name" maxlength="120" />
        </el-form-item>
        <el-form-item :label="$t('客户电话')">
          <el-input v-model="form.customer_phone" maxlength="40" />
        </el-form-item>
        <el-form-item :label="$t('描述')">
          <el-input v-model="form.description" type="textarea" :rows="3" maxlength="5000" show-word-limit />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="createVisible = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="submitting" @click="submitCreate">{{ $t('提交') }}</el-button>
      </template>
    </el-dialog>

    <!-- SLA 设置（admin） -->
    <el-dialog
      v-model="slaVisible"
      :title="$t('SLA 设置')"
      width="min(760px, 94vw)"
      destroy-on-close
    >
      <el-table :data="slaRules" border size="small">
        <el-table-column :label="$t('优先级')" width="84" align="center">
          <template #default="{ row }">{{ $t(PRIORITY_LABEL[row.priority] || row.priority) }}</template>
        </el-table-column>
        <el-table-column :label="$t('规则名称')" min-width="120">
          <template #default="{ row }">
            <el-input v-model="row.name" maxlength="64" size="small" />
          </template>
        </el-table-column>
        <el-table-column :label="$t('响应(分钟)')" width="140">
          <template #default="{ row }">
            <el-input-number
              v-model="row.response_minutes"
              :min="1"
              :step="10"
              size="small"
              controls-position="right"
              style="width: 128px"
            />
          </template>
        </el-table-column>
        <el-table-column :label="$t('解决(分钟)')" width="140">
          <template #default="{ row }">
            <el-input-number
              v-model="row.resolve_minutes"
              :min="1"
              :step="60"
              size="small"
              controls-position="right"
              style="width: 128px"
            />
          </template>
        </el-table-column>
        <el-table-column :label="$t('启用')" width="70" align="center">
          <template #default="{ row }">
            <el-switch v-model="row.enabled" :active-value="1" :inactive-value="0" />
          </template>
        </el-table-column>
      </el-table>
      <template #footer>
        <el-button @click="slaVisible = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="slaSaving" @click="saveSla">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>

    <!-- 工单详情抽屉 -->
    <TicketDrawer v-model="drawerVisible" :ticket-id="activeId" @changed="load" />
  </div>
</template>

<style scoped>
.tickets-panel { width: 100%; }
.pager { display: flex; justify-content: flex-end; margin-top: 12px; }
.task-open { color: #e6a23c; font-weight: 600; }
.sla-time { font-size: 12px; color: #606266; }
.order-hint { display: flex; gap: 6px; flex-wrap: wrap; margin-top: 6px; }

@media (max-width: 768px) {
  .pager { justify-content: center; }
  .pager :deep(.el-pagination) { flex-wrap: wrap; justify-content: center; }
  .ticket-form :deep(.el-form-item__label) { width: 88px !important; }
}
</style>
