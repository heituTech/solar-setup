<script setup>
import { computed, onMounted, reactive, ref } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { useAuthStore } from '@/stores/auth';
import { get, post } from '@/api/client';
import { LANGS, state, setLocale, t } from '@/i18n';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const unread = ref(0);
const collapsed = ref(false);
const pwdDialog = ref(false);
const pwdSaving = ref(false);
const pwdForm = reactive({ old_password: '', new_password: '', confirm_password: '' });
const lang = computed({ get: () => state.locale, set: (value) => setLocale(value) });

const ROLE_LABEL = {
  admin: '管理员', store_manager: '店长', store_clerk: '门店店员',
  electrical_engineer: '电气工程师', structural_engineer: '结构工程师', construction_captain: '施工队长',
};

const MENUS = [
  { path: '/dashboard', label: '概览', perm: 'page:dashboard' },
  { path: '/customers', label: '客户档案', roles: ['admin', 'store_manager', 'store_clerk'], perm: 'page:customers' },
  { path: '/sales', label: '门店销售', roles: ['admin', 'store_manager', 'store_clerk'], perm: 'page:sales' },
  { path: '/projects', label: '项目工单', perm: 'page:projects' },
  { path: '/aftersales', label: '售后服务', perm: 'page:aftersales' },
  { path: '/inventory', label: '库存领料', perm: 'page:inventory' },
  { path: '/finance', label: '财务应收', roles: ['admin', 'store_manager'], perm: 'page:finance' },
  { path: '/master', label: '主数据', roles: ['admin'], perm: 'page:master' },
  { path: '/pdm', label: '产品数据', roles: ['admin'], perm: 'page:pdm' },
  { path: '/users', label: '账号管理', roles: ['admin'], perm: 'page:users' },
  { path: '/roles', label: '权限管理', roles: ['admin'], perm: 'page:roles' },
  { path: '/agent', label: 'AI 助手', perm: 'page:agent' },
  { path: '/notifications', label: '消息中心', perm: 'page:notifications' },
];

const menus = computed(() => MENUS.filter((menu) => (!menu.roles || menu.roles.includes(auth.role))
  && (!menu.perm || auth.hasPage(menu.perm))));
const activeMenu = computed(() => {
  if (route.path.startsWith('/projects')) return '/projects';
  return route.path;
});

async function loadUnread() {
  try { unread.value = (await get('/notifications/unread-count')).unread; } catch { /* ignore */ }
}
function logout() {
  auth.logout();
}

function openPasswordDialog() {
  Object.assign(pwdForm, { old_password: '', new_password: '', confirm_password: '' });
  pwdDialog.value = true;
}
async function savePassword() {
  if (!pwdForm.old_password || !pwdForm.new_password) return ElMessage.warning(t('请输入原密码和新密码'));
  if (pwdForm.new_password.length < 6) return ElMessage.warning(t('新密码至少 6 位'));
  if (pwdForm.new_password !== pwdForm.confirm_password) return ElMessage.warning(t('两次输入的密码不一致'));
  pwdSaving.value = true;
  try {
    await post('/auth/password', { old_password: pwdForm.old_password, new_password: pwdForm.new_password });
    ElMessage.success(t('密码修改成功'));
    pwdDialog.value = false;
  } catch (error) {
    ElMessage.error(error.code === 'old_password_invalid' ? t('原密码错误') : (error.message || t('修改失败')));
  } finally {
    pwdSaving.value = false;
  }
}
onMounted(() => {
  loadUnread();
  setInterval(loadUnread, 60000);
});
</script>

<template>
  <el-container style="height: 100%">
    <el-aside :width="collapsed ? '64px' : '200px'" style="background:#001529;transition:width .2s">
      <div style="height:56px;display:flex;align-items:center;justify-content:center;color:#fff;font-weight:700;font-size:15px">
        {{ collapsed ? 'PV' : $t('光伏工程 ERP') }}
      </div>
      <el-menu :default-active="activeMenu" :collapse="collapsed" router
        background-color="#001529" text-color="#c9d1d9" active-text-color="#fff">
        <el-menu-item v-for="menu in menus" :key="menu.path" :index="menu.path">{{ $t(menu.label) }}</el-menu-item>
      </el-menu>
    </el-aside>
    <el-container>
      <el-header style="background:#fff;display:flex;align-items:center;gap:12px;border-bottom:1px solid #ebeef5">
        <el-button text @click="collapsed = !collapsed">☰</el-button>
        <span style="font-weight:600">{{ $t(route.meta.title || '概览') }}</span>
        <div style="flex:1"></div>
        <el-select v-model="lang" size="small" style="width:110px">
          <el-option v-for="l in LANGS" :key="l.value" :label="l.label" :value="l.value" />
        </el-select>
        <el-badge :value="unread" :hidden="!unread">
          <el-button text @click="router.push('/notifications')">{{ $t('消息') }}</el-button>
        </el-badge>
        <el-dropdown>
          <span style="cursor:pointer">
            {{ auth.user?.name }}（{{ $t(ROLE_LABEL[auth.role] || auth.role) }}）
          </span>
          <template #dropdown>
            <el-dropdown-menu>
              <el-dropdown-item disabled>{{ auth.user?.username }}</el-dropdown-item>
              <el-dropdown-item divided @click="openPasswordDialog">{{ $t('修改密码') }}</el-dropdown-item>
              <el-dropdown-item divided @click="logout">{{ $t('退出登录') }}</el-dropdown-item>
            </el-dropdown-menu>
          </template>
        </el-dropdown>
      </el-header>
      <el-main style="padding:0;overflow-y:auto">
        <router-view />
      </el-main>
    </el-container>

    <el-dialog v-model="pwdDialog" :title="$t('修改密码')" width="420px">
      <el-form label-width="100px" @submit.prevent="savePassword">
        <el-form-item :label="$t('原密码')">
          <el-input v-model="pwdForm.old_password" type="password" show-password />
        </el-form-item>
        <el-form-item :label="$t('新密码')">
          <el-input v-model="pwdForm.new_password" type="password" show-password :placeholder="$t('至少 6 位')" />
        </el-form-item>
        <el-form-item :label="$t('确认新密码')">
          <el-input v-model="pwdForm.confirm_password" type="password" show-password @keyup.enter="savePassword" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="pwdDialog = false">{{ $t('取消') }}</el-button>
        <el-button type="primary" :loading="pwdSaving" @click="savePassword">{{ $t('保存') }}</el-button>
      </template>
    </el-dialog>
  </el-container>
</template>
