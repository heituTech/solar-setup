<script setup>
import { computed } from 'vue';
import { t } from '@/i18n';

// 选择弹出框按钮：把「选择按钮 + 名称显示框」合并为一个统一控件，PC 与手机端外观一致
const props = defineProps({
  modelValue: { type: String, default: '' },
  placeholder: { type: String, default: '' },
  buttonText: { type: String, default: '' },
  disabled: { type: Boolean, default: false },
  clearable: { type: Boolean, default: false },
});
const emit = defineEmits(['click', 'clear']);

const displayText = computed(() => props.modelValue || props.placeholder);
const actionText = computed(() => props.buttonText || t('选择'));
</script>

<template>
  <div class="select-popup-button" :class="{ 'is-disabled': disabled, 'is-empty': !modelValue }">
    <button type="button" class="select-popup-button__field" :disabled="disabled" @click="emit('click')">
      <span class="select-popup-button__value" :title="displayText">{{ displayText }}</span>
      <span class="select-popup-button__action">{{ actionText }}</span>
    </button>
    <el-button v-if="clearable && modelValue && !disabled" class="select-popup-button__clear" link type="danger"
      @click.stop="emit('clear')">{{ $t('清除') }}</el-button>
  </div>
</template>

<style scoped>
.select-popup-button { display: flex; align-items: center; gap: 6px; width: 100%; min-width: 0; }
.select-popup-button__field {
  flex: 1; min-width: 0; display: flex; align-items: center; gap: 8px;
  min-height: 32px; padding: 0 0 0 11px; border: 1px solid var(--el-border-color);
  border-radius: 4px; background: #fff; color: var(--el-text-color-regular);
  font-size: 14px; cursor: pointer; text-align: left; box-sizing: border-box;
}
.select-popup-button__field:hover:not(:disabled) { border-color: var(--el-color-primary); }
.select-popup-button__field:focus-visible { outline: 2px solid var(--el-color-primary-light-5); outline-offset: 1px; }
.select-popup-button__field:disabled { cursor: not-allowed; background: var(--el-fill-color-light); color: var(--el-text-color-placeholder); }
.select-popup-button__value { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.select-popup-button.is-empty .select-popup-button__value { color: var(--el-text-color-placeholder); }
.select-popup-button.is-disabled .select-popup-button__value { color: var(--el-text-color-placeholder); }
.select-popup-button__action {
  flex: none; display: inline-flex; align-items: center; justify-content: center;
  align-self: stretch; padding: 0 10px; border-left: 1px solid var(--el-border-color-lighter);
  background: var(--el-fill-color-light); color: var(--el-color-primary);
  font-size: 13px; font-weight: 500; white-space: nowrap;
}
.select-popup-button.is-disabled .select-popup-button__action { color: var(--el-text-color-placeholder); }
.select-popup-button__clear { flex: none; padding: 0 2px; }
@media (max-width: 768px) {
  .select-popup-button__field { min-height: 42px; font-size: 15px; }
  .select-popup-button__action { padding: 0 12px; min-height: 40px; font-size: 14px; }
}
</style>
