<script setup>
import { computed, ref, watch } from 'vue';

// 面向柬埔寨市场：默认 +855，可切换常见国家/地区区号
const PHONE_CODES = ['+855', '+86', '+84', '+66', '+65', '+1'];

const props = defineProps({
  modelValue: { type: String, default: '' },
  placeholder: { type: String, default: '' },
  disabled: { type: Boolean, default: false },
});
const emit = defineEmits(['update:modelValue']);

const code = ref('+855');
const number = ref('');

// 兼容历史数据里未收录的区号，保证编辑时不丢信息
const codeOptions = computed(() => (PHONE_CODES.includes(code.value) ? PHONE_CODES : [code.value, ...PHONE_CODES]));

function split(value) {
  const text = String(value || '').trim().replace(/[\s-]/g, '');
  if (!text) return { code: '+855', number: '' };
  if (!text.startsWith('+')) return { code: '+855', number: text };
  const known = [...PHONE_CODES].sort((a, b) => b.length - a.length).find((item) => text.startsWith(item));
  if (known) return { code: known, number: text.slice(known.length) };
  const matched = text.match(/^(\+\d{2,3})(.*)$/);
  if (matched) return { code: matched[1], number: matched[2] };
  return { code: '+855', number: text.replace(/^\+/, '') };
}

watch(() => props.modelValue, (value) => {
  // 清空号码时保留用户已选择的区号
  if (!String(value || '').trim()) {
    if (number.value) number.value = '';
    return;
  }
  const parts = split(value);
  if (parts.code !== code.value) code.value = parts.code;
  if (parts.number !== number.value) number.value = parts.number;
}, { immediate: true });

watch([code, number], () => {
  // 去掉国内号码的拨号前缀 0，统一存为 +区号 + 号码
  const digits = String(number.value || '').replace(/\D/g, '').replace(/^0+/, '');
  emit('update:modelValue', digits ? `${code.value}${digits}` : '');
});
</script>

<template>
  <el-input v-model="number" :placeholder="placeholder" :disabled="disabled" style="width:100%">
    <template #prepend>
      <el-select v-model="code" :disabled="disabled" style="width:92px">
        <el-option v-for="item in codeOptions" :key="item" :label="item" :value="item" />
      </el-select>
    </template>
  </el-input>
</template>
