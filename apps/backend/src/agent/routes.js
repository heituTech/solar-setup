'use strict';

const agentService = require('./service');

async function chat(ctx) {
  const { message } = ctx.request.body || {};
  ctx.body = await agentService.chat(ctx.app, message, ctx.state.user);
}

function mount(router, app) {
  router.post('/pv/api/erp/agent/chat', app.auth, chat);
}

module.exports = { mount };
