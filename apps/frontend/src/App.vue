<script setup>
import { computed } from 'vue';
import zhCn from 'element-plus/es/locale/lang/zh-cn';
import en from 'element-plus/es/locale/lang/en';
import km from 'element-plus/es/locale/lang/km';
import { state } from '@/i18n';

const EP_LOCALES = { 'zh-CN': zhCn, 'en-US': en, 'km-KM': km };
const epLocale = computed(() => EP_LOCALES[state.locale] || zhCn);
</script>

<template>
  <el-config-provider :locale="epLocale">
    <router-view />
  </el-config-provider>
</template>
