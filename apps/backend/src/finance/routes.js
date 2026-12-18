'use strict';

const { roles } = require('../common/auth');
const financeService = require('./service');
const projectService = require('../project/service');
const notificationService = require('../notification/service');

// 门店经理管理本店财务；公司财务（finance）跨门店处理应收与收款
const managers = roles('store_manager', 'finance');
// 收款金额录入：仅公司财务与系统管理员（admin 由 roles() 恒通），店长只能查看应收与流水
const receiptWriters = roles('finance');
// 项目收款确认：仅销售经理（店长）与系统管理员
const receiptConfirmers = roles('store_manager');

async function listReceivables(ctx) { ctx.body = await financeService.listReceivables(ctx.app.db, ctx.query, ctx.state.user); }
async function listReceipts(ctx) { ctx.body = await financeService.listReceipts(ctx.app.db, ctx.query, ctx.state.user); }

async function createReceipt(ctx) {
  const result = await financeService.receive(ctx.app.db, ctx.request.body || {}, ctx.state.user);
  const [rows] = await ctx.app.db.query(
    `SELECT r.*, p.store_id AS project_store_id, p.project_no
     FROM receivables r LEFT JOIN projects p ON p.id = r.project_id WHERE r.id = ? LIMIT 1`,
    [ctx.request.body.receivable_id]
  );
  if (rows.length) {
    const receivable = rows[0];
    const storeId = receivable.project_store_id || receivable.store_id;
    if (storeId) {
      await notificationService.dispatch(ctx.app, {
        roles: ['store_manager'], storeId,
        title: `收款待销售经理确认：${result.receipt_no}`,
        content: `项目 ${receivable.project_no || '-'} 收款 ${ctx.request.body.amount} 已由财务录入，待销售经理确认后核销。`,
        type: 'finance', bizType: 'receipt', bizId: result.receipt_id,
      });
    }
  }
  ctx.body = result;
  ctx.status = 201;
}

async function confirmReceipt(ctx) {
  const result = await financeService.confirmReceipt(ctx.app.db, Number(ctx.params.id), ctx.state.user);
  if (result.project_id) {
    const project = await projectService.getProjectRaw(ctx.app.db, result.project_id);
    await notificationService.dispatch(ctx.app, {
      roles: ['finance'],
      title: `收款已确认：${result.receipt_no}`,
      content: `项目 ${project.project_no} 收款 ${result.amount} 已由 ${ctx.state.user.name} 确认，应收状态 ${result.receivable_status}${result.settled ? '，项目已结清并自动登记质保' : ''}。`,
      type: 'finance', bizType: 'receipt', bizId: result.receipt_id,
    });
  }
  ctx.body = result;
}

async function projectFinance(ctx) {
  await projectService.getProject(ctx.app.db, ctx.params.id, ctx.state.user);
  ctx.body = await financeService.getProjectFinance(ctx.app.db, ctx.params.id);
}

async function summary(ctx) {
  const [outstanding, today] = await Promise.all([
    financeService.outstandingSummary(ctx.app.db, ctx.state.user),
    financeService.todayReceiptsSummary(ctx.app.db, ctx.state.user),
  ]);
  ctx.body = { outstanding_total: outstanding.total, overdue_count: outstanding.overdue.length, receipts_today: today };
}

function mount(router, app) {
  router.get('/pv/api/erp/finance/receivables', app.auth, managers, listReceivables);
  router.get('/pv/api/erp/finance/receipts', app.auth, managers, listReceipts);
  router.post('/pv/api/erp/finance/receipts', app.auth, receiptWriters, createReceipt);
  router.post('/pv/api/erp/finance/receipts/:id/confirm', app.auth, receiptConfirmers, confirmReceipt);
  router.get('/pv/api/erp/finance/projects/:id', app.auth, roles('store_manager', 'store_clerk', 'finance'), projectFinance);
  router.get('/pv/api/erp/finance/summary', app.auth, managers, summary);
}

module.exports = { mount };
