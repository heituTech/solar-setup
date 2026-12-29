'use strict';

const { roles } = require('../common/auth');
const service = require('./service');
const notificationEvents = require('../notification/events');

async function orgChart(ctx) {
  ctx.body = await service.orgChart(ctx.app.db, ctx.state.user);
}

async function salesOverview(ctx) {
  ctx.body = await service.salesOverview(ctx.app.db, ctx.state.user, ctx.query);
}

async function kanbanOverview(ctx) {
  ctx.body = await service.kanbanOverview(ctx.app.db, ctx.state.user, ctx.query);
}

async function engineeringKanban(ctx) {
  ctx.body = await service.engineeringKanban(ctx.app.db, ctx.state.user, ctx.query);
}

async function reviewQueue(ctx) {
  ctx.body = await service.reviewQueue(ctx.app.db, ctx.state.user, ctx.query);
}

async function reassignOwner(ctx) {
  const result = await service.reassignOwner(ctx.app.db, ctx.state.user, ctx.request.body || {});
  ctx.status = 200;
  ctx.body = result;
  // 任务树拖拽改派线索/商机 Owner：通知全部干系人
  if (result && result.ok) {
    const operator = ctx.state.user;
    if (result.entity_type === 'lead') {
      await notificationEvents.notifyLeadOwnerChanged(ctx.app, {
        lead: result,
        oldOwnerId: result.old_owner_id,
        oldOwnerName: result.old_owner_name,
        newOwner: { id: result.new_owner_id, name: result.new_owner_name },
        operator,
        reason: '任务树拖拽改派',
      });
    } else if (result.entity_type === 'prospect') {
      await notificationEvents.notifyProspectOwnerChanged(ctx.app, {
        prospect: result,
        oldOwnerId: result.old_owner_id,
        oldOwnerName: result.old_owner_name,
        newOwner: { id: result.new_owner_id, name: result.new_owner_name },
        operator,
        reason: '任务树拖拽改派',
      });
    }
  }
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
  router.get(`${API}/kanban`, app.auth, kanbanOverview);
  router.get(`${API}/engineering-kanban`, app.auth, engineeringKanban);
  router.get(`${API}/review-queue`, app.auth, reviewQueue);
  router.post(`${API}/reassign-owner`, app.auth, reassignOwner);
  router.post(`${API}/cross-store-links`, app.auth, roles('admin'), updateCrossLinks);
  router.post(`${API}/member-store`, app.auth, roles('admin'), setMemberStore);
  router.post(`${API}/cross-store-unlink`, app.auth, roles('admin'), unlinkCrossStore);
}

module.exports = { mount };
