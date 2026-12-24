'use strict';

const { roles } = require('../common/auth');
const service = require('./service');
const notificationService = require('../notification/service');

const staff = roles('store_manager', 'store_clerk', 'electrical_engineer', 'structural_engineer', 'construction_captain');
const storeTeam = roles('store_manager', 'store_clerk');
const managers = roles('store_manager');
const fieldTeam = roles('electrical_engineer', 'structural_engineer', 'construction_captain');

/* ---------------------------- 服务请求 ---------------------------- */

async function listRequests(ctx) {
  ctx.body = await service.listRequests(ctx.app.db, ctx.query, ctx.state.user);
}

async function getRequestDetail(ctx) {
  ctx.body = await service.getRequest(ctx.app.db, Number(ctx.params.id), ctx.state.user);
}

async function createRequest(ctx) {
  const result = await service.createRequest(ctx.app.db, ctx.request.body || {}, ctx.state.user);
  const request = await service.getRequest(ctx.app.db, result.id, ctx.state.user);
  await notificationService.dispatch(ctx.app, {
    roles: ['store_manager'], storeId: request.store_id,
    title: `新售后服务请求：${result.request_no}`,
    content: `${request.customer_name} 报修（${request.category}），请尽快安排工程师。`,
    type: 'aftersales', bizType: 'service_request', bizId: result.id, pushExternal: true,
  });
  ctx.body = result;
  ctx.status = 201;
}

async function assignRequest(ctx) {
  const result = await service.assignRequest(ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user);
  await notificationService.dispatch(ctx.app, {
    userIds: [Number(ctx.request.body.engineer_id)],
    title: `新服务工单：${result.order_no}`,
    content: `${ctx.state.user.name} 给你派发了售后工单 ${result.order_no}，请按计划上门。`,
    type: 'aftersales', bizType: 'service_order', bizId: result.order_id,
  });
  ctx.body = result;
}

async function confirmQuote(ctx) {
  ctx.body = await service.confirmQuote(ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user);
}

/* ---------------------------- 服务工单 ---------------------------- */

async function listOrders(ctx) {
  ctx.body = await service.listOrders(ctx.app.db, ctx.query, ctx.state.user);
}

async function getOrderDetail(ctx) {
  ctx.body = await service.getOrder(ctx.app.db, Number(ctx.params.id), ctx.state.user);
}

async function startOrder(ctx) {
  ctx.body = await service.startOrder(ctx.app.db, Number(ctx.params.id), ctx.state.user);
}

async function completeOrder(ctx) {
  const result = await service.completeOrder(ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user);
  const order = await service.getOrder(ctx.app.db, Number(ctx.params.id), ctx.state.user);
  await notificationService.dispatch(ctx.app, {
    roles: ['store_manager'], storeId: order.store_id,
    title: `售后工单完成：${order.order_no}`,
    content: `${ctx.state.user.name} 已完成工单 ${order.order_no}，成本合计 ${order.total_cost}，请回访客户。`,
    type: 'aftersales', bizType: 'service_order', bizId: order.id,
  });
  ctx.body = result;
}

async function addVisit(ctx) {
  ctx.body = await service.addVisit(ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user);
  ctx.status = 201;
}

/* ---------------------------- 质保索赔 ---------------------------- */

async function listClaims(ctx) {
  ctx.body = await service.listClaims(ctx.app.db, ctx.query, ctx.state.user);
}

async function createClaim(ctx) {
  const result = await service.createClaim(ctx.app.db, ctx.request.body || {}, ctx.state.user);
  await notificationService.dispatch(ctx.app, {
    roles: ['store_manager'], storeId: ctx.state.user.store_id,
    title: `新质保索赔：${result.claim_no}`,
    content: `${ctx.state.user.name} 提交了质保索赔，请审核。`,
    type: 'aftersales', bizType: 'warranty_claim', bizId: result.id,
  });
  ctx.body = result;
  ctx.status = 201;
}

async function reviewClaim(ctx) {
  ctx.body = await service.reviewClaim(ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user);
}

/* ---------------------------- 回访 ---------------------------- */

async function listFeedback(ctx) {
  ctx.body = await service.listFeedback(ctx.app.db, ctx.query, ctx.state.user);
}

async function createFeedback(ctx) {
  ctx.body = await service.createFeedback(ctx.app.db, ctx.request.body || {}, ctx.state.user);
  ctx.status = 201;
}

/* ---------------------------- 概览 ---------------------------- */

async function summary(ctx) {
  ctx.body = await service.summary(ctx.app.db, ctx.state.user);
}

async function listEngineers(ctx) {
  ctx.body = { items: await service.listEngineers(ctx.app.db) };
}

async function listCustomers(ctx) {
  ctx.body = await service.listCustomerOptions(ctx.app.db, ctx.query, ctx.state.user);
}

async function customerWarranty(ctx) {
  ctx.body = await service.customerWarranty(ctx.app.db, Number(ctx.params.id), ctx.state.user);
}

function mount(router, app) {
  const base = '/pv/api/erp/aftersales';

  router.get(`${base}/summary`, app.auth, staff, summary);
  router.get(`${base}/engineers`, app.auth, staff, listEngineers);
  router.get(`${base}/customers`, app.auth, staff, listCustomers);
  router.get(`${base}/customers/:id/warranty`, app.auth, staff, customerWarranty);

  router.get(`${base}/requests`, app.auth, staff, listRequests);
  router.get(`${base}/requests/:id`, app.auth, staff, getRequestDetail);
  router.post(`${base}/requests`, app.auth, staff, createRequest);
  router.post(`${base}/requests/:id/assign`, app.auth, managers, assignRequest);
  router.post(`${base}/requests/:id/quote`, app.auth, managers, confirmQuote);

  router.get(`${base}/orders`, app.auth, staff, listOrders);
  router.get(`${base}/orders/:id`, app.auth, staff, getOrderDetail);
  router.post(`${base}/orders/:id/start`, app.auth, fieldTeam, startOrder);
  router.post(`${base}/orders/:id/complete`, app.auth, fieldTeam, completeOrder);
  router.post(`${base}/orders/:id/visits`, app.auth, fieldTeam, addVisit);

  router.get(`${base}/claims`, app.auth, managers, listClaims);
  router.post(`${base}/claims`, app.auth, storeTeam, createClaim);
  router.post(`${base}/claims/:id/review`, app.auth, managers, reviewClaim);

  router.get(`${base}/feedback`, app.auth, staff, listFeedback);
  router.post(`${base}/feedback`, app.auth, storeTeam, createFeedback);

  // 售后工单 + 工单任务 + SLA 切片（独立子路由，内部自行挂载 app.auth）
  require('./ticket-routes').mount(router, app);
}

module.exports = { mount };
