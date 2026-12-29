<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, provide, reactive, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import {
  Aim, ArrowDown, Bell, Box, Checked, Expand, Fold, Goods, Grid, Key, Lock,
  MagicStick, Money, Odometer, Opportunity, PriceTag, Setting, Shop, ShoppingCart, SwitchButton, Tickets, Tools, TrendCharts, User, UserFilled, Wallet,
} from '@element-plus/icons-vue';
import { useAuthStore } from '@/stores/auth';
import { get, post } from '@/api/client';
import { LANGS, state, setLocale, t } from '@/i18n';
import solarhubLogo from '@/assets/solarhub-logo.svg';

const route = useRoute();
const router = useRouter();
const auth = useAuthStore();
const unread = ref(0);
const sidebarOpened = ref(window.innerWidth > 990);
const isMobile = ref(window.innerWidth <= 768);
const pwdDialog = ref(false);
const pwdSaving = ref(false);
const pwdForm = reactive({ old_password: '', new_password: '', confirm_password: '' });

const currentLang = computed(() => LANGS.find((l) => l.value === state.locale) || LANGS[0]);
const userInitial = computed(() => (auth.user?.name || auth.user?.username || '?').slice(0, 1).toUpperCase());
const collapsed = computed(() => !sidebarOpened.value && !isMobile.value);
const wrapperClass = computed(() => ({
  'hide-sidebar': !sidebarOpened.value && !isMobile.value,
  'open-sidebar': sidebarOpened.value,
  mobile: isMobile.value,
}));

const ROLE_LABEL = {
  admin: '管理员', store_manager: '店长', store_clerk: '门店店员',
  finance: '公司财务', warehouse: '公司仓库',
  electrical_engineer: '电气工程师', structural_engineer: '结构工程师', construction_captain: '施工队长',
  supplier: '供应商', procurement_specialist: '采购专员',
};

// 全部菜单统一为二级结构：一级菜单仅作为分类容器，不绑定路由
const MENUS = [
  {
    key: 'workspace',
    label: '工作台',
    icon: Odometer,
    children: [
      { path: '/dashboard', label: '概览', icon: Odometer, perm: 'page:dashboard' },
      { path: '/sales/activity', label: 'Kanban', icon: TrendCharts, roles: ['admin', 'store_manager', 'store_clerk', 'electrical_engineer', 'structural_engineer', 'construction_captain'] },
      { path: '/agent', label: 'AI 助手', icon: MagicStick, perm: 'page:agent' },
      { path: '/notifications', label: '消息中心', icon: Bell, perm: 'page:notifications' },
    ],
  },
  {
    key: 'customer',
    label: '客户管理',
    icon: User,
    children: [
      { path: '/customers', label: '客户档案', icon: User, roles: ['admin', 'store_manager', 'store_clerk'], perm: 'page:customers' },
      { path: '/leads', label: '线索管理', icon: Aim, roles: ['admin', 'store_manager', 'store_clerk'], perm: 'page:leads' },
      { path: '/prospects', label: '商机管理', icon: Opportunity, roles: ['admin', 'store_manager', 'store_clerk'], perm: 'page:prospects' },
      { path: '/prospect-levels', label: '商机等级', icon: PriceTag, roles: ['admin', 'store_manager', 'store_clerk'], perm: 'page:customer-levels' },
    ],
  },
  {
    key: 'sales',
    label: '销售管理',
    icon: Shop,
    children: [
      { path: '/sales', label: '门店销售', icon: Shop, roles: ['admin', 'store_manager', 'store_clerk'], perm: 'page:sales' },
      { path: '/engineering-kanban', label: '工程看板', icon: Tools, roles: ['admin', 'store_manager', 'electrical_engineer', 'structural_engineer', 'construction_captain'] },
      { path: '/projects', label: '项目工单', icon: Tickets, roles: ['admin', 'store_manager', 'store_clerk', 'electrical_engineer', 'structural_engineer', 'construction_captain', 'finance'], perm: 'page:projects' },
      { path: '/order-simulator', label: '项目订单模拟器', icon: Tickets, roles: ['admin', 'store_manager', 'store_clerk', 'electrical_engineer', 'structural_engineer'], perm: 'page:order-simulator' },
      { path: '/sales/product-pricing', label: '销售状态和价格', icon: Money, roles: ['admin'], perm: 'page:sales-pricing' },
      { path: '/promotions', label: '促销管理', icon: PriceTag, roles: ['admin', 'store_manager', 'store_clerk'], perm: 'page:promotions' },
      { path: '/commissions', label: '提成与成交量', icon: Money, roles: ['admin', 'store_manager', 'store_clerk'], perm: 'page:commissions' },
      { path: '/targets', label: '门店目标', icon: TrendCharts, roles: ['admin', 'store_manager', 'store_clerk'], perm: 'page:targets' },
    ],
  },
  {
    key: 'procurement',
    label: '采购管理',
    icon: ShoppingCart,
    children: [
      { path: '/procurement/quotes', label: '经销商报价', icon: PriceTag, roles: ['admin', 'procurement_specialist'], perm: 'page:procurement' },
      { path: '/procurement/compare', label: '报价对比', icon: TrendCharts, roles: ['admin', 'procurement_specialist'], perm: 'page:procurement' },
      { path: '/procurement/approvals', label: '报价审批', icon: Checked, roles: ['admin', 'procurement_specialist'], perm: 'page:procurement' },
      { path: '/procurement/cost-prices', label: '成本价管理', icon: Money, roles: ['admin', 'procurement_specialist'], perm: 'page:procurement-costs' },
      { path: '/procurement/product-attributes', label: '采购业务属性', icon: Checked, roles: ['admin', 'procurement_specialist'], perm: 'page:procurement-product-attributes' },
      { path: '/supplier-approvals', label: '供货价审批', icon: Checked, roles: ['admin'], perm: 'page:supplier-approvals' },
      { path: '/procurement/suppliers', label: '供应商主数据', icon: Goods, roles: ['admin'], perm: 'page:procurement-suppliers' },
    ],
  },
  {
    key: 'product',
    label: '产品管理',
    icon: Goods,
    children: [
      { path: '/pdm', label: '产品主数据', icon: Goods, roles: ['admin', 'store_manager', 'store_clerk'], perm: 'page:pdm' },
      { path: '/pdm/parameters', label: '产品参数', icon: Grid, roles: ['admin'], perm: 'page:pdm-parameters' },
    ],
  },
  {
    key: 'operations',
    label: '运营管理',
    icon: Tools,
    children: [
      { path: '/inventory', label: '库存领料', icon: Box, perm: 'page:inventory' },
      { path: '/finance', label: '财务应收', icon: Wallet, roles: ['admin', 'store_manager', 'finance'], perm: 'page:finance' },
      { path: '/aftersales', label: '售后服务', icon: Tools, roles: ['admin', 'store_manager', 'store_clerk', 'electrical_engineer', 'structural_engineer', 'construction_captain', 'finance'], perm: 'page:aftersales' },
      { path: '/approvals', label: '审批管理', icon: Checked, roles: ['admin', 'store_manager', 'store_clerk'], perm: 'page:approvals' },
    ],
  },
  {
    key: 'system',
    label: '系统管理',
    icon: Grid,
    children: [
      { path: '/system/settings', label: '系统设置', icon: Setting, roles: ['admin'] },
      { path: '/master', label: '主数据', icon: Grid, roles: ['admin'], perm: 'page:master' },
      { path: '/supplier', label: '供应商产品', icon: Goods, roles: ['supplier'], perm: 'page:supplier' },
      { path: '/users', label: '账号管理', icon: UserFilled, roles: ['admin'], perm: 'page:users' },
      { path: '/roles', label: '权限管理', icon: Lock, roles: ['admin'], perm: 'page:roles' },
    ],
  },
];

const menus = computed(() => MENUS.map((group) => ({
  ...group,
  children: group.children.filter((item) => (!item.roles || item.roles.includes(auth.role))
    && (!item.perm || auth.hasPage(item.perm))),
})).filter((group) => group.children.length > 0));
const activeMenu = computed(() => {
  if (route.path.startsWith('/projects')) return '/projects';
  return route.path;
});
const menuRef = ref(null);
const openedGroups = ref([]);
const activeGroupKey = computed(() => {
  const group = menus.value.find((item) => item.children.some((child) => child.path === activeMenu.value));
  return group?.key || '';
});

function openActiveGroup() {
  const key = activeGroupKey.value;
  if (!key) return;
  // 手风琴模式：只保留当前一级菜单展开
  openedGroups.value = [key];
  nextTick(() => {
    if (!collapsed.value && menuRef.value?.open) menuRef.value.open(key);
  });
}
function onGroupOpen(key) {
  // 展开一个一级菜单时折叠其他一级菜单
  openedGroups.value = [key];
}
function onGroupClose(key) {
  openedGroups.value = openedGroups.value.filter((item) => item !== key);
}

const sidebarScrollbarRef = ref(null);
let labelFitTimer = null;

// 菜单文字超出侧栏可用宽度时循环滚动显示
function fitMenuLabels() {
  const root = sidebarScrollbarRef.value?.$el;
  if (!root) return;
  root.querySelectorAll('.menu-label').forEach((label) => {
    label.classList.remove('text-scroll');
    label.style.removeProperty('--menu-scroll-len');
    if (collapsed.value) return;
    // 侧栏展开时有 0.28s 宽度过渡，过渡中宽度不可信，跳过等下次测量
    if (label.clientWidth < 40) return;
    const inner = label.firstElementChild;
    const overflow = (inner ? inner.scrollWidth : label.scrollWidth) - label.clientWidth;
    if (overflow <= 1) return;
    label.style.setProperty('--menu-scroll-len', `-${overflow + 8}px`);
    label.classList.add('text-scroll');
  });
}

function scheduleFitMenuLabels(delay = 0) {
  if (labelFitTimer) clearTimeout(labelFitTimer);
  labelFitTimer = setTimeout(() => nextTick(fitMenuLabels), delay);
}

// 语言切换 / 菜单变化 / 路由切换后立即重测
watch([menus, () => state.locale, () => route.path], () => {
  scheduleFitMenuLabels();
  openActiveGroup();
});
watch(activeGroupKey, () => openActiveGroup());
// 折叠↔展开有宽度过渡，等过渡结束后再测；展开时同步打开当前页面所属分组
watch(collapsed, (value) => {
  scheduleFitMenuLabels(320);
  if (!value) openActiveGroup();
});
watch(menus, () => openActiveGroup(), { immediate: true });

let unreadTimer = null;
async function loadUnread() {
  try {
    const data = await get('/notifications/unread-count');
    unread.value = Number(data.unread) || 0;
  } catch { /* ignore */ }
}
// 页面内标记已读后立即刷新右上角未读数，无需等轮询
provide('refreshUnread', loadUnread);
function logout() {
  auth.logout();
}

function toggleSidebar() {
  sidebarOpened.value = !sidebarOpened.value;
}
function onMenuSelect() {
  if (isMobile.value) sidebarOpened.value = false;
}
function syncViewport() {
  const width = window.innerWidth;
  if (width <= 768) {
    isMobile.value = true;
    sidebarOpened.value = false;
  } else {
    isMobile.value = false;
    sidebarOpened.value = width > 990;
  }
}
watch(() => route.path, () => {
  if (isMobile.value) sidebarOpened.value = false;
});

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
  unreadTimer = setInterval(loadUnread, 60000);
  window.addEventListener('resize', syncViewport);
  syncViewport();
  scheduleFitMenuLabels();
});
onBeforeUnmount(() => {
  clearInterval(unreadTimer);
  if (labelFitTimer) clearTimeout(labelFitTimer);
  window.removeEventListener('resize', syncViewport);
});
</script>

<template>
  <div class="app-wrapper" :class="wrapperClass">
    <div v-if="isMobile && sidebarOpened" class="app-mask" @click="sidebarOpened = false" />

    <aside class="sidebar-container">
      <div class="sidebar-logo">
        <img v-if="!collapsed" :src="solarhubLogo" alt="SOLARHUB" class="sidebar-logo-img" />
        <span v-else class="sidebar-logo-mark">S</span>
      </div>
      <el-scrollbar ref="sidebarScrollbarRef" class="sidebar-scrollbar">
        <el-menu ref="menuRef" :default-active="activeMenu" :default-openeds="openedGroups"
          unique-opened :collapse="collapsed" :collapse-transition="false" router
          @open="onGroupOpen" @close="onGroupClose" @select="onMenuSelect">
          <el-sub-menu v-for="group in menus" :key="group.key" :index="group.key"
            popper-class="sidebar-submenu-popper">
            <template #title>
              <el-icon><component :is="group.icon" /></el-icon>
              <span class="menu-label"><span class="menu-label-inner">{{ $t(group.label) }}</span></span>
            </template>
            <el-menu-item v-for="menu in group.children" :key="menu.path" :index="menu.path">
              <el-icon><component :is="menu.icon" /></el-icon>
              <template #title><span class="menu-label"><span class="menu-label-inner">{{ $t(menu.label) }}</span></span></template>
            </el-menu-item>
          </el-sub-menu>
        </el-menu>
      </el-scrollbar>
    </aside>

    <div class="main-container">
      <header class="navbar">
        <div class="hamburger-container" @click="toggleSidebar">
          <el-icon :size="18">
            <Expand v-if="collapsed || (isMobile && !sidebarOpened)" />
            <Fold v-else />
          </el-icon>
        </div>
        <el-breadcrumb separator="/" class="breadcrumb-container">
          <el-breadcrumb-item :to="{ path: auth.homePath }">{{ $t('首页') }}</el-breadcrumb-item>
          <el-breadcrumb-item>{{ $t(route.meta.title || '概览') }}</el-breadcrumb-item>
        </el-breadcrumb>

        <div class="navbar-right">
          <el-dropdown trigger="click" @command="setLocale">
            <div class="navbar-icon">
              <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.6">
                <circle cx="12" cy="12" r="9" />
                <path d="M3 12h18M12 3c2.5 2.6 3.8 5.7 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.7-3.8-9S9.5 5.6 12 3z" />
              </svg>
              <span class="lang-label">{{ currentLang.label }}</span>
            </div>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item v-for="l in LANGS" :key="l.value" :command="l.value"
                  :disabled="l.value === state.locale">{{ l.label }}</el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>

          <el-badge v-if="auth.hasPage('page:notifications')" :value="unread" :hidden="!unread" class="notice-badge">
            <div class="navbar-icon" @click="router.push('/notifications')">
              <el-icon :size="18"><Bell /></el-icon>
              <span class="icon-label">{{ $t('消息') }}</span>
            </div>
          </el-badge>

          <el-dropdown trigger="click">
            <div class="navbar-user">
              <span class="navbar-avatar">{{ userInitial }}</span>
              <span class="navbar-username">{{ auth.user?.name }}</span>
              <el-icon :size="12"><ArrowDown /></el-icon>
            </div>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item disabled>
                  {{ auth.user?.username }}（{{ $t(ROLE_LABEL[auth.role] || auth.role) }}）
                </el-dropdown-item>
                <el-dropdown-item v-if="isMobile && auth.hasPage('page:notifications')" divided @click="router.push('/notifications')">
                  <el-icon><Bell /></el-icon>{{ $t('消息中心') }}{{ unread ? ` (${unread})` : '' }}
                </el-dropdown-item>
                <el-dropdown-item divided @click="openPasswordDialog">
                  <el-icon><Key /></el-icon>{{ $t('修改密码') }}
                </el-dropdown-item>
                <el-dropdown-item divided @click="logout">
                  <el-icon><SwitchButton /></el-icon>{{ $t('退出登录') }}
                </el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
        </div>
      </header>

      <main class="app-main">
        <router-view />
      </main>
    </div>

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
  </div>
</template>

<style scoped>
.app-wrapper {
  position: relative;
  display: flex;
  width: 100%;
  height: 100%;
  background: #f0f2f5;
}

.sidebar-container {
  position: fixed;
  top: 0;
  bottom: 0;
  left: 0;
  z-index: 1001;
  display: flex;
  flex-direction: column;
  width: 210px;
  overflow: hidden;
  background: #001529;
  transition: width 0.28s, transform 0.28s;
}

.app-wrapper.hide-sidebar .sidebar-container {
  width: 64px;
}

.app-wrapper.mobile .sidebar-container {
  width: 210px !important;
  transform: translateX(-100%);
}

.app-wrapper.mobile.open-sidebar .sidebar-container {
  transform: translateX(0);
  box-shadow: 2px 0 8px rgba(0, 0, 0, 0.15);
}

.sidebar-logo {
  flex: none;
  height: 48px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 14px;
  background: #002140;
  color: #fff;
  white-space: nowrap;
  overflow: hidden;
}

.sidebar-logo-img {
  display: block;
  width: 100%;
  max-width: 168px;
  height: 28px;
  object-fit: contain;
}

.sidebar-logo-mark {
  color: #d96b21;
  font-family: 'Arial Black', 'Segoe UI Black', Arial, sans-serif;
  font-size: 22px;
  font-weight: 900;
  line-height: 1;
}

.sidebar-scrollbar {
  flex: 1;
  min-height: 0;
}

.sidebar-scrollbar :deep(.el-menu) {
  --el-menu-bg-color: transparent;
  --el-menu-text-color: #bfcbd9;
  --el-menu-hover-bg-color: rgba(255, 255, 255, 0.08);
  --el-menu-active-color: #ffffff;
  border-right: none;
}

.sidebar-scrollbar :deep(.el-sub-menu__title) {
  height: 48px;
  line-height: 48px;
  margin: 4px 8px;
  border-radius: 6px;
}

.sidebar-scrollbar :deep(.el-sub-menu__title:hover),
.sidebar-scrollbar :deep(.el-sub-menu.is-active > .el-sub-menu__title) {
  color: #fff;
}

.sidebar-scrollbar :deep(.el-sub-menu.is-active > .el-sub-menu__title) {
  background: rgba(255, 255, 255, 0.06);
}

.sidebar-scrollbar :deep(.el-sub-menu .el-menu) {
  background: rgba(0, 0, 0, 0.16);
}

.sidebar-scrollbar :deep(.el-menu-item) {
  height: 42px;
  line-height: 42px;
  margin: 2px 8px;
  border-radius: 6px;
}

.sidebar-scrollbar :deep(.el-sub-menu .el-menu-item) {
  padding-left: 36px !important;
}

.sidebar-scrollbar :deep(.el-menu-item:hover) {
  color: #fff;
}

.sidebar-scrollbar :deep(.el-menu-item.is-active) {
  background: var(--el-color-primary);
  color: #fff;
}

/* 菜单文字过长时单行裁切；仅在鼠标悬浮该菜单项时才滚动 */
.sidebar-scrollbar :deep(.menu-label) {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
}

.sidebar-scrollbar :deep(.menu-label-inner) {
  display: inline-block;
  white-space: nowrap;
}

.sidebar-scrollbar :deep(.menu-label.text-scroll) {
  -webkit-mask-image: linear-gradient(90deg, #000 0, #000 calc(100% - 12px), transparent 100%);
  mask-image: linear-gradient(90deg, #000 0, #000 calc(100% - 12px), transparent 100%);
}

.sidebar-scrollbar :deep(.el-menu-item:hover .menu-label.text-scroll .menu-label-inner),
.sidebar-scrollbar :deep(.el-sub-menu__title:hover .menu-label.text-scroll .menu-label-inner) {
  animation: menu-label-scroll 5s ease-in-out infinite;
  will-change: transform;
}

@keyframes menu-label-scroll {
  0%, 8% { transform: translateX(0); }
  50%, 62% { transform: translateX(var(--menu-scroll-len, -24px)); }
  100% { transform: translateX(0); }
}

.sidebar-scrollbar :deep(.el-menu--collapse) {
  width: 100%;
}

.sidebar-scrollbar :deep(.el-menu--collapse .el-menu-item),
.sidebar-scrollbar :deep(.el-menu--collapse .el-sub-menu__title) {
  padding: 0;
  justify-content: center;
}

.sidebar-scrollbar :deep(.el-menu--collapse .el-sub-menu__title .menu-label),
.sidebar-scrollbar :deep(.el-menu--collapse .el-sub-menu__title .el-sub-menu__icon-arrow) {
  display: none;
}

.main-container {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
  height: 100%;
  margin-left: 210px;
  background: #f0f2f5;
  transition: margin-left 0.28s;
}

.app-wrapper.hide-sidebar .main-container {
  margin-left: 64px;
}

.app-wrapper.mobile .main-container {
  margin-left: 0;
}

.navbar {
  position: relative;
  z-index: 999;
  flex: none;
  display: flex;
  align-items: center;
  height: 48px;
  background: #fff;
  box-shadow: 0 1px 4px rgba(0, 21, 41, 0.08);
}

.hamburger-container {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 48px;
  height: 48px;
  color: #303133;
  cursor: pointer;
  transition: background 0.2s;
}

.hamburger-container:hover,
.navbar-icon:hover,
.navbar-user:hover {
  background: #f6f6f6;
}

.breadcrumb-container {
  display: flex;
  align-items: center;
  min-width: 0;
  min-height: 32px;
  margin-left: 8px;
  padding: 4px 0 7px;
  overflow: hidden;
  white-space: nowrap;
  line-height: 22px;
}

.breadcrumb-container :deep(.el-breadcrumb__item),
.breadcrumb-container :deep(.el-breadcrumb__inner) {
  display: inline-flex;
  align-items: center;
  min-height: 22px;
  line-height: 22px;
}

.breadcrumb-container :deep(.el-breadcrumb__inner) {
  padding-bottom: 1px;
}

.navbar-right {
  display: flex;
  align-items: center;
  height: 100%;
  margin-left: auto;
  color: #303133;
}

.navbar-icon {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 48px;
  min-width: 40px;
  padding: 0 10px;
  font-size: 14px;
  cursor: pointer;
  transition: background 0.2s;
}

.icon-label {
  white-space: nowrap;
}

.navbar-user {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 48px;
  padding: 0 12px 0 8px;
  cursor: pointer;
  transition: background 0.2s;
}

.navbar-avatar {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 28px;
  height: 28px;
  border-radius: 50%;
  background: var(--el-color-primary);
  color: #fff;
  font-size: 13px;
  font-weight: 600;
}

.navbar-username {
  max-width: 140px;
  overflow: hidden;
  font-size: 14px;
  /* 显式行高 + 底部内边距：避免 overflow:hidden 裁掉 g/y 等下伸字母 */
  line-height: 20px;
  padding-bottom: 3px;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.notice-badge {
  display: flex;
  align-items: center;
}

.notice-badge :deep(.el-badge__content.is-fixed) {
  top: 10px;
  right: 10px;
}

.app-main {
  flex: 1;
  min-height: 0;
  min-width: 0;
  overflow-x: hidden;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
}

.app-mask {
  position: fixed;
  inset: 0;
  z-index: 1000;
  background: rgba(0, 0, 0, 0.3);
}

@media (max-width: 768px) {
  .breadcrumb-container {
    display: none;
  }

  .navbar-username {
    display: none;
  }

  .icon-label {
    display: none;
  }
}

@media (max-width: 480px) {
  .lang-label {
    display: none;
  }
}
</style>

<style>
/* 侧栏折叠后二级菜单弹层保持统一深色风格 */
.sidebar-submenu-popper {
  border: none !important;
  background: #001529 !important;
}
.sidebar-submenu-popper .el-menu--popup {
  min-width: 160px;
  padding: 6px;
  background: transparent;
}
.sidebar-submenu-popper .el-menu--popup .el-menu-item {
  height: 42px;
  line-height: 42px;
  margin: 2px 0;
  border-radius: 6px;
  color: #bfcbd9;
}
.sidebar-submenu-popper .el-menu--popup .el-menu-item:hover {
  color: #fff;
  background: rgba(255, 255, 255, 0.08);
}
.sidebar-submenu-popper .el-menu--popup .el-menu-item.is-active {
  color: #fff;
  background: var(--el-color-primary);
}
</style>
