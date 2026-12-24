'use strict';

const { roles } = require('../common/auth');
const service = require('./service');

async function orgChart(ctx) {
  ctx.body = await service.orgChart(ctx.app.db, ctx.state.user);
}

async function salesOverview(ctx) {
  ctx.body = await service.salesOverview(ctx.app.db, ctx.state.user, ctx.query);
}

async function reassignOwner(ctx) {
  ctx.body = await service.reassignOwner(ctx.app.db, ctx.state.user, ctx.request.body || {});
  ctx.status = 200;
}

async function updateCrossLinks(ctx) {
  ctx.body = await service.updateCrossStoreLinks(ctx.app.db, ctx.state.user, ctx.request.body || {});
}

async function setMemberStore(ctx) {
  ctx.body = await service.setMemberStore(ctx.app.db, ctx.state.user, ctx.request.body || {});
  ctx.status = 200;
}

async function unlinkCrossStore(ctx) {
  ctx.body = await service.unlinkCrossStore(ctx.app.db, ctx.state.user, ctx.request.body || {});
  ctx.status = 200;
}

function mount(router, app) {
  const API = '/pv/api/erp/org-chart';
  router.get(`${API}/org-structure`, app.auth, orgChart);
  router.get(`${API}/sales-overview`, app.auth, salesOverview);
  router.post(`${API}/reassign-owner`, app.auth, reassignOwner);
  router.post(`${API}/cross-store-links`, app.auth, roles('admin'), updateCrossLinks);
  router.post(`${API}/member-store`, app.auth, roles('admin'), setMemberStore);
  router.post(`${API}/cross-store-unlink`, app.auth, roles('admin'), unlinkCrossStore);
}

module.exports = { mount };
