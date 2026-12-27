<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { get, patch, post } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { t } from '@/i18n';
import { PROSPECT_STATUS, PROSPECT_STATUS_TYPE } from '@/utils/format';
import ScrollTable from '@/components/ScrollTable.vue';
import { QUIZ_ITEMS } from '@/constants/quiz';

const auth = useAuthStore();
const tableRef = ref(null);
const filters = reactive({ keyword: '', status: '', owner_user_id: '', level_id: '' });
const owners = ref([]);
const levels = ref([]);

const STATUS_OPTIONS = [
  { value: 'in_progress', label: '进行中' },
  { value: 'quoted', label: '已报价' },
  { value: 'negotiating', label: '谈判中' },
  { value: 'won', label: '已成交' },
  { value: 'lost', label: '已流失' },
  { value: 'on_hold', label: '暂缓' },
];
const EDIT_STATUS_OPTIONS = STATUS_OPTIONS.filter((item) => !['won', 'lost'].includes(item.value));

const dialog = ref(false);
const editingId = ref(null);
const saving = ref(false);
const form = ref({});

// 商机问卷：更新问卷即重算商机等级
const quizDialog = ref(false);
const quizSaving = ref(false);
const quizTarget = ref(null);
const quizForm = reactive({
  quiz_willingness: null,
  quiz_requirement: null,
  quiz_budget: null,
  quiz_timeline: null,
  quiz_authority: null,
});
const quizAnswered = computed(() => QUIZ_ITEMS.every((item) => quizForm[item.key] !== null
  && quizForm[item.key] !== undefined && quizForm[item.key] !== ''));
const quizTotal = computed(() => QUIZ_ITEMS.reduce(
  (sum, item) => sum + (Number(quizForm[item.key]) || 0), 0,
));

function openQuiz(row) {
  quizTarget.value = row;
  for (const item of QUIZ_ITEMS) {
    quizForm[item.key] = row[item.key] ?? null;
  }
  quizDialog.value = true;
}

async function saveQuiz() {
  if (!quizAnswered.value) return ElMessage.warning(t('请完成全部 5 个问卷问题'));
  quizSaving.value = true;
  try {
    const payload = { ...quizForm };
    const updated = await patch(`/project/prospects/${quizTarget.value.id}/quiz`, payload);
    ElMessage.success(t('问卷已更新，商机等级：{level}', { level: updated.level_name || t('未评级') }));
    quizDialog.value = false;
    await load();
  } catch (error) {
    ElMessage.error(
      error.code === 'prospect_quiz_required'
        ? t('请完成全部 5 个问卷问题')
        : (error.message || t('保存失败')),
    );
  } finally {
    quizSaving.value = false;
  }
}

const statusLabel = (value) => t(PROSPECT_STATUS[value] || value || '-');
const statusType = (value) => PROSPECT_STATUS_TYPE[value] || 'info';
// 同店可读；店员仅本人名下可写
const canWrite = (row) => auth.isAdmin || auth.role === 'store_manager'
  || (auth.role === 'store_clerk' && Number(row.owner_user_id) === Number(auth.user?.id));
const canAssignOwner = auth.isAdmin || auth.role === 'store_manager';
const ownersForStore = (storeId) => owners.value.filter(
  (owner) => !storeId || Number(owner.store_id) === Number(storeId),
);

// 商机移交：默认 admin/店长可调用，其他角色由后端权限页按权限码授权
const PROSPECT_TRANSFER_PERMISSION = 'api:POST /pv/api/erp/project/prospects/:id/transfer';
const canTransfer = computed(() => auth.isAdmin || auth.role === 'store_manager'
  || auth.canApi(PROSPECT_TRANSFER_PERMISSION));
const TRANSFER_ERROR_TEXT = {
  transfer_forbidden: '无移交权限',
  store_forbidden: '不能跨门店移交',
  transfer_same_owner: '目标归属人与当前归属人相同',
  transfer_request_pending: '已有待审批的移交申请，请勿重复提交',
  transfer_target_not_found: '移交目标用户不存在',
  invalid_transfer_target: '移交目标无效（需为本店在职销售）',
};

const transferDialog = ref(false);
const transferSaving = ref(false);
const transferTarget = ref(null);
const transferForm = reactive({ to_user_id: null, reason: '' });

function openTransfer(row) {
  transferTarget.value = row;
  transferForm.to_user_id = null;
  transferForm.reason = '';
  transferDialog.value = true;
}

async function submitTransfer() {
  const row = transferTarget.value;
  if (!row) return;
  if (!transferForm.to_user_id) return ElMessage.warning(t('请选择新的负责人'));
  if (Number(transferForm.to_user_id) === Number(row.owner_user_id || 0)) {
    return ElMessage.warning(t('请选择新的负责人'));
  }
  transferSaving.value = true;
  try {
    const result = await post(`/project/prospects/${row.id}/transfer`, {
      to_user_id: transferForm.to_user_id,
      reason: transferForm.reason || undefined,
    });
    transferDialog.value = false;
    if (result?.approval_required) {
      ElMessage.warning(result.message || t('该移交需系统管理员审批'));
    } else {
      ElMessage.success(t('移交成功'));
    }
    await load();
  } catch (error) {
    ElMessage.error(TRANSFER_ERROR_TEXT[error.code] || error.message || t('移交失败'));
  } finally {
    transferSaving.value = false;
  }
}

function fetchPage({ page, page_size, sort_by, sort_order }) {
  const params = new URLSearchParams({ page, page_size, keyword: filters.keyword });
  if (filters.status) params.set('status', filters.status);
  if (filters.owner_user_id) params.set('owner_user_id', filters.owner_user_id);
  if (filters.level_id) params.set('level_id', filters.level_id);
  if (sort_by && sort_order) { params.set('sort_by', sort_by); params.set('sort_order', sort_order); }
  return get(`/project/prospects?${params.toString()}`);
}

function load() { tableRef.value?.reload(); }

function openEdit(row) {
  editingId.value = row.id;
  form.value = {
    name: row.name || '',
    phone: row.phone || '',
    email: row.email || '',
    expected_amount: Number(row.expected_amount) || 0,
    expected_close_date: row.expected_close_date || null,
    quoted_amount: Number(row.quoted_amount) || 0,
    status: !auth.isAdmin && row.status === 'lost' ? 'negotiating' : row.status,
    owner_user_id: row.owner_user_id ?? null,
  };
  dialog.value = true;
}

async function save() {
  if (!String(form.value.name || '').trim()) return ElMessage.warning(t('请填写姓名'));
  saving.value = true;
  try {
    const payload = { ...form.value };
    if (!canAssignOwner || !payload.owner_user_id) delete payload.owner_user_id;
    const result = await patch(`/project/prospects/${editingId.value}`, payload);
    dialog.value = false;
    // 店长在编辑弹窗把销售名下商机改成自己 → 后端转系统管理员审批，归属暂不变
    if (result?.approval_required) {
      ElMessage.warning(result.message || t('该移交需系统管理员审批，通过后归属才会变更'));
    } else {
      ElMessage.success(t('已保存'));
    }
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('保存失败'));
  } finally {
    saving.value = false;
  }
}

function notifyWinWarnings(warnings) {
  if (!Array.isArray(warnings)) return;
  warnings.forEach((w) => {
    if (w.code === 'win_without_order') {
      ElMessage.warning(t('该商机没有关联有效销售订单；正常流程由订单确认自动赢单，请核对是否需要补开订单。'));
    } else if (w.code === 'won_amount_differs_from_order') {
      ElMessage.warning(t('赢单金额 {won} 与订单 {order_no} 金额 {order_amount} 不一致，请核对。', {
        won: w.won_amount, order_no: w.order_no, order_amount: w.order_amount,
      }));
    }
  });
}

async function win(row) {
  try {
    await ElMessageBox.confirm(
      t('确认商机「{name}」已成交？成交后将自动转为客户。', { name: row.name }),
      t('商机成交'),
      { confirmButtonText: t('确认成交'), cancelButtonText: t('取消'), type: 'success' },
    );
  } catch { return; }
  try {
    const result = await post(`/project/prospects/${row.id}/win`, {});
    ElMessage.success(t('已成交并转为客户 {code}', { code: result.customer_code || '-' }));
    notifyWinWarnings(result.warnings);
    await load();
  } catch (error) {
    ElMessage.error(
      error.code === 'prospect_already_won' ? t('该商机已成交') : (error.message || t('操作失败')),
    );
  }
}

async function markStatus(row, status) {
  const label = status === 'lost' ? t('流失原因') : t('暂缓原因');
  let reason;
  try {
    const result = await ElMessageBox.prompt(label, status === 'lost' ? t('标记流失') : t('标记暂缓'), {
      confirmButtonText: t('确认'), cancelButtonText: t('取消'), inputType: 'textarea',
    });
    reason = result.value;
  } catch { return; }
  try {
    const payload = { status };
    if (status === 'lost') payload.lost_reason = reason;
    else payload.on_hold_reason = reason;
    const result = await patch(`/project/prospects/${row.id}`, payload);
    if (result?.loss_approval_required) {
      ElMessage.success(t('商机流失申请已提交，等待店长审批'));
    } else {
      ElMessage.success(t('已保存'));
    }
    await load();
  } catch (error) {
    ElMessage.error(error.message || t('操作失败'));
  }
}

onMounted(async () => {
  const [ownerData, levelData] = await Promise.all([
    get('/project/leads/owners'),
    get('/project/prospect-levels/options'),
  ]);
  owners.value = ownerData.items || [];
  levels.value = levelData.items || [];
});
</script>

<template>
  <div class="page">
    <div class="page-header">
      <div class="page-title">{{ $t('商机管理') }}</div>
    </div>

    <div class="filters">
      <el-input
        v-model="filters.keyword"
        :placeholder="$t('商机号 / 姓名 / 电话')"
        clearable style="width:240px" @keyup.enter="load"
      />
      <el-select v-model="filters.status" clearable style="width:140px" :placeholder="$t('状态')" @change="load">
        <el-option v-for="item in STATUS_OPTIONS" :key="item.value" :value="item.value" :label="$t(item.label)" />
      </el-select>
      <el-select v-model="filters.owner_user_id" clearable filterable style="width:170px"
        :placeholder="$t('负责人')" @change="load">
        <el-option v-for="owner in owners" :key="owner.id" :value="owner.id" :label="owner.name" />
      </el-select>
      <el-select v-model="filters.level_id" clearable style="width:150px"
        :placeholder="$t('商机等级')" @change="load">
        <el-option v-for="level in levels" :key="level.id" :value="level.id" :label="level.name" />
      </el-select>
      <el-button @click="load">{{ $t('查询') }}</el-button>
      <span class="level-hint">{{ $t('默认隐藏已流失商机，可在状态筛选中选择「已流失」单独查询；店员提交流失需店长审批') }}</span>
    </div>

    <ScrollTable ref="tableRef" :loader="fetchPage" height="calc(100vh - 300px)">
      <el-table-column prop="prospect_no" :label="$t('商机号')" width="140" sortable="custom" />
      <el-table-column prop="name" :label="$t('姓名')" width="130" sortable="custom" />
      <el-table-column prop="phone" :label="$t('电话')" width="150" />
      <el-table-column prop="status" :label="$t('状态')" width="110" sortable="custom">
        <template #default="{ row }">
          <el-tag size="small" :type="statusType(row.status)">{{ statusLabel(row.status) }}</el-tag>
        </template>
      </el-table-column>
      <el-table-column prop="level_name" :label="$t('商机等级')" width="150" sortable="custom">
        <template #default="{ row }">
          <el-tag v-if="row.level_name" size="small" type="success">{{ row.level_name }}</el-tag>
          <span v-else>-</span>
          <span v-if="row.level_score !== null && row.level_score !== undefined" class="level-score">
            {{ row.level_score }}{{ $t('分') }}
          </span>
        </template>
      </el-table-column>
      <el-table-column prop="expected_amount" :label="$t('预计金额')" width="120" align="right" sortable="custom">
        <template #default="{ row }">{{ Number(row.expected_amount || 0).toFixed(2) }}</template>
      </el-table-column>
      <el-table-column prop="expected_close_date" :label="$t('预计成交')" width="115" sortable="custom">
        <template #default="{ row }">{{ row.expected_close_date || '-' }}</template>
      </el-table-column>
      <el-table-column prop="quoted_amount" :label="$t('报价金额')" width="120" align="right" sortable="custom">
        <template #default="{ row }">{{ Number(row.quoted_amount || 0).toFixed(2) }}</template>
      </el-table-column>
      <el-table-column prop="won_amount" :label="$t('成交金额')" width="120" align="right" sortable="custom">
        <template #default="{ row }">{{ Number(row.won_amount || 0).toFixed(2) }}</template>
      </el-table-column>
      <el-table-column prop="owner_user_name" :label="$t('负责人')" width="120" sortable="custom" />
      <el-table-column prop="lead_no" :label="$t('来源线索')" width="140" />
      <el-table-column prop="customer_code" :label="$t('关联客户')" width="120" />
      <el-table-column prop="store_name" :label="$t('门店')" min-width="120" />
      <el-table-column prop="created_at" :label="$t('创建时间')" min-width="160" sortable="custom" />
      <el-table-column :label="$t('操作')" width="360" class-name="col-actions" fixed="right">
        <template #default="{ row }">
          <el-button v-if="auth.isAdmin || (canWrite(row) && !['won', 'lost'].includes(row.status))"
            size="small" text type="primary" @click="openEdit(row)">{{ $t('编辑') }}</el-button>
          <el-button v-if="canTransfer && row.status !== 'lost'"
            size="small" text type="warning" @click="openTransfer(row)">{{ $t('移交') }}</el-button>
          <el-button v-if="canWrite(row)" size="small" text @click="openQuiz(row)">{{ $t('问卷') }}</el-button>
          <el-button v-if="canWrite(row) && !['won', 'lost', 'on_hold'].includes(row.status)"
            size="small" text type="success" @click="win(row)">{{ $t('成交') }}</el-button>
          <el-button v-if="canWrite(row) && !['won', 'lost'].includes(row.status)"
            size="small" text type="warning" @click="markStatus(row, 'on_hold')">{{ $t('暂缓') }}</el-button>
          <el-button v-if="canWrite(row) && !['won', 'lost'].includes(row.status) && !row.pending_loss_request_id"
            size="small" text type="danger" @click="markStatus(row, 'lost')">{{ $t('流失') }}</el-button>
          <el-tag v-if="row.pending_loss_request_id" size="small" type="warning">{{ $t('流失审批中') }}</el-tag>
        </template>
      </el-table-column>
    </ScrollTable>

    <el-dialog v-model="dialog" :title="$t('编辑商机')" width="560px">
      <el-form label-position="top">
        <el-form-item :label="$t('姓名')" required>
          <el-input v-model="form.name" maxlength="120" />
        </el-form-item>
        <el-form-item :label="$t('电话')">
          <el-input v-model="form.phone" maxlength="40" />
        </el-form-item>
        <el-form-item :label="$t('邮箱')">
          <el-input v-model="form.email" maxlength="120" />
        </el-form-item>
        <el-form-item :label="$t('预计金额')">
          <el-input-number v-model="form.expected_amount" :min="0" :precision="2" style="width:100%" />
        </el-form-item>
        <el-form-item :label="$t('预计成交日期')">
          <el-date-picker v-model="form.expected_close_date" type="date" value-format="YYYY-MM-DD"
            style="width:100%" :placeholder="$t('选择预计成交日期')" clearable />
        </el-form-item>
        <el-form-item :label="$t('报价金额')">
          <el-input-number v-model="form.quoted_amount" :min="0" :precision="2" style="width:100%" />
        </el-form-item>
        <el-form-item :label="$t('状态')">
          <el-select v-model="form.status" style="width:100%">
            <el-option v-for="item in (auth.isAdmin ? STATUS_OPTIONS : EDIT_STATUS_OPTIONS)" :key="item.value"
              :value="item.value" :label="$t(item.label)" />
          </el-select>
        </el-form-item>
        <el-form-item v-if="canAssignOwner" :label="$t('负责人')">
          <el-select v-model="form.owner_user_id" clearable filterable style="width:100%"
            :placeholder="$t('请选择负责人')">
            <el-option
              v-for="owner in owners" :key="owner.id" :value="owner.id"
              :label="owner.store_name ? `${owner.name}（${owner.store_name}）` : owner.name"
            />
          </el-select>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="saving" @click="save">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>

    <!-- 商机负责人移交：店长把销售名下商机移交给本人时转 admin 审批 -->
    <el-dialog v-model="transferDialog" :title="$t('移交商机')" width="min(520px, 92vw)">
      <el-alert :title="$t('商机负责人负责跟进，移交后由新负责人继续 follow-up')" type="info" :closable="false" show-icon />
      <el-form label-position="top" style="margin-top:16px">
        <el-form-item :label="$t('当前负责人')">
          <el-input :model-value="transferTarget?.owner_user_name || '-'" disabled />
        </el-form-item>
        <el-form-item :label="$t('新负责人')" required>
          <el-select v-model="transferForm.to_user_id" filterable style="width:100%"
            :placeholder="$t('请选择同店新的负责人')">
            <el-option v-for="owner in ownersForStore(transferTarget?.store_id)" :key="owner.id" :value="owner.id"
              :label="owner.store_name ? `${owner.name}（${owner.store_name}）` : owner.name" />
          </el-select>
        </el-form-item>
        <el-form-item :label="$t('移交原因')">
          <el-input v-model="transferForm.reason" type="textarea" :rows="3" maxlength="500" show-word-limit
            :placeholder="$t('选填，最多 500 字')" />
        </el-form-item>
      </el-form>
      <template #footer>
        <div class="transfer-dialog-footer">
          <el-button @click="transferDialog = false">{{ $t('取消') }}</el-button>
          <el-button type="primary" :loading="transferSaving" @click="submitTransfer">{{ $t('确认移交') }}</el-button>
        </div>
      </template>
    </el-dialog>

    <!-- 商机问卷：更新后自动重算商机等级 -->
    <el-dialog v-model="quizDialog" :title="$t('更新商机问卷')" width="720px">
      <p class="muted" style="margin-top:0">
        {{ $t('问卷总分决定商机等级，修改后保存即重算。') }}
      </p>
      <div class="quiz-list">
        <div v-for="(item, index) in QUIZ_ITEMS" :key="item.key" class="quiz-item">
          <div class="quiz-question">{{ index + 1 }}. {{ $t(item.label) }}</div>
          <el-radio-group v-model="quizForm[item.key]" style="display:flex; flex-direction:column; align-items:flex-start; gap:2px">
            <el-radio v-for="option in item.options" :key="option.value" :value="option.value">
              {{ $t(option.label) }}
            </el-radio>
          </el-radio-group>
        </div>
        <div class="quiz-total">
          {{ $t('问卷总分') }}：<strong>{{ quizAnswered ? quizTotal : '-' }}</strong> / 100
        </div>
      </div>
      <template #footer>
        <el-button @click="quizDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="quizSaving" @click="saveQuiz">{{ $t('保存问卷') }}</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.page-header { display: flex; align-items: center; justify-content: space-between; }
.level-score { margin-left: 6px; color: var(--el-text-color-secondary); font-size: 12px; }
.level-hint { margin-left: 8px; color: var(--el-text-color-secondary); font-size: 12px; }
.quiz-list { display: flex; flex-direction: column; gap: 14px; }
.quiz-item { padding-bottom: 10px; border-bottom: 1px dashed var(--el-border-color-lighter); }
.quiz-question { font-weight: 600; margin-bottom: 6px; }
.quiz-total { color: var(--el-text-color-regular); }

@media (max-width: 768px) {
  .transfer-dialog-footer { display: flex; gap: 8px; }
  .transfer-dialog-footer .el-button { flex: 1; margin-left: 0; min-height: 42px; }
}
</style>
