// 销售指标与绩效改进：前端共享展示元信息与轻量归一化工具
// 仅做展示层映射，不伪造后端数据；字段缺失时由调用方给出 '-' 或默认文案。
import { t } from '@/i18n';

export const DEFAULT_SALES_AMOUNT_TARGET = 3000;

// 指标来源：本月显式设置 / 沿用历史月份 / 系统默认
export function targetSourceLabel(source, carriedFromMonth) {
  if (source === 'manual' || source === 'set' || source === 'current' || source === 'this_month') {
    return t('本月设置');
  }
  if (source === 'carried' || source === 'carry_forward' || source === 'carried_forward') {
    return carriedFromMonth ? t('沿用 {month}', { month: carriedFromMonth }) : t('沿用历史月份');
  }
  if (source === 'default' || source === 'system_default') return t('系统默认');
  return source || '-';
}

export function targetSourceTagType(source) {
  if (source === 'manual' || source === 'set' || source === 'current' || source === 'this_month') return 'success';
  if (source === 'carried' || source === 'carry_forward' || source === 'carried_forward') return 'warning';
  if (source === 'default' || source === 'system_default') return 'info';
  return 'info';
}

// 考核模式
export function assessmentModeLabel(mode) {
  if (mode === 'newcomer') return t('新人考核');
  if (mode === 'exempt') return t('豁免考核');
  if (mode === 'standard') return t('标准考核');
  return mode ? String(mode) : t('标准考核');
}

export function assessmentModeTagType(mode) {
  if (mode === 'newcomer') return 'warning';
  if (mode === 'exempt') return 'info';
  return 'success';
}

// 绩效案例阶段
export const CASE_STAGE_META = {
  warning: { labelKey: '预警复盘', type: 'warning' },
  review: { labelKey: '降级评估', type: 'danger' },
  downgrade_assessment: { labelKey: '降级评估', type: 'danger' },
  assistance: { labelKey: '帮扶中', type: 'primary' },
  recovery_ready: { labelKey: '可回收重分配', type: 'danger' },
  closed: { labelKey: '已关闭', type: 'success' },
};

export function caseStageLabel(stage) {
  const meta = CASE_STAGE_META[stage];
  return meta ? t(meta.labelKey) : (stage || '-');
}

export function caseStageTagType(stage) {
  return (CASE_STAGE_META[stage] || {}).type || 'info';
}

export const CASE_SCOPE_LABEL = {
  personal: '个人',
  store: '门店',
};

export function caseScopeLabel(scope) {
  return CASE_SCOPE_LABEL[scope] ? t(CASE_SCOPE_LABEL[scope]) : (scope || '-');
}

// 绩效奖励资格：统一 performance_reward {eligible,status,reason,target,actual}
export function rewardMeta(reward) {
  if (!reward || typeof reward !== 'object') return null;
  const status = reward.status || '';
  let type = 'info';
  let text = t('未评定');
  if (status === 'exempt' || reward.exempt === true) {
    type = 'info';
    text = t('豁免');
  } else if (reward.eligible === true) {
    type = 'success';
    text = t('具备资格');
  } else if (reward.eligible === false) {
    type = 'danger';
    text = t('暂无资格');
  }
  return { type, text, reason: reward.reason || '', target: reward.target, actual: reward.actual };
}

// 列表接口可能返回 {items} / {list} / 纯数组
export function asList(data) {
  if (Array.isArray(data)) return data;
  if (!data || typeof data !== 'object') return [];
  if (Array.isArray(data.items)) return data.items;
  if (Array.isArray(data.list)) return data.list;
  if (Array.isArray(data.data)) return data.data;
  if (Array.isArray(data.rows)) return data.rows;
  return [];
}

export function toNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

export function fmtUsd(value) {
  if (value === null || value === undefined || value === '') return '-';
  const n = Number(value);
  return Number.isFinite(n) ? n.toFixed(2) : '-';
}

// 布尔/枚举值在审批差异中的展示
export function formatDiffValue(key, value) {
  if (value === null || value === undefined || value === '') return '-';
  if (key === 'assessment_mode') return assessmentModeLabel(value);
  if (key === 'exempt_from_reward' || key === 'include_in_store_total') {
    return value === true || value === 1 || value === '1' ? t('是') : t('否');
  }
  if (key === 'sales_amount_target' || key === 'newcomer_amount_target') return fmtUsd(value);
  return String(value);
}
