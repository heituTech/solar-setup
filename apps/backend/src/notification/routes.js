'use strict';

const notificationService = require('./service');
const { roles } = require('../common/auth');

async function list(ctx) {
  ctx.body = await notificationService.list(ctx.app, ctx.state.user, ctx.query);
}

async function unreadCount(ctx) {
  ctx.body = { unread: await notificationService.unreadCount(ctx.app, ctx.state.user) };
}

async function markRead(ctx) {
  ctx.body = await notificationService.markRead(ctx.app, ctx.state.user, ctx.params.id);
}

async function markAllRead(ctx) {
  ctx.body = await notificationService.markAllRead(ctx.app, ctx.state.user);
}

async function cleanupExpired(ctx) {
  ctx.body = await notificationService.deleteExpired(ctx.app, (ctx.request.body || {}).retention_days || 30);
}

function mount(router, app) {
  router.get('/pv/api/erp/notifications', app.auth, list);
  router.get('/pv/api/erp/notifications/unread-count', app.auth, unreadCount);
  router.post('/pv/api/erp/notifications/read-all', app.auth, markAllRead);
  router.post('/pv/api/erp/notifications/cleanup', app.auth, roles('admin'), cleanupExpired);
  router.post('/pv/api/erp/notifications/:id/read', app.auth, markRead);
}

module.exports = { mount };
