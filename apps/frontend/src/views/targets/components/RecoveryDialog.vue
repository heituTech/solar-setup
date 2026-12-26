<template>
  <el-dialog
    :model-value="modelValue"
    :title="$t('回收并重分配线索 / 商机 / 订单')"
    width="min(860px, 96vw)"
    destroy-on-close
    @update:model-value="(v) => $emit('update:modelValue', v)"
    @open="loadAll"
  >
    <div v-loading="loading" class="recovery-body">
      <el-alert
        :title="$t('仅可回收未成交 / 未流失且未被财务锁定的对象；已生成正式提成或财务锁定的订单仅展示，不可勾选。')"
        type="info" :closable="false" show-icon class="recovery-tip"
      />

      <div class="receiver-row">
        <el-form label-position="top" class="receiver-form">
          <el-form-item :label="$t('重分配接收销售（同店）')" required>
            <el-select
              v-model="toUserId" filterable :placeholder="$t('选择同门店在职销售')"
              style="width:100%"
            >
              <el-option
                v-for="m in receiverOptions" :key="m.option_key || m.user_id"
                :value="m.user_id"
                :label="`${m.user_name}${Number(m.user_id) === Number(caseItem?.user_id) ? $t('（当前负责人）') : ''}`"
                :disabled="m.disabled || Number(m.user_id) === Number(caseItem?.user_id)"
              />
            </el-select>
          </el-form-item>
          <el-form-item :label="$t('回收原因')" required>
            <el-input
              v-model="reason" type="textarea" :rows="2" maxlength="255" show-word-limit
              :placeholder="$t('请填写绩效回收与重分配原因，将写入审计与案例时间线')"
            />
          </el-form-item>
        </el-form>
      </div>

      <div v-for="group in GROUPS" :key="group.type" class="object-group">
        <div class="object-group__title">
          {{ $t(group.label) }}
          <el-tag size="small" type="info">{{ (objects[group.type] || []).length }}</el-tag>
          <span class="muted selected-count">{{ $t('已选 {n} 项', { n: selected[group.type].length }) }}</span>
        </div>
        <el-table
          :data="objects[group.type] || []" size="small" border max-height="240"
          row-key="id" @selection-change="(rows) => onSelectionChange(group.type, rows)"
        >
          <el-table-column type="selection" width="42" :selectable="canSelect" reserve-selection />
          <el-table-column :label="$t('对象')" min-width="180" show-overflow-tooltip>
            <template #default="{ row }">
              <div class="obj-label">{{ row.label || row.name || row.id }}</div>
              <div class="muted obj-id">#{{ row.id }}</div>
            </template>
          </el-table-column>
          <el-table-column :label="$t('状态')" width="110">
            <template #default="{ row }">
              <el-tag size="small" :type="row.financial_locked ? 'danger' : 'info'">
                {{ row.status || '-' }}
              </el-tag>
            </template>
          </el-table-column>
          <el-table-column :label="$t('金额(USD)')" width="110" align="right">
            <template #default="{ row }">{{ fmtUsd(row.amount) }}</template>
          </el-table-column>
          <el-table-column :label="$t('回收限制')" min-width="160" show-overflow-tooltip>
            <template #default="{ row }">
              <span v-if="row.financial_locked" class="lock-reason">{{ row.lock_reason || $t('财务已锁定，不可回收') }}</span>
              <span v-else class="muted">{{ $t('可回收') }}</span>
            </template>
          </el-table-column>
          <template #empty>
            <span class="muted">{{ $t('暂无可回收对象') }}</span>
          </template>
        </el-table>
      </div>
    </div>

    <template #footer>
      <el-button @click="$emit('update:modelValue', false)">{{ $t('取消') }}</el-button>
      <el-button type="danger" :loading="submitting" @click="submit">
        {{ $t('确认回收并重分配') }}
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { get, post } from '@/api/client';
import { useAuthStore } from '@/stores/auth';
import { t } from '@/i18n';
import { asList, fmtUsd } from '../targetMeta';

const auth = useAuthStore();

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  caseItem: { type: Object, default: () => null },
  storeId: { type: [Number, String], default: null },
});
const emit = defineEmits(['update:modelValue', 'recovered']);

const GROUPS = [
  { type: 'leads', label: '线索' },
  { type: 'prospects', label: '商机' },
  { type: 'orders', label: '订单' },
];

const loading = ref(false);
const submitting = ref(false);
const objects = reactive({ leads: [], prospects: [], orders: [] });
const selected = reactive({ leads: [], prospects: [], orders: [] });
const members = ref([]);
const toUserId = ref(null);
const reason = ref('');

const receiverOptions = computed(() => {
  const options = members.value.map((m) => ({ ...m, option_key: `member-${m.user_id}` }));
  const caseStoreId = Number(props.storeId || props.caseItem?.store_id || 0);
  const currentStoreId = Number(auth.user?.store_id || 0);
  const canSelfTakeover = auth.role === 'store_manager'
    && Number(auth.user?.id || 0) > 0
    && (!caseStoreId || !currentStoreId || caseStoreId === currentStoreId);
  if (canSelfTakeover) {
    options.unshift({
      option_key: 'self-takeover',
      user_id: auth.user.id,
      user_name: `${auth.user.name || t('我')}（${t('回收至我本人，需管理员审批')}）`,
      disabled: false,
    });
  }
  return options;
});

function canSelect(row) {
  return !row.financial_locked;
}

function onSelectionChange(type, rows) {
  selected[type] = rows;
}

async function loadAll() {
  if (!props.caseItem?.id) return;
  loading.value = true;
  try {
    const [recoverable, summary] = await Promise.allSettled([
      get(`/project/performance-cases/${props.caseItem.id}/recoverable-objects`),
      loadMembers(),
    ]);
    if (recoverable.status === 'fulfilled') {
      const data = recoverable.value || {};
      objects.leads = asList(data.leads);
      objects.prospects = asList(data.prospects);
      objects.orders = asList(data.orders);
    } else {
      ElMessage.error(recoverable.reason?.message || t('加载可回收对象失败'));
    }
    if (summary.status === 'rejected') {
      // 成员列表失败不阻断对象展示，接收人可由父级数据补充
      members.value = [];
    }
  } finally {
    loading.value = false;
  }
}

async function loadMembers() {
  const month = props.caseItem?.month || props.caseItem?.target_month || '';
  const sid = props.storeId || props.caseItem?.store_id || '';
  const params = new URLSearchParams();
  if (month) params.set('year_month', month);
  if (sid) params.set('store_id', sid);
  const summary = await get(`/project/monthly-targets/summary?${params.toString()}`);
  members.value = asList(summary?.members);
}

watch(
  () => props.modelValue,
  (visible) => {
    if (visible) {
      toUserId.value = null;
      reason.value = '';
      GROUPS.forEach((g) => { selected[g.type] = []; });
    }
  },
);

async function submit() {
  const chosen = GROUPS
    .map((g) => ({ type: g.type, ids: selected[g.type].map((r) => r.id) }))
    .filter((g) => g.ids.length);
  if (!chosen.length) {
    ElMessage.warning(t('请至少勾选一个可回收对象'));
    return;
  }
  if (!toUserId.value) {
    ElMessage.warning(t('请选择接收销售'));
    return;
  }
  if (!reason.value.trim()) {
    ElMessage.warning(t('请填写回收原因'));
    return;
  }
  submitting.value = true;
  let pendingApproval = false;
  try {
    for (const group of chosen) {
      const res = await post(`/project/performance-cases/${props.caseItem.id}/recover`, {
        object_type: group.type.replace(/s$/, ''), // leads->lead, prospects->prospect, orders->order
        object_ids: group.ids,
        to_user_id: toUserId.value,
        reason: reason.value.trim(),
      });
      if (res?.approval_required || res?.pending_approval) pendingApproval = true;
    }
    ElMessage.success(
      pendingApproval
        ? t('回收申请已提交；回收至店长本人需管理员审批')
        : t('回收重分配已完成'),
    );
    emit('recovered');
    emit('update:modelValue', false);
  } catch (error) {
    ElMessage.error(error.message || t('回收重分配失败'));
  } finally {
    submitting.value = false;
  }
}
</script>

<style scoped>
.recovery-body { min-height: 120px; }
.recovery-tip { margin-bottom: 12px; }
.receiver-form {
  display: grid;
  grid-template-columns: minmax(200px, 1fr) 2fr;
  gap: 0 12px;
}
.object-group { margin-bottom: 14px; }
.object-group__title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 600;
  margin-bottom: 6px;
}
.selected-count { font-weight: 400; font-size: 12px; }
.obj-label { font-weight: 500; }
.obj-id { font-size: 12px; }
.lock-reason { color: var(--el-color-danger); font-size: 12px; }
@media (max-width: 768px) {
  .receiver-form { grid-template-columns: 1fr; }
  .object-group :deep(.el-table) { width: 100% !important; }
}
</style>
