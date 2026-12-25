import { defineStore } from 'pinia';
import { get, post, getToken, setToken, getStoredUser, setStoredUser } from '@/api/client';

export const useAuthStore = defineStore('auth', {
  state: () => ({
    token: getToken(),
    user: getStoredUser(),
    loading: false,
  }),
  getters: {
    authenticated: (state) => Boolean(state.token && state.user),
    role: (state) => state.user?.role || 'guest',
    isAdmin: (state) => state.user?.role === 'admin',
    isSupplier: (state) => state.user?.role === 'supplier',
    // 登录后落地页：供应商账号只有产品页
    homePath: (state) => (state.user?.role === 'supplier' ? '/supplier' : '/dashboard'),
    isManager: (state) => ['admin', 'store_manager'].includes(state.user?.role),
    canSell: (state) => ['admin', 'store_manager', 'store_clerk'].includes(state.user?.role),
    // 客户付款金额录入（收款核销）：仅公司财务与系统管理员
    canReceive: (state) => ['admin', 'finance'].includes(state.user?.role),
    // 项目收款确认：仅销售经理（店长）与系统管理员
    canConfirmReceipt: (state) => ['admin', 'store_manager'].includes(state.user?.role),
    // 库存录入/盘点：系统管理员与仓库管理员跨门店，店长仅本店
    canStock: (state) => ['admin', 'store_manager', 'warehouse'].includes(state.user?.role),
    hasPage: (state) => (code) => {
      if (state.user?.role === 'admin') return true;
      if (!Array.isArray(state.user?.permissions)) return true;
      return state.user.permissions.includes(code);
    },
    // API 级权限判定：admin 恒允许；其余角色仅当权限页单独授予该接口码（登录/me 下发 api_permissions）
    canApi: (state) => (code) => {
      if (state.user?.role === 'admin') return true;
      return Array.isArray(state.user?.api_permissions) && state.user.api_permissions.includes(code);
    },
  },
  actions: {
    saveSession(data) {
      this.token = data.token;
      this.user = data.user;
      setToken(data.token);
      setStoredUser(data.user);
    },
    async login(payload) {
      this.loading = true;
      try { this.saveSession(await post('/auth/login', payload)); }
      finally { this.loading = false; }
    },
    async loginWithCode(payload) {
      this.loading = true;
      try { this.saveSession(await post('/auth/login-code/verify', payload)); }
      finally { this.loading = false; }
    },
    async refresh() {
      if (!this.token) return false;
      try {
        const data = await get('/auth/me');
        this.user = data.user;
        setStoredUser(data.user);
        return true;
      } catch {
        return false;
      }
    },
    logout() {
      setToken('');
      setStoredUser(null);
      this.token = '';
      this.user = null;
      window.location.href = '/erp/login';
    },
  },
});
