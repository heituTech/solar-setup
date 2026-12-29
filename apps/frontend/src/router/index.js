import { createRouter, createWebHistory } from 'vue-router';
import { useAuthStore } from '@/stores/auth';

const routes = [
  { path: '/login', component: () => import('@/views/LoginView.vue'), meta: { public: true } },
  { path: '/register', component: () => import('@/views/auth/RegisterView.vue'), meta: { public: true } },
  {
    path: '/',
    component: () => import('@/layout/ErpLayout.vue'),
    redirect: '/dashboard',
    children: [
      { path: 'dashboard', component: () => import('@/views/DashboardView.vue'), meta: { title: '概览', perm: 'page:dashboard' } },
      { path: 'sales', component: () => import('@/views/sales/SalesOrdersView.vue'), meta: { title: '门店销售', roles: ['admin', 'store_manager', 'store_clerk'], perm: 'page:sales' } },
      { path: 'sales/activity', component: () => import('@/views/sales/SalesActivityView.vue'), meta: { title: 'Kanban', roles: ['admin', 'store_manager', 'store_clerk', 'electrical_engineer', 'structural_engineer', 'construction_captain'] } },
      { path: 'promotions', name: 'promotions', component: () => import('@/views/promotions/PromotionsView.vue'), meta: { title: '促销管理', roles: ['admin', 'store_manager', 'store_clerk'], perm: 'page:promotions' } },
      { path: 'procurement/quotes', name: 'procurement-quotes', component: () => import('@/views/procurement/ProcurementView.vue'), meta: { title: '经销商报价', tab: 'quotes', roles: ['admin', 'procurement_specialist'], perm: 'page:procurement' } },
      { path: 'procurement/compare', name: 'procurement-compare', component: () => import('@/views/procurement/ProcurementView.vue'), meta: { title: '报价对比', tab: 'compare', roles: ['admin', 'procurement_specialist'], perm: 'page:procurement' } },
      { path: 'procurement/approvals', name: 'procurement-approvals', component: () => import('@/views/procurement/ProcurementView.vue'), meta: { title: '报价审批', tab: 'approvals', roles: ['admin', 'procurement_specialist'], perm: 'page:procurement' } },
      { path: 'order-simulator', name: 'order-simulator', component: () => import('@/views/order-simulator/OrderSimulatorView.vue'), meta: { title: '项目订单模拟器', roles: ['admin', 'store_manager', 'store_clerk', 'electrical_engineer', 'structural_engineer'], perm: 'page:order-simulator' } },
      { path: 'commissions', component: () => import('@/views/sales/CommissionsView.vue'), meta: { title: '提成与成交量', roles: ['admin', 'store_manager', 'store_clerk'], perm: 'page:commissions' } },
      { path: 'customers', name: 'customers', component: () => import('@/views/customers/CustomersView.vue'), meta: { title: '客户档案', roles: ['admin', 'store_manager', 'store_clerk'], perm: 'page:customers' } },
      { path: 'prospect-levels', name: 'prospect-levels', component: () => import('@/views/customers/ProspectLevelsView.vue'), meta: { title: '商机等级', roles: ['admin', 'store_manager', 'store_clerk'], perm: 'page:customer-levels' } },
      { path: 'leads', name: 'leads', component: () => import('@/views/customers/LeadsView.vue'), meta: { title: '线索管理', roles: ['admin', 'store_manager', 'store_clerk'], perm: 'page:leads' } },
      { path: 'prospects', name: 'prospects', component: () => import('@/views/customers/ProspectsView.vue'), meta: { title: '商机管理', roles: ['admin', 'store_manager', 'store_clerk'], perm: 'page:prospects' } },
      { path: 'engineering-kanban', name: 'engineering-kanban', component: () => import('@/views/engineering/EngineeringKanbanView.vue'), meta: { title: '工程看板', roles: ['admin', 'store_manager', 'electrical_engineer', 'structural_engineer', 'construction_captain'] } },
      { path: 'projects', component: () => import('@/views/project/ProjectsView.vue'), meta: { title: '项目工单', perm: 'page:projects' } },
      { path: 'projects/:id', component: () => import('@/views/project/ProjectDetailView.vue'), meta: { title: '项目详情', perm: 'page:projects' } },
      { path: 'aftersales', component: () => import('@/views/aftersales/AftersalesView.vue'), meta: { title: '售后服务', perm: 'page:aftersales' } },
      { path: 'inventory', component: () => import('@/views/inventory/InventoryView.vue'), meta: { title: '库存领料', perm: 'page:inventory' } },
      { path: 'finance', component: () => import('@/views/finance/FinanceView.vue'), meta: { title: '财务应收', roles: ['admin', 'store_manager', 'finance'], perm: 'page:finance' } },
      { path: 'targets', component: () => import('@/views/targets/MonthlyTargetsView.vue'), meta: { title: '门店目标', roles: ['admin', 'store_manager', 'store_clerk'], perm: 'page:targets' } },
      { path: 'approvals', component: () => import('@/views/approvals/ApprovalsView.vue'), meta: { title: '审批管理', roles: ['admin', 'store_manager', 'store_clerk'], perm: 'page:approvals' } },
      { path: 'master', component: () => import('@/views/master/MasterDataView.vue'), meta: { title: '主数据', roles: ['admin'], perm: 'page:master', masterTabs: ['stores', 'engineers', 'crews'] } },
      { path: 'procurement/cost-prices', name: 'procurement-cost-prices', component: () => import('@/views/procurement/ProcurementCostView.vue'), meta: { title: '成本价管理', roles: ['admin', 'procurement_specialist'], perm: 'page:procurement-costs' } },
      { path: 'procurement/product-attributes', name: 'procurement-product-attributes', component: () => import('@/views/procurement/ProcurementAttributesView.vue'), meta: { title: '采购业务属性', roles: ['admin', 'procurement_specialist'], perm: 'page:procurement-product-attributes' } },
      { path: 'sales/product-pricing', name: 'sales-product-pricing', component: () => import('@/views/sales/ProductPricingView.vue'), meta: { title: '销售状态和价格', roles: ['admin'] } },
      { path: 'procurement/suppliers', name: 'procurement-suppliers', component: () => import('@/views/master/MasterDataView.vue'), meta: { title: '供应商主数据', roles: ['admin'], perm: 'page:procurement-suppliers', masterTab: 'suppliers' } },
      { path: 'pdm', component: () => import('@/views/pdm/PdmView.vue'), meta: { title: '产品主数据（PDM）', roles: ['admin', 'store_manager', 'store_clerk'], perm: 'page:pdm' } },
      { path: 'pdm/parameters', component: () => import('@/views/pdm/ProductParametersView.vue'), meta: { title: '产品参数', roles: ['admin'], perm: 'page:pdm-parameters' } },
      { path: 'supplier-approvals', component: () => import('@/views/supplier/SupplierPriceApprovalsView.vue'), meta: { title: '供货价审批', roles: ['admin'], perm: 'page:supplier-approvals' } },
      { path: 'supplier', component: () => import('@/views/supplier/SupplierProductsView.vue'), meta: { title: '供应商产品', roles: ['supplier'], perm: 'page:supplier' } },
      { path: 'users', component: () => import('@/views/auth/UsersView.vue'), meta: { title: '账号管理', roles: ['admin'], perm: 'page:users' } },
      { path: 'roles', name: 'roles', component: () => import('@/views/auth/RolesView.vue'), meta: { title: '权限管理', roles: ['admin'], perm: 'page:roles' } },
      { path: 'system/settings', name: 'system-settings', component: () => import('@/views/system/SystemSettingsView.vue'), meta: { title: '系统设置', roles: ['admin'] } },
      { path: 'agent', component: () => import('@/views/agent/AgentView.vue'), meta: { title: 'AI 助手', perm: 'page:agent' } },
      { path: 'notifications', component: () => import('@/views/notification/NotificationsView.vue'), meta: { title: '消息中心', perm: 'page:notifications' } },
    ],
  },
  { path: '/:pathMatch(.*)*', redirect: '/dashboard' },
];

const router = createRouter({
  history: createWebHistory('/erp/'),
  routes,
});

router.beforeEach(async (to) => {
  if (to.meta.public) return true;
  const auth = useAuthStore();
  if (!auth.token) return { path: '/login', query: { redirect: to.fullPath } };
  if (!auth.user) {
    const okUser = await auth.refresh();
    if (!okUser) return { path: '/login', query: { redirect: to.fullPath } };
  }
  if (!Array.isArray(auth.user?.permissions) || !Array.isArray(auth.user?.api_permissions)) await auth.refresh();
  if (to.meta.perm && !auth.hasPage(to.meta.perm)) {
    return to.path === auth.homePath ? false : { path: auth.homePath };
  }
  if (!to.meta.perm && to.meta.roles && !to.meta.roles.includes(auth.role)) return { path: auth.homePath };
  return true;
});

// 发版后旧页面仍持有旧 chunk 哈希时，动态导入会失败；自动整页刷新一次取回新入口
let reloadedAt = 0;
router.onError((error) => {
  const message = String(error && error.message ? error.message : '');
  if (!/dynamically imported module|module script failed/i.test(message)) return;
  const now = Date.now();
  if (now - reloadedAt < 10000) return;
  reloadedAt = now;
  window.location.reload();
});

export default router;
