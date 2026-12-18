'use strict';

const { roles } = require('../common/auth');
const salesService = require('./service');
const notificationService = require('../notification/service');

const storeTeam = roles('store_manager', 'store_clerk');
const managers = roles('store_manager');

function stockShortageText(rows = []) {
  if (!rows.length) return '';
  return `库存缺口：${rows.map((row) => `${row.name || row.code || row.product_id} 缺 ${row.shortage} ${row.unit || ''}`).join('；')}。`;
}

async function list(ctx) {
  ctx.body = await salesService.listOrders(ctx.app.db, ctx.query, ctx.state.user);
}

async function detail(ctx) {
  ctx.body = await salesService.getOrder(ctx.app.db, ctx.params.id, ctx.state.user);
}

async function create(ctx) {
  const result = await salesService.createOrder(ctx.app.db, ctx.request.body || {}, ctx.state.user);
  const order = await salesService.getOrder(ctx.app.db, result.id, ctx.state.user);
  await notificationService.dispatch(ctx.app, {
    roles: ['store_manager'], storeId: order.store_id,
    title: `新零售单：${result.order_no}`,
    content: `${order.created_by_name || ctx.state.user.name} 开出零售单 ${result.total_amount}，已全额收款，请尽快备货。${stockShortageText(result.stock_shortages)}`,
    type: 'sales', bizType: 'sales_order', bizId: result.id, pushExternal: true,
  });
  ctx.body = { ...result, store_id: order.store_id };
  ctx.status = 201;
}

async function createFromQuote(ctx) {
  const result = await salesService.createOrderFromQuote(ctx.app.db, ctx.request.body || {}, ctx.state.user);
  await notificationService.dispatch(ctx.app, {
    roles: ['store_manager'], storeId: result.store_id,
    title: `项目订单待备货：${result.order_no}`,
    content: `项目 ${result.project_no} 已生成销售订单 ${result.order_no}，请尽快备货。${stockShortageText(result.stock_shortages)}`,
    type: 'project', bizType: 'project', bizId: Number(ctx.request.body.project_id), pushExternal: true,
  });
  ctx.body = result;
  ctx.status = 201;
}

async function confirm(ctx) {
  const result = await salesService.confirmOrder(ctx.app.db, ctx.params.id, ctx.state.user);
  const order = await salesService.getOrder(ctx.app.db, ctx.params.id, ctx.state.user);
  await notificationService.dispatch(ctx.app, {
    userIds: [order.created_by],
    title: `销售单已确认：${order.order_no}`,
    content: `你的销售单已由 ${ctx.state.user.name} 确认，可继续推进勘测与施工。`,
    type: 'sales', bizType: 'sales_order', bizId: order.id,
  });
  ctx.body = result;
}

async function cancel(ctx) {
  const result = await salesService.cancelOrder(ctx.app.db, ctx.params.id, ctx.state.user);
  const order = await salesService.getOrder(ctx.app.db, ctx.params.id, ctx.state.user);
  await notificationService.dispatch(ctx.app, {
    userIds: [order.created_by],
    title: `销售单已作废：${order.order_no}`,
    content: `销售单已由 ${ctx.state.user.name} 作废。`,
    type: 'sales', bizType: 'sales_order', bizId: order.id,
  });
  ctx.body = result;
}

async function remove(ctx) {
  ctx.body = await salesService.deleteOrder(ctx.app.db, ctx.params.id, ctx.state.user);
}

async function summary(ctx) {
  ctx.body = await salesService.todaySummary(ctx.app.db, ctx.state.user);
}

function mount(router, app) {
  router.get('/pv/api/erp/sales/orders', app.auth, storeTeam, list);
  router.get('/pv/api/erp/sales/orders/:id', app.auth, storeTeam, detail);
  router.post('/pv/api/erp/sales/orders', app.auth, storeTeam, create);
  router.post('/pv/api/erp/sales/orders/from-quote', app.auth, storeTeam, createFromQuote);
  router.post('/pv/api/erp/sales/orders/:id/confirm', app.auth, managers, confirm);
  router.post('/pv/api/erp/sales/orders/:id/cancel', app.auth, storeTeam, cancel);
  router.delete('/pv/api/erp/sales/orders/:id', app.auth, roles('admin'), remove);
  router.get('/pv/api/erp/sales/summary', app.auth, storeTeam, summary);
}

module.exports = { mount };
