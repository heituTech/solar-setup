'use strict';

const { roles } = require('../common/auth');
const service = require('./service');
const notificationService = require('../notification/service');
const notificationEvents = require('../notification/events');

const BIZ_LABELS = {
  customer_delete: '客户删除申请',
  customer_level: '客户分级变更申请',
  customer_owner: '客户所属销售变更申请',
  quote: '报价审批',
  material_issue: '领料申请',
  lead_claim: '线索认领申请',
  prospect_conversion: '线索转化商机审批',
  structural_quote: '结构工程报价',
  package_publish: '套餐上架申请',
  ownership_transfer: '线索/商机/订单移交审批',
  project_create: '无商机项目工单审批',
  staff_target_change: '个人指标与考核配置变更审批',
  customer_refund: '客户退款审批',
};

async function list(ctx) {
  ctx.body = await service.listApprovals(ctx.app.db, ctx.query, ctx.state.user);
}

async function decide(ctx, action) {
  const result = await service.decideApproval(
    ctx.app.db, String(ctx.params.bizType), Number(ctx.params.bizId),
    action, ctx.request.body || {}, ctx.state.user
  );
  if (result.requested_by) {
    const approveText = result.stage === 'manager'
      ? '已通过店长审批，等待管理员终审'
      : (action === 'approve' ? '已通过' : '已驳回');
    await notificationService.dispatch(ctx.app, {
      userIds: [result.requested_by],
      title: `审批结果通知：${BIZ_LABELS[result.biz_type] || result.biz_type}`,
      content: `${BIZ_LABELS[result.biz_type] || result.biz_type}「${result.biz_no || result.biz_id}」${approveText}`,
      type: 'approval',
      bizType: result.biz_type,
      bizId: result.biz_id,
    });
  }
  // 线索认领审批通过 = 线索 Owner 变更：额外通知新负责人之外的干系人（提供人/创建人）
  if (action === 'approve' && result.biz_type === 'lead_claim' && result.detail?.lead_id) {
    const d = result.detail;
    await notificationEvents.notifyLeadOwnerChanged(ctx.app, {
      lead: {
        id: d.lead_id, lead_no: d.lead_no, contact_name: d.contact_name, store_id: d.store_id,
        provider_user_id: d.provider_user_id, created_by: d.created_by,
        owner_user_id: d.owner_user_id, owner_user_name: d.owner_user_name, status: 'assigned',
      },
      oldOwnerId: null,
      newOwner: { id: d.requested_by, name: d.requested_by_name },
      operator: ctx.state.user,
      reason: '线索认领审批通过',
    });
  }
  ctx.body = result;
}

async function approve(ctx) { await decide(ctx, 'approve'); }
async function reject(ctx) { await decide(ctx, 'reject'); }

async function listFlows(ctx) {
  ctx.body = await service.listFlows(ctx.app.db);
}

async function createFlow(ctx) {
  ctx.body = await service.createFlow(ctx.app.db, ctx.request.body || {}, ctx.state.user);
  ctx.status = 201;
}

async function updateFlow(ctx) {
  ctx.body = await service.updateFlow(
    ctx.app.db, Number(ctx.params.id), ctx.request.body || {}, ctx.state.user
  );
}

async function toggleFlow(ctx) {
  ctx.body = await service.toggleFlow(ctx.app.db, Number(ctx.params.id), ctx.state.user);
}

function mount(router, app) {
  router.get('/pv/api/erp/approvals', app.auth, list);
  router.post('/pv/api/erp/approvals/:bizType/:bizId/approve', app.auth, roles('admin', 'store_manager'), approve);
  router.post('/pv/api/erp/approvals/:bizType/:bizId/reject', app.auth, roles('admin', 'store_manager'), reject);

  router.get('/pv/api/erp/approval-flows', app.auth, roles('admin'), listFlows);
  router.post('/pv/api/erp/approval-flows', app.auth, roles('admin'), createFlow);
  router.patch('/pv/api/erp/approval-flows/:id', app.auth, roles('admin'), updateFlow);
  router.patch('/pv/api/erp/approval-flows/:id/toggle', app.auth, roles('admin'), toggleFlow);
}

module.exports = { mount };
