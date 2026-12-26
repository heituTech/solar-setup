<template>
  <el-dialog
    :model-value="modelValue"
    :title="$t('设置店员个人指标与考核')"
    width="min(640px, 94vw)"
    destroy-on-close
    @update:model-value="(v) => $emit('update:modelValue', v)"
    @closed="onClosed"
  >
    <el-form ref="formRef" :model="form" label-position="top" class="staff-target-form">
      <div class="form-row">
        <el-form-item :label="$t('店员')">
          <el-input :model-value="member?.user_name || '-'" disabled />
        </el-form-item>
        <el-form-item :label="$t('年月')">
          <el-input :model-value="month" disabled />
        </el-form-item>
      </div>

      <el-form-item :label="$t('个人销售金额目标（USD，默认 3000）')" required>
        <el-input-number
          v-model="form.sales_amount_target"
          :min="0" :max="999999999" :precision="2" :step="100"
          controls-position="right" style="width:100%"
        />
        <div class="source-line">
          <el-tag size="small" :type="sourceTagType(source)">{{ sourceText }}</el-tag>
          <span v-if="member?.carried_from_month" class="muted">
            {{ $t('来源月份') }}：{{ member.carried_from_month }}
          </span>
        </div>
      </el-form-item>

      <el-form-item :label="$t('考核模式')">
        <el-radio-group v-model="form.assessment_mode" class="mode-group">
          <el-radio-button value="standard">{{ $t('标准考核') }}</el-radio-button>
          <el-radio-button value="newcomer">{{ $t('新人考核') }}</el-radio-button>
          <el-radio-button value="exempt">{{ $t('豁免考核') }}</el-radio-button>
        </el-radio-group>
      </el-form-item>

      <div v-if="form.assessment_mode === 'newcomer'" class="mode-panel">
        <el-form-item :label="$t('新人开始月份')">
          <el-date-picker
            v-model="form.newcomer_since" type="month" value-format="YYYY-MM"
            :placeholder="$t('选择新人开始月份')" style="width:100%"
          />
        </el-form-item>
        <div class="muted hint">{{ $t('新人期间的指标金额可直接填写上方「个人销售金额目标」（例如新人指标 2500）。') }}</div>
      </div>

      <div v-if="form.assessment_mode === 'exempt'" class="mode-panel">
        <div class="form-row">
          <el-form-item :label="$t('豁免开始月份')">
            <el-date-picker
              v-model="form.exemption_start_month" type="month" value-format="YYYY-MM"
              :placeholder="$t('开始月份')" style="width:100%"
            />
          </el-form-item>
          <el-form-item :label="$t('豁免结束月份（留空为长期）')">
            <el-date-picker
              v-model="form.exemption_end_month" type="month" value-format="YYYY-MM"
              :placeholder="$t('结束月份')" style="width:100%" clearable
            />
          </el-form-item>
        </div>
        <el-form-item :label="$t('豁免原因')">
          <el-input v-model="form.exemption_reason" maxlength="255" :placeholder="$t('例如：长期病假 / 转岗过渡期')" />
        </el-form-item>
      </div>

      <div class="form-row switches">
        <el-form-item :label="$t('参与门店金额汇总')">
          <el-switch v-model="form.include_in_store_total" />
          <span class="switch-hint muted">{{ $t('关闭后该成员个人指标不计入门店求和') }}</span>
        </el-form-item>
        <el-form-item :label="$t('豁免绩效奖励门槛')">
          <el-switch v-model="form.exempt_from_reward" />
          <span class="switch-hint muted">{{ $t('开启后不按金额达成判定绩效资格') }}</span>
        </el-form-item>
      </div>

      <el-form-item :label="$t('变更原因')" :required="!isAdmin">
        <el-input
          v-model="form.change_reason" type="textarea" :rows="2" maxlength="255" show-word-limit
          :placeholder="isAdmin ? $t('可选：记录本次调整原因') : $t('请填写变更原因，将随审批单一并提交管理员')"
        />
      </el-form-item>

      <el-collapse v-model="legacyOpen" class="legacy-collapse">
        <el-collapse-item :title="$t('漏斗目标（折算成交 / 新增客户 / 有效线索，兼容旧版）')" name="legacy">
          <div class="form-row three">
            <el-form-item :label="$t('折算成交目标')">
              <el-input-number v-model="form.converted_deal_target" :min="0" :precision="2" style="width:100%" />
            </el-form-item>
            <el-form-item :label="$t('新增客户目标')">
              <el-input-number v-model="form.new_customer_target" :min="0" :precision="2" style="width:100%" />
            </el-form-item>
            <el-form-item :label="$t('有效线索目标')">
              <el-input-number v-model="form.valid_lead_target" :min="0" :precision="0" style="width:100%" />
            </el-form-item>
          </div>
        </el-collapse-item>
      </el-collapse>

      <el-alert
        v-if="!isAdmin"
        :title="$t('店长提交后生成管理员审批单，审批通过前正式指标保持不变。')"
        type="warning" :closable="false" show-icon class="approve-hint"
      />
    </el-form>

    <template #footer>
      <el-button @click="$emit('update:modelValue', false)">{{ $t('取消') }}</el-button>
      <el-button type="primary" :loading="saving" @click="submit">
        {{ isAdmin ? $t('保存并生效') : $t('提交管理员审批') }}
      </el-button>
    </template>
  </el-dialog>
</template>

<script setup>
import { computed, reactive, ref, watch } from 'vue';
import { ElMessage } from 'element-plus';
import { post } from '@/api/client';
import { t } from '@/i18n';
import {
  DEFAULT_SALES_AMOUNT_TARGET,
  targetSourceLabel,
  targetSourceTagType,
  toNumber,
} from '../targetMeta';

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  member: { type: Object, default: () => ({}) },
  month: { type: String, default: '' },
  storeId: { type: [Number, String], default: null },
  isAdmin: { type: Boolean, default: false },
});
const emit = defineEmits(['update:modelValue', 'saved']);

const formRef = ref(null);
const saving = ref(false);
const legacyOpen = ref([]);

const form = reactive({
  sales_amount_target: DEFAULT_SALES_AMOUNT_TARGET,
  assessment_mode: 'standard',
  newcomer_since: '',
  exemption_start_month: '',
  exemption_end_month: '',
  exemption_reason: '',
  exempt_from_reward: false,
  include_in_store_total: true,
  change_reason: '',
  converted_deal_target: 0,
  new_customer_target: 0,
  valid_lead_target: 0,
});

const source = computed(() => props.member?.target_source || props.member?.sales_amount_target_source || 'default');
const sourceText = computed(() => targetSourceLabel(source.value, props.member?.carried_from_month));
const sourceTagType = targetSourceTagType;

function initFromMember() {
  const m = props.member || {};
  const mode = m.assessment_mode || (m.exempt ? 'exempt' : m.newcomer ? 'newcomer' : 'standard');
  form.sales_amount_target = toNumber(
    m.sales_amount_target ?? m.amount_target ?? DEFAULT_SALES_AMOUNT_TARGET,
    DEFAULT_SALES_AMOUNT_TARGET,
  );
  form.assessment_mode = mode;
  form.newcomer_since = m.newcomer_since || m.newcomer?.since || '';
  form.exemption_start_month = m.exemption_start_month || m.exempt?.start_month || '';
  form.exemption_end_month = m.exemption_end_month || m.exempt?.end_month || '';
  form.exemption_reason = m.exemption_reason || m.exempt?.reason || '';
  form.exempt_from_reward = m.exempt_from_reward !== undefined
    ? Boolean(m.exempt_from_reward)
    : mode === 'exempt';
  form.include_in_store_total = m.include_in_store_total !== undefined
    ? Boolean(m.include_in_store_total)
    : true;
  form.change_reason = '';
  form.converted_deal_target = toNumber(m.target?.converted_deal, 0);
  form.new_customer_target = toNumber(m.target?.new_customer, 0);
  form.valid_lead_target = toNumber(m.target?.valid_lead, 0);
  legacyOpen.value = (form.converted_deal_target || form.new_customer_target || form.valid_lead_target)
    ? ['legacy'] : [];
}

watch(
  () => props.modelValue,
  (visible) => { if (visible) initFromMember(); },
);

function onClosed() {
  formRef.value?.resetFields?.();
}

async function submit() {
  if (!props.member?.user_id) {
    ElMessage.warning(t('请选择需要设置的店员'));
    return;
  }
  if (!props.isAdmin && !form.change_reason.trim()) {
    ElMessage.warning(t('请填写变更原因后再提交审批'));
    return;
  }
  if (form.assessment_mode === 'exempt' && !form.exemption_start_month) {
    ElMessage.warning(t('请选择豁免开始月份；结束月份可留空表示长期豁免'));
    return;
  }
  if (form.assessment_mode === 'exempt' && form.exemption_end_month
    && form.exemption_start_month && form.exemption_end_month < form.exemption_start_month) {
    ElMessage.warning(t('豁免结束月份不能早于开始月份'));
    return;
  }
  const payload = {
    store_id: props.storeId ?? props.member?.store_id ?? undefined,
    user_id: props.member.user_id,
    year_month: props.month,
    sales_amount_target: Number(form.sales_amount_target) || 0,
    assessment_mode: form.assessment_mode,
    newcomer_since: form.assessment_mode === 'newcomer' ? form.newcomer_since || null : null,
    exemption_start_month: form.assessment_mode === 'exempt' ? form.exemption_start_month || null : null,
    exemption_end_month: form.assessment_mode === 'exempt' ? form.exemption_end_month || null : null,
    exemption_reason: form.assessment_mode === 'exempt' ? form.exemption_reason || '' : '',
    exempt_from_reward: form.exempt_from_reward,
    include_in_store_total: form.include_in_store_total,
    change_reason: form.change_reason.trim(),
    // 兼容旧版漏斗目标字段
    converted_deal_target: Number(form.converted_deal_target) || 0,
    new_customer_target: Number(form.new_customer_target) || 0,
    valid_lead_target: Number(form.valid_lead_target) || 0,
  };
  saving.value = true;
  try {
    const res = await post('/project/monthly-targets/staff', payload);
    if (res?.pending_approval) {
      ElMessage.success(t('已提交管理员审批，审批通过后正式指标才会更新'));
    } else {
      ElMessage.success(props.isAdmin ? t('已保存并生效') : t('已保存'));
    }
    emit('saved', res);
    emit('update:modelValue', false);
  } catch (error) {
    ElMessage.error(error.message || t('保存失败'));
  } finally {
    saving.value = false;
  }
}
</script>

<style scoped>
.staff-target-form .form-row {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 0 12px;
}
.staff-target-form .form-row.three { grid-template-columns: repeat(3, minmax(0, 1fr)); }
.source-line { display: flex; align-items: center; gap: 8px; margin-top: 6px; flex-wrap: wrap; }
.mode-panel {
  border: 1px dashed var(--el-border-color);
  border-radius: 8px;
  padding: 10px 12px 0;
  margin-bottom: 12px;
  background: var(--el-fill-color-lighter);
}
.mode-group { flex-wrap: wrap; row-gap: 8px; }
.switches .el-form-item { margin-bottom: 12px; }
.switch-hint { display: block; font-size: 12px; margin-top: 4px; line-height: 1.5; }
.hint { font-size: 12px; margin: -4px 0 10px; line-height: 1.6; }
.legacy-collapse { margin-bottom: 12px; border-top: none; }
.approve-hint { margin-bottom: 8px; }
@media (max-width: 768px) {
  .staff-target-form .form-row,
  .staff-target-form .form-row.three { grid-template-columns: 1fr; }
}
</style>
