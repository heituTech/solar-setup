<script setup>
import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { useAuthStore } from '@/stores/auth';
import { get, post } from '@/api/client';
import { LANGS, state, setLocale, t } from '@/i18n';
import logoUrl from '@/assets/solarhub-logo.svg';

const auth = useAuthStore();
const route = useRoute();
const router = useRouter();
const lang = computed({ get: () => state.locale, set: (value) => setLocale(value) });
const mode = ref('password');
const form = reactive({ account: '', password: '', code: '', captcha_id: '', captcha_code: '' });
const captcha = ref({ enabled: false, question: '' });
const codeSending = ref(false);
const countdown = ref(0);
let timer = null;

async function loadCaptcha() {
  try {
    const data = await get('/auth/captcha');
    captcha.value = data;
    form.captcha_id = data.captcha_id;
  } catch { /* 验证码接口异常时不影响登录 */ }
}

function afterLogin() {
  ElMessage.success(t('登录成功'));
  router.replace(route.query.redirect || auth.homePath);
}

async function submit() {
  if (!form.account || !form.password) return ElMessage.warning(t('请输入账号和密码'));
  try {
    await auth.login({ username: form.account, password: form.password, captcha_id: form.captcha_id, captcha_code: form.captcha_code });
    afterLogin();
  } catch (error) {
    ElMessage.error(error.code === 'invalid_credentials' ? t('账号或密码错误') : (error.message || t('登录失败')));
    if (captcha.value.enabled) loadCaptcha();
  }
}

async function sendCode() {
  if (!form.account) return ElMessage.warning(t('请输入账号、手机号或邮箱'));
  if (countdown.value > 0) return;
  codeSending.value = true;
  try {
    const data = await post('/auth/login-code', { account: form.account });
    ElMessage.success(data.email
      ? t('验证码已发送至 {email}', { email: data.email })
      : t('如账号存在，验证码将发送至绑定邮箱'));
    countdown.value = 60;
    clearInterval(timer);
    timer = setInterval(() => {
      countdown.value -= 1;
      if (countdown.value <= 0) clearInterval(timer);
    }, 1000);
  } catch (error) {
    ElMessage.error(error.code === 'code_too_frequent' ? t('发送过于频繁，请稍后再试') : (error.message || t('发送失败')));
  } finally {
    codeSending.value = false;
  }
}

async function submitCode() {
  if (!form.account) return ElMessage.warning(t('请输入账号、手机号或邮箱'));
  if (!/^\d{6}$/.test(form.code)) return ElMessage.warning(t('请输入 6 位验证码'));
  try {
    await auth.loginWithCode({ account: form.account, code: form.code });
    afterLogin();
  } catch (error) {
    ElMessage.error(['code_invalid', 'code_expired', 'code_not_requested', 'code_locked'].includes(error.code)
      ? t('验证码错误或已过期')
      : (error.message || t('登录失败')));
  }
}

onBeforeUnmount(() => clearInterval(timer));
onMounted(async () => {
  await loadCaptcha();
  if (auth.token) {
    const ok = await auth.refresh();
    if (ok) router.replace(auth.homePath);
  }
});
</script>

<template>
  <div class="login-page">
    <div class="login-card">
      <div style="display:flex;justify-content:flex-end;margin-bottom:6px">
        <el-select v-model="lang" size="small" style="width:120px" popper-class="login-select-popper">
          <el-option v-for="l in LANGS" :key="l.value" :label="l.label" :value="l.value" />
        </el-select>
      </div>
      <img class="login-logo" :src="logoUrl" alt="SOLARHUB" />
      <div class="login-subtitle">{{ $t('光伏工程一体化 ERP') }}</div>

      <el-radio-group v-model="mode" style="margin-bottom:16px">
        <el-radio-button value="password">{{ $t('密码登录') }}</el-radio-button>
        <el-radio-button value="code">{{ $t('邮箱验证码登录') }}</el-radio-button>
      </el-radio-group>

      <el-form v-if="mode === 'password'" label-position="top" @submit.prevent="submit">
        <el-form-item :label="$t('账号 / 手机号 / 邮箱')">
          <el-input v-model="form.account" :placeholder="$t('请输入账号、手机号或邮箱')" />
        </el-form-item>
        <el-form-item :label="$t('密码')">
          <el-input v-model="form.password" type="password" show-password :placeholder="$t('请输入密码')" @keyup.enter="submit" />
        </el-form-item>
        <el-form-item v-if="captcha.enabled" :label="$t('验证码：{q}', { q: captcha.question })">
          <el-input v-model="form.captcha_code" :placeholder="$t('请输入计算结果')" />
        </el-form-item>
        <el-button type="primary" style="width:100%" :loading="auth.loading" @click="submit">{{ $t('登录') }}</el-button>
      </el-form>

      <el-form v-else label-position="top" @submit.prevent="submitCode">
        <el-form-item :label="$t('账号 / 手机号 / 邮箱')">
          <div style="display:flex;gap:8px;width:100%">
            <el-input v-model="form.account" :placeholder="$t('请输入账号、手机号或邮箱')" />
            <el-button :loading="codeSending" :disabled="countdown > 0" @click="sendCode">
              {{ countdown > 0 ? $t('重新发送（{s}s）', { s: countdown }) : $t('获取验证码') }}
            </el-button>
          </div>
        </el-form-item>
        <el-form-item :label="$t('验证码')">
          <el-input v-model="form.code" maxlength="6" :placeholder="$t('请输入 6 位验证码')" @keyup.enter="submitCode" />
        </el-form-item>
        <el-button type="primary" style="width:100%" :loading="auth.loading" @click="submitCode">{{ $t('登录') }}</el-button>
      </el-form>

      <div style="text-align:center;margin-top:12px">
        <el-button text type="primary" @click="router.push('/register')">{{ $t('注册账号') }}</el-button>
      </div>
    </div>
    <div class="login-footnote">{{ $t('门店销售 · 项目工单 · 领料施工 · 财务质保') }}</div>
  </div>
</template>
