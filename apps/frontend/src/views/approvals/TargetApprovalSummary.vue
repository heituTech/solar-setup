<template>
  <div v-loading="loading" class="target-approval">
    <el-descriptions :column="2" border size="small" class="base-desc">
      <el-descriptions-item :label="$t('申请人')">{{ data.requested_by_name || '-' }}</el-descriptions-item>
      <el-descriptions-item :label="$t('门店')">{{ data.store_name || '-' }}</el-descriptions-item>
      <el-descriptions-item :label="$t('月份')">{{ month || '-' }}</el-descriptions-item>
      <el-descriptions-item :label="$t('状态')">
        <el-tag size="small" :type="statusType">{{ statusText }}</el-tag>
      </el-descriptions-item>
      <el-descriptions-item :label="$t('变更原因')" :span="2">
        {{ reason || '-' }}
      </el-descriptions-item>
    </el-descriptions>

    <div class="diff-title">{{ $t('变更前 / 变更后差异') }}</div>
    <el-table :data="diffRows" size="small" border class="diff-table">
      <el-table-column prop="label" :label="$t('字段')" min-width="150" />
      <el-table-column :label="$t('变更前')" min-width="150">
        <template #default="{ row }">
          <span :class="{ 'diff-old': row.changed }">{{ row.before }}</span>
        </template>
      </el-table-column>
      <el-table-column :label="$t('变更后')" min-width="150">
        <template #default="{ row }">
          <span class="diff-new">{{ row.after }}</span>
        </template>
      </el-table-column>
    </el-table>
    <el-alert
      v-if="!diffRows.length"
      :title="$t('未获取到结构化前后值，以下为审批单原始摘要')"
      type="info" :closable="false" show-icon class="raw-tip"
    />
    <div v-if="!diffRows.length" class="raw-summary">{{ data.summary || data.title || '-' }}</div>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { t } from '@/i18n';
import { formatDiffValue } from '../targets/targetMeta';

const props = defineProps({
  row: { type: Object, default: () => ({}) },
  detail: { type: Object, default: null },
  loading: { type: Boolean, default: false },
});

const FIELD_LABELS = {
  sales_amount_target: '个人销售金额目标(USD)',
  assessment_mode: '考核模式',
  newcomer_since: '新人开始月份',
  newcomer_amount_target: '新人指标(USD)',
  exemption_start_month: '豁免开始月份',
  exemption_end_month: '豁免结束月份',
  exemption_reason: '豁免原因',
  exempt_from_reward: '豁免绩效奖励门槛',
  include_in_store_total: '计入门店汇总',
  converted_deal_target: '折算成交目标',
  new_customer_target: '新增客户目标',
  valid_lead_target: '有效线索目标',
  change_reason: '变更原因',
};
const FIELD_ORDER = Object.keys(FIELD_LABELS);

function parseJson(value) {
  if (!value) return null;
  if (typeof value === 'object') return value;
  try { return JSON.parse(value); } catch { return null; }
}

const data = computed(() => ({ ...(props.row || {}), ...(props.detail || {}) }));
const month = computed(() => data.value.month || data.value.target_month || data.value.year_month || '');
const reason = computed(() => {
  const proposed = parseJson(data.value.proposed_json) || data.value.proposed || {};
  return data.value.change_reason || data.value.reason || proposed.change_reason || '';
});

const before = computed(() => {
  const d = data.value;
  return parseJson(d.before_json) || parseJson(d.before) || parseJson(d.before_data) || {};
});
const proposed = computed(() => {
  const d = data.value;
  return parseJson(d.proposed_json) || parseJson(d.proposed) || parseJson(d.proposed_data) || null;
});

// 审批单未存结构化 proposed 时，申请单自身的列即变更后值
const afterMap = computed(() => {
  if (proposed.value && Object.keys(proposed.value).length) return proposed.value;
  const result = {};
  FIELD_ORDER.forEach((key) => {
    if (data.value[key] !== undefined && key !== 'change_reason') result[key] = data.value[key];
  });
  return result;
});

const diffRows = computed(() => {
  const beforeMap = before.value || {};
  const after = afterMap.value || {};
  const keys = new Set([...Object.keys(beforeMap), ...Object.keys(after)]);
  return FIELD_ORDER.filter((key) => keys.has(key)).map((key) => {
    const beforeText = formatDiffValue(key, beforeMap[key]);
    const afterText = formatDiffValue(key, after[key]);
    return {
      key,
      label: t(FIELD_LABELS[key] || key),
      before: beforeText,
      after: afterText,
      changed: beforeText !== afterText,
    };
  }).filter((row) => row.key !== 'change_reason');
});

const statusText = computed(() => {
  const s = data.value.status_group || data.value.status || 'pending';
  if (s === 'approved') return t('已通过');
  if (s === 'rejected') return t('已驳回');
  return t('待审批');
});
const statusType = computed(() => {
  const s = data.value.status_group || data.value.status || 'pending';
  if (s === 'approved') return 'success';
  if (s === 'rejected') return 'danger';
  return 'warning';
});
</script>

<style scoped>
.base-desc { margin-bottom: 12px; }
.diff-title { font-weight: 600; margin: 6px 0 8px; }
.diff-table { width: 100%; }
.diff-old { color: var(--el-text-color-secondary); text-decoration: line-through; text-decoration-color: var(--el-color-danger-light-3); }
.diff-new { color: var(--el-color-success); font-weight: 600; }
.raw-tip { margin-top: 10px; }
.raw-summary {
  margin-top: 8px; padding: 10px 12px; border-radius: 8px;
  background: var(--el-fill-color-light); font-size: 13px; line-height: 1.7;
  white-space: pre-wrap; word-break: break-word;
}
@media (max-width: 768px) {
  .target-approval :deep(.el-descriptions__label) { width: 96px; }
}
</style>
