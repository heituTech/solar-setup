'use strict';

const { roles } = require('../common/auth');
const { isAdmin } = require('../common/scope');
const { actorOf } = require('../common/http');
const service = require('./service');

async function listOptions(ctx) {
  const body = await service.options(ctx.app.db, ctx.state.user);
  // 产品成本仅系统管理员可见：下拉选项对其他角色剥离进价
  if (!isAdmin(ctx.state.user)) {
    for (const key of ['products', 'packages']) {
      if (Array.isArray(body[key])) {
        body[key] = body[key].map((item) => {
          const clone = { ...item };
          delete clone.cost_price;
          return clone;
        });
      }
    }
  }
  ctx.body = body;
}

async function list(ctx) {
  ctx.body = await service.list(ctx.app.db, ctx.params.resource, ctx.query);
}

async function detail(ctx) {
  ctx.body = await service.detail(ctx.app.db, ctx.params.resource, ctx.params.id);
}

async function create(ctx) {
  ctx.body = await service.create(ctx.app.db, ctx.params.resource, ctx.request.body || {}, actorOf(ctx));
  ctx.status = 201;
}

async function update(ctx) {
  ctx.body = await service.update(ctx.app.db, ctx.params.resource, ctx.params.id, ctx.request.body || {}, actorOf(ctx));
}

async function remove(ctx) {
  ctx.body = await service.remove(ctx.app.db, ctx.params.resource, ctx.params.id, actorOf(ctx));
}

function mount(router, app) {
  router.get('/pv/api/erp/master/options', app.auth, listOptions);
  // 主数据仅管理员可见
  router.get('/pv/api/erp/master/:resource', app.auth, roles('admin'), list);
  router.get('/pv/api/erp/master/:resource/:id', app.auth, roles('admin'), detail);
  // 主数据维护仅管理员
  router.post('/pv/api/erp/master/:resource', app.auth, roles('admin'), create);
  router.patch('/pv/api/erp/master/:resource/:id', app.auth, roles('admin'), update);
  router.delete('/pv/api/erp/master/:resource/:id', app.auth, roles('admin'), remove);
}

module.exports = { mount };
