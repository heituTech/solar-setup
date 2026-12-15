<script setup>
import { computed, ref } from 'vue';
import { ElMessage } from 'element-plus';
import { del, get, post } from '@/api/client';
import { t } from '@/i18n';
import { STAGE_LABEL, STAGE_TYPE } from '@/utils/format';

const emit = defineEmits(['done']);
const visible = ref(false);
const loading = ref(false);
const submitting = ref(false);
const step = ref(0);
const action = ref('cancel');
const project = ref({});
const precheck = ref(null);
const riskConfirmed = ref(false);
const confirmProjectNo = ref('');
const remark = ref('');
const errorText = ref('');

const isDelete = computed(() => action.value === 'delete');
const title = computed(() => (isDelete.value ? t('硬删除项目工单') : t('作废项目工单')));
const actionLabel = computed(() => (isDelete.value ? t('硬删除') : t('作废')));
const projectStatus = computed(() => {
  const status = precheck.value?.project?.status || project.value?.status;
  return t(STAGE_LABEL[status] || status || '-');
});
const summaryItems = computed(() => {
  const s = precheck.value?.summary;
  if (!s) return [];
  const afterSalesTotal = s.service_request_count + s.service_order_count + s.warranty_claim_count;
  return [
    { label: t('关联订单'), value: s.order_no ? `${s.order_no} (${s.order_status || '-'})` : t('无') },
    { label: t('实收 / 已退'), value: `${Number(s.received_amount).toFixed(2)} / ${Number(s.refunded_amount).toFixed(2)}` },
    { label: t('合同 / 业务记录'), value: `${s.contract_count} / ${s.business_records}` },
    { label: t('领料 / 未退数量'), value: `${s.material_issue_count} / ${s.outstanding_material_qty}` },
    { label: t('售后记录 / 进行中'), value: `${afterSalesTotal} / ${s.service_active_count}` },
    { label: t('线索 / 商机'), value: `${s.lead_count} / ${s.prospect_count}` },
    { label: t('有效提成'), value: s.commission_active_count },
    { label: t('收款计划 / 应收'), value: `${s.payment_plan_count} / ${s.receivable_count}` },
  ];
});

const ERROR_MESSAGES = {
  remark_required: '请填写操作备注',
  remark_too_short: '操作备注至少填写 5 个字',
  remark_too_long: '操作备注不能超过 500 个字',
  risk_confirmation_required: '请确认已阅读并理解操作风险',
  project_no_confirmation_mismatch: '输入的项目编号不一致',
  project_operation_blocked: '校验未通过，请按补偿流程处理后重新校验',
  project_cancel_forbidden: '仅店长或对应销售店员可作废该工单',
  project_delete_forbidden: '仅系统管理员可硬删除项目工单',
};

function message(item) {
  return t(item.message, item.params || {});
}

function showError(error) {
  const code = error?.code || error?.message;
  errorText.value = ERROR_MESSAGES[code] ? t(ERROR_MESSAGES[code]) : (error?.message || t('操作失败'));
}

async function loadPrecheck() {
  if (!project.value?.id) return;
  loading.value = true;
  errorText.value = '';
  precheck.value = null;
  try {
    precheck.value = await get(`/project/projects/${project.value.id}/operation-precheck?action=${action.value}`);
  } catch (error) {
    showError(error);
  } finally {
    loading.value = false;
  }
}

function open(row, operation) {
  project.value = row;
  action.value = operation;
  precheck.value = null;
  riskConfirmed.value = false;
  confirmProjectNo.value = '';
  remark.value = '';
  errorText.value = '';
  step.value = 0;
  visible.value = true;
  loadPrecheck();
}

function nextStep() {
  errorText.value = '';
  if (step.value === 0) {
    if (!precheck.value?.allowed) return;
    step.value = 1;
    return;
  }
  if (!riskConfirmed.value) {
    errorText.value = t('请确认已阅读并理解操作风险');
    return;
  }
  if (isDelete.value && confirmProjectNo.value.trim() !== (precheck.value?.project?.project_no || '')) {
    errorText.value = t('输入的项目编号不一致');
    return;
  }
  step.value = 2;
}

async function submit() {
  errorText.value = '';
  const text = remark.value.trim();
  if (text.length < 5) {
    errorText.value = t('操作备注至少填写 5 个字');
    return;
  }
  submitting.value = true;
  const payload = {
    risk_confirmed: riskConfirmed.value,
    remark: text,
    ...(isDelete.value ? { confirm_project_no: confirmProjectNo.value.trim() } : {}),
  };
  try {
    if (isDelete.value) await del(`/project/projects/${project.value.id}`, payload);
    else await post(`/project/projects/${project.value.id}/cancel`, payload);
    ElMessage.success(isDelete.value ? t('已删除') : t('已作废'));
    visible.value = false;
    emit('done');
  } catch (error) {
    if (error.details?.precheck) {
      precheck.value = error.details.precheck;
      step.value = 0;
      riskConfirmed.value = false;
    }
    showError(error);
  } finally {
    submitting.value = false;
  }
}

defineExpose({ open });
</script>

<template>
  <el-dialog
    v-model="visible"
    :title="title"
    width="760px"
    class="project-operation-dialog"
    :close-on-click-modal="false"
    :close-on-press-escape="!submitting"
    :show-close="!submitting"
  >
    <div v-loading="loading" class="operation-content">
      <el-steps :active="step" align-center finish-status="success" class="operation-steps">
        <el-step :title="$t('操作校验')" />
        <el-step :title="$t('风险确认')" />
        <el-step :title="$t('备注提交')" />
      </el-steps>

      <el-alert v-if="errorText" :title="errorText" type="error" show-icon :closable="false" class="operation-alert" />

      <template v-if="step === 0 && precheck">
        <el-descriptions :column="2" border size="small" class="project-descriptions">
          <el-descriptions-item :label="$t('项目编号')">{{ precheck.project.project_no }}</el-descriptions-item>
          <el-descriptions-item :label="$t('客户')">{{ precheck.project.customer_name }}</el-descriptions-item>
          <el-descriptions-item :label="$t('当前阶段')">
            <el-tag size="small" :type="STAGE_TYPE[precheck.project.status]">{{ projectStatus }}</el-tag>
          </el-descriptions-item>
          <el-descriptions-item :label="$t('操作权限')">{{ $t(precheck.policy.group) }}</el-descriptions-item>
        </el-descriptions>
        <el-alert :title="$t(precheck.policy.rule)" type="info" show-icon :closable="false" class="operation-alert" />
        <el-alert
          v-if="precheck.allowed"
          :title="$t('校验通过，请继续确认操作风险。')"
          type="success"
          show-icon
          :closable="false"
          class="operation-alert"
        />
        <el-alert
          v-else
          :title="$t('存在 {count} 个阻断项，完成补偿后可重新校验。', { count: precheck.blockers.length })"
          type="error"
          show-icon
          :closable="false"
          class="operation-alert"
        />

        <div class="summary-grid">
          <div v-for="item in summaryItems" :key="item.label" class="summary-item">
            <span>{{ item.label }}</span>
            <strong>{{ item.value }}</strong>
          </div>
        </div>

        <section v-if="precheck.blockers.length" class="operation-section">
          <h4>{{ $t('阻断项') }}</h4>
          <div v-for="item in precheck.blockers" :key="item.code" class="issue-row blocker">{{ message(item) }}</div>
        </section>
        <section v-if="precheck.compensation_steps.length" class="operation-section">
          <h4>{{ $t('后续补偿流程') }}</h4>
          <ol class="compensation-list">
            <li v-for="item in precheck.compensation_steps" :key="item.code">{{ message(item) }}</li>
          </ol>
        </section>
      </template>

      <template v-if="step === 1 && precheck">
        <el-alert
          :title="isDelete ? $t('硬删除会永久清除允许删除的数据，且无法恢复。') : $t('作废会停止工单后续流转，历史追溯数据不会删除。')"
          :type="isDelete ? 'error' : 'warning'"
          show-icon
          :closable="false"
        />
        <section v-if="precheck.warnings.length" class="operation-section">
          <h4>{{ $t('风险提示') }}</h4>
          <div v-for="item in precheck.warnings" :key="item.code" class="issue-row warning">{{ message(item) }}</div>
        </section>
        <section class="operation-section">
          <h4>{{ $t('执行后的业务影响') }}</h4>
          <div v-for="item in precheck.effects" :key="item.code" class="issue-row effect">{{ message(item) }}</div>
        </section>
        <el-checkbox v-model="riskConfirmed" class="risk-checkbox">
          {{ $t('我已阅读并理解上述风险、统计影响、线索关联与售后追溯影响。') }}
        </el-checkbox>
        <el-form v-if="isDelete" label-position="top" class="confirm-form">
          <el-form-item :label="$t('请输入项目编号 {projectNo} 以确认硬删除', { projectNo: precheck.project.project_no })" required>
            <el-input v-model="confirmProjectNo" :placeholder="precheck.project.project_no" autocomplete="off" />
          </el-form-item>
        </el-form>
      </template>

      <template v-if="step === 2 && precheck">
        <el-alert
          :title="$t('即将{action}项目 {projectNo}，执行时会再次校验最新数据。', { action: actionLabel, projectNo: precheck.project.project_no })"
          :type="isDelete ? 'error' : 'warning'"
          show-icon
          :closable="false"
        />
        <el-form label-position="top" class="remark-form">
          <el-form-item :label="$t('操作备注（必填，至少 5 个字）')" required>
            <el-input
              v-model="remark"
              type="textarea"
              :rows="5"
              maxlength="500"
              show-word-limit
              :placeholder="$t('请说明操作原因、补偿处理情况及追溯要求')"
            />
          </el-form-item>
        </el-form>
      </template>
    </div>

    <template #footer>
      <el-button :disabled="submitting" @click="visible = false">{{ $t('关闭') }}</el-button>
      <el-button v-if="step === 0" :loading="loading" @click="loadPrecheck">{{ $t('重新校验') }}</el-button>
      <el-button v-if="step > 0" :disabled="submitting" @click="step -= 1; errorText = ''">{{ $t('上一步') }}</el-button>
      <el-button
        v-if="step < 2"
        type="primary"
        :disabled="loading || (step === 0 && !precheck?.allowed)"
        @click="nextStep"
      >{{ $t('下一步') }}</el-button>
      <el-button v-else type="danger" :loading="submitting" @click="submit">
        {{ isDelete ? $t('确认硬删除') : $t('确认作废') }}
      </el-button>
    </template>
  </el-dialog>
</template>

<style scoped>
.operation-content { min-height: 260px; }
.operation-steps { margin-bottom: 20px; }
.operation-alert { margin-bottom: 14px; }
.project-descriptions { margin-bottom: 14px; }
.summary-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; margin: 14px 0; }
.summary-item { padding: 10px; border: 1px solid var(--el-border-color-lighter); border-radius: 6px; background: var(--el-fill-color-light); }
.summary-item span, .summary-item strong { display: block; }
.summary-item span { color: var(--el-text-color-secondary); font-size: 12px; margin-bottom: 5px; }
.summary-item strong { font-size: 14px; overflow-wrap: anywhere; }
.operation-section { margin-top: 18px; }
.operation-section h4 { margin: 0 0 10px; font-size: 14px; }
.issue-row { padding: 9px 12px; border-radius: 5px; margin-bottom: 7px; line-height: 1.55; font-size: 13px; }
.issue-row.blocker { color: var(--el-color-error-dark-2); background: var(--el-color-error-light-9); }
.issue-row.warning { color: var(--el-color-warning-dark-2); background: var(--el-color-warning-light-9); }
.issue-row.effect { color: var(--el-text-color-regular); background: var(--el-fill-color-light); }
.compensation-list { margin: 0; padding-left: 22px; color: var(--el-text-color-regular); line-height: 1.8; }
.risk-checkbox { margin-top: 20px; white-space: normal; line-height: 1.5; }
.confirm-form, .remark-form { margin-top: 18px; }
:global(.project-operation-dialog) { max-width: calc(100vw - 24px); }
:global(.project-operation-dialog .el-dialog__body) { max-height: 68vh; overflow-y: auto; }
@media (max-width: 640px) {
  .summary-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .project-descriptions :deep(.el-descriptions__label) { width: 82px; }
}
</style>
