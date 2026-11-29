<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { useAuthStore } from '@/stores/auth';
import { get } from '@/api/client';
import { LANGS, state, setLocale, t } from '@/i18n';

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();
const lang = computed({ get: () => state.locale, set: (value) => setLocale(value) });
const form = reactive({ username: '', password: '', captcha_id: '', captcha_code: '' });
const captcha = ref({ enabled: false, question: '' });

async function loadCaptcha() {
  try {
    const data = await get('/auth/captcha');
    captcha.value = data;
    form.captcha_id = data.captcha_id;
  } catch { /* 验证码接口异常时不影响登录 */ }
}

async function submit() {
  if (!form.username || !form.password) return ElMessage.warning(t('请输入账号和密码'));
  try {
    await auth.login({ ...form });
    ElMessage.success(t('登录成功'));
    router.replace(route.query.redirect || '/dashboard');
  } catch (error) {
    ElMessage.error(error.code === 'invalid_credentials' ? t('账号或密码错误') : (error.message || t('登录失败')));
    if (captcha.value.enabled) loadCaptcha();
  }
}

onMounted(async () => {
  await loadCaptcha();
  if (auth.token) {
    const ok = await auth.refresh();
    if (ok) router.replace('/dashboard');
  }
});
</script>

<template>
  <div class="login-page">
    <div class="login-card">
      <div style="display:flex;justify-content:flex-end;margin-bottom:6px">
        <el-select v-model="lang" size="small" style="width:120px">
          <el-option v-for="l in LANGS" :key="l.value" :label="l.label" :value="l.value" />
        </el-select>
      </div>
      <div class="brand">{{ $t('光伏工程一体化 ERP') }}</div>
      <div class="muted" style="margin:6px 0 20px">{{ $t('门店销售 · 项目工单 · 领料施工 · 财务质保') }}</div>
      <el-form label-position="top" @submit.prevent="submit">
        <el-form-item :label="$t('账号')"><el-input v-model="form.username" :placeholder="$t('请输入账号')" /></el-form-item>
        <el-form-item :label="$t('密码')">
          <el-input v-model="form.password" type="password" show-password :placeholder="$t('请输入密码')" @keyup.enter="submit" />
        </el-form-item>
        <el-form-item v-if="captcha.enabled" :label="$t('验证码：{q}', { q: captcha.question })">
          <el-input v-model="form.captcha_code" :placeholder="$t('请输入计算结果')" />
        </el-form-item>
        <el-button type="primary" style="width:100%" :loading="auth.loading" @click="submit">{{ $t('登录') }}</el-button>
      </el-form>
      <div class="muted" style="margin-top:16px;line-height:1.8">
        {{ $t('演示账号：admin/admin123（管理员）') }}<br />
        {{ $t('manager/manager123（店长）、clerk/clerk123（店员）') }}<br />
        {{ $t('engineer/engineer123（工程师）、captain/captain123（队长）') }}
      </div>
    </div>
  </div>
</template>
