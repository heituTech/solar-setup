'use strict';

/**
 * 售后工单切片路由：工单 / 工单任务 / SLA 规则 / 建单订单搜索。
 * 全部走 app.auth；除 SLA 写操作在处理函数内限定 admin 外不加角色守卫，
 * 因为工程师、队长等都可能是任务 owner 或指派人。
 *
 * 注意：/tickets/order-search、/tickets/sla-rules 等静态路径必须先于
 * /tickets/:id 注册，避免被参数路由吞掉。
 */

const service = require('./ticket-service');
const notificationService = require('../notification/service');
const { fail } = require('../common/http');

const BASE = '/pv/api/erp/aftersales';

const PRIORITY_TEXT = { urgent: '紧急', high: '高', normal: '普通', low: '低' };

function formatDateTime(value) {
  if (!value) return '';
  const d = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(d.getTime())) return String(value);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} `
    + `${p(d.getHours())}:${p(d.getMinutes())}`;
}

/* ------------------------------- 订单搜索 ------------------------------ */

async function orderSearch(ctx) {
  ctx.body = await service.searchOrders(ctx.app.db, ctx.query.keyword);
}

/* -------------------------------- SLA --------------------------------- */

async function listSlaRules(ctx) {
  ctx.body = await service.listSlaRules(ctx.app.db);
}

async function updateSlaRule(ctx) {
  // SLA 为全局配置，仅系统管理员可写
  if (ctx.state.user.role !== 'admin') fail('forbidden', 403);
  ctx.body = await service.updateSlaRule(ctx.app.db, Number(ctx.params.id), ctx.request.body || {});
}

/* -------------------------------- 工单 -------------------------------- */

async function listTickets(ctx) {
  ctx.body = await service.listTickets(ctx.app.db, ctx.query, ctx.state.user);
}

async function createTicket(ctx) {
  const ticket = await service.createTicket(ctx.app.db, ctx.request.body || {}, ctx.state.user);

  const priorityText = PRIORITY_TEXT[ticket.priority] || ticket.priority;
  const sourceText = ticket.order_no ? `来源订单：${ticket.order_no}` : '来源：直接绑定门店';
  const lines = [
    `工单号：${ticket.ticket_no}`,
    `门店：${ticket.store_name || ticket.store_id}`,
    `优先级：${priorityText}`,
    sourceText,
    `创建人：${ticket.creator_name || ctx.state.user.name || ''}`,
  ];
  if (ticket.resolve_due_at) {
    lines.push(`SLA 解决时限：${formatDateTime(ticket.resolve_due_at)}`);
  }
  const notifyPayload = {
    title: `新售后工单：${ticket.ticket_no} ${ticket.title}`,
    content: lines.join('\n'),
    type: 'aftersales',
    bizType: 'aftersales_ticket',
    bizId: ticket.id,
  };
  if (ticket.owner_user_id) {
    notifyPayload.userIds = [Number(ticket.owner_user_id)];
  } else {
    // 门店暂无 active 店长：通知全体管理员兜底分派
    notifyPayload.roles = ['admin'];
  }
  await notificationService.dispatch(ctx.app, notifyPayload);

  ctx.body = ticket;
  ctx.status = 201;
}

async function getTicket(ctx) {
  ctx.body = await service.getTicketDetail(ctx.app.db, Number(ctx.params.id), ctx.state.user);
}

async function updateTicket(ctx) {
  ctx.body = await service.updateTicket(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user
  );
}

/* -------------------------------- 任务 -------------------------------- */

function taskNotifyContent(ticket, task) {
  const lines = [`工单号：${ticket.ticket_no}`, `任务：${task.title}`];
  if (task.assignee_name) lines.push(`指派人：${task.assignee_name}`);
  if (task.due_at) lines.push(`截止时间：${formatDateTime(task.due_at)}`);
  return lines.join('\n');
}

async function notifyTaskAssigned(app, ticket, task) {
  if (!task.assignee_user_id) return;
  await notificationService.dispatch(app, {
    userIds: [Number(task.assignee_user_id)],
    title: `新售后任务：${task.title}`,
    content: taskNotifyContent(ticket, task),
    type: 'aftersales',
    bizType: 'aftersales_ticket_task',
    bizId: task.id,
  });
}

async function createTask(ctx) {
  const task = await service.createTask(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user
  );
  if (task.assignee_user_id) {
    const detail = await service.getTicketDetail(ctx.app.db, task.ticket_id, ctx.state.user);
    await notifyTaskAssigned(ctx.app, detail.ticket, task);
  }
  ctx.body = task;
  ctx.status = 201;
}

async function updateTask(ctx) {
  const result = await service.updateTask(
    ctx.app.db, Number(ctx.params.taskId), ctx.request.body || {}, ctx.state.user
  );
  // 仅在指派人发生变更且新指派人存在时通知
  if (result.notifyAssigneeId) {
    await notifyTaskAssigned(ctx.app, result.ticket, result.task);
  }
  ctx.body = result.task;
}

/* ------------------------------- 路由注册 ------------------------------ */

function mount(router, app) {
  // 静态/集合路径必须排在 /tickets/:id 之前
  router.get(`${BASE}/tickets/order-search`, app.auth, orderSearch);
  router.get(`${BASE}/tickets/sla-rules`, app.auth, listSlaRules);
  router.put(`${BASE}/tickets/sla-rules/:id`, app.auth, updateSlaRule);

  router.get(`${BASE}/tickets`, app.auth, listTickets);
  router.post(`${BASE}/tickets`, app.auth, createTicket);

  router.get(`${BASE}/tickets/:id`, app.auth, getTicket);
  router.patch(`${BASE}/tickets/:id`, app.auth, updateTicket);
  router.post(`${BASE}/tickets/:id/tasks`, app.auth, createTask);

  router.patch(`${BASE}/ticket-tasks/:taskId`, app.auth, updateTask);
}

module.exports = { mount };
