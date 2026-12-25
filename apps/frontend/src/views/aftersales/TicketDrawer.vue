<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { get, patch, post } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { t } from '@/i18n';

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  ticketId: { type: [Number, String], default: null },
});
const emit = defineEmits(['update:modelValue', 'changed']);

const auth = useAuthStore();

const loading = ref(false);
const detail = ref(null);
const tasks = ref([]);
const sla = ref(null);
const storeName = ref('');

const STATUS_TAG = { open: '', in_progress: 'warning', resolved: 'success', closed: 'info' };
const STATUS_LABEL = { open: '待处理', in_progress: '处理中', resolved: '已解决', closed: '已关闭' };
const PRIORITY_TAG = { urgent: 'danger', high: 'warning', normal: 'info', low: '' };
const PRIORITY_LABEL = { urgent: '紧急', high: '高', normal: '普通', low: '低' };
const TASK_STATUS_TAG = { todo: 'info', doing: 'warning', done: 'success', cancelled: '' };
const TASK_STATUS_LABEL = { todo: '待办', doing: '进行中', done: '已完成', cancelled: '已取消' };
const TASK_STATUS_OPTIONS = [
  { value: 'todo', label: '待办' },
  { value: 'doing', label: '进行中' },
  { value: 'done', label: '已完成' },
  { value: 'cancelled', label: '已取消' },
];

const ticket = computed(() => detail.value || {});

/** 工单状态/任务管理权限：admin、本店店长（或 owner 快照本人）。 */
const canManage = computed(() => {
  const tk = detail.value;
  if (!tk || !auth.user) return false;
  if (auth.isAdmin) return true;
  if (Number(tk.owner_user_id) === Number(auth.user.id)) return true;
  return auth.user.role === 'store_manager' && Number(auth.user.store_id) === Number(tk.store_id);
});

function canEditTask(task) {
  if (canManage.value) return true;
  return !!auth.user && Number(task.assignee_user_id) === Number(auth.user.id);
}

function toDate(value) {
  if (!value) return null;
  if (value instanceof Date) return value;
  const d = new Date(typeof value === 'string' ? value.replace(' ', 'T') : value);
  return Number.isNaN(d.getTime()) ? null : d;
}
function fmtDateTime(value) {
  const d = toDate(value);
  if (!d) return value ? String(value) : '-';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function isPast(value) {
  const d = toDate(value);
  return !!d && d.getTime() < Date.now();
}

const resolveOverdue = computed(() => {
  const tk = detail.value;
  return !!tk && !['resolved', 'closed'].includes(tk.status) && isPast(tk.resolve_due_at);
});
const responseOverdue = computed(() => {
  const tk = detail.value;
  return !!tk && !tk.first_responded_at && isPast(tk.response_due_at);
});

async function load() {
  if (!props.ticketId) return;
  loading.value = true;
  try {
    const data = await get(`/aftersales/tickets/${props.ticketId}`);
    detail.value = data.ticket;
    tasks.value = data.tasks || [];
    sla.value = data.sla || null;
    storeName.value = data.store_name || '';
  } catch (error) {
    ElMessage.error(error.message || t('加载失败'));
  } finally {
    loading.value = false;
  }
}

watch(
  () => [props.modelValue, props.ticketId],
  ([visible, id]) => {
    if (visible && id) load();
  },
  { immediate: true }
);

/* ------------------------------ 状态流转 ------------------------------ */
async function changeStatus(status, confirmMessage) {
  try {
    if (confirmMessage) {
      await ElMessageBox.confirm(confirmMessage, t('提示'), {
        type: 'warning',
        confirmButtonText: t('确定'),
        cancelButtonText: t('取消'),
      });
    }
    await patch(`/aftersales/tickets/${props.ticketId}`, { status });
    ElMessage.success(t('状态已更新'));
    await load();
    emit('changed');
  } catch (error) {
    if (error === 'cancel' || error?.message === 'cancel') return;
    ElMessage.error(error.message || t('操作失败'));
  }
}

function startWork() {
  return changeStatus('in_progress');
}
function resolveTicket() {
  return changeStatus('resolved', t('确认将该工单标记为已解决？'));
}
function closeTicket() {
  return changeStatus('closed', t('确认关闭该工单？关闭后可重新打开。'));
}
function reopenTicket() {
  // closed/in_progress/resolved 均可重开（后端支持任意合法状态 PATCH，closed→open 已验证）
  return changeStatus('open', t('确认重新打开该工单？'));
}

/* ------------------------------- 任务操作 ------------------------------ */
async function onTaskStatus(task, status) {
  const previous = task.status;
  task.status = status;
  try {
    await patch(`/aftersales/ticket-tasks/${task.id}`, { status });
    ElMessage.success(t('任务状态已更新'));
    await load();
    emit('changed');
  } catch (error) {
    task.status = previous;
    ElMessage.error(error.message || t('操作失败'));
  }
}

const taskDialogVisible = ref(false);
const taskSaving = ref(false);
const ownerOptions = ref([]);
const taskForm = reactive({ title: '', assignee_user_id: null, due_at: '', description: '' });

const OWNER_ROLE_LABEL = {
  admin: '管理员',
  store_manager: '店长',
  store_clerk: '销售店员',
  electrical_engineer: '电气工程师',
  structural_engineer: '结构工程师',
  construction_captain: '施工队长',
};
function ownerLabel(u) {
  const roleText = OWNER_ROLE_LABEL[u.role] ? t(OWNER_ROLE_LABEL[u.role]) : (u.role || '');
  return roleText ? `${u.name}（${roleText}）` : u.name;
}

async function loadOwners() {
  // 任务 Owner 既可以是店长/店员，也可以是负责本店的结构/电气工程师、施工队长：
  // 合并销售负责人接口与售后工程师接口，按工单门店相关度排序。
  const [salesResult, engineerResult] = await Promise.allSettled([
    get('/project/leads/owners'),
    get('/aftersales/engineers'),
  ]);
  const merged = [];
  const seen = new Set();
  const pushUser = (u, fallbackRole) => {
    const id = Number(u.id);
    if (!id || seen.has(id)) return;
    seen.add(id);
    merged.push({
      id,
      name: u.name,
      role: u.role || fallbackRole || '',
      store_id: u.store_id != null ? Number(u.store_id) : null,
      store_ids: Array.isArray(u.store_ids) ? u.store_ids.map(Number) : null,
    });
  };
  if (salesResult.status === 'fulfilled') {
    (salesResult.value.items || []).forEach((u) => pushUser(u));
  }
  if (engineerResult.status === 'fulfilled') {
    (engineerResult.value.items || []).forEach((u) => pushUser(u));
  }
  if (!merged.length && auth.isAdmin) {
    // 两个业务接口都不可用时，admin 回退到全量账号接口
    try {
      const data = await get('/auth/users?page_size=200');
      (data.items || []).forEach((u) => pushUser(u));
    } catch {
      /* 保留空列表，后端会校验 assignee */
    }
  }
  const sid = Number(ticket.value.store_id || 0);
  const relatedScore = (u) => {
    if (!sid) return 0;
    if (Number(u.store_id) === sid) return 2;
    if (Array.isArray(u.store_ids) && u.store_ids.includes(sid)) return 1;
    return 0;
  };
  merged.sort((a, b) => relatedScore(b) - relatedScore(a) || a.id - b.id);
  ownerOptions.value = merged;
}

async function openTaskDialog() {
  Object.assign(taskForm, { title: '', assignee_user_id: null, due_at: '', description: '' });
  taskDialogVisible.value = true;
  await loadOwners();
}

async function submitTask() {
  if (!String(taskForm.title || '').trim()) return ElMessage.warning(t('请填写任务标题'));
  taskSaving.value = true;
  try {
    const assigneeId = taskForm.assignee_user_id ? Number(taskForm.assignee_user_id) : null;
    await post(`/aftersales/tickets/${props.ticketId}/tasks`, {
      title: taskForm.title,
      description: taskForm.description || null,
      assignee_user_id: assigneeId,
      due_at: taskForm.due_at || null,
    });
    ElMessage.success(t('任务已创建'));
    taskDialogVisible.value = false;
    await load();
    emit('changed');
  } catch (error) {
    ElMessage.error(error.message || t('创建失败'));
  } finally {
    taskSaving.value = false;
  }
}
</script>

<template>
  <el-drawer
    :model-value="modelValue"
    :title="$t('工单详情')"
    direction="rtl"
    size="min(560px, 96vw)"
    @update:model-value="(v) => emit('update:modelValue', v)"
  >
    <div v-loading="loading" class="ticket-drawer-body">
      <template v-if="detail">
        <!-- 头部：单号 + 状态 + 优先级 -->
        <div class="ticket-head">
          <span class="ticket-no">{{ ticket.ticket_no }}</span>
          <el-tag size="small" :type="STATUS_TAG[ticket.status] || 'info'">
            {{ $t(STATUS_LABEL[ticket.status] || ticket.status) }}
          </el-tag>
          <el-tag size="small" :type="PRIORITY_TAG[ticket.priority] || 'info'">
            {{ $t(PRIORITY_LABEL[ticket.priority] || ticket.priority) }}
          </el-tag>
        </div>

        <!-- SLA 信息 -->
        <div class="sla-box">
          <el-alert
            v-if="resolveOverdue"
            :title="$t('解决时限已超时')"
            type="error"
            show-icon
            :closable="false"
            class="sla-alert"
          />
          <el-alert
            v-if="responseOverdue"
            :title="$t('响应时限已超时')"
            type="error"
            show-icon
            :closable="false"
            class="sla-alert"
          />
          <div class="sla-grid">
            <div class="sla-item">
              <span class="sla-label">{{ $t('首次响应截止') }}</span>
              <span>{{ fmtDateTime(ticket.response_due_at) }}</span>
            </div>
            <div class="sla-item">
              <span class="sla-label">{{ $t('解决截止') }}</span>
              <span :class="{ 'sla-overdue': resolveOverdue }">{{ fmtDateTime(ticket.resolve_due_at) }}</span>
            </div>
            <div v-if="sla" class="sla-item">
              <span class="sla-label">{{ $t('SLA 规则') }}</span>
              <span>{{ sla.name }}</span>
            </div>
          </div>
        </div>

        <!-- 状态操作 -->
        <div v-if="canManage" class="status-actions">
          <el-button v-if="ticket.status === 'open'" type="primary" size="small" @click="startWork">
            {{ $t('开始处理') }}
          </el-button>
          <el-button v-if="ticket.status === 'in_progress'" type="success" size="small" @click="resolveTicket">
            {{ $t('标记解决') }}
          </el-button>
          <el-button v-if="ticket.status === 'resolved'" type="primary" size="small" @click="closeTicket">
            {{ $t('关闭工单') }}
          </el-button>
          <el-button
            v-if="['in_progress', 'resolved', 'closed'].includes(ticket.status)"
            size="small"
            :type="ticket.status === 'closed' ? 'warning' : 'default'"
            @click="reopenTicket"
          >
            {{ $t('重新打开') }}
          </el-button>
        </div>

        <!-- 工单描述信息 -->
        <el-descriptions :column="1" border size="small" class="ticket-desc">
          <el-descriptions-item :label="$t('标题')">{{ ticket.title }}</el-descriptions-item>
          <el-descriptions-item :label="$t('分类')">{{ ticket.category || '-' }}</el-descriptions-item>
          <el-descriptions-item :label="$t('门店')">{{ storeName || ticket.store_id }}</el-descriptions-item>
          <el-descriptions-item :label="$t('来源订单')">
            {{ ticket.order_no || $t('直接绑定门店') }}
          </el-descriptions-item>
          <el-descriptions-item :label="$t('客户姓名')">{{ ticket.customer_name || '-' }}</el-descriptions-item>
          <el-descriptions-item :label="$t('客户电话')">{{ ticket.customer_phone || '-' }}</el-descriptions-item>
          <el-descriptions-item :label="$t('负责人')">{{ ticket.owner_name || '-' }}</el-descriptions-item>
          <el-descriptions-item :label="$t('创建人')">{{ ticket.creator_name || '-' }}</el-descriptions-item>
          <el-descriptions-item :label="$t('创建时间')">{{ fmtDateTime(ticket.created_at) }}</el-descriptions-item>
          <el-descriptions-item :label="$t('描述')">{{ ticket.description || '-' }}</el-descriptions-item>
        </el-descriptions>

        <!-- 任务区 -->
        <div class="tasks-head">
          <span class="section-title">{{ $t('工单任务') }}（{{ tasks.length }}）</span>
          <el-button v-if="canManage" type="primary" size="small" @click="openTaskDialog">
            {{ $t('新建任务') }}
          </el-button>
        </div>

        <div v-if="!tasks.length" class="muted tasks-empty">{{ $t('暂无任务') }}</div>

        <div v-for="task in tasks" :key="task.id" class="task-card">
          <div class="task-top">
            <span class="task-title">{{ task.title }}</span>
            <el-tag size="small" :type="TASK_STATUS_TAG[task.status] || 'info'">
              {{ $t(TASK_STATUS_LABEL[task.status] || task.status) }}
            </el-tag>
          </div>
          <div v-if="task.description" class="task-desc">{{ task.description }}</div>
          <div class="task-meta">
            <span>{{ $t('负责人') }}：{{ task.assignee_name || '-' }}</span>
            <span>{{ $t('截止') }}：{{ fmtDateTime(task.due_at) }}</span>
            <span v-if="task.completed_at">{{ $t('完成时间') }}：{{ fmtDateTime(task.completed_at) }}</span>
          </div>
          <div v-if="canEditTask(task)" class="task-foot">
            <el-select
              :model-value="task.status"
              size="small"
              style="width: 132px"
              @update:model-value="(v) => onTaskStatus(task, v)"
            >
              <el-option v-for="s in TASK_STATUS_OPTIONS" :key="s.value" :label="$t(s.label)" :value="s.value" />
            </el-select>
          </div>
        </div>
      </template>
    </div>

    <!-- 新建任务 -->
    <el-dialog
      v-model="taskDialogVisible"
      :title="$t('新建任务')"
      width="min(480px, 92vw)"
      append-to-body
      destroy-on-close
    >
      <el-form label-width="92px">
        <el-form-item :label="$t('任务标题')" required>
          <el-input v-model="taskForm.title" maxlength="200" />
        </el-form-item>
        <el-form-item :label="$t('负责人')">
          <el-select v-model="taskForm.assignee_user_id" filterable clearable style="width: 100%">
            <el-option v-for="u in ownerOptions" :key="u.id" :label="ownerLabel(u)" :value="u.id" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('截止时间')">
          <el-date-picker
            v-model="taskForm.due_at"
            type="datetime"
            value-format="YYYY-MM-DD HH:mm:ss"
            style="width: 100%"
          />
        </el-form-item>
        <el-form-item :label="$t('描述')">
          <el-input v-model="taskForm.description" type="textarea" :rows="3" maxlength="5000" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="taskDialogVisible = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="taskSaving" @click="submitTask">{{ $t('提交') }}</el-button>
      </template>
    </el-dialog>
  </el-drawer>
</template>

<style scoped>
.ticket-drawer-body { padding: 0 4px; }
.ticket-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; }
.ticket-no { font-size: 16px; font-weight: 700; }
.sla-box { background: #f7f9fc; border-radius: 8px; padding: 10px 12px; margin-bottom: 12px; }
.sla-alert { margin-bottom: 8px; }
.sla-alert:last-child { margin-bottom: 0; }
.sla-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 6px 16px; }
.sla-item { display: flex; flex-direction: column; font-size: 13px; color: #303133; }
.sla-label { color: #909399; font-size: 12px; }
.sla-overdue { color: #f56c6c; font-weight: 600; }
.status-actions { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 12px; }
.ticket-desc { margin-bottom: 16px; }
.tasks-head { display: flex; align-items: center; justify-content: space-between; margin: 4px 0 10px; }
.section-title { font-size: 15px; font-weight: 600; }
.tasks-empty { padding: 8px 0 16px; }
.task-card { border: 1px solid #ebeef5; border-radius: 8px; padding: 10px 12px; margin-bottom: 10px; }
.task-top { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.task-title { font-weight: 600; font-size: 14px; }
.task-desc { color: #606266; font-size: 13px; margin: 6px 0; white-space: pre-wrap; }
.task-meta { display: flex; flex-direction: column; gap: 2px; color: #909399; font-size: 12px; margin: 6px 0; }
.task-foot { display: flex; justify-content: flex-end; margin-top: 4px; }
</style>
