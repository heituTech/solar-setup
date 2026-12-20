'use strict';

const { roles } = require('../common/auth');
const { isAdmin } = require('../common/scope');
const inventoryService = require('./service');
const projectService = require('../project/service');
const notificationService = require('../notification/service');

// 门店经理负责本店领料与出库；公司仓库（warehouse）与系统管理员（admin）可跨门店处理库存与出入库
const storeTeam = roles('store_manager', 'store_clerk', 'warehouse');
const managers = roles('admin', 'store_manager', 'warehouse');
const staff = roles('store_manager', 'store_clerk', 'warehouse', 'electrical_engineer', 'structural_engineer', 'construction_captain');
// 领料单查询：公司财务可查看项目详情内的领料记录（只读）
const issueReaders = roles('store_manager', 'store_clerk', 'warehouse', 'electrical_engineer', 'structural_engineer', 'construction_captain', 'finance');

async function listStocks(ctx) { ctx.body = await inventoryService.listStocks(ctx.app.db, ctx.query, ctx.state.user); }
async function adjust(ctx) { ctx.body = await inventoryService.adjustStock(ctx.app.db, ctx.request.body || {}, ctx.state.user); }
async function precheck(ctx) {
  const body = ctx.request.body || {};
  const user = ctx.state.user;
  const storeId = isAdmin(user) && body.store_id ? Number(body.store_id) : user.store_id;
  ctx.body = await inventoryService.checkAvailability(ctx.app.db, storeId, body.items);
}
async function lowStock(ctx) { ctx.body = { items: await inventoryService.lowStock(ctx.app.db, ctx.state.user) }; }
async function listIssues(ctx) { ctx.body = await inventoryService.listIssues(ctx.app.db, ctx.query, ctx.state.user); }
async function listMovements(ctx) { ctx.body = await inventoryService.listMovements(ctx.app.db, ctx.query, ctx.state.user); }

async function createIssue(ctx) {
  const result = await inventoryService.createIssue(ctx.app.db, ctx.request.body || {}, ctx.state.user);
  const project = await projectService.getProjectRaw(ctx.app.db, ctx.request.body.project_id);
  await notificationService.dispatch(ctx.app, {
    roles: ['store_manager'], storeId: project.store_id,
    title: `领料申请待审批：${result.issue_no}`,
    content: `项目 ${project.project_no}（${project.customer_name}）提交领料申请，预计成本 ${result.total_cost}，请审批。`,
    type: 'project', bizType: 'material_issue', bizId: result.id,
  });
  ctx.body = result;
  ctx.status = 201;
}

async function approve(ctx) {
  ctx.body = await inventoryService.approveIssue(ctx.app.db, ctx.params.id, ctx.state.user);
}

async function issueOut(ctx) {
  const result = await inventoryService.issueOut(ctx.app.db, ctx.params.id, ctx.state.user);
  const [rows] = await ctx.app.db.query('SELECT * FROM material_issues WHERE id = ? LIMIT 1', [ctx.params.id]);
  if (rows.length) {
    const project = await projectService.getProjectRaw(ctx.app.db, rows[0].project_id);
    if (project.captain_user_id) {
      await notificationService.dispatch(ctx.app, {
        userIds: [project.captain_user_id],
        title: `材料已出库：${project.project_no}`,
        content: `项目 ${project.project_no} 的材料已出库，可开始施工。`,
        type: 'project', bizType: 'project', bizId: project.id,
      });
    }
  }
  ctx.body = result;
}

async function returnMaterials(ctx) {
  ctx.body = await inventoryService.returnMaterials(ctx.app.db, ctx.params.id, ctx.request.body || {}, ctx.state.user);
}

// 库存数据硬删除：仅系统管理员，用于清理初始化/测试等错误数据
async function removeStock(ctx) { ctx.body = await inventoryService.deleteStock(ctx.app.db, ctx.params.id, ctx.state.user); }
async function removeMovement(ctx) { ctx.body = await inventoryService.deleteMovement(ctx.app.db, ctx.params.id, ctx.state.user); }
async function removeIssue(ctx) { ctx.body = await inventoryService.deleteIssue(ctx.app.db, ctx.params.id, ctx.state.user); }

function mount(router, app) {
  router.get('/pv/api/erp/inventory/stocks', app.auth, staff, listStocks);
  router.post('/pv/api/erp/inventory/stocks/adjust', app.auth, managers, adjust);
  router.post('/pv/api/erp/inventory/precheck', app.auth, storeTeam, precheck);
  router.get('/pv/api/erp/inventory/low-stock', app.auth, staff, lowStock);
  router.get('/pv/api/erp/inventory/issues', app.auth, issueReaders, listIssues);
  router.post('/pv/api/erp/inventory/issues', app.auth, storeTeam, createIssue);
  router.post('/pv/api/erp/inventory/issues/:id/approve', app.auth, managers, approve);
  router.post('/pv/api/erp/inventory/issues/:id/out', app.auth, managers, issueOut);
  router.post('/pv/api/erp/inventory/issues/:id/return', app.auth, managers, returnMaterials);
  router.get('/pv/api/erp/inventory/movements', app.auth, managers, listMovements);
  router.delete('/pv/api/erp/inventory/stocks/:id', app.auth, roles('admin'), removeStock);
  router.delete('/pv/api/erp/inventory/movements/:id', app.auth, roles('admin'), removeMovement);
  router.delete('/pv/api/erp/inventory/issues/:id', app.auth, roles('admin'), removeIssue);
}

module.exports = { mount };
