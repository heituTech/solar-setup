<template>
  <div class="perf-panel">
    <div class="filters perf-filters">
      <el-date-picker
        v-model="month" type="month" value-format="YYYY-MM"
        :placeholder="$t('月份')" style="width:150px" @change="loadCases"
      />
      <el-select
        v-if="isAdmin" :model-value="storeId" clearable
        :placeholder="$t('全部门店')" style="width:180px"
        @update:model-value="onStoreInput"
        @change="onFilterChange"
      >
        <el-option v-for="s in stores" :key="s.id" :value="s.id" :label="s.name" />
      </el-select>
      <el-select v-model="scope" style="width:140px" @change="loadCases">
        <el-option value="" :label="$t('全部范围')" />
        <el-option value="personal" :label="$t('个人案例')" />
        <el-option value="store" :label="$t('门店案例')" />
      </el-select>
      <el-button type="primary" :loading="evaluating" @click="evaluate">
        {{ $t('手动评估该月') }}
      </el-button>
      <el-button @click="loadCases">{{ $t('刷新') }}</el-button>
    </div>

    <el-alert
      :title="$t('连续 1 个月未达标进入预警复盘；连续 2 个月进入降级评估；连续 3 个月且帮扶无效后可回收重分配。豁免月份不计数也不清零。')"
      type="info" :closable="false" show-icon class="perf-hint"
    />

    <div v-loading="loading" class="case-table-scroll">
      <el-table :data="cases" size="small" border class="case-table">
        <el-table-column :label="$t('范围')" width="80">
          <template #default="{ row }">
            <el-tag size="small" :type="row.scope === 'store' ? 'warning' : 'primary'">
              {{ scopeLabel(row.scope) }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="$t('人员 / 门店')" min-width="130" show-overflow-tooltip>
          <template #default="{ row }">
            {{ row.scope === 'store' ? (row.store_name || '-') : (row.user_name || row.owner_name || '-') }}
          </template>
        </el-table-column>
        <el-table-column prop="month" :label="$t('月份')" width="90" />
        <el-table-column :label="$t('连续未达标')" width="100" align="center">
          <template #default="{ row }">
            <el-tag size="small" :type="Number(row.consecutive_missed_months) >= 3 ? 'danger' : 'warning'">
              {{ row.consecutive_missed_months ?? 0 }} {{ $t('个月') }}
            </el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="$t('阶段')" width="120">
          <template #default="{ row }">
            <el-tag size="small" :type="stageTagType(row.stage)">{{ stageLabel(row.stage) }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column :label="$t('绩效资格')" min-width="150">
          <template #default="{ row }">
            <el-tooltip
              v-if="rewardOf(row)" :content="rewardReasonText(row)"
              :disabled="!rewardOf(row)?.reason" placement="top"
            >
              <el-tag size="small" :type="rewardOf(row).type">{{ rewardOf(row).text }}</el-tag>
            </el-tooltip>
            <span v-else class="muted">-</span>
          </template>
        </el-table-column>
        <el-table-column :label="$t('最近事件')" min-width="150" show-overflow-tooltip>
          <template #default="{ row }">{{ row.last_event_at || row.updated_at || '-' }}</template>
        </el-table-column>
        <el-table-column :label="$t('操作')" width="210" fixed="right">
          <template #default="{ row }">
            <el-button size="small" text type="primary" @click="openDrawer(row)">{{ $t('跟进 / 时间线') }}</el-button>
            <el-button
              size="small" text type="danger"
              :disabled="row.stage !== 'recovery_ready'"
              @click="openRecovery(row)"
            >
              {{ $t('回收重分配') }}
            </el-button>
          </template>
        </el-table-column>
        <template #empty>
          <el-empty :description="$t('该月份暂无绩效案例，可点击「手动评估该月」生成')" :image-size="70" />
        </template>
      </el-table>
    </div>

    <!-- 案例跟进抽屉：事件时间线 + 复盘/帮扶/备注/帮扶无效 -->
    <el-drawer
      v-model="drawerVisible" :title="$t('绩效案例跟进')"
      size="min(560px, 94vw)" destroy-on-close
    >
      <div v-if="currentCase" class="drawer-body">
        <el-descriptions :column="1" border size="small" class="case-desc">
          <el-descriptions-item :label="$t('对象')">
            {{ currentCase.scope === 'store'
              ? (currentCase.store_name || '-')
              : (currentCase.user_name || currentCase.owner_name || '-') }}
            <el-tag size="small" class="ml8" :type="stageTagType(currentCase.stage)">
              {{ stageLabel(currentCase.stage) }}
            </el-tag>
          </el-descriptions-item>
          <el-descriptions-item :label="$t('月份')">{{ currentCase.month }}</el-descriptions-item>
          <el-descriptions-item :label="$t('连续未达标月数')">
            {{ currentCase.consecutive_missed_months ?? 0 }}
          </el-descriptions-item>
          <el-descriptions-item :label="$t('绩效资格')">
            <template v-if="rewardOf(currentCase)">
              <el-tag size="small" :type="rewardOf(currentCase).type">{{ rewardOf(currentCase).text }}</el-tag>
              <span v-if="rewardOf(currentCase).reason" class="reward-reason">{{ rewardReasonText(currentCase) }}</span>
            </template>
            <span v-else>-</span>
          </el-descriptions-item>
        </el-descriptions>

        <div class="event-form">
          <el-radio-group v-model="eventForm.event_type" size="small" class="event-type-group">
            <el-radio-button value="review">{{ $t('复盘') }}</el-radio-button>
            <el-radio-button value="coaching">{{ $t('帮扶') }}</el-radio-button>
            <el-radio-button value="note">{{ $t('备注') }}</el-radio-button>
          </el-radio-group>
          <el-input
            v-model="eventForm.content" type="textarea" :rows="3" maxlength="500" show-word-limit
            :placeholder="eventPlaceholder"
          />
          <div class="event-actions">
            <el-button type="primary" size="small" :loading="eventSaving" @click="addEvent">
              {{ $t('添加记录') }}
            </el-button>
            <el-button
              type="danger"
              size="small"
              plain
              :disabled="!currentCase || currentCase.stage !== 'assistance'"
              @click="markAssistanceFailed"
            >
              {{ $t('标记帮扶无效') }}
            </el-button>
            <el-button v-if="currentCase.stage !== 'closed'" size="small" @click="closeCase">
              {{ $t('关闭案例') }}
            </el-button>
          </div>
          <div class="muted hint">
            {{ $t('连续未达标满 3 个月且已进入帮扶阶段后，可先添加帮扶记录，再「标记帮扶无效」；进入可回收状态后才能回收重分配。') }}
          </div>
        </div>

        <div v-loading="eventsLoading" class="timeline-wrap">
          <el-timeline v-if="events.length">
            <el-timeline-item
              v-for="ev in events" :key="ev.id || `${ev.event_type}-${ev.created_at}`"
              :timestamp="ev.created_at" placement="top"
              :type="eventTimelineType(ev.event_type)"
            >
              <div class="event-head">
                <el-tag size="small" :type="eventTagType(ev.event_type)">{{ eventTypeLabel(ev.event_type) }}</el-tag>
                <span class="muted event-operator">{{ ev.created_by_name || ev.operator_name || '' }}</span>
              </div>
              <div class="event-content">{{ eventContentText(ev) }}</div>
            </el-timeline-item>
          </el-timeline>
          <el-empty v-else :description="$t('暂无跟进事件')" :image-size="60" />
        </div>
      </div>

      <template #footer>
        <div class="drawer-footer">
          <el-button
            type="danger" :disabled="!currentCase || currentCase.stage !== 'recovery_ready'"
            @click="currentCase && openRecovery(currentCase)"
          >
            {{ $t('回收重分配') }}
          </el-button>
          <el-button @click="drawerVisible = false">{{ $t('关闭') }}</el-button>
        </div>
      </template>
    </el-drawer>

    <RecoveryDialog
      v-model="recoveryVisible"
      :case-item="recoveryCase"
      :store-id="storeId"
      @recovered="onRecovered"
    />
  </div>
</template>

<script setup>
import { computed, nextTick, ref } from 'vue';
import { ElMessage, ElMessageBox } from 'element-plus';
import { get, post } from '@/api/client';
import { t } from '@/i18n';
import RecoveryDialog from './RecoveryDialog.vue';
import {
  asList,
  caseScopeLabel as scopeLabel,
  caseStageLabel as stageLabel,
  caseStageTagType as stageTagType,
  rewardMeta,
} from '../targetMeta';

const props = defineProps({
  stores: { type: Array, default: () => [] },
  storeId: { type: [Number, String], default: null },
  isAdmin: { type: Boolean, default: false },
  month: { type: String, default: '' },
});
const emit = defineEmits(['update:storeId']);

function onStoreInput(value) {
  emit('update:storeId', value);
}
// 等待父级 storeId prop 回流后再按新门店查询，避免同事件内读到旧 prop
async function onFilterChange() {
  await nextTick();
  await loadCases();
}

const currentMonth = new Date().toISOString().slice(0, 7);
const month = ref(props.month || currentMonth);
const scope = ref('');
const loading = ref(false);
const evaluating = ref(false);
const cases = ref([]);

const drawerVisible = ref(false);
const currentCase = ref(null);
const events = ref([]);
const eventsLoading = ref(false);
const eventSaving = ref(false);
const eventForm = ref({ event_type: 'review', content: '' });

const recoveryVisible = ref(false);
const recoveryCase = ref(null);

const eventPlaceholder = computed(() => {
  if (eventForm.value.event_type === 'review') return t('请填写复盘结论：未达标原因、改进动作与跟进计划');
  if (eventForm.value.event_type === 'coaching') return t('请填写帮扶过程：沟通、培训、陪访或资源支持');
  return t('请填写备注内容');
});

function rewardOf(row) {
  return rewardMeta(row?.performance_reward);
}
function rewardText(row) {
  const meta = rewardMeta(row?.performance_reward);
  return meta ? meta.text : '-';
}

function localizeRewardReason(reason) {
  const text = String(reason || '');
  if (!text) return '';
  const missed = text.match(/^连续\s*(\d+)\s*个月未达标，暂不具备绩效奖励资格$/);
  if (missed) {
    return t('连续 {n} 个月未达标，暂不具备绩效奖励资格', { n: missed[1] });
  }
  if (text === 'exempt_from_reward') return t('豁免绩效奖励门槛');
  if (text === 'target_achieved') return t('最近一次评估达标');
  if (text === 'below_target' || text === 'exempt_below_target') return t('暂不具备绩效奖励资格');
  return t(text);
}

function rewardReasonText(row) {
  const meta = rewardOf(row);
  return meta?.reason ? localizeRewardReason(meta.reason) : rewardText(row);
}

function eventContentText(event) {
  const metadata = event?.metadata && typeof event.metadata === 'object' ? event.metadata : {};
  if (event?.event_type === 'monthly_evaluation') {
    return t('{month} 未达标：成交 {actual} / 目标 {target}；连续 {count} 月，阶段 {stage}', {
      month: metadata.month || event.event_month || '',
      actual: metadata.actual ?? '',
      target: metadata.target ?? '',
      count: metadata.consecutive_miss_count ?? '',
      stage: stageLabel(metadata.stage_to || event?.stage_to || metadata.stage),
    });
  }
  if (event?.event_type === 'exempt_neutral') {
    return t('{month} 为豁免/免考核月，连续未达标计数保持 {count}，不生成预警', {
      month: metadata.month || event.event_month || '',
      count: metadata.consecutive_miss_count ?? '',
    });
  }
  return event?.content || event?.note || '-';
}

async function loadCases() {
  loading.value = true;
  try {
    const params = new URLSearchParams();
    if (month.value) params.set('month', month.value);
    if (props.storeId) params.set('store_id', props.storeId);
    if (scope.value) params.set('scope', scope.value);
    const data = await get(`/project/performance-cases?${params.toString()}`);
    cases.value = asList(data);
  } catch (error) {
    ElMessage.error(error.message || t('加载绩效案例失败'));
    cases.value = [];
  } finally {
    loading.value = false;
  }
}

async function evaluate() {
  evaluating.value = true;
  try {
    const body = { month: month.value };
    if (props.storeId) body.store_id = props.storeId;
    const res = await post('/project/performance-cases/evaluate', body);
    ElMessage.success(res?.message || t('月度评估已完成'));
    await loadCases();
  } catch (error) {
    ElMessage.error(error.message || t('手动评估失败'));
  } finally {
    evaluating.value = false;
  }
}

async function openDrawer(row) {
  currentCase.value = row;
  drawerVisible.value = true;
  eventForm.value = { event_type: 'review', content: '' };
  await loadEvents(row);
}

async function loadEvents(row) {
  if (!row?.id) return;
  eventsLoading.value = true;
  try {
    const data = await get(`/project/performance-cases/${row.id}/events`);
    events.value = asList(data?.events ?? data);
  } catch (error) {
    ElMessage.error(error.message || t('加载跟进事件失败'));
    events.value = [];
  } finally {
    eventsLoading.value = false;
  }
}

async function addEvent() {
  const content = eventForm.value.content.trim();
  if (!content) {
    ElMessage.warning(t('请填写记录内容'));
    return;
  }
  if (!currentCase.value?.id) return;
  eventSaving.value = true;
  try {
    await post(`/project/performance-cases/${currentCase.value.id}/events`, {
      event_type: eventForm.value.event_type,
      content,
    });
    ElMessage.success(t('已添加跟进记录'));
    eventForm.value.content = '';
    await Promise.all([loadEvents(currentCase.value), loadCases()]);
    const updated = cases.value.find((c) => c.id === currentCase.value.id);
    if (updated) currentCase.value = updated;
  } catch (error) {
    ElMessage.error(error.message || t('添加记录失败'));
  } finally {
    eventSaving.value = false;
  }
}

async function markAssistanceFailed() {
  if (!currentCase.value?.id) return;
  try {
    await ElMessageBox.confirm(
      t('确认标记该案例「帮扶无效」？标记后案例进入可回收状态，可回收并重分配该销售名下线索、商机与未锁定订单。'),
      t('标记帮扶无效'),
      { confirmButtonText: t('确认标记无效'), cancelButtonText: t('取消'), type: 'warning' },
    );
  } catch { return; }
  try {
    await post(`/project/performance-cases/${currentCase.value.id}/events`, {
      event_type: 'assistance_failed',
      content: t('帮扶过程已完成，评估为帮扶无效'),
    });
    ElMessage.success(t('已标记帮扶无效，可进行回收重分配'));
    await Promise.all([loadEvents(currentCase.value), loadCases()]);
    const updated = cases.value.find((c) => c.id === currentCase.value.id);
    if (updated) currentCase.value = updated;
  } catch (error) {
    ElMessage.error(error.message || t('操作失败'));
  }
}

async function closeCase() {
  if (!currentCase.value?.id) return;
  try {
    await ElMessageBox.confirm(
      t('确认关闭该绩效案例？关闭后不再继续预警与回收流程。'),
      t('关闭案例'),
      { confirmButtonText: t('确认关闭'), cancelButtonText: t('取消'), type: 'warning' },
    );
  } catch { return; }
  try {
    await post(`/project/performance-cases/${currentCase.value.id}/events`, {
      event_type: 'close',
      content: t('案例关闭'),
    });
    ElMessage.success(t('案例已关闭'));
    drawerVisible.value = false;
    await loadCases();
  } catch (error) {
    ElMessage.error(error.message || t('关闭失败'));
  }
}

function openRecovery(row) {
  if (row.stage !== 'recovery_ready') {
    ElMessage.info(t('需先完成帮扶记录并标记「帮扶无效」，进入可回收状态后才能回收重分配'));
    return;
  }
  recoveryCase.value = row;
  recoveryVisible.value = true;
}

async function onRecovered() {
  await loadCases();
  if (drawerVisible.value && currentCase.value) await loadEvents(currentCase.value);
}

function eventTypeLabel(type) {
  const labels = {
    review: t('复盘'),
    coaching: t('帮扶记录'),
    note: t('备注'),
    assistance_failed: t('帮扶无效'),
    close: t('关闭案例'),
    evaluation: t('月度评估'),
    monthly_evaluation: t('月度评估'),
    auto_close: t('达标自动关单'),
    exempt_neutral: t('豁免月中立'),
    stage_change: t('阶段变更'),
    recovery: t('回收重分配'),
    recover: t('回收重分配'),
  };
  return labels[type] || type || t('事件');
}
function eventTagType(type) {
  return ({
    review: 'warning',
    coaching: 'primary',
    note: 'info',
    assistance_failed: 'danger',
    close: 'success',
    evaluation: 'warning',
    monthly_evaluation: 'warning',
    auto_close: 'success',
    exempt_neutral: 'info',
    stage_change: 'danger',
    recovery: 'danger',
    recover: 'danger',
  })[type] || 'info';
}
function eventTimelineType(type) {
  return eventTagType(type) === 'primary' ? 'primary' : eventTagType(type);
}

// 首次挂载即加载（Tab 使用 v-if/lazy 时由父级控制挂载时机）
loadCases();
</script>

<style scoped>
.perf-panel { width: 100%; }
.perf-filters { margin-bottom: 10px; }
.perf-hint { margin-bottom: 12px; }
.case-table-scroll {
  width: 100%;
  overflow-x: auto;
  -webkit-overflow-scrolling: touch;
  border-radius: 6px;
}
.case-table { min-width: 980px; width: 100%; }
.drawer-body { display: flex; flex-direction: column; gap: 14px; }
.case-desc :deep(.el-descriptions__label) { width: 110px; }
.ml8 { margin-left: 8px; }
.reward-reason { display: block; margin-top: 4px; font-size: 12px; color: var(--el-text-color-secondary); line-height: 1.5; }
.event-form {
  border: 1px solid var(--el-border-color-light);
  border-radius: 8px;
  padding: 10px 12px;
  background: var(--el-fill-color-lighter);
}
.event-type-group { margin-bottom: 8px; flex-wrap: wrap; row-gap: 6px; }
.event-actions { display: flex; gap: 8px; margin-top: 8px; flex-wrap: wrap; }
.hint { font-size: 12px; margin-top: 8px; line-height: 1.6; }
.timeline-wrap { min-height: 120px; }
.event-head { display: flex; align-items: center; gap: 8px; margin-bottom: 4px; }
.event-operator { font-size: 12px; }
.event-content { font-size: 13px; line-height: 1.7; white-space: pre-wrap; word-break: break-word; }
.drawer-footer { display: flex; justify-content: flex-end; gap: 8px; flex-wrap: wrap; }
@media (max-width: 768px) {
  .case-table { min-width: 900px; }
  .drawer-footer .el-button { flex: 1; }
}
</style>
