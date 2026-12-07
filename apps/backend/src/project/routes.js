'use strict';

const { roles } = require('../common/auth');
const { withTransaction } = require('../common/db');
const { actorOf } = require('../common/http');
const projectService = require('./service');
const financeService = require('../finance/service');
const inventoryService = require('../inventory/service');
const notificationService = require('../notification/service');

const storeTeam = roles('store_manager', 'store_clerk');
const managers = roles('store_manager');
const surveyTeam = roles('store_manager', 'store_clerk', 'electrical_engineer', 'structural_engineer');
const captains = roles('construction_captain');

async function listProjects(ctx) {
  ctx.body = await projectService.listProjects(ctx.app.db, ctx.query, ctx.state.user);
}

async function getProjectDetail(ctx) {
  const id = Number(ctx.params.id);
  const user = ctx.state.user;
  const bundle = await projectService.getProjectBundle(ctx.app.db, id, user);
  const finance = await financeService.getProjectFinance(ctx.app.db, id);
  const issues = await inventoryService.listIssues(ctx.app.db, { project_id: id, page_size: 100 }, user);

  const entityIds = [
    id,
    bundle.survey ? bundle.survey.id : null,
    ...bundle.quotes.map((quote) => quote.id),
    bundle.contract ? bundle.contract.id : null,
    bundle.acceptance ? bundle.acceptance.id : null,
    bundle.warranty ? bundle.warranty.id : null,
  ].filter(Boolean);
  const [audits] = await ctx.app.db.query(
    `SELECT id, module, entity, entity_id, action, actor_name, before_json, after_json, remark, created_at
     FROM audit_logs WHERE module = 'project' AND entity_id IN (${entityIds.map(() => '?').join(',')})
     ORDER BY id DESC LIMIT 100`,
    entityIds.map(String)
  );

  const fileConds = ["(biz_type = 'project' AND biz_id = ?)"];
  const fileParams = [id];
  if (bundle.survey) { fileConds.push("(biz_type = 'survey' AND biz_id = ?)"); fileParams.push(bundle.survey.id); }
  if (bundle.contract) { fileConds.push("(biz_type = 'contract' AND biz_id = ?)"); fileParams.push(bundle.contract.id); }
  if (bundle.acceptance) { fileConds.push("(biz_type = 'acceptance' AND biz_id = ?)"); fileParams.push(bundle.acceptance.id); }
  const [files] = await ctx.app.db.query(
    `SELECT id, file_no, filename, mime, size, biz_type, biz_id, uploaded_by_name, created_at
     FROM files WHERE ${fileConds.join(' OR ')} ORDER BY id DESC`,
    fileParams
  );

  ctx.body = {
    ...bundle,
    finance,
    issues: issues.items,
    files: files.map((row) => ({ ...row, url: `/pv/api/erp/files/${row.id}` })),
    audits,
  };
}

async function updateCustomer(ctx) {
  ctx.body = await projectService.updateCustomer(ctx.app.db, ctx.params.id, ctx.request.body || {}, ctx.state.user);
}

async function deleteCustomer(ctx) {
  ctx.body = await projectService.deleteCustomer(ctx.app.db, Number(ctx.params.id), ctx.state.user);
}

async function customerOrders(ctx) {
  ctx.body = await projectService.getCustomerOrders(ctx.app.db, Number(ctx.params.id), ctx.state.user);
}

async function listCustomers(ctx) {
  ctx.body = await projectService.listCustomers(ctx.app.db, ctx.query, ctx.state.user);
}

async function requestCustomerDelete(ctx) {
  const user = ctx.state.user;
  const result = await projectService.requestCustomerDelete(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, user
  );
  const content = `${user.name} 申请删除客户「${result.customer_name}」`;
  await notificationService.dispatch(ctx.app, {
    roles: ['store_manager'], storeId: result.store_id,
    title: '客户删除申请（待店长审批）', content, type: 'approval',
    bizType: 'customer_delete_request', bizId: result.id,
  });
  ctx.status = 201;
  ctx.body = result;
}

async function listCustomerDeleteRequests(ctx) {
  ctx.body = await projectService.listCustomerDeleteRequests(ctx.app.db, ctx.query, ctx.state.user);
}

async function approveCustomerDeleteRequest(ctx) {
  const result = await projectService.reviewCustomerDeleteRequest(
    ctx.app.db, Number(ctx.params.id), true, ctx.request.body || {}, ctx.state.user
  );
  if (result.status === 'pending_admin') {
    // 店长已通过，转系统管理员终审
    await notificationService.dispatch(ctx.app, {
      roles: ['admin'],
      title: '客户删除申请（待管理员终审）',
      content: `客户「${result.customer_name}」的删除申请已通过店长审批，待管理员终审`,
      type: 'approval', bizType: 'customer_delete_request', bizId: result.id,
    });
    await notificationService.dispatch(ctx.app, {
      userIds: [result.requested_by],
      title: '客户删除申请已通过店长审批',
      content: `您申请删除的客户「${result.customer_name}」已通过店长审批，等待管理员终审`,
      type: 'approval', bizType: 'customer_delete_request', bizId: result.id,
    });
  } else {
    await notificationService.dispatch(ctx.app, {
      userIds: [result.requested_by],
      title: '客户删除申请已通过',
      content: `您申请删除的客户「${result.customer_name}」已通过审批并删除`,
      type: 'approval', bizType: 'customer_delete_request', bizId: result.id,
    });
  }
  ctx.body = result;
}

async function rejectCustomerDeleteRequest(ctx) {
  const { remark } = ctx.request.body || {};
  const result = await projectService.reviewCustomerDeleteRequest(
    ctx.app.db, Number(ctx.params.id), false, ctx.request.body || {}, ctx.state.user
  );
  await notificationService.dispatch(ctx.app, {
    userIds: [result.requested_by],
    title: '客户删除申请已驳回',
    content: `您申请删除的客户「${result.customer_name}」已被驳回${remark ? `：${remark}` : ''}`,
    type: 'approval', bizType: 'customer_delete_request', bizId: result.id,
  });
  ctx.body = result;
}

async function createCustomer(ctx) {
  // 保留 role 供服务层判断管理员；store_id 取登录用户归属
  const actor = { ...ctx.state.user };
  ctx.body = await withTransaction(ctx.app.db, (conn) => projectService.createCustomer(conn, ctx.request.body || {}, actor));
  ctx.status = 201;
}

async function createOpportunity(ctx) {
  ctx.body = await projectService.createOpportunity(ctx.app.db, ctx.request.body || {}, ctx.state.user);
}

async function updateProjectBasics(ctx) {
  ctx.body = await projectService.updateProjectBasics(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user
  );
}

async function saveSurvey(ctx) {
  ctx.body = await projectService.saveSurvey(ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user);
}

async function submitSurvey(ctx) {
  const result = await projectService.submitSurvey(ctx.app.db, Number(ctx.params.id), ctx.state.user);
  const project = await projectService.getProjectRaw(ctx.app.db, ctx.params.id);
  await notificationService.dispatch(ctx.app, {
    roles: ['store_manager'], storeId: project.store_id,
    title: `勘测已提交：${project.project_no}`,
    content: `客户 ${project.customer_name} 的勘测信息已由 ${ctx.state.user.name} 提交，可继续录入方案报价。`,
    type: 'project', bizType: 'project', bizId: project.id,
  });
  ctx.body = result;
}

async function createQuote(ctx) {
  const project = await projectService.getProjectRaw(ctx.app.db, ctx.params.id);
  const result = await projectService.createQuote(ctx.app.db, project.id, ctx.request.body || {}, ctx.state.user);
  await notificationService.dispatch(ctx.app, {
    roles: ['store_manager'], storeId: project.store_id,
    title: `报价待审批：${project.project_no}`,
    content: `${ctx.state.user.name} 提交了项目 ${project.project_no} 的报价，金额 ${result.final_amount}，请审批。`,
    type: 'project', bizType: 'project', bizId: project.id,
  });
  ctx.body = result;
}

async function approveQuote(ctx) {
  ctx.body = await projectService.approveQuote(
    ctx.app.db, Number(ctx.params.id), Number(ctx.params.quoteId), ctx.state.user
  );
}

async function signContract(ctx) {
  const project = await projectService.getProjectRaw(ctx.app.db, ctx.params.id);
  const result = await projectService.signContract(ctx.app.db, project.id, ctx.request.body || {}, ctx.state.user);
  await financeService.createReceivablesForPlans(ctx.app.db, project.id);
  await notificationService.dispatch(ctx.app, {
    roles: ['store_manager'], storeId: project.store_id,
    title: `合同已签订：${project.project_no}`,
    content: `合同金额 ${result.amount}，已生成定金/进度款/尾款收款计划，可安排领料施工。`,
    type: 'finance', bizType: 'project', bizId: project.id,
  });
  ctx.body = result;
}

async function startConstruction(ctx) {
  const project = await projectService.getProjectRaw(ctx.app.db, ctx.params.id);
  const result = await projectService.startConstruction(ctx.app.db, project.id, ctx.request.body || {}, ctx.state.user);
  await notificationService.dispatch(ctx.app, {
    userIds: [result.captain_user_id],
    title: `新施工任务：${project.project_no}`,
    content: `客户 ${project.customer_name}（${project.customer_address || '地址待补'}）已指派你为施工队长。`,
    type: 'project', bizType: 'project', bizId: project.id,
  });
  ctx.body = result;
}

async function addConstructionLog(ctx) {
  ctx.body = await projectService.addConstructionLog(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user
  );
}

async function completeConstruction(ctx) {
  const project = await projectService.getProjectRaw(ctx.app.db, ctx.params.id);
  const result = await projectService.completeConstruction(ctx.app.db, project.id, ctx.request.body || {}, ctx.state.user);
  await notificationService.dispatch(ctx.app, {
    roles: ['store_manager'], storeId: project.store_id,
    title: `施工完成：${project.project_no}`,
    content: `客户 ${project.customer_name} 的项目已施工完成，请安排验收与并网资料上传。`,
    type: 'project', bizType: 'project', bizId: project.id,
  });
  ctx.body = result;
}

async function createAcceptance(ctx) {
  const project = await projectService.getProjectRaw(ctx.app.db, ctx.params.id);
  const result = await projectService.createAcceptance(ctx.app.db, project.id, ctx.request.body || {}, ctx.state.user);
  await notificationService.dispatch(ctx.app, {
    roles: ['store_manager'], storeId: project.store_id,
    title: `验收完成：${project.project_no}`,
    content: `客户 ${project.customer_name} 已验收，并网状态：${result.grid_status}。`,
    type: 'project', bizType: 'project', bizId: project.id,
  });
  ctx.body = result;
}

async function dashboard(ctx) {
  const user = ctx.state.user;
  const [statuses, sales, receipts, lowStock, outstanding] = await Promise.all([
    projectService.statusSummary(ctx.app.db, user),
    require('../sales/service').todaySummary(ctx.app.db, user),
    financeService.todayReceiptsSummary(ctx.app.db, user),
    inventoryService.lowStock(ctx.app.db, user),
    financeService.outstandingSummary(ctx.app.db, user),
  ]);
  ctx.body = {
    statuses,
    sales_today: sales,
    receipts_today: receipts,
    low_stock: lowStock.length,
    low_stock_items: lowStock.slice(0, 5),
    outstanding: outstanding.total,
    outstanding_items: outstanding.items.slice(0, 5),
  };
}

function mount(router, app) {
  router.get('/pv/api/erp/project/customers', app.auth, storeTeam, listCustomers);
  router.get('/pv/api/erp/project/customers/:id/orders', app.auth, storeTeam, customerOrders);
  router.post('/pv/api/erp/project/customers', app.auth, storeTeam, createCustomer);
  router.patch('/pv/api/erp/project/customers/:id', app.auth, storeTeam, updateCustomer);
  router.delete('/pv/api/erp/project/customers/:id', app.auth, roles('admin'), deleteCustomer);

  // 客户删除申请与审批（店员申请，店长/管理员审批）
  router.post('/pv/api/erp/project/customers/:id/delete-request', app.auth, roles('store_clerk'), requestCustomerDelete);
  router.get('/pv/api/erp/project/customer-delete-requests', app.auth, managers, listCustomerDeleteRequests);
  router.post('/pv/api/erp/project/customer-delete-requests/:id/approve', app.auth, managers, approveCustomerDeleteRequest);
  router.post('/pv/api/erp/project/customer-delete-requests/:id/reject', app.auth, managers, rejectCustomerDeleteRequest);

  router.get('/pv/api/erp/project/projects', app.auth, listProjects);
  router.get('/pv/api/erp/project/dashboard', app.auth, dashboard);
  router.post('/pv/api/erp/project/opportunities', app.auth, storeTeam, createOpportunity);
  router.patch('/pv/api/erp/project/projects/:id', app.auth, storeTeam, updateProjectBasics);
  router.get('/pv/api/erp/project/projects/:id', app.auth, getProjectDetail);

  router.post('/pv/api/erp/project/projects/:id/survey', app.auth, surveyTeam, saveSurvey);
  router.post('/pv/api/erp/project/projects/:id/survey/submit', app.auth, surveyTeam, submitSurvey);

  router.post('/pv/api/erp/project/projects/:id/quotes', app.auth, storeTeam, createQuote);
  router.post('/pv/api/erp/project/projects/:id/quotes/:quoteId/approve', app.auth, managers, approveQuote);

  router.post('/pv/api/erp/project/projects/:id/contract', app.auth, managers, signContract);

  router.post('/pv/api/erp/project/projects/:id/construction', app.auth, managers, startConstruction);
  router.post('/pv/api/erp/project/projects/:id/construction/logs', app.auth, captains, addConstructionLog);
  router.post('/pv/api/erp/project/projects/:id/construction/complete', app.auth, captains, completeConstruction);

  router.post('/pv/api/erp/project/projects/:id/acceptance', app.auth, managers, createAcceptance);
}

module.exports = { mount };
