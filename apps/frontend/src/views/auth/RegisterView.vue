<script setup>
import { computed, onBeforeUnmount, reactive, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { post } from '@/api/client';
import PhoneInput from '@/components/PhoneInput.vue';
import { LANGS, state, setLocale, t } from '@/i18n';

const router = useRouter();
const lang = computed({ get: () => state.locale, set: (value) => setLocale(value) });
const form = reactive({ username: '', name: '', phone: '', email: '', code: '', password: '', confirm: '' });
const submitting = ref(false);
const codeSending = ref(false);
const countdown = ref(0);
let timer = null;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function startCountdown() {
  countdown.value = 60;
  clearInterval(timer);
  timer = setInterval(() => {
    countdown.value -= 1;
    if (countdown.value <= 0) clearInterval(timer);
  }, 1000);
}

async function sendCode() {
  if (countdown.value > 0) return;
  if (!EMAIL_RE.test(form.email)) return ElMessage.warning(t('请输入正确的邮箱'));
  codeSending.value = true;
  try {
    const data = await post('/auth/register-code', { email: form.email });
    ElMessage.success(t('验证码已发送至 {email}', { email: data.email }));
    startCountdown();
  } catch (error) {
    ElMessage.error(error.code === 'code_too_frequent'
      ? t('发送过于频繁，请稍后再试')
      : error.code === 'email_exists' ? t('邮箱已被注册') : (error.message || t('发送失败')));
  } finally {
    codeSending.value = false;
  }
}

async function submit() {
  if (!/^[a-zA-Z0-9_.-]{3,60}$/.test(form.username)) return ElMessage.warning(t('账号格式：3-60 位字母、数字或 _ . -'));
  if (!form.name.trim()) return ElMessage.warning(t('请输入姓名'));
  if (!form.phone.replace(/\D/g, '')) return ElMessage.warning(t('请输入手机号'));
  if (!EMAIL_RE.test(form.email)) return ElMessage.warning(t('请输入正确的邮箱'));
  if (!/^\d{6}$/.test(form.code)) return ElMessage.warning(t('请输入 6 位验证码'));
  if (form.password.length < 6) return ElMessage.warning(t('密码至少 6 位'));
  if (form.password !== form.confirm) return ElMessage.warning(t('两次输入的密码不一致'));

  submitting.value = true;
  try {
    await post('/auth/register', {
      username: form.username.trim(),
      name: form.name.trim(),
      phone: form.phone,
      email: form.email.trim(),
      password: form.password,
      code: form.code,
    });
    ElMessage.success(t('注册已提交，请等待管理员审核'));
    router.replace('/login');
  } catch (error) {
    const map = {
      username_exists: t('账号已存在'),
      email_exists: t('邮箱已被注册'),
      phone_exists: t('手机号已被注册'),
      invalid_email: t('邮箱格式不正确'),
      invalid_username: t('账号格式：3-60 位字母、数字或 _ . -'),
      password_too_short: t('密码至少 6 位'),
      code_invalid: t('验证码错误或已过期'),
      code_expired: t('验证码错误或已过期'),
      code_not_requested: t('验证码错误或已过期'),
      code_locked: t('验证码错误或已过期'),
      email_required: t('请输入正确的邮箱'),
      name_required: t('请输入姓名'),
      username_required: t('请输入账号'),
    };
    ElMessage.error(map[error.code] || error.message || t('注册失败'));
  } finally {
    submitting.value = false;
  }
}

onBeforeUnmount(() => clearInterval(timer));
</script>

<template>
  <div class="login-page">
    <div class="login-card" style="width:440px">
      <div style="display:flex;justify-content:flex-end;margin-bottom:6px">
        <el-select v-model="lang" size="small" style="width:120px">
          <el-option v-for="l in LANGS" :key="l.value" :label="l.label" :value="l.value" />
        </el-select>
      </div>
      <div class="brand">{{ $t('创建账号') }}</div>
      <div class="muted" style="margin:6px 0 20px">{{ $t('注册后需管理员审核并分配角色方可登录') }}</div>

      <el-form label-position="top" @submit.prevent="submit">
        <el-form-item :label="$t('账号')">
          <el-input v-model="form.username" :placeholder="$t('账号格式：3-60 位字母、数字或 _ . -')" />
        </el-form-item>
        <el-form-item :label="$t('姓名')">
          <el-input v-model="form.name" :placeholder="$t('请输入姓名')" />
        </el-form-item>
        <el-form-item :label="$t('电话')">
          <PhoneInput v-model="form.phone" :placeholder="$t('请输入手机号')" />
        </el-form-item>
        <el-form-item :label="$t('邮箱')">
          <div style="display:flex;gap:8px;width:100%">
            <el-input v-model="form.email" :placeholder="$t('请输入邮箱')" />
            <el-button :loading="codeSending" :disabled="countdown > 0" @click="sendCode">
              {{ countdown > 0 ? $t('重新发送（{s}s）', { s: countdown }) : $t('获取验证码') }}
            </el-button>
          </div>
        </el-form-item>
        <el-form-item :label="$t('验证码')">
          <el-input v-model="form.code" maxlength="6" :placeholder="$t('请输入 6 位验证码')" />
        </el-form-item>
        <el-form-item :label="$t('密码')">
          <el-input v-model="form.password" type="password" show-password :placeholder="$t('密码至少 6 位')" />
        </el-form-item>
        <el-form-item :label="$t('请再次输入密码')">
          <el-input v-model="form.confirm" type="password" show-password :placeholder="$t('请再次输入密码')" @keyup.enter="submit" />
        </el-form-item>
        <el-button type="primary" style="width:100%" :loading="submitting" @click="submit">{{ $t('注册') }}</el-button>
        <div style="text-align:center;margin-top:12px">
          <el-button text type="primary" @click="router.push('/login')">{{ $t('已有账号？返回登录') }}</el-button>
        </div>
      </el-form>
    </div>
  </div>
</template>
